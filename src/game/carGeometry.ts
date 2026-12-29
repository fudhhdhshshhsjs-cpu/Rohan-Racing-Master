import * as THREE from 'three';
import { CarArchetype } from './types';
import { CarProfileSpec } from './carProfiles';
import { VehicleLod } from './vehicleModels';

/**
 * Parametric Class-A procedural automotive geometry builder.
 *
 * Coordinate convention (matches VehicleRig):
 *   - Forward (front nose): -Z  (z = -L / 2)
 *   - Backward (rear tail): +Z  (z = +L / 2)
 *   - Up:                   +Y  (ground = 0, wheel centers = wheelRadius)
 *   - Right / Left:         +X / -X
 *
 * All geometries are smoothly lofted with adaptive wheel-arch stations so:
 *   - Every car has rounded plan-view nose/tail contours, tumblehome, and domed hoods/roofs
 *   - Wheel arches are genuinely carved out of the lower fenders (no slab clipping wheels!)
 *   - Mobile triangle budgets stay lean (hero ~2.6k body+cabin tris, ai ~1.4k, traffic ~650)
 */

export interface CarBodyMetrics {
  id: string;
  arch: CarArchetype;
  profile: CarProfileSpec;
  L: number;
  W: number;
  H: number;
  r: number;
  ww: number;
  wb: number;
  gc: number;
  halfL: number;
  fZ: number; // Front axle Z (negative)
  rZ: number; // Rear axle Z (positive)
  archR: number; // Carved arch radius
  archGap: number;
  trackHalf: number; // Flush wheel center X distance
  fenderBulge: number; // Extra half-width over arches
  beltY: number;
  noseY: number;
  cowlZ: number;
  wsTopZ: number;
  roofRearZ: number;
  rearBaseZ: number;
  cabinBaseHalfW: number;
  cabinRoofHalfW: number;
  isExotic: boolean;
  isSuv: boolean;
  isRugged: boolean;
  isSedan: boolean;
  isTallHatch: boolean;
  isPorsche: boolean;
  isLambo: boolean;
  isChiron: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function computeCarBodyMetrics(
  id: string,
  arch: CarArchetype,
  profile: CarProfileSpec,
  dims: {
    length: number;
    width: number;
    height: number;
    wheelRadius: number;
    wheelWidth: number;
    wheelBase: number;
    groundClearance: number;
  }
): CarBodyMetrics {
  const { length: L, width: W, height: H, wheelRadius: r, wheelWidth: ww, wheelBase: wb, groundClearance: gc } = dims;
  const halfL = L * 0.5;
  const fZ = -wb * 0.5;
  const rZ = wb * 0.5;
  const isExotic = arch === 'supercar' || arch === 'hypercar';
  const isSuv = arch === 'compact_suv' || arch === 'full_suv' || arch === 'rugged_suv';
  const isRugged = arch === 'rugged_suv';
  const isSedan = arch === 'sedan' || arch === 'sport_sedan';
  const isTallHatch = arch === 'tall_hatch';
  const isPorsche = id === 'porsche_911_gt3rs';
  const isLambo = id === 'huracan';
  const isChiron = id === 'chiron';

  const archScale = isExotic ? 1.11 : arch === 'sport_sedan' || arch === 'sport_hatch' ? 1.125 : isRugged ? 1.17 : isSuv ? 1.145 : 1.13;
  const archR = r * archScale;
  const archGap = archR - r;

  // Muscular fender flare bulge over wheels (real-world widebody DNA)
  const fenderBulge =
    isChiron || isPorsche
      ? W * 0.048
      : isExotic
        ? W * 0.04
        : arch === 'sport_sedan' || isRugged
          ? W * 0.036
          : isSuv
            ? W * 0.028
            : W * 0.022;

  // Position wheels cleanly INSIDE the carved flared wheel arches (outer face flush, zero poke-out!)
  const maxArchOuter = W * 0.495 + fenderBulge * 0.72;
  const desiredTrack = maxArchOuter - ww * 0.5 - 0.012;
  const trackHalf = clamp(desiredTrack, W * 0.37, W * 0.468);

  const rawBeltY = gc + (H - gc) * profile.beltRatio;
  const minBeltY = Math.min(H - 0.34, r * 2 + archGap + 0.016);
  const beltY = Math.max(rawBeltY, isExotic ? minBeltY : rawBeltY);
  const noseY = gc + (H - gc) * profile.noseRatio;

  const cowlZ = -profile.cowlX * halfL;
  const wsTopZ = -profile.windshieldTopX * halfL;
  const roofRearZ = -profile.roofRearX * halfL;
  const rearBaseZ = -profile.rearBaseX * halfL;

  const cabinBaseHalfW = W * 0.5 * (profile.cabinWidthRatio + 0.035);
  // Real automotive tumblehome: roof is significantly narrower than beltline
  const tumbleFactor = isExotic ? 0.74 : isSedan ? 0.79 : isTallHatch ? 0.88 : isRugged ? 0.89 : isSuv ? 0.84 : 0.81;
  const cabinRoofHalfW = cabinBaseHalfW * tumbleFactor;

  return {
    id,
    arch,
    profile,
    L,
    W,
    H,
    r,
    ww,
    wb,
    gc,
    halfL,
    fZ,
    rZ,
    archR,
    archGap,
    trackHalf,
    fenderBulge,
    beltY,
    noseY,
    cowlZ,
    wsTopZ,
    roofRearZ,
    rearBaseZ,
    cabinBaseHalfW,
    cabinRoofHalfW,
    isExotic,
    isSuv,
    isRugged,
    isSedan,
    isTallHatch,
    isPorsche,
    isLambo,
    isChiron,
  };
}

/** Smooth plan-view width envelope (0..1) giving rounded noses, tails, and flared haunches. */
export function samplePlanWidthFactor(m: CarBodyMetrics, z: number): number {
  const { halfL, fZ, rZ, isExotic, isRugged, isTallHatch, isChiron, isPorsche } = m;
  const t = clamp((z + halfL) / (2 * halfL), 0, 1); // 0 = front tip, 1 = rear tip

  // Front nose plan-view taper (elliptical wraparound)
  const frontZone = isExotic ? 0.23 : isRugged ? 0.09 : isTallHatch ? 0.13 : 0.17;
  const frontTipRatio = isExotic ? 0.68 : isRugged ? 0.88 : isTallHatch ? 0.82 : 0.76;
  let plan = 1.0;
  if (t < frontZone) {
    const u = t / frontZone; // 0 at tip, 1 at shoulder
    plan = lerp(frontTipRatio, 1.0, Math.pow(Math.sin(u * Math.PI * 0.5), 0.72));
  }

  // Rear bumper plan-view taper
  const rearZone = isExotic ? 0.16 : isRugged ? 0.08 : isTallHatch ? 0.1 : 0.14;
  const rearTipRatio = isExotic ? 0.78 : isRugged ? 0.91 : isTallHatch ? 0.87 : 0.82;
  if (t > 1 - rearZone) {
    const u = (1 - t) / rearZone;
    plan = Math.min(plan, lerp(rearTipRatio, 1.0, Math.pow(Math.sin(u * Math.PI * 0.5), 0.76)));
  }

  // Slight sculpted waist pinch between axles (Coke-bottle curve on sports/supercars)
  const midStart = fZ + m.archR * 0.75;
  const midEnd = rZ - m.archR * 0.75;
  if (z > midStart && z < midEnd) {
    const u = (z - midStart) / Math.max(0.1, midEnd - midStart);
    const pinch = isChiron || isPorsche ? 0.042 : isExotic ? 0.032 : m.arch === 'sport_sedan' ? 0.02 : 0.012;
    plan -= Math.sin(u * Math.PI) * pinch;
  }

  return plan;
}

/** Smooth extra half-width flare over front & rear wheel arches. */
export function sampleFenderFlare(m: CarBodyMetrics, z: number): number {
  const { fZ, rZ, archR, fenderBulge, isPorsche, isChiron, isExotic } = m;
  const span = archR * 1.48;
  const df = Math.abs(z - fZ) / span;
  const dr = Math.abs(z - rZ) / span;
  const flareF = df < 1 ? Math.pow(Math.cos(df * Math.PI * 0.5), 1.45) : 0;
  // Sporty wider rear haunches on RWD/mid-engine exotics & sports sedans (keeps rear tire flush!)
  const rearBoost = isPorsche ? 1.16 : isChiron || isExotic ? 1.12 : m.arch === 'sport_sedan' ? 1.08 : 1.02;
  const flareR = dr < 1 ? Math.pow(Math.cos(dr * Math.PI * 0.5), 1.45) * rearBoost : 0;
  return fenderBulge * Math.max(flareF, flareR);
}

/** Half-width of the outer lower body at longitudinal coordinate z (widest cheek point). */
export function sampleBodyHalfWidth(m: CarBodyMetrics, z: number): number {
  return m.W * 0.495 * samplePlanWidthFactor(m, z) + sampleFenderFlare(m, z);
}

/**
 * Side-profile upper deck/belt/hood height along Z (outer edge shoulder line).
 * Smooth continuous C1 curves from front nose -> curved hood -> cowl -> beltline -> trunk/tail.
 */
export function sampleShoulderY(m: CarBodyMetrics, z: number): number {
  const { halfL, gc, beltY, noseY, cowlZ, rearBaseZ, isExotic, isRugged, isSedan, isTallHatch, isLambo, isPorsche } = m;
  const frontZ = -halfL;
  const rearZ = halfL;

  if (z <= cowlZ) {
    // Hood / bonnet sloping smoothly from cowl down to rounded nose tip
    const u = clamp((z - frontZ) / Math.max(0.05, cowlZ - frontZ), 0, 1); // 0 = nose tip, 1 = cowl
    let y: number;
    if (isRugged) {
      // Classic flat rugged 4x4 bonnet with crisp front drop
      const k = smoothstep(0.0, 0.22, u);
      y = lerp(noseY * 0.9, beltY * 0.99, k);
    } else if (isLambo) {
      // Sharp low Italian wedge nose rising smoothly to cowl
      const curve = Math.pow(u, 0.78);
      y = lerp(noseY * 0.88, beltY, curve);
    } else if (isPorsche) {
      // Steep sloping nose flattening toward cowl
      const curve = Math.pow(u, 0.58);
      y = lerp(noseY * 0.86, beltY * 0.99, curve);
    } else if (isExotic) {
      const curve = Math.pow(u, 0.62);
      y = lerp(noseY * 0.86, beltY, curve);
    } else {
      // Natural curved hood crown curve (steep at bumper lip, gently rising over bonnet)
      const bumperCurve = smoothstep(0.0, 0.24, u);
      const hoodRise = Math.pow(u, 0.68);
      y = lerp(gc + (noseY - gc) * 0.62, beltY * 0.99, lerp(hoodRise, bumperCurve, 0.25));
    }

    // Authentic sculpted front fender haunch rise flowing seamlessly into cowl/beltline over front tire
    const fDist = (z - m.fZ) / (m.archR * 1.55);
    if (fDist > -1 && z <= cowlZ) {
      const minClearY = m.r * 2 + Math.max(0.034, m.archGap) + 0.028;
      // Full Gaussian-like rise ahead of axle, smoothly holding height into cowl so no camel-hump dip occurs
      const archDome =
        fDist < 0 ? Math.pow(Math.cos(fDist * Math.PI * 0.5), 1.3) : Math.max(0.55, Math.cos(Math.min(1, fDist * 0.8) * Math.PI * 0.5));
      y = Math.max(y, lerp(y, minClearY, archDome));
    }
    return Math.min(m.H - 0.14, y);
  }

  // Slight dynamic rising wedge beltline from cowl toward rear haunches
  const bodyU = clamp((z - cowlZ) / Math.max(0.1, rearBaseZ - cowlZ), 0, 1);
  const wedgeRise = isExotic ? 0.068 : isSedan ? 0.036 : isTallHatch ? 0.014 : isRugged ? 0.01 : 0.032;
  let y = beltY + bodyU * wedgeRise * (m.H - gc) * 3.0;
  // Subtle curved haunch swell above the rear axle (also guarantees clean clearance above rear wheel)
  const rearHaunchDist = Math.abs(z - m.rZ) / (m.archR * 1.6);
  if (rearHaunchDist < 1) {
    const swell = isPorsche ? 0.06 : isExotic ? 0.048 : isSedan ? 0.022 : 0.018;
    const hCurve = Math.pow(Math.cos(rearHaunchDist * Math.PI * 0.5), 1.6);
    y += hCurve * swell;
    const minRearY = m.r * 2 + Math.max(0.04, m.archGap) + 0.042;
    y = Math.max(y, lerp(y, minRearY, hCurve));
  }

  if (z >= rearBaseZ) {
    const u = clamp((z - rearBaseZ) / Math.max(0.04, rearZ - rearBaseZ), 0, 1); // 0 = rear base, 1 = tail tip
    const drop = isExotic ? 0.08 : isSedan ? 0.065 : isRugged ? 0.02 : 0.045;
    y -= Math.pow(u, 1.55) * drop;
  }
  return Math.min(m.H - 0.14, y);
}

/**
 * Longitudinal center-hood crown / power-dome / recessed track-coupe hood contour added on top of shoulderY.
 * `xNorm` is 0 at centerline, 1 at outer shoulder edge.
 */
export function sampleDeckSurfaceY(m: CarBodyMetrics, z: number, xNorm: number): number {
  const base = sampleShoulderY(m, z);
  const ax = clamp(Math.abs(xNorm), 0, 1);
  const centerDome = 1 - ax * ax;

  // Front zone: hood crown & fender haunch sculpting
  if (z < m.cowlZ) {
    const u = clamp((z + m.halfL) / Math.max(0.08, m.cowlZ + m.halfL), 0, 1);
    const fade = Math.sin(clamp(u, 0, 1) * Math.PI * 0.92);

    if (m.isPorsche) {
      // Iconic sunken center luggage hood flanked by curved raised round-headlamp fender pods!
      const fenderPod = Math.exp(-Math.pow((ax - 0.72) / 0.24, 2));
      return base - centerDome * 0.088 * fade + fenderPod * 0.055 * fade;
    }
    if (m.isChiron || m.isExotic) {
      // Sleek lowered aero nose valley between sculpted raised front fender arches!
      const fenderPeak = Math.exp(-Math.pow((ax - 0.78) / 0.22, 2));
      return base - centerDome * 0.072 * fade + fenderPeak * 0.032 * fade;
    }
    if (m.profile.hoodBulge === 'aggressive') {
      // Muscular central power dome (sport sedans, full-size SUVs, rugged 4x4)
      const dome = Math.exp(-Math.pow(ax / 0.44, 2));
      return base + centerDome * 0.032 * fade + dome * 0.036 * fade;
    }
    if (m.profile.hoodBulge === 'subtle') {
      return base + centerDome * 0.034 * fade;
    }
    return base + centerDome * 0.028 * fade;
  }

  // Rear deck / trunk crown
  if (z > m.rearBaseZ) {
    const u = clamp((z - m.rearBaseZ) / Math.max(0.05, m.halfL - m.rearBaseZ), 0, 1);
    const crown = centerDome * (m.isExotic ? 0.028 : 0.032) * (1 - u * 0.4);
    // Subtle integrated ducktail kick right at the rear lip edge on sport sedans & supercars
    const ducktail =
      (m.arch === 'sport_sedan' || m.isExotic) && u > 0.55
        ? Math.pow((u - 0.55) / 0.45, 1.5) * 0.026 * (1 - ax * 0.5)
        : 0;
    return base + crown + ducktail;
  }

  return base + centerDome * 0.018;
}

/** Sill/rocker height along Z, with gentle approach/departure angle upward kick at nose and tail. */
export function sampleBaseFloorY(m: CarBodyMetrics, z: number): number {
  const { halfL, gc, isExotic, isRugged } = m;
  const sill = gc + (isExotic ? 0.008 : 0.022);
  const frontLipZ = -halfL + (isExotic ? 0.24 : 0.28);
  const rearLipZ = halfL - (isExotic ? 0.28 : 0.34);

  if (z < frontLipZ) {
    const u = clamp((frontLipZ - z) / Math.max(0.05, frontLipZ + halfL), 0, 1);
    return sill + Math.pow(u, 1.7) * (isRugged ? 0.14 : isExotic ? 0.045 : 0.075);
  }
  if (z > rearLipZ) {
    const u = clamp((z - rearLipZ) / Math.max(0.05, halfL - rearLipZ), 0, 1);
    return sill + Math.pow(u, 1.65) * (isRugged ? 0.16 : isExotic ? 0.07 : 0.095);
  }
  return sill;
}

/** Exact wheel-arch cutout ceiling height for the outer skirt/fender at Z (returns <= floorY if outside arch). */
export function sampleArchCutoutY(m: CarBodyMetrics, z: number): number {
  const { fZ, rZ, r, archR } = m;
  let y = 0;
  const df = Math.abs(z - fZ);
  if (df < archR) {
    y = Math.max(y, r + Math.sqrt(Math.max(0, archR * archR - df * df)));
  }
  const dr = Math.abs(z - rZ);
  if (dr < archR) {
    y = Math.max(y, r + Math.sqrt(Math.max(0, archR * archR - dr * dr)));
  }
  if (y <= 0) return -1;
  // Never cut higher than shoulder minus minimum realistic eyebrow thickness
  const maxCut = sampleShoulderY(m, z) - Math.max(0.042, (m.H - m.gc) * 0.045);
  return Math.min(y, maxCut);
}

/** Builds adaptive sorted longitudinal Z stations concentrated around nose, arches, and tail. */
function buildLongitudinalStations(m: CarBodyMetrics, lod: VehicleLod): number[] {
  const { halfL, fZ, rZ, archR, cowlZ, rearBaseZ } = m;
  const zs: number[] = [];
  const push = (v: number) => {
    zs.push(clamp(v, -halfL, halfL));
  };

  // Nose rounded contour stations
  const noseSteps = lod === 'hero' ? 6 : lod === 'ai' ? 4 : 3;
  for (let i = 0; i <= noseSteps; i++) {
    const t = i / noseSteps;
    // Denser right at the curved tip
    const u = Math.pow(t, 1.45);
    push(lerp(-halfL, fZ - archR, u));
  }

  // Exact wheel arch cutout stations for crisp semicircular arches even on AI/traffic!
  const archHalfSteps = lod === 'hero' ? 6 : lod === 'ai' ? 5 : 4;
  for (const center of [fZ, rZ]) {
    for (let i = -archHalfSteps; i <= archHalfSteps; i++) {
      const ang = (i / archHalfSteps) * (Math.PI * 0.49);
      push(center + Math.sin(ang) * archR);
    }
    push(center - archR);
    push(center + archR);
  }

  // Mid door stations
  const midSteps = lod === 'hero' ? 4 : 2;
  for (let i = 1; i < midSteps; i++) {
    push(lerp(fZ + archR, rZ - archR, i / midSteps));
  }

  // Key transition anchors
  push(cowlZ);
  push(rearBaseZ);

  // Tail rounded contour stations
  const tailSteps = lod === 'hero' ? 5 : lod === 'ai' ? 4 : 3;
  for (let i = 0; i <= tailSteps; i++) {
    const t = i / tailSteps;
    const u = 1 - Math.pow(1 - t, 1.45);
    push(lerp(rZ + archR, halfL, u));
  }

  // Sort and deduplicate stations closer than 1.2cm
  zs.sort((a, b) => a - b);
  const out: number[] = [];
  for (const z of zs) {
    if (out.length === 0 || z - out[out.length - 1] > 0.012) {
      out.push(z);
    }
  }
  return out;
}

/**
 * Helper to loft closed cross-section rings into a properly wound outward-facing BufferGeometry.
 * Each ring MUST have identical vertex count and be ordered CCW when looking toward -Z (from rear).
 */
function buildLoftGeometry(
  rings: Array<Array<[number, number, number]>>,
  capFront: boolean,
  capRear: boolean,
  uvScale = 0.5
): THREE.BufferGeometry {
  const numRings = rings.length;
  const ringLen = rings[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < numRings; i++) {
    const ring = rings[i];
    const zCoord = ring[0][2];
    for (let j = 0; j < ringLen; j++) {
      const [x, y, z] = ring[j];
      positions.push(x, y, z);
      uvs.push((j / ringLen) * 2.0, zCoord * uvScale);
    }
  }

  for (let i = 0; i < numRings - 1; i++) {
    const rowA = i * ringLen;
    const rowB = (i + 1) * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      const a = rowA + j;
      const b = rowB + j;
      const c = rowB + jNext;
      const d = rowA + jNext;
      // Verified outward CCW winding when ring runs CCW looking toward -Z
      indices.push(a, d, c, a, c, b);
    }
  }

