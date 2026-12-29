/**
 * Zero-allocation 2D Oriented Bounding Box (OBB) collision detection & impulse response
 * for cars, motorcycles, highway traffic, road barriers, and static trackside obstacles.
 *
 * All functions operate on plain scalars and mutate state directly to avoid per-frame GC
 * pressure on mobile devices.
 */

export interface CollidableBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number; // radians, 0 faces -Z, positive turns left (CCW)
  speed: number;
  mass: number;
  halfWidth: number; // local X half-extent
  halfLength: number; // local Z half-extent
  isStatic?: boolean;
}

export interface StaticObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface CollisionContact {
  hit: boolean;
  nx: number; // points from A -> B
  nz: number;
  depth: number;
  relSpeed: number;
  contactX: number;
  contactZ: number;
}

// Reusable scratch struct for zero GC inside hot loops
const _contact: CollisionContact = {
  hit: false,
  nx: 0,
  nz: 0,
  depth: 0,
  relSpeed: 0,
  contactX: 0,
  contactZ: 0,
};

/**
 * 2D Separating Axis Theorem (SAT) test between two oriented rectangles.
 * Heading convention: forward = (-sin(h), -cos(h)), right = (cos(h), -sin(h)).
 */
export function testObbVsObb(a: CollidableBody, b: CollidableBody, out: CollisionContact = _contact): boolean {
  out.hit = false;

  // Quick bounding-circle broadphase reject (saves ~85% of SAT tests on mobile!)
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const radA = Math.hypot(a.halfWidth, a.halfLength);
  const radB = Math.hypot(b.halfWidth, b.halfLength);
  const maxR = radA + radB;
  const dSq = dx * dx + dz * dz;
  if (dSq > maxR * maxR) return false;

  const sinA = Math.sin(a.heading);
  const cosA = Math.cos(a.heading);
  const sinB = Math.sin(b.heading);
  const cosB = Math.cos(b.heading);

  // Local axes in world XZ:
  // A right = (cosA, -sinA), A fwd = (-sinA, -cosA)
  const arx = cosA;
  const arz = -sinA;
  const afx = -sinA;
  const afz = -cosA;

  const brx = cosB;
  const brz = -sinB;
  const bfx = -sinB;
  const bfz = -cosB;

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  // Test the 4 separating axes (2 from A, 2 from B)
  for (let i = 0; i < 4; i++) {
    let ax: number;
    let az: number;
    if (i === 0) {
      ax = arx;
      az = arz;
    } else if (i === 1) {
      ax = afx;
      az = afz;
    } else if (i === 2) {
      ax = brx;
      az = brz;
    } else {
      ax = bfx;
      az = bfz;
    }

    const dist = Math.abs(dx * ax + dz * az);
    const projA =
      a.halfWidth * Math.abs(arx * ax + arz * az) +
      a.halfLength * Math.abs(afx * ax + afz * az);
    const projB =
      b.halfWidth * Math.abs(brx * ax + brz * az) +
      b.halfLength * Math.abs(bfx * ax + bfz * az);
    const overlap = projA + projB - dist;

    if (overlap <= 0) return false;

    if (overlap < minOverlap) {
      minOverlap = overlap;
      // Ensure normal always points from A -> B
      const sign = dx * ax + dz * az >= 0 ? 1 : -1;
      bestNx = ax * sign;
      bestNz = az * sign;
    }
  }

  // Fallback for exact center overlap
  if (minOverlap === Infinity || (bestNx === 0 && bestNz === 0)) {
    bestNx = 1;
    bestNz = 0;
    minOverlap = Math.min(a.halfWidth, b.halfWidth);
  }

  out.hit = true;
  out.nx = bestNx;
  out.nz = bestNz;
  out.depth = minOverlap;
  out.contactX = (a.x + b.x) * 0.5;
  out.contactZ = (a.z + b.z) * 0.5;
  return true;
}

/**
 * Resolve collision between two OBB bodies with positional separation (prevents sinking/overlap),
 * realistic mass-weighted impulse based on relative velocity, restitution, and tangential friction.
 */
