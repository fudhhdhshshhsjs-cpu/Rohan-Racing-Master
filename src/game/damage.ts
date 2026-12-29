import { VehicleDamageSummary } from './types';

export type DetachedPartId =
  | 'front_bumper'
  | 'rear_bumper'
  | 'hood'
  | 'door_fl'
  | 'door_fr'
  | 'door_rl'
  | 'door_rr'
  | 'mirror_l'
  | 'mirror_r'
  | 'headlight_l'
  | 'headlight_r'
  | 'taillight_l'
  | 'taillight_r';

/**
 * Component-based progressive vehicle damage state.
 * Each value is normalized: 0.0 = pristine, 1.0 = severely damaged / detached / non-functional.
 */
export interface VehicleDamageState {
  frontBumper: number;
  rearBumper: number;
  hood: number;
  leftDoor: number;
  rightDoor: number;
  frontLeftDoor: number;
  frontRightDoor: number;
  rearLeftDoor: number;
  rearRightDoor: number;
  leftMirror: number;
  rightMirror: number;
  leftHeadlight: number;
  rightHeadlight: number;
  leftTaillight: number;
  rightTaillight: number;
  windshield: number;
  rearPanels: number;
  frontLeftWheel: number;
  frontRightWheel: number;
  rearLeftWheel: number;
  rearRightWheel: number;
  /** Overall chassis health normalized 0 (pristine) -> 1 (wrecked). */
  total: number;
  /** Engine durability 100 (healthy) -> 0 (disabled, triggers 5s respawn on player). */
  engineHealth: number;
  /** True once engineHealth reaches 0 from repeated serious impacts. */
  engineDisabled: boolean;
  /** Seconds of immunity after an engine-damage respawn to prevent respawn loops. */
  respawnCooldown: number;
  /** Monotonically incremented whenever a component changes so visuals only sync when dirty. */
  version: number;
  /** Recently broken component hint for spawning matching debris burst without allocating. */
  lastBrokenKind: 'none' | 'bumper' | 'mirror' | 'glass' | 'metal' | 'wheel';
  /** Parts that have permanently detached during this race (until reset/repair). */
  detachedParts: Partial<Record<DetachedPartId, boolean>>;
  /** Newly detached part IDs emitted by applyCollisionDamage, consumed by engine to spawn tumbling physics meshes. */
  detachedEvents: DetachedPartId[];
}

export interface DamagePenalties {
  engineMult: number; // 0.72..1.0
  topSpeedMult: number; // 0.78..1.0
  steerLagMult: number; // 1.0..1.45 (higher = sluggish steering)
  steerPull: number; // -0.14..+0.14 (pull toward damaged front wheel)
  gripMult: number; // 0.80..1.0
  leftHeadlightMult: number; // 0..1
  rightHeadlightMult: number; // 0..1
  leftTaillightMult: number; // 0..1
  rightTaillightMult: number; // 0..1
}

export function createVehicleDamageState(): VehicleDamageState {
  return {
    frontBumper: 0,
    rearBumper: 0,
    hood: 0,
    leftDoor: 0,
    rightDoor: 0,
    frontLeftDoor: 0,
    frontRightDoor: 0,
    rearLeftDoor: 0,
    rearRightDoor: 0,
    leftMirror: 0,
    rightMirror: 0,
    leftHeadlight: 0,
    rightHeadlight: 0,
    leftTaillight: 0,
    rightTaillight: 0,
    windshield: 0,
    rearPanels: 0,
    frontLeftWheel: 0,
    frontRightWheel: 0,
    rearLeftWheel: 0,
    rearRightWheel: 0,
    total: 0,
    engineHealth: 100,
    engineDisabled: false,
    respawnCooldown: 0,
    version: 0,
    lastBrokenKind: 'none',
    detachedParts: {},
    detachedEvents: [],
  };
}