  if (capFront) {
    const frontRing = rings[0];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of frontRing) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    cx /= ringLen;
    cy /= ringLen;
    cz /= ringLen;
    // Slight convex rounded bulge forward at nose fascia center!
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz - 0.045);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(centerIdx, jNext, j);
    }
  }

  if (capRear) {
    const rearRing = rings[numRings - 1];
    const baseIdx = (numRings - 1) * ringLen;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of rearRing) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    cx /= ringLen;
    cy /= ringLen;
    cz /= ringLen;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz + 0.032);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(centerIdx, baseIdx + j, baseIdx + jNext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates the sculpted lower car body shell with:
 *   - Rounded plan-view front nose & rear bumper wrap
 *   - True carved circular wheel arch cutouts (zero slab piercing tires!)
 *   - Graceful rocker undercut, curved bulging door cheek, crisp shoulder line, tumblehome beltline
 *   - Archetype-specific hood crown, fender peaks, and ducktail kick
 */
export function buildSculptedBodyShell(m: CarBodyMetrics, lod: VehicleLod): THREE.BufferGeometry {
  const zs = buildLongitudinalStations(m, lod);
  const rings: Array<Array<[number, number, number]>> = [];
  const halfDeckSegs = lod === 'hero' ? 4 : 3;

  for (const z of zs) {
    const outerHalfW = sampleBodyHalfWidth(m, z);
    const floorY = sampleBaseFloorY(m, z);
    const archY = sampleArchCutoutY(m, z);
    const inArch = archY > floorY;
    const skirtBottomY = inArch ? archY : floorY;
    const shoulderY = sampleShoulderY(m, z);
    const bodySpanY = Math.max(0.11, shoulderY - floorY);

    // Subtle plan-view curvature pulling outer corners back gracefully at tip & tail
    const zCurvePush = (xNorm: number): number => {
      const t = (z + m.halfL) / m.L; // 0 = nose, 1 = tail
      const fWeight = Math.max(0, 1 - t / 0.19);
      const rWeight = Math.max(0, (t - 0.84) / 0.16);
      const sq = xNorm * xNorm;
      const frontPull = fWeight * fWeight * sq * (m.isExotic ? 0.2 : m.isRugged ? 0.05 : 0.12);
      const rearPull = rWeight * rWeight * sq * (m.isExotic ? 0.12 : m.isRugged ? 0.04 : 0.09);
      return z + frontPull - rearPull;
    };

    // Inner floor width narrows slightly near wheels so wheel wells sit cleanly open
    const underX = Math.max(m.W * 0.24, Math.min(outerHalfW * 0.72, m.trackHalf - m.ww * 0.62));
    // Tumblehome at beltline (narrows gracefully toward window base)
    const beltShrink = m.isExotic ? 0.915 : m.isRugged ? 0.96 : 0.93;
    const rockerShrink = m.isRugged ? 0.94 : 0.895;

    // 5 sculpted cross-section heights on each side wall from rocker/arch -> beltline edge
    const cheekY = Math.max(skirtBottomY + 0.02, floorY + bodySpanY * 0.34);
    const creaseY = Math.max(cheekY + 0.015, floorY + bodySpanY * 0.68);
    const bevelY = Math.max(creaseY + 0.01, shoulderY - bodySpanY * 0.09);

    // Tuck-in cleanly at nose/tail tips so caps wrap smoothly like real molded bumpers
    const tipT = Math.min(
      smoothstep(0, 0.09, (z + m.halfL) / m.L),
      smoothstep(0, 0.08, (m.halfL - z) / m.L)
    );
    const wallBulge = lerp(0.84, 1.0, tipT);

    const sideRight: Array<[number, number, number]> = [
      // Bottom underbody edge
      [underX, floorY, zCurvePush(0.55)],
      // Inner lip rising straight up inside arch (creates crisp dark recess!)
      [inArch ? outerHalfW * 0.86 : outerHalfW * rockerShrink, skirtBottomY, zCurvePush(0.9)],
      // Outer arch / rocker lip
      [outerHalfW * (inArch ? 0.985 : rockerShrink), skirtBottomY + (inArch ? 0.008 : 0.02), zCurvePush(0.96)],
      // Lower bulging door/fender cheek
      [outerHalfW * 1.0 * wallBulge, cheekY, zCurvePush(1.0)],
      // Sculpted upper shoulder / character crease
      [outerHalfW * 0.975 * wallBulge, creaseY, zCurvePush(0.97)],
      // Rounded beltline bevel transition
      [outerHalfW * (beltShrink + 0.025) * wallBulge, bevelY, zCurvePush(0.93)],
      // Beltline outer shoulder edge
      [outerHalfW * beltShrink, sampleDeckSurfaceY(m, z, 0.92), zCurvePush(0.9)],
    ];

    // Top deck points running RIGHT -> CENTER -> LEFT
    const topPts: Array<[number, number, number]> = [];
    for (let k = halfDeckSegs - 1; k >= -halfDeckSegs + 1; k--) {
      const xNorm = k / halfDeckSegs;
      const px = outerHalfW * beltShrink * xNorm;
      const py = sampleDeckSurfaceY(m, z, xNorm);
      topPts.push([px, py, zCurvePush(xNorm * 0.9)]);
    }

    // Mirror side points for left side (descending from beltline back down to floorpan)
    const sideLeft: Array<[number, number, number]> = [];
    for (let s = sideRight.length - 1; s >= 0; s--) {
      const [rx, ry, rz] = sideRight[s];
      sideLeft.push([-rx, ry, rz]);
    }

    // Close bottom floorpan cleanly from center-right -> sideRight -> top -> sideLeft -> center-left
    const ring: Array<[number, number, number]> = [
      [0, floorY, z],
      ...sideRight,
      ...topPts,
      ...sideLeft,
    ];
    rings.push(ring);
  }

  return buildLoftGeometry(rings, true, true, 0.45);
}

/**
 * Evaluates cabin glasshouse outline at normalized longitudinal fraction `u` (0 = cowl, 1 = rear base)
 * and vertical height fraction `v` (0 = beltline base, 1 = roof height).
 */
export function sampleCabinStation(
  m: CarBodyMetrics,
  u: number,
  v: number
): { z: number; halfW: number; y: number; windBulge: number } {
  const { cowlZ, wsTopZ, roofRearZ, rearBaseZ, cabinBaseHalfW, cabinRoofHalfW, H, profile } = m;
  const frontZ = lerp(cowlZ, wsTopZ, v);
  const rearZ = lerp(rearBaseZ, roofRearZ, v);

  // Subtle curved roof arch profile at v=1
  const roofArchCurve = Math.sin(u * Math.PI) * profile.roofArch;
  const beltBaseY = sampleShoulderY(m, lerp(cowlZ, rearBaseZ, u)) - 0.04;
  // Rear roof tapers slightly downward on fastbacks (supercars, hypercar, compact SUV)
  const rearDrop = Math.pow(u, 2.2) * profile.rearSlopeDrop * (v > 0.5 ? (v - 0.5) * 2 : 0);
  const frontHeaderDrop = Math.pow(1 - u, 2.8) * 0.025 * v;
  const y = lerp(beltBaseY, H - 0.015 + roofArchCurve - rearDrop - frontHeaderDrop, v);

  // Realistic tumblehome inward curve (bows slightly outward in side glass!)
  const sideBow = Math.sin(v * Math.PI) * 0.035 * m.W * 0.5;
  const widthBase = lerp(cabinBaseHalfW, cabinRoofHalfW, Math.pow(v, 0.92)) + sideBow;
  // Taper slightly in plan-view toward windshield A-pillars and rear C-pillars
  const endPinch = 1 - Math.pow(Math.abs(u - 0.46) / 0.54, 2.4) * (m.isExotic ? 0.14 : 0.07);
  const halfW = widthBase * endPinch;

  // Convex wraparound bulge on windshield (front) and rear backlight
  const windBulge = u < 0.12 ? -0.055 * (1 - u / 0.12) : u > 0.88 ? 0.042 * ((u - 0.88) / 0.12) : 0;
  return { z: lerp(frontZ, rearZ, u), halfW, y, windBulge };
}

/** Smoothly curved wraparound glasshouse loft with realistic tumblehome & convex windshield/backlight. */
export function buildSculptedGlasshouse(m: CarBodyMetrics, lod: VehicleLod): THREE.BufferGeometry {
  const uSteps = lod === 'hero' ? 12 : lod === 'ai' ? 8 : 6;
  const vSteps = lod === 'hero' ? 5 : 3;
  const xHalfSegs = lod === 'hero' ? 4 : 3;
  const rings: Array<Array<[number, number, number]>> = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const base = sampleCabinStation(m, u, 0);
    const roof = sampleCabinStation(m, u, 1);

    const ring: Array<[number, number, number]> = [[0, base.y, base.z + base.windBulge * 0.5]];

    // Right side glass climbing from beltline up to roof cant rail (curved tumblehome!)
    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const st = sampleCabinStation(m, u, v);
      ring.push([st.halfW, st.y, st.z]);
    }

    // Crowned top edge from right -> center -> left
    for (let k = xHalfSegs - 1; k >= -xHalfSegs + 1; k--) {
      const xn = k / xHalfSegs;
      const dome = (1 - xn * xn) * 0.022;
      const zCurve = roof.z + roof.windBulge * (1 - xn * xn) * 1.4;
      ring.push([roof.halfW * xn, roof.y + dome, zCurve]);
    }

    // Left side glass descending back down to beltline
    for (let iv = vSteps; iv >= 0; iv--) {
      const v = iv / vSteps;
      const st = sampleCabinStation(m, u, v);
      ring.push([-st.halfW, st.y, st.z]);
    }

    rings.push(ring);
  }

  // Front windshield cap & rear backlight cap curve outward smoothly
  return buildLoftGeometry(rings, true, true, 0.7);
}