export function resolveObbCollision(
  a: CollidableBody,
  b: CollidableBody,
  restitution = 0.28,
  friction = 0.22
): CollisionContact | null {
  if (!testObbVsObb(a, b, _contact)) return null;

  const nx = _contact.nx;
  const nz = _contact.nz;
  const invMassA = a.isStatic ? 0 : 1 / Math.max(50, a.mass);
  const invMassB = b.isStatic ? 0 : 1 / Math.max(50, b.mass);
  const invMassSum = invMassA + invMassB;
  if (invMassSum <= 0) return null;

  // 1. Positional correction (full separation + tiny 4mm clearance so vehicles never remain overlapping)
  const corrMag = (_contact.depth + 0.004) / invMassSum;
  a.x -= nx * corrMag * invMassA;
  a.z -= nz * corrMag * invMassA;
  b.x += nx * corrMag * invMassB;
  b.z += nz * corrMag * invMassB;

  // 2. Relative velocity along collision normal (from A -> B)
  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  _contact.relSpeed = Math.hypot(rvx, rvz);

  // Only apply impulse if approaching each other
  if (velAlongNormal < 0) {
    const j = (-(1 + restitution) * velAlongNormal) / invMassSum;
    const impulseX = j * nx;
    const impulseZ = j * nz;

    a.vx -= impulseX * invMassA;
    a.vz -= impulseZ * invMassA;
    b.vx += impulseX * invMassB;
    b.vz += impulseZ * invMassB;

    // 3. Tangential friction impulse (scraping side-by-side contact!)
    const txRaw = rvx - velAlongNormal * nx;
    const tzRaw = rvz - velAlongNormal * nz;
    const tLen = Math.hypot(txRaw, tzRaw);
    if (tLen > 0.001) {
      const tx = txRaw / tLen;
      const tz = tzRaw / tLen;
      const jtRaw = -(rvx * tx + rvz * tz) / invMassSum;
      const maxJt = j * friction;
      const jt = Math.max(-maxJt, Math.min(maxJt, jtRaw));
      a.vx -= tx * jt * invMassA;
      a.vz -= tz * jt * invMassA;
      b.vx += tx * jt * invMassB;
      b.vz += tz * jt * invMassB;
    }

    // Update signed forward speeds to match resolved world velocity
    if (!a.isStatic) {
      a.speed = a.vx * -Math.sin(a.heading) + a.vz * -Math.cos(a.heading);
    }
    if (!b.isStatic) {
      b.speed = b.vx * -Math.sin(b.heading) + b.vz * -Math.cos(b.heading);
    }
  }

  return _contact;
}

/**
 * Resolve collision between a moving vehicle OBB and a trackside circular obstacle
 * (tree trunk, boulder, concrete pier, or gantry pillar).
 */