export function resetVehicleDamageState(d: VehicleDamageState): void {
  d.frontBumper = 0;
  d.rearBumper = 0;
  d.hood = 0;
  d.leftDoor = 0;
  d.rightDoor = 0;
  d.frontLeftDoor = 0;
  d.frontRightDoor = 0;
  d.rearLeftDoor = 0;
  d.rearRightDoor = 0;
  d.leftMirror = 0;
  d.rightMirror = 0;
  d.leftHeadlight = 0;
  d.rightHeadlight = 0;
  d.leftTaillight = 0;
  d.rightTaillight = 0;
  d.windshield = 0;
  d.rearPanels = 0;
  d.frontLeftWheel = 0;
  d.frontRightWheel = 0;
  d.rearLeftWheel = 0;
  d.rearRightWheel = 0;
  d.total = 0;
  d.engineHealth = 100;
  d.engineDisabled = false;
  d.respawnCooldown = 0;
  d.lastBrokenKind = 'none';
  d.detachedParts = {};
  d.detachedEvents.length = 0;
  d.version++;
}

/**
 * Restores engine after a 5-second ENGINE DAMAGE respawn while leaving minor battle scars.
 */
export function repairEngineForRespawn(d: VehicleDamageState): void {
  d.engineHealth = 70;
  d.engineDisabled = false;
  d.respawnCooldown = 8.0; // prevents repeated respawn loops
  d.hood = Math.min(d.hood, 0.52);
  d.frontBumper = Math.min(d.frontBumper, 0.65);
  d.frontLeftWheel = Math.min(d.frontLeftWheel, 0.45);
  d.frontRightWheel = Math.min(d.frontRightWheel, 0.45);
  delete d.detachedParts.hood;
  delete d.detachedParts.front_bumper;
  d.detachedEvents.length = 0;
  recomputeTotal(d);
  d.version++;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function recomputeTotal(d: VehicleDamageState): void {
  const weighted =
    d.frontBumper * 0.1 +
    d.rearBumper * 0.08 +
    d.hood * 0.11 +
    d.leftDoor * 0.08 +
    d.rightDoor * 0.08 +
    d.leftMirror * 0.03 +
    d.rightMirror * 0.03 +
    d.leftHeadlight * 0.04 +
    d.rightHeadlight * 0.04 +
    d.leftTaillight * 0.04 +
    d.rightTaillight * 0.04 +
    d.windshield * 0.08 +
    d.rearPanels * 0.07 +
    d.frontLeftWheel * 0.06 +
    d.frontRightWheel * 0.06 +
    d.rearLeftWheel * 0.03 +
    d.rearRightWheel * 0.03;
  d.total = clamp01(weighted * 1.15);
}

/**
 * Applies localized component damage strictly based on world impact point & normal relative to vehicle pose.
 * Heading convention: forward = (-sin(h), -cos(h)), right = (cos(h), -sin(h)).
 * Returns delta damage applied (0 if below threshold) for triggering sparks/debris/audio.
 */
export function applyCollisionDamage(
  d: VehicleDamageState,
  vehX: number,
  vehZ: number,
  heading: number,
  halfWidth: number,
  halfLength: number,
  contactX: number,
  contactZ: number,
  impactNormalX: number,
  impactNormalZ: number,
  relSpeed: number,
  massRatio: number,
  isBike: boolean
): number {
  d.lastBrokenKind = 'none';
  // Ignore light taps & parking rubs so normal door-to-door racing stays fun
  if (relSpeed < 3.6) return 0;

  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const rx = cosH;
  const rz = -sinH;
  const fx = -sinH;
  const fz = -cosH;

  // Compute local impact coordinates normalized to [-1..+1] (localF > 0 = front, localR > 0 = right)
  const dx = contactX - vehX;
  const dz = contactZ - vehZ;
  const localR = (dx * rx + dz * rz) / Math.max(0.35, halfWidth);
  const localF = (dx * fx + dz * fz) / Math.max(0.7, halfLength);

  // Also project impact normal into local axes so barrier hits (where contact point is center) localize accurately
  const nR = impactNormalX * rx + impactNormalZ * rz;
  const nF = impactNormalX * fx + impactNormalZ * fz;

  // Blend contact position and impact direction for rock-solid localization
  const hitF = Math.max(-1.2, Math.min(1.2, localF * 0.6 + nF * 0.65));
  const hitR = Math.max(-1.2, Math.min(1.2, localR * 0.6 + nR * 0.65));

  // Scale severity nonlinearly with impact speed and mass disadvantage
  const speedNorm = clamp01((relSpeed - 3.6) / 24);
  const massMult = Math.max(0.55, Math.min(1.65, massRatio));
  const raw = (0.09 + speedNorm * 0.56) * massMult * (isBike ? 1.15 : 1.0);

  const prevTotal = d.total;
  const prevLB = d.frontBumper;
  const prevRB = d.rearBumper;
  const prevLM = d.leftMirror;
  const prevRM = d.rightMirror;
  const prevWS = d.windshield;

  if (hitF > 0.35) {
    // FRONT IMPACT
    d.frontBumper = clamp01(d.frontBumper + raw * 1.15);
    if (d.frontBumper > 0.32) {
      d.hood = clamp01(d.hood + raw * 0.72);
    }
    if (relSpeed > 11 && d.hood > 0.25) {
      d.windshield = clamp01(d.windshield + raw * 0.42);
    }

    if (hitR < -0.18) {
      d.leftHeadlight = clamp01(d.leftHeadlight + raw * 1.05);
      d.frontLeftWheel = clamp01(d.frontLeftWheel + raw * 0.52);
      if (hitR < -0.55) d.leftMirror = clamp01(d.leftMirror + raw * 0.45);
    } else if (hitR > 0.18) {
      d.rightHeadlight = clamp01(d.rightHeadlight + raw * 1.05);
      d.frontRightWheel = clamp01(d.frontRightWheel + raw * 0.52);
      if (hitR > 0.55) d.rightMirror = clamp01(d.rightMirror + raw * 0.45);
    } else {
      // Center head-on hit distributes to both headlights evenly
      d.leftHeadlight = clamp01(d.leftHeadlight + raw * 0.72);
      d.rightHeadlight = clamp01(d.rightHeadlight + raw * 0.72);
      d.frontLeftWheel = clamp01(d.frontLeftWheel + raw * 0.22);
      d.frontRightWheel = clamp01(d.frontRightWheel + raw * 0.22);
    }
  } else if (hitF < -0.35) {
    // REAR IMPACT
    d.rearBumper = clamp01(d.rearBumper + raw * 1.12);
    d.rearPanels = clamp01(d.rearPanels + raw * 0.72);
    if (hitR < -0.18) {
      d.leftTaillight = clamp01(d.leftTaillight + raw * 1.02);
      d.rearLeftWheel = clamp01(d.rearLeftWheel + raw * 0.42);
    } else if (hitR > 0.18) {
      d.rightTaillight = clamp01(d.rightTaillight + raw * 1.02);
      d.rearRightWheel = clamp01(d.rearRightWheel + raw * 0.42);
    } else {
      d.leftTaillight = clamp01(d.leftTaillight + raw * 0.68);
      d.rightTaillight = clamp01(d.rightTaillight + raw * 0.68);
    }
  } else {
    // SIDE IMPACT (left vs right, localized to front vs rear door)
    if (hitR <= 0) {
      d.leftMirror = clamp01(d.leftMirror + raw * 1.25);
      if (hitF >= -0.05) {
        d.frontLeftDoor = clamp01(d.frontLeftDoor + raw * 1.04);
        d.frontLeftWheel = clamp01(d.frontLeftWheel + raw * 0.64);
        d.leftHeadlight = clamp01(d.leftHeadlight + raw * 0.34);
        if (hitF < 0.22) d.rearLeftDoor = clamp01(d.rearLeftDoor + raw * 0.48);
      } else {
        d.rearLeftDoor = clamp01(d.rearLeftDoor + raw * 1.04);
        d.rearLeftWheel = clamp01(d.rearLeftWheel + raw * 0.56);
        d.rearPanels = clamp01(d.rearPanels + raw * 0.38);
        d.leftTaillight = clamp01(d.leftTaillight + raw * 0.34);
        if (hitF > -0.35) d.frontLeftDoor = clamp01(d.frontLeftDoor + raw * 0.45);
      }
      d.leftDoor = Math.max(d.frontLeftDoor, d.rearLeftDoor);
      if (relSpeed > 13) d.windshield = clamp01(d.windshield + raw * 0.28);
    } else {
      d.rightMirror = clamp01(d.rightMirror + raw * 1.25);
      if (hitF >= -0.05) {
        d.frontRightDoor = clamp01(d.frontRightDoor + raw * 1.04);
        d.frontRightWheel = clamp01(d.frontRightWheel + raw * 0.64);
        d.rightHeadlight = clamp01(d.rightHeadlight + raw * 0.34);
        if (hitF < 0.22) d.rearRightDoor = clamp01(d.rearRightDoor + raw * 0.48);
      } else {
        d.rearRightDoor = clamp01(d.rearRightDoor + raw * 1.04);
        d.rearRightWheel = clamp01(d.rearRightWheel + raw * 0.56);
        d.rearPanels = clamp01(d.rearPanels + raw * 0.38);
        d.rightTaillight = clamp01(d.rightTaillight + raw * 0.34);
        if (hitF > -0.35) d.frontRightDoor = clamp01(d.frontRightDoor + raw * 0.45);
      }
      d.rightDoor = Math.max(d.frontRightDoor, d.rearRightDoor);
      if (relSpeed > 13) d.windshield = clamp01(d.windshield + raw * 0.28);
    }
  }

  // Emit detached component events strictly on serious collisions (minor rubs never detach parts!)
  const tryDetach = (id: DetachedPartId, dmgVal: number, threshold: number, minSpeed: number) => {
    if (!d.detachedParts[id] && dmgVal >= threshold && relSpeed >= minSpeed) {
      d.detachedParts[id] = true;
      d.detachedEvents.push(id);
    }
  };

  tryDetach('mirror_l', d.leftMirror, 0.65, 7.5);
  tryDetach('mirror_r', d.rightMirror, 0.65, 7.5);
  tryDetach('front_bumper', d.frontBumper, 0.82, 9.5);
  tryDetach('rear_bumper', d.rearBumper, 0.82, 9.5);
  tryDetach('headlight_l', d.leftHeadlight, 0.85, 9.0);
  tryDetach('headlight_r', d.rightHeadlight, 0.85, 9.0);
  tryDetach('taillight_l', d.leftTaillight, 0.85, 9.0);
  tryDetach('taillight_r', d.rightTaillight, 0.85, 9.0);
  if (!isBike) {
    tryDetach('hood', d.hood, 0.82, 10.5);
    tryDetach('door_fl', d.frontLeftDoor, 0.78, 9.5);
    tryDetach('door_fr', d.frontRightDoor, 0.78, 9.5);
    tryDetach('door_rl', d.rearLeftDoor, 0.78, 9.5);
    tryDetach('door_rr', d.rearRightDoor, 0.78, 9.5);
  }

  // Classify detached/cracked piece for targeted debris burst
  if ((prevLM < 0.65 && d.leftMirror >= 0.65) || (prevRM < 0.65 && d.rightMirror >= 0.65)) {
    d.lastBrokenKind = 'mirror';
  } else if ((prevLB < 0.82 && d.frontBumper >= 0.82) || (prevRB < 0.82 && d.rearBumper >= 0.82)) {
    d.lastBrokenKind = 'bumper';
  } else if (prevWS < 0.45 && d.windshield >= 0.45) {
    d.lastBrokenKind = 'glass';
  } else if (raw > 0.24) {
    d.lastBrokenKind = 'metal';
  }

  recomputeTotal(d);

  // Only serious repeated impacts drain engine durability (minor rubs never trigger respawn!)
  if (d.respawnCooldown <= 0 && relSpeed >= 7.5) {
    const frontBias = hitF > 0.35 ? 1.45 : hitF < -0.35 ? 0.55 : 0.72;
    const severity = ((relSpeed - 7.0) / 14) * massMult * frontBias;
    const drain = Math.min(28, severity * 14.5 * (isBike ? 1.25 : 1.0));
    d.engineHealth = Math.max(0, d.engineHealth - drain);
    if (d.engineHealth <= 0 || (d.total >= 0.9 && d.hood >= 0.85)) {
      d.engineHealth = 0;
      d.engineDisabled = true;
    }
  }

  d.version++;
  return Math.max(0.01, d.total - prevTotal + raw * 0.15);
}

/**
 * Computes progressive, controllable gameplay penalties from current component damage.
 * Writes into `out` when provided for zero-allocation hot-loop usage.
 */
export function computeDamagePenalties(d: VehicleDamageState, out?: DamagePenalties): DamagePenalties {
  const frontDamage = d.frontBumper * 0.4 + d.hood * 0.6;
  const wheelDamageAvg =
    (d.frontLeftWheel + d.frontRightWheel + d.rearLeftWheel * 0.6 + d.rearRightWheel * 0.6) / 3.2;
  const steerDiff = d.frontRightWheel - d.frontLeftWheel; // positive = damaged right pulls right (negative steer)

  const engineMult = Math.max(0.72, 1.0 - Math.max(0, frontDamage - 0.18) * 0.34);
  const topSpeedMult = Math.max(0.78, 1.0 - Math.max(0, d.total - 0.15) * 0.26);
  const steerLagMult = 1.0 + Math.max(0, (d.frontLeftWheel + d.frontRightWheel) * 0.5 - 0.15) * 0.5;
  const steerPull = Math.max(-0.14, Math.min(0.14, -steerDiff * 0.13));
  const gripMult = Math.max(0.82, 1.0 - wheelDamageAvg * 0.18);

  const lHl = d.leftHeadlight >= 0.85 ? 0 : d.leftHeadlight >= 0.4 ? 0.45 : 1.0;
  const rHl = d.rightHeadlight >= 0.85 ? 0 : d.rightHeadlight >= 0.4 ? 0.45 : 1.0;
  const lTl = d.leftTaillight >= 0.85 ? 0 : d.leftTaillight >= 0.4 ? 0.5 : 1.0;
  const rTl = d.rightTaillight >= 0.85 ? 0 : d.rightTaillight >= 0.4 ? 0.5 : 1.0;

  if (out) {
    out.engineMult = engineMult;
    out.topSpeedMult = topSpeedMult;
    out.steerLagMult = steerLagMult;
    out.steerPull = steerPull;
    out.gripMult = gripMult;
    out.leftHeadlightMult = lHl;
    out.rightHeadlightMult = rHl;
    out.leftTaillightMult = lTl;
    out.rightTaillightMult = rTl;
    return out;
  }
  return {
    engineMult,
    topSpeedMult,
    steerLagMult,
    steerPull,
    gripMult,
    leftHeadlightMult: lHl,
    rightHeadlightMult: rHl,
    leftTaillightMult: lTl,
    rightTaillightMult: rTl,
  };
}

export function buildDamageSummary(d: VehicleDamageState): VehicleDamageSummary {
  return {
    overallPct: Math.round(d.total * 100),
    front: Math.max(d.frontBumper, d.hood),
    rear: Math.max(d.rearBumper, d.rearPanels),
    left: Math.max(d.leftDoor, d.leftMirror * 0.8),
    right: Math.max(d.rightDoor, d.rightMirror * 0.8),
    windshield: d.windshield,
    flWheel: d.frontLeftWheel,
    frWheel: d.frontRightWheel,
    rlWheel: d.rearLeftWheel,
    rrWheel: d.rearRightWheel,
    engineDamaged: d.hood > 0.4 || d.frontBumper > 0.6 || d.engineHealth < 50,
    engineDisabled: d.engineDisabled,
  };
}