/** Curved crowned painted roof skin hugging the glasshouse top with realistic rain-rail curve. */
export function buildSculptedRoofCap(m: CarBodyMetrics, lod: VehicleLod): THREE.BufferGeometry {
  const uSteps = lod === 'hero' ? 9 : 6;
  const xHalfSegs = lod === 'hero' ? 4 : 3;
  const rings: Array<Array<[number, number, number]>> = [];
  const thick = 0.044;

  for (let iu = 0; iu <= uSteps; iu++) {
    // Runs from windshield header slightly inside to rear roof spoiler edge
    const u = lerp(0.01, 0.99, iu / uSteps);
    const st = sampleCabinStation(m, u, 1);
    const rHW = st.halfW * 1.035;
    const baseY = st.y - thick * 0.42;

    const ring: Array<[number, number, number]> = [[0, baseY, st.z]];
    // Right rain-rail edge
    ring.push([rHW, baseY, st.z]);
    ring.push([rHW * 0.99, st.y + 0.008, st.z]);
    // Domed roof crown right -> center -> left
    for (let k = xHalfSegs - 1; k >= -xHalfSegs + 1; k--) {
      const xn = k / xHalfSegs;
      const dome = (1 - xn * xn) * (m.isTallHatch || m.isRugged ? 0.022 : 0.036);
      const zCurve = st.z + (u < 0.15 ? -0.025 * (1 - xn * xn) : u > 0.85 ? 0.022 * (1 - xn * xn) : 0);
      ring.push([rHW * 0.96 * xn, st.y + 0.016 + dome, zCurve]);
    }
    ring.push([-rHW * 0.99, st.y + 0.008, st.z]);
    ring.push([-rHW, baseY, st.z]);
    rings.push(ring);
  }

  return buildLoftGeometry(rings, true, true, 0.8);
}