export function resolveObbVsCircle(
  body: CollidableBody,
  ox: number,
  oz: number,
  radius: number,
  restitution = 0.25,
  friction = 0.35
): CollisionContact | null {
  const dx = ox - body.x;
  const dz = oz - body.z;
  const maxR = Math.hypot(body.halfWidth, body.halfLength) + radius;
  if (dx * dx + dz * dz > maxR * maxR) return null;

  const sinH = Math.sin(body.heading);
  const cosH = Math.cos(body.heading);
  const rx = cosH;
  const rz = -sinH;
  const fx = -sinH;
  const fz = -cosH;

  // Transform obstacle center into vehicle local XZ coordinates
  const localX = dx * rx + dz * rz;
  const localZ = dx * fx + dz * fz;

  const clampedX = Math.max(-body.halfWidth, Math.min(body.halfWidth, localX));
  const clampedZ = Math.max(-body.halfLength, Math.min(body.halfLength, localZ));

  const diffX = localX - clampedX;
  const diffZ = localZ - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;
  if (distSq >= radius * radius) return null;

  let lnx: number;
  let lnz: number;
  let depth: number;

  if (distSq > 0.00001) {
    const dist = Math.sqrt(distSq);
    lnx = diffX / dist;
    lnz = diffZ / dist;
    depth = radius - dist;
  } else {
    // Obstacle center is inside box — push out shortest face
    const penX = body.halfWidth - Math.abs(localX);
    const penZ = body.halfLength - Math.abs(localZ);
    if (penX < penZ) {
      lnx = localX >= 0 ? 1 : -1;
      lnz = 0;
      depth = penX + radius;
    } else {
      lnx = 0;
      lnz = localZ >= 0 ? 1 : -1;
      depth = penZ + radius;
    }
  }

  // Transform normal back to world XZ (points vehicle -> obstacle)
  const nx = lnx * rx + lnz * fx;
  const nz = lnx * rz + lnz * fz;

  // Push vehicle out of obstacle
  body.x -= nx * depth;
  body.z -= nz * depth;

  const vn = body.vx * nx + body.vz * nz;
  const relSpeed = Math.abs(vn);
  if (vn > 0) {
    body.vx -= (1 + restitution) * vn * nx;
    body.vz -= (1 + restitution) * vn * nz;
    // Apply scraping friction along tangent
    const tvx = body.vx - (body.vx * nx + body.vz * nz) * nx;
    const tvz = body.vz - (body.vx * nx + body.vz * nz) * nz;
    body.vx -= tvx * friction * 0.25;
    body.vz -= tvz * friction * 0.25;
    body.speed = body.vx * fx + body.vz * fz;
  }

  _contact.hit = true;
  _contact.nx = nx;
  _contact.nz = nz;
  _contact.depth = depth;
  _contact.relSpeed = relSpeed;
  _contact.contactX = body.x + nx * Math.min(body.halfWidth, body.halfLength);
  _contact.contactZ = body.z + nz * Math.min(body.halfWidth, body.halfLength);
  return _contact;
}

/**
 * Resolve collision between a vehicle OBB and a continuous road guardrail / barrier.
 * Computes true OBB projected half-extent against barrier normal so the car's bumper/corners
 * stop cleanly right at the barrier wall without clipping through!
 */
export function resolveBarrierCollision(
  body: CollidableBody,
  lateralOffset: number,
  roadRightX: number,
  roadRightZ: number,
  wallHalfDistance: number,
  restitution = 0.22,
  wallFriction = 0.16
): number {
  const sinH = Math.sin(body.heading);
  const cosH = Math.cos(body.heading);
  const rx = cosH;
  const rz = -sinH;
  const fx = -sinH;
  const fz = -cosH;

  // Vehicle half-width projected along track-right axis (accounts for yaw angle!)
  const extentAlongRight =
    body.halfWidth * Math.abs(rx * roadRightX + rz * roadRightZ) +
    body.halfLength * Math.abs(fx * roadRightX + fz * roadRightZ);

  const absLat = Math.abs(lateralOffset);
  const pen = absLat + extentAlongRight - wallHalfDistance;
  if (pen <= 0) return 0;

  // Normal pointing inward toward track center
  const sign = lateralOffset >= 0 ? -1 : 1;
  const inNx = roadRightX * sign;
  const inNz = roadRightZ * sign;

  // Push vehicle cleanly inside the barrier
  body.x += inNx * pen;
  body.z += inNz * pen;

  const vn = body.vx * inNx + body.vz * inNz;
  let impactSpeed = 0;
  if (vn < 0) {
    impactSpeed = -vn;
    // Reflect normal velocity component (guardrail bounce!)
    body.vx -= (1 + restitution) * vn * inNx;
    body.vz -= (1 + restitution) * vn * inNz;

    // Gentle tangential wall scrape friction (proportional to impact severity)
    const scrapeLoss = Math.min(0.28, wallFriction * Math.min(1, impactSpeed / 14));
    body.vx *= 1 - scrapeLoss;
    body.vz *= 1 - scrapeLoss;
    body.speed = body.vx * fx + body.vz * fz;
  }

  return impactSpeed;
}