/** Swept contoured A-pillar, B-pillar, C-pillar, and roof cant rail tubes matching the exact glasshouse. */
export function buildCabinPillarStrut(
  m: CarBodyMetrics,
  side: -1 | 1,
  kind: 'a' | 'b' | 'c' | 'cant',
  radius: number
): THREE.TubeGeometry {
  let pts: THREE.Vector3[];
  if (kind === 'a') {
    const p0 = sampleCabinStation(m, 0.0, 0.0);
    const p1 = sampleCabinStation(m, 0.01, 0.5);
    const p2 = sampleCabinStation(m, 0.02, 1.0);
    pts = [
      new THREE.Vector3(side * p0.halfW * 1.01, p0.y, p0.z + 0.02),
      new THREE.Vector3(side * p1.halfW * 1.015, p1.y, p1.z + 0.01),
      new THREE.Vector3(side * p2.halfW * 1.02, p2.y, p2.z),
    ];
  } else if (kind === 'b') {
    const bu = m.isExotic ? 0.58 : 0.44;
    const p0 = sampleCabinStation(m, bu, 0.0);
    const p1 = sampleCabinStation(m, bu, 0.5);
    const p2 = sampleCabinStation(m, bu, 1.0);
    pts = [
      new THREE.Vector3(side * p0.halfW * 1.008, p0.y, p0.z),
      new THREE.Vector3(side * p1.halfW * 1.012, p1.y, p1.z),
      new THREE.Vector3(side * p2.halfW * 1.015, p2.y, p2.z),
    ];
  } else if (kind === 'c') {
    const p0 = sampleCabinStation(m, 0.99, 0.0);
    const p1 = sampleCabinStation(m, 0.985, 0.5);
    const p2 = sampleCabinStation(m, 0.98, 1.0);
    pts = [
      new THREE.Vector3(side * p0.halfW * 1.01, p0.y, p0.z - 0.01),
      new THREE.Vector3(side * p1.halfW * 1.015, p1.y, p1.z - 0.01),
      new THREE.Vector3(side * p2.halfW * 1.02, p2.y, p2.z),
    ];
  } else {
    // Roof side cant rail curving continuously from top of A-pillar to top of C-pillar
    pts = [];
    for (let i = 0; i <= 4; i++) {
      const u = lerp(0.02, 0.98, i / 4);
      const st = sampleCabinStation(m, u, 1.0);
      pts.push(new THREE.Vector3(side * st.halfW * 1.02, st.y, st.z));
    }
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, kind === 'cant' ? 8 : 5, radius, 6, false);
}

/**
 * Curved inner wheel-well liner shell (closed semicircle backing facing inside the arch).
 * Eliminates see-through gaps under fenders from low/diagonal camera angles!
 */
export function buildWheelWellLiner(archR: number, depth: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(archR * 0.985, archR * 0.985, depth, 14, 1, false, 0, Math.PI);
  g.rotateZ(Math.PI / 2);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Sculpted curved fender flare lip conforming to the exact carved wheel arch and body width.
 */
export function buildFenderFlareLip(m: CarBodyMetrics, side: -1 | 1, axleZ: number): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 10;
  const lipR = m.archR * 1.008;
  for (let i = 0; i <= segs; i++) {
    const ang = lerp(-Math.PI * 0.48, Math.PI * 0.48, i / segs);
    const z = axleZ + Math.sin(ang) * lipR;
    const y = Math.min(sampleShoulderY(m, z) - 0.025, m.r + Math.cos(ang) * lipR);
    const hw = sampleBodyHalfWidth(m, z) * 0.992;
    pts.push(new THREE.Vector3(side * hw, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tubeR = m.isRugged ? 0.048 : m.isSuv ? 0.036 : m.isExotic ? 0.028 : 0.024;
  return new THREE.TubeGeometry(curve, 12, tubeR, 6, false);
}

/**
 * Sculpted curved articulated hood panel conforming directly to `sampleDeckSurfaceY`.
 * Local origin is centered at the cowl hinge `(0, cowlY, cowlZ)` so front crashes pop it open naturally!
 */
export function buildCurvedHoodPanel(m: CarBodyMetrics, hingeY: number, hingeZ: number): THREE.BufferGeometry {
  const zSteps = 7;
  const xSteps = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const frontZ = -m.halfL + (m.isExotic ? 0.22 : m.isRugged ? 0.14 : 0.18);
  const backZ = m.cowlZ - 0.025;
  const thick = 0.018;

  // Build top surface (0..n-1) and underside thickness skirt at edges
  for (let layer = 0; layer < 2; layer++) {
    const yOff = layer === 0 ? 0.008 : -thick;
    for (let iz = 0; iz <= zSteps; iz++) {
      const uz = iz / zSteps;
      const z = lerp(frontZ, backZ, uz);
      const beltShrink = m.isExotic ? 0.915 : m.isRugged ? 0.96 : 0.93;
      const maxX = sampleBodyHalfWidth(m, z) * beltShrink * 0.72;
      for (let ix = 0; ix <= xSteps; ix++) {
        const xn = lerp(-0.72, 0.72, ix / xSteps);
        const x = (xn / 0.72) * maxX;
        const y = sampleDeckSurfaceY(m, z, xn) + yOff;
        // Slight front lip curve mirroring nose plan-view
        const zPull = (1 - uz) * xn * xn * (m.isExotic ? 0.1 : 0.06);
        positions.push(x, y - hingeY, z + zPull - hingeZ);
        uvs.push(ix / xSteps, uz);
      }
    }
  }

  const stride = xSteps + 1;
  const topCount = (zSteps + 1) * stride;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let ix = 0; ix < xSteps; ix++) {
      const a = iz * stride + ix;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      // Top surface (+Y normal)
      indices.push(a, b, c, a, c, d);
      // Bottom surface (-Y normal)
      const ab = a + topCount;
      const bb = b + topCount;
      const cb = c + topCount;
      const db = d + topCount;
      indices.push(ab, cb, bb, ab, db, cb);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved wraparound front or rear bumper lip/splitter/diffuser bar hugging the car's exact rounded corners.
 * Origin is relative to `(0, originY, originZ)`.
 */
export function buildWraparoundBumperArc(
  m: CarBodyMetrics,
  isFront: boolean,
  originY: number,
  originZ: number,
  height: number,
  depth: number,
  widthScale = 1.0,
  yOffset = 0,
  zNudge = 0
): THREE.BufferGeometry {
  const segs = 12;
  const pts: THREE.Vector3[] = [];
  const baseZ = isFront ? -m.halfL + depth * 0.42 + zNudge : m.halfL - depth * 0.42 - zNudge;
  const wrapDepth = isFront ? (m.isExotic ? 0.34 : 0.22) : (m.isExotic ? 0.26 : 0.18);
  const hwTip = sampleBodyHalfWidth(m, baseZ) * widthScale;

  for (let i = 0; i <= segs; i++) {
    const t = lerp(-1, 1, i / segs);
    const x = t * hwTip;
    const zCurve = isFront ? baseZ + t * t * wrapDepth : baseZ - t * t * wrapDepth;
    pts.push(new THREE.Vector3(x, originY + yOffset - originY, zCurve - originZ));
  }

  // Extrude a rounded rectangular bumper cross-section along the horizontal wraparound curve
  const shape = new THREE.Shape();
  const hh = height * 0.5;
  const hd = depth * 0.5;
  shape.moveTo(-hd, -hh);
  shape.lineTo(hd, -hh);
  shape.lineTo(hd, hh);
  shape.lineTo(-hd, hh);
  shape.closePath();

  const curve = new THREE.CatmullRomCurve3(pts);
  // Build clean vertical ribbon swept along curve so normals never twist!
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const prof: Array<[number, number]> = [
    [-hd, -hh],
    [hd, -hh],
    [hd, hh],
    [-hd, hh],
  ];
  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const outward = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const p = curve.getPoint(u);
    curve.getTangent(u, tangent).normalize();
    outward.crossVectors(tangent, up).normalize();
    // Ensure outward faces forward for front, backward for rear
    if (isFront && outward.z > 0) outward.negate();
    if (!isFront && outward.z < 0) outward.negate();

    for (let j = 0; j < 4; j++) {
      const [pd, py] = prof[j];
      positions.push(p.x + outward.x * pd, p.y + py, p.z + outward.z * pd);
      uvs.push(u, j / 4);
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let j = 0; j < 4; j++) {
      const jn = (j + 1) % 4;
      if (isFront) {
        // Outward points toward -Z when (b-a) is +X and (jn-j) is +Y
        indices.push(a + j, b + jn, b + j, a + j, a + jn, b + jn);
      } else {
        // Outward points toward +Z when (b-a) is +X and (jn-j) is +Y
        indices.push(a + j, b + j, b + jn, a + j, b + jn, a + jn);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Flush contoured curved door panel skin matching the exact body side profile cross-section.
 * Local origin is `(side * doorX, doorY, doorStartZ)` so damage pops the door open naturally!
 */
export function buildCurvedDoorSkin(
  m: CarBodyMetrics,
  side: -1 | 1,
  zStart: number,
  doorLen: number,
  hingeX: number,
  hingeY: number,
  hingeZ: number
): THREE.BufferGeometry {
  const zSteps = 4;
  const vSteps = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const bulgeOffset = 0.009; // sits cleanly flush on outer curved body skin

  for (let iz = 0; iz <= zSteps; iz++) {
    const uz = iz / zSteps;
    const z = zStart + uz * doorLen;
    const floorY = sampleBaseFloorY(m, z);
    const shoulderY = sampleShoulderY(m, z);
    const spanY = Math.max(0.14, shoulderY - floorY);
    const hw = sampleBodyHalfWidth(m, z);
    const beltShrink = m.isExotic ? 0.915 : m.isRugged ? 0.96 : 0.93;

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const y = lerp(floorY + spanY * 0.14, floorY + spanY * 0.91, v);
      // Match the sculpted curve bulge (widest at cheek v=0.35, narrowing cleanly at belt v=1.0)
      const wFactor = lerp(0.955, beltShrink + 0.02, Math.pow(v, 1.3)) + Math.sin(v * Math.PI) * 0.04;
      const x = side * (hw * wFactor + bulgeOffset);
      positions.push(x - hingeX, y - hingeY, z - hingeZ);
      uvs.push(uz, v);
    }
  }

  const stride = vSteps + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let iv = 0; iv < vSteps; iv++) {
      const a = iz * stride + iv;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      if (side > 0) {
        indices.push(a, d, c, a, c, b);
      } else {
        indices.push(a, c, d, a, b, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth aerodynamic teardrop side mirror housing (replaces boxy mirror cube!). */
export function buildAeroMirrorShell(isExotic: boolean): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.068, 12, 8);
  g.scale(isExotic ? 1.8 : 1.65, isExotic ? 0.68 : 0.78, isExotic ? 1.15 : 0.96);
  // Slight tapered rear crease for swept aerodynamic silhouette
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (z < 0) {
      // Swept-back leading nose of mirror cap
      pos.setZ(i, z * 1.12);
      pos.setX(i, x * (1 + Math.abs(z) * 0.9));
    }
    if (y < 0) pos.setY(i, y * 0.85);
  }
  g.computeVertexNormals();
  return g;
}

/** Cambered airfoil rear wing cross-section extruded smoothly for GT wings & swan-neck spoilers. */
export function buildAirfoilWingBlade(width: number, chord: number, thickness: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const hc = chord * 0.5;
  s.moveTo(-hc, 0);
  s.quadraticCurveTo(-hc * 0.35, -thickness * 0.7, hc * 0.4, -thickness * 0.15);
  s.lineTo(hc, thickness * 0.25);
  s.quadraticCurveTo(hc * 0.2, thickness * 0.62, -hc, thickness * 0.2);
  s.closePath();

  const g = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 8,
  });
  g.translate(0, 0, -width * 0.5);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Curved wraparound decal strip resting cleanly along the curved hood or roof centerline. */
export function buildCurvedHoodStripe(m: CarBodyMetrics, width: number, offsetX = 0): THREE.BufferGeometry {
  const zSteps = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const frontZ = -m.halfL + 0.16;
  const backZ = m.cowlZ - 0.02;

  for (let i = 0; i <= zSteps; i++) {
    const u = i / zSteps;
    const z = lerp(frontZ, backZ, u);
    const hw = sampleBodyHalfWidth(m, z) * 0.9;
    const xL = offsetX - width * 0.5;
    const xR = offsetX + width * 0.5;
    const yL = sampleDeckSurfaceY(m, z, xL / hw) + 0.014;
    const yR = sampleDeckSurfaceY(m, z, xR / hw) + 0.014;
    positions.push(xL, yL, z, xR, yR, z);
    uvs.push(0, u, 1, u);
  }
  for (let i = 0; i < zSteps; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Curved roof decal stripe hugging the arched roofline cleanly. */
export function buildCurvedRoofStripe(m: CarBodyMetrics, width: number, offsetX = 0): THREE.BufferGeometry {
  const uSteps = 7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= uSteps; i++) {
    const u = lerp(0.03, 0.97, i / uSteps);
    const st = sampleCabinStation(m, u, 1);
    const domeCenter = 0.056;
    const xL = offsetX - width * 0.5;
    const xR = offsetX + width * 0.5;
    const normL = xL / Math.max(0.2, st.halfW);
    const normR = xR / Math.max(0.2, st.halfW);
    const yL = st.y + domeCenter - normL * normL * 0.032;
    const yR = st.y + domeCenter - normR * normR * 0.032;
    positions.push(xL, yL, st.z, xR, yR, st.z);
    uvs.push(0, u, 1, u);
  }
  for (let i = 0; i < uSteps; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Exact surface position & outward yaw on the curved front or rear fascia so headlights,
 * taillights, grilles, and badges sit flush with zero gaps or floating corners!
 */
export function sampleFasciaMount(
  m: CarBodyMetrics,
  isFront: boolean,
  xFrac: number, // -1..1 across local bumper half-width
  y: number
): { x: number; y: number; z: number; yaw: number } {
  const zRef = isFront ? -m.halfL - 0.008 : m.halfL + 0.006;
  const hw = sampleBodyHalfWidth(m, isFront ? -m.halfL + 0.04 : m.halfL - 0.04) * (isFront ? 0.91 : 0.93);
  const x = xFrac * hw;
  const ax = Math.abs(xFrac);
  const curveDepth = isFront
    ? m.isExotic ? 0.19 : m.isRugged ? 0.04 : 0.12
    : m.isExotic ? 0.115 : m.isRugged ? 0.032 : 0.085;
  const pull = isFront ? ax * ax * curveDepth : -ax * ax * curveDepth;
  const z = zRef + pull;
  // Analytical tangent angle dz/dx so lamp housings wrap naturally around the fender curve
  const dzdx = (2 * xFrac * curveDepth) / Math.max(0.2, hw);
  const yaw = Math.atan(dzdx) * (isFront ? -1 : 1);
  return { x, y, z, yaw };
}

/** Swept contoured headlight/taillight lens housing conforming to the rounded nose/tail curve. */
export function buildCurvedLightLens(width: number, height: number, depth: number, wrapCurve: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(width, height, depth, 4, 2, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const hw = width * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const xn = x / Math.max(0.01, hw);
    // Subtle outer taper & rounded lens convexity
    const taper = 1 - Math.abs(xn) * 0.18;
    const roundFace = (1 - (y / Math.max(0.01, height * 0.5)) ** 2) * 0.012;
    pos.setY(i, y * taper);
    pos.setZ(i, z + xn * xn * wrapCurve - roundFace * Math.sign(wrapCurve || 1));
  }
  g.computeVertexNormals();
  return g;
}
