import { GameSettings, MapDef, VehicleSpecs } from './types';
import { computeDamagePenalties, DamagePenalties, VehicleDamageState } from './damage';

// Reusable zero-GC scratch struct
const _dmgPen: DamagePenalties = {
  engineMult: 1,
  topSpeedMult: 1,
  steerLagMult: 1,
  steerPull: 0,
  gripMult: 1,
  leftHeadlightMult: 1,
  rightHeadlightMult: 1,
  leftTaillightMult: 1,
  rightTaillightMult: 1,
};

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  nitro?: boolean;
}

export interface PhysicsSurfaceEnv {
  inMud?: boolean;
  rampLaunchVy?: number;
  rampExitHeight?: number;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number; // radians, 0 faces -Z, positive turns left (+CCW around Y)
  speed: number; // signed forward speed (m/s)
  speedKmh: number;
  steerAngle: number;
  wheelSpin: number;
  bodyPitch: number;
  bodyRoll: number;
  leanAngle: number; // motorcycles only
  suspBounce: number;
  suspVel: number;
  slip: number; // 0..1
  drifting: boolean;
  gear: number | 'R' | 'N';
  rpmRatio: number; // 0..1
  braking: boolean;
  reverse: boolean;
  weightTransfer: number; // -1 (braking/nose-dive) .. +1 (accel/squat)
  shifted: 'up' | 'down' | null;
  bumpImpulseHit: number; // 0..1 when hitting a noticeable surface bump
  impactPitchJolt: number; // transient collision rock impulse
  impactRollJolt: number;
  airborne: boolean;
  airHeight: number;
  vy: number;
  inMud: boolean;
  mudLevel: number; // 0..1 accumulated on body
  nitro: number; // 0..100 reserve
  nitroActive: boolean;
  /** Smooth 0..1 nitro envelope for camera zoom-out & smooth speed fade-down after expiry. */
  nitroBlend: number;
  /** Smooth 0..1 mud resistance envelope so entering/exiting mud transitions naturally. */
  mudSlowFactor: number;
  /** Wheel vertical offset from neutral ride height (+ = extended/drooped in air, - = compressed on landing). */
  wheelDroop: number;
  /** Per-wheel independent suspension travel offsets (positive = wheel drops below neutral hub, negative = compresses into arch). */
  wheelDroopFL: number;
  wheelDroopFR: number;
  wheelDroopRL: number;
  wheelDroopRR: number;
}

export function createInitialVehicleState(x: number, y: number, z: number, heading: number): VehicleState {
  return {
    x,
    y,
    z,
    vx: 0,
    vz: 0,
    heading,
    speed: 0,
    speedKmh: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    leanAngle: 0,
    suspBounce: 0,
    suspVel: 0,
    slip: 0,
    drifting: false,
    gear: 1,
    rpmRatio: 0.15,
    braking: false,
    reverse: false,
    weightTransfer: 0,
    shifted: null,
    bumpImpulseHit: 0,
    impactPitchJolt: 0,
    impactRollJolt: 0,
    airborne: false,
    airHeight: 0,
    vy: 0,
    inMud: false,
    mudLevel: 0,
    nitro: 0,
    nitroActive: false,
    nitroBlend: 0,
    mudSlowFactor: 0,
    wheelDroop: 0,
    wheelDroopFL: 0,
    wheelDroopFR: 0,
    wheelDroopRL: 0,
    wheelDroopRR: 0,
  };
}

/**
 * Fixed-timestep vehicle physics step supporting distinct car and motorcycle dynamics,
 * real mass/inertia feeling, longitudinal weight transfer, suspension compression/rebound,
 * realistic braking distances, and hard-locked countdown holds.
 */
export function stepVehiclePhysics(
  state: VehicleState,
  spec: VehicleSpecs,
  input: VehicleInput,
  map: MapDef,
  settings: GameSettings | null,
  dt: number,
  onRoad: boolean,
  locked = false,
  damage: VehicleDamageState | null = null,
  env?: PhysicsSurfaceEnv
): void {
  state.shifted = null;
  state.bumpImpulseHit = 0;
  state.inMud = Boolean(env?.inMud);

  // Hard physics lock during race countdown: zero movement, zero reverse, zero drift.
  if (locked) {
    state.vx = 0;
    state.vz = 0;
    state.speed = 0;
    state.speedKmh = 0;
    state.slip = 0;
    state.drifting = false;
    state.reverse = false;
    state.braking = true;
    state.gear = 1;
    state.steerAngle += (0 - state.steerAngle) * (1 - Math.exp(-10 * dt));
    state.bodyRoll += (0 - state.bodyRoll) * (1 - Math.exp(-10 * dt));
    state.leanAngle += (0 - state.leanAngle) * (1 - Math.exp(-10 * dt));
    state.suspBounce += (0 - state.suspBounce) * (1 - Math.exp(-10 * dt));
    state.suspVel = 0;
    state.weightTransfer += (0 - state.weightTransfer) * (1 - Math.exp(-10 * dt));
    state.impactPitchJolt = 0;
    state.impactRollJolt = 0;
    // Allow stationary engine revving during countdown (purely acoustic/tachometer)
    const revTarget = input.throttle > 0.05 ? Math.min(0.86, 0.22 + input.throttle * 0.6) : 0.15;
    state.rpmRatio += (revTarget - state.rpmRatio) * (1 - Math.exp(-(input.throttle > 0.05 ? 7 : 5) * dt));
    state.bodyPitch += ((input.throttle > 0.1 ? 0.008 : 0) - state.bodyPitch) * (1 - Math.exp(-8 * dt));
    return;
  }

  const hasDmg = damage !== null && damage.total > 0.001;
  if (hasDmg) {
    computeDamagePenalties(damage!, _dmgPen);
  } else {
    _dmgPen.engineMult = 1;
    _dmgPen.topSpeedMult = 1;
    _dmgPen.steerLagMult = 1;
    _dmgPen.steerPull = 0;
    _dmgPen.gripMult = 1;
  }

  // Manual Nitro activation only (never auto-triggers on pickup!)
  const engineOut = Boolean(damage?.engineDisabled);
  const canNitro = Boolean(input.nitro) && state.nitro > 0.25 && input.throttle > 0.08 && !engineOut;
  state.nitroActive = canNitro;
  if (canNitro) {
    state.nitro = Math.max(0, state.nitro - 25 * dt);
  }
  // Smooth Nitro envelope: steady ramp-in, graceful fade-down after expiring or toggling off
  const nitroTarget = canNitro ? 1.0 : 0.0;
  const nitroLambda = canNitro ? 6.5 : 1.35;
  state.nitroBlend += (nitroTarget - state.nitroBlend) * (1 - Math.exp(-nitroLambda * dt));
  if (state.nitroBlend < 0.002 && !canNitro) state.nitroBlend = 0;

  // Mud accumulation & smooth resistance envelope (applies identically to player and AI!)
  if (state.inMud) {
    state.mudSlowFactor += (1.0 - state.mudSlowFactor) * (1 - Math.exp(-4.5 * dt));
    if (Math.abs(state.speed) > 2) {
      state.mudLevel = Math.min(1, state.mudLevel + 0.36 * dt);
    }
  } else {
    state.mudSlowFactor = Math.max(0, state.mudSlowFactor - 0.72 * dt);
    if (state.mudLevel > 0) {
      state.mudLevel = Math.max(0, state.mudLevel - (onRoad ? 0.022 : 0.008) * dt);
    }
  }

  // Ramp vertical launch impulse anchored cleanly at ramp exit height (weight-aware, speed-proportional)
  if (env?.rampLaunchVy && env.rampLaunchVy > 0.8 && !state.airborne) {
    const isBikeLaunch = spec.category === 'motorcycle';
    const refLaunchMass = isBikeLaunch ? 165 : 1250;
    const weightLaunchScale = Math.max(0.88, Math.min(1.14, Math.pow(refLaunchMass / Math.max(80, spec.weightKg), 0.12)));
    state.vy = Math.min(18.0, env.rampLaunchVy * weightLaunchScale);
    state.airHeight = Math.max(state.airHeight, env.rampExitHeight ?? 0);
    state.airborne = true;
    state.impactPitchJolt = Math.min(0.14, state.impactPitchJolt + Math.min(0.1, state.vy * 0.011));
  }

  const isBike = spec.category === 'motorcycle';
  const fwdX = -Math.sin(state.heading);
  const fwdZ = -Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = -Math.sin(state.heading);

  const forwardVel = state.vx * fwdX + state.vz * fwdZ;
  const lateralVel = state.vx * rightX + state.vz * rightZ;
  const absSpeed = Math.abs(forwardVel);

  // Class-balanced Nitro speed bonus: punchy +18 to +32 km/h above normal max speed!
  const baseTopSpeedMs = (spec.topSpeedKmh / 3.6) * _dmgPen.topSpeedMult;
  const nitroAddMs = Math.min(32, Math.max(18, spec.topSpeedKmh * 0.1)) / 3.6;
  const normalTopSpeedMs = baseTopSpeedMs + nitroAddMs * state.nitroBlend;

  // Mud speed cap: strictly ~60 km/h (54..63 km/h based on offroad rating), restored smoothly on exit
  const mudCapMs = Math.max(15.0, Math.min(17.5, (58 + (spec.offroadRating - 5) * 1.1) / 3.6));
  const targetMudCapMs = Math.min(normalTopSpeedMs, mudCapMs);
  const topSpeedMs = normalTopSpeedMs + (targetMudCapMs - normalTopSpeedMs) * state.mudSlowFactor;
  const reverseMaxMs = isBike ? 4.2 : 12.8;

  // Mass, center-of-gravity & wheelbase ratios so every car feels genuinely weighted
  const refMass = isBike ? 165 : 1250;
  const massFactor = Math.max(0.65, Math.min(2.25, spec.weightKg / refMass));
  const wbFactor = Math.max(0.65, Math.min(1.32, spec.dimensions.wheelBase / (isBike ? 1.35 : 2.55)));
  const cgFactor = isBike
    ? 1.0
    : Math.max(0.72, Math.min(1.48, (spec.dimensions.height * 0.48 + spec.dimensions.groundClearance) / 0.85));

  // Surface grip & rolling resistance (offroad rating cushions dirt/snow penalty!)
  const offroadBonus = spec.offroadRating * 0.032;
  let surfaceGrip = map.gripMultiplier;
  if (map.surfaceType === 'dirt') {
    surfaceGrip = Math.min(0.95, map.gripMultiplier + offroadBonus);
  } else if (map.surfaceType === 'snow') {
    surfaceGrip = Math.min(0.82, map.gripMultiplier + offroadBonus * 0.55);
  }
  if (!onRoad) {
    surfaceGrip *= map.surfaceType === 'asphalt' ? 0.6 : 0.78;
  }
  if (state.inMud) {
    surfaceGrip *= 0.52;
  }
  surfaceGrip *= _dmgPen.gripMult;

  const touchScale = settings ? settings.touchSensitivity : 1.0;
  const sensitivity = (settings ? settings.steeringSensitivity : 1.0) * (0.65 + touchScale * 0.35);
  const assist = settings ? settings.steeringAssist : true;

  // Speed-dependent steering sensitivity + weight-based steering lag + damaged-wheel alignment pull + heavy mud steering
  const speedRatio = Math.min(1, absSpeed / Math.max(12, normalTopSpeedMs));
  const maxSteerAngle = (isBike ? 0.5 : 0.56) * (1.0 - speedRatio * (assist ? 0.58 : 0.46));
  const activePull = absSpeed > 4 ? _dmgPen.steerPull * Math.min(1, absSpeed / 18) : 0;
  const targetSteer = (input.steer + activePull) * maxSteerAngle * sensitivity;
  const mudSteerHeavy = 1.0 - state.mudSlowFactor * 0.22;
  const inertiaSteerRate =
    ((spec.steerSpeed * (input.steer !== 0 ? 3.4 : 5.8)) * mudSteerHeavy) /
    (Math.pow(massFactor, 0.28) * _dmgPen.steerLagMult);
  const steerLerp = 1 - Math.exp(-inertiaSteerRate * dt);
  state.steerAngle += (targetSteer - state.steerAngle) * steerLerp;

  // Drivetrain acceleration curve & realistic braking distances scaled by mass & engine damage
  let accelForce = 0;
  let isBrakingLight = false;
  let isReverse = false;

  if (input.throttle > 0.01 && !engineOut && !state.airborne) {
    const speedFrac = Math.max(0, forwardVel / Math.max(5, topSpeedMs));
    const torqueCurve = Math.max(0.12, 1.0 - Math.pow(Math.min(1.15, speedFrac), 1.45));
    const surfaceDrive = (onRoad ? 1.0 : 0.82) * (1.0 - state.mudSlowFactor * 0.42);
    const driveGrip = 0.66 + surfaceGrip * 0.38;
    // Strong, silky-smooth nitro thrust envelope across speeds (zero sudden wobble thanks to nitroSteerStab)
    const nitroMult = 1.0 + 0.56 * state.nitroBlend;
    accelForce += spec.maxForce * _dmgPen.engineMult * nitroMult * input.throttle * torqueCurve * surfaceDrive * driveGrip;
  } else if (engineOut && forwardVel > 0.5) {
    // Disabled engine coasts down naturally without exploding
    accelForce -= Math.min(forwardVel * 0.9, 5.5);
  }

  if (input.brake > 0.01 && !state.airborne) {
    if (forwardVel > 0.25) {
      // Realistic braking deceleration: economy cars ~36m, heavy SUVs ~41m, track supercars ~28m from 100 km/h
      const brakeGripScale = 0.56 + surfaceGrip * 0.48;
      const massBrakePenalty = Math.pow(massFactor, 0.28);
      const effectiveBrakeDecel = (spec.brakeForce * 0.34 * brakeGripScale) / massBrakePenalty;
      accelForce -= effectiveBrakeDecel * input.brake;
      isBrakingLight = true;
    } else if (!input.handbrake && input.throttle < 0.05) {
      // Only engage reverse when stationary AND handbrake is NOT held
      isReverse = true;
      const revFrac = Math.max(0, -forwardVel / reverseMaxMs);
      accelForce -= spec.maxForce * 0.44 * input.brake * Math.max(0, 1 - revFrac);
      isBrakingLight = true;
    } else {
      isBrakingLight = true;
    }
  }

  if (input.handbrake) {
    accelForce -= Math.sign(forwardVel) * Math.min(Math.abs(forwardVel) * 4.4, spec.brakeForce * 0.5);
    isBrakingLight = true;
  }

  // Rolling resistance + aerodynamic drag (mud dramatically increases rolling resistance!)
  const rolling =
    map.rollingResistance *
    (onRoad ? 1.0 : 2.15) *
    (1.0 + state.mudSlowFactor * 2.8) *
    Math.sign(forwardVel) *
    Math.min(1, absSpeed * 2);
  const aeroDrag = spec.dragCoeff * forwardVel * absSpeed * 12.2;

  let newForwardVel = forwardVel + (accelForce - rolling * 9.81 - aeroDrag) * dt;
  // Soft top-speed cap (firmer deceleration when entering thick mud above ~60 km/h)
  if (newForwardVel > topSpeedMs) {
    const capRate = state.inMud ? 5.2 : 3.2;
    newForwardVel += (topSpeedMs - newForwardVel) * Math.min(1, dt * capRate);
  }
  if (newForwardVel < -reverseMaxMs) {
    newForwardVel = -reverseMaxMs;
  }
  // Prevent accidental overshoot backward when braking to a stop
  if (forwardVel > 0.05 && input.brake > 0.01 && input.handbrake && newForwardVel < 0) {
    newForwardVel = 0;
  }
  // Idle crawl friction stops micro-drift
  if (input.throttle < 0.01 && input.brake < 0.01 && Math.abs(newForwardVel) < 0.16) {
    newForwardVel = 0;
  }

  // Longitudinal weight transfer (-1 braking nose-dive .. +1 accel squat)
  const rawLongAccel = (newForwardVel - forwardVel) / Math.max(0.001, dt);
  const targetWeightTransfer = Math.max(-1, Math.min(1, rawLongAccel / 12));
  state.weightTransfer += (targetWeightTransfer - state.weightTransfer) * (1 - Math.exp(-7.5 * dt));

  // Front/rear turn-in balance shifts with weight transfer (braking loads front grip!)
  // Stabilize steering when nitro activates so boost thrust never causes sudden understeer snap or imbalance
  const nitroSteerStab = 1.0 - state.nitroBlend * 0.85;
  const frontLoadBias = 1.0 - state.weightTransfer * 0.14 * nitroSteerStab;

  // Turning yaw rate scaled authentically by wheelbase, mass inertia & CG height
  const turnSpeedFactor = Math.min(1.0, absSpeed / 4.4);
  const reverseSign = forwardVel >= -0.2 ? 1 : -1;
  const driftBoost = input.handbrake && absSpeed > 6 ? 1.42 : 1.0;
  const chassisAgility = 1.0 / (Math.pow(massFactor, 0.22) * Math.pow(wbFactor, 0.32));
  const yawRate = state.airborne
    ? 0
    : (state.steerAngle *
        reverseSign *
        turnSpeedFactor *
        (isBike ? 2.58 : 2.38) *
        chassisAgility *
        frontLoadBias *
        driftBoost *
        (0.64 + 0.36 * surfaceGrip)) /
      (1 + speedRatio * (isBike ? 0.56 : 0.48));

  state.heading += yawRate * dt;

  // Lateral grip & drifting / traction loss (SUVs slide earlier at high speed; supercars plant cleanly)
  const gripMult = state.airborne ? 0.08 : input.handbrake ? 0.26 : isBike ? 1.24 : 1.0;
  const massGripDamp = isBike ? 1.0 : Math.max(0.76, Math.min(1.16, 1.08 / Math.pow(massFactor, 0.18)));
  const effectiveGrip = spec.grip * surfaceGrip * gripMult * massGripDamp * 5.2;
  const lateralDamp = Math.exp(-effectiveGrip * dt);
  const newLateralVel = lateralVel * lateralDamp;

  // Recombine world velocity in updated heading frame
  const nFwdX = -Math.sin(state.heading);
  const nFwdZ = -Math.cos(state.heading);
  const nRightX = Math.cos(state.heading);
  const nRightZ = -Math.sin(state.heading);

  // Realistic cornering scrub when tires lose lateral traction
  const slideDrag = Math.min(0.45, Math.abs(lateralVel) * 0.014);
  const scrubbedFwd = newForwardVel * (1 - slideDrag * dt);

  state.vx = nFwdX * scrubbedFwd + nRightX * newLateralVel;
  state.vz = nFwdZ * scrubbedFwd + nRightZ * newLateralVel;

  // Integrate position
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  state.speed = scrubbedFwd;
  state.speedKmh = Math.abs(scrubbedFwd) * 3.6;

  // Wheel rotation
  const wheelCircumference = Math.max(0.4, spec.dimensions.wheelRadius);
  state.wheelSpin += (scrubbedFwd / wheelCircumference) * dt;

  // Slip & drift calculation
  const slipRaw = Math.abs(lateralVel) / Math.max(4.0, absSpeed * 0.52);
  state.slip = Math.min(1, slipRaw + (input.handbrake && absSpeed > 5 ? 0.5 : 0));
  state.drifting = state.slip > 0.3 && state.speedKmh > 26;

  // Weight transfer / suspension pitch & roll (cars) or lean angle (bikes)
  const longAccel = (scrubbedFwd - forwardVel) / Math.max(0.001, dt);
  const latAccel = yawRate * scrubbedFwd;

  // Decay transient collision body jolts smoothly into chassis pitch & roll
  const joltDecay = Math.exp(-8.5 * dt);
  state.impactPitchJolt *= joltDecay;
  state.impactRollJolt *= joltDecay;

  const pitchScale = (0.0044 * cgFactor * (10 / Math.max(5.5, spec.suspensionStiffness))) * (isBike ? 0.72 : 1.0);
  const airPitchTarget = state.airborne ? Math.max(-0.08, Math.min(0.14, state.vy * 0.014)) : 0;
  const targetPitch = state.airborne
    ? airPitchTarget + state.impactPitchJolt
    : Math.max(-0.12, Math.min(0.12, -longAccel * pitchScale + state.impactPitchJolt));
  const pitchLambda = isBike ? 7.5 : Math.max(4.8, spec.suspensionStiffness * 0.65);
  state.bodyPitch += (targetPitch - state.bodyPitch) * (1 - Math.exp(-pitchLambda * dt));

  if (isBike) {
    // Dynamic motorcycle lean angle (smooth, progressive, authentic counter-steer feel)
    const maxLean = 0.74 * (0.48 + 0.52 * surfaceGrip);
    const targetLean = Math.max(-maxLean, Math.min(maxLean, latAccel * 0.038 * (0.48 + speedRatio * 0.62) + state.impactRollJolt));
    state.leanAngle += (targetLean - state.leanAngle) * (1 - Math.exp(-7.8 * dt));
    state.bodyRoll = 0;
  } else {
    // Noticeable but controlled body roll on tall SUVs vs flat crisp stance on supercars
    const rollScale = 0.0054 * cgFactor * Math.pow(massFactor, 0.16) * (10 / Math.max(5.5, spec.suspensionStiffness));
    const targetRoll = Math.max(-0.14, Math.min(0.14, -latAccel * rollScale + state.impactRollJolt));
    const rollLambda = Math.max(4.6, spec.suspensionStiffness * 0.62);
    state.bodyRoll += (targetRoll - state.bodyRoll) * (1 - Math.exp(-rollLambda * dt));
    state.leanAngle = 0;
  }

  // Vertical airborne / jump gravity & realistic landing suspension compression
  if (state.airborne || state.airHeight > 0 || state.vy > 0) {
    state.vy -= 19.5 * dt;
    state.airHeight += state.vy * dt;
    if (state.airHeight <= 0) {
      const impactVy = Math.abs(state.vy);
      state.airHeight = 0;
      state.vy = 0;
      state.airborne = false;
      // Scale landing compression realistically by drop velocity and forward speed
      const speedBonus = 0.85 + Math.min(0.45, absSpeed / 65);
      state.suspVel -= Math.min(4.2, impactVy * 0.42 * speedBonus);
      state.impactPitchJolt = Math.max(-0.11, state.impactPitchJolt - Math.min(0.065, impactVy * 0.0085));
      state.bumpImpulseHit = Math.min(1, impactVy / 8.0);
    } else {
      state.airborne = true;
    }
  }

  // Critically damped suspension spring & smooth rebound (deep landing squat, zero pogo bounce!)
  const bumpFreq = Math.sin(state.x * 0.45 + state.z * 0.37) + 0.4 * Math.sin(state.x * 0.92 - state.z * 0.78);
  const bumpImpulse =
    !state.airborne && absSpeed > 2
      ? bumpFreq * map.bumpiness * (onRoad ? 0.55 : 1.55) * (state.inMud ? 1.45 : 1.0) * Math.min(1, absSpeed / 18)
      : 0;
  const k = spec.suspensionStiffness * 10.5;
  const c = spec.suspensionStiffness * 2.15;
  const prevSusp = state.suspBounce;
  state.suspVel += ((bumpImpulse - state.suspBounce) * k - state.suspVel * c) * dt;
  state.suspBounce += state.suspVel * dt;
  state.suspBounce = Math.max(-0.22, Math.min(0.16, state.suspBounce));
  if (Math.abs(state.suspBounce - prevSusp) > 0.008 && Math.abs(state.suspVel) > 0.32) {
    state.bumpImpulseHit = Math.min(1, Math.abs(state.suspVel) / 1.4);
  }

  // Wheel suspension extension/droop: wheels droop downward in mid-air, stay flush on road with per-wheel travel
  const targetDroop = state.airborne ? 0.17 : Math.max(-0.14, Math.min(0.14, -state.suspBounce * 0.92));
  const droopRate = state.airborne ? 8.5 : 22.0;
  state.wheelDroop += (targetDroop - state.wheelDroop) * (1 - Math.exp(-droopRate * dt));

  if (state.airborne) {
    const dAir = state.wheelDroop;
    state.wheelDroopFL = dAir;
    state.wheelDroopFR = dAir;
    state.wheelDroopRL = dAir;
    state.wheelDroopRR = dAir;
  } else {
    // Independent subtle per-wheel road micro-bumps + pitch/roll wheel compression keeping tires visually grounded
    const wbHalf = spec.dimensions.wheelBase * 0.5;
    const trackHalf = spec.dimensions.width * 0.42;
    const microAmp =
      absSpeed > 1.5
        ? map.bumpiness * (onRoad ? 0.2 : 0.48) * (state.inMud ? 1.35 : 1.0) * Math.min(1, absSpeed / 16)
        : 0;
    const bFL = Math.sin(state.x * 0.62 + state.z * 0.51 + 0.0) * microAmp;
    const bFR = Math.sin(state.x * 0.62 + state.z * 0.51 + 1.35) * microAmp;
    const bRL = Math.sin(state.x * 0.62 + state.z * 0.51 + 2.65) * microAmp;
    const bRR = Math.sin(state.x * 0.62 + state.z * 0.51 + 4.0) * microAmp;

    // Positive bodyPitch (braking nose-dive): front wheels compress upward (-pitchOff), rear extend (+pitchOff)
    // Positive bodyRoll (left side dips): left wheels compress upward (-rollOff), right extend (+rollOff)
    const pitchOff = Math.sin(state.bodyPitch) * wbHalf * 0.32;
    const rollOff = Math.sin(state.bodyRoll) * trackHalf * 0.32;
    const wheelLerp = 1 - Math.exp(-24 * dt);

    const clampW = (v: number) => Math.max(-0.14, Math.min(0.14, v));
    state.wheelDroopFL += (clampW(targetDroop - pitchOff - rollOff + bFL) - state.wheelDroopFL) * wheelLerp;
    state.wheelDroopFR += (clampW(targetDroop - pitchOff + rollOff + bFR) - state.wheelDroopFR) * wheelLerp;
    state.wheelDroopRL += (clampW(targetDroop + pitchOff - rollOff + bRL) - state.wheelDroopRL) * wheelLerp;
    state.wheelDroopRR += (clampW(targetDroop + pitchOff + rollOff + bRR) - state.wheelDroopRR) * wheelLerp;
  }

  // Simulated gearbox & RPM ratio with gear-shift detection for realistic audio transients
  const prevGear = state.gear;
  const totalGears = spec.category === 'motorcycle' ? 6 : spec.topSpeedKmh > 250 ? 7 : 5;
  if (isReverse && scrubbedFwd < -0.4) {
    state.gear = 'R';
    state.rpmRatio = Math.min(1, 0.2 + (Math.abs(scrubbedFwd) / reverseMaxMs) * 0.72);
  } else if (state.speedKmh < 1.5 && input.throttle < 0.05) {
    state.gear = 'N';
    state.rpmRatio = 0.14;
  } else {
    const frac = Math.min(0.999, state.speedKmh / Math.max(40, spec.topSpeedKmh));
    const gIdx = Math.min(totalGears, Math.floor(frac * totalGears) + 1);
    const bandLow = (gIdx - 1) / totalGears;
    const bandHigh = gIdx / totalGears;
    const inBand = (frac - bandLow) / Math.max(0.01, bandHigh - bandLow);
    state.gear = gIdx;
    state.rpmRatio = Math.max(0.18, Math.min(0.99, 0.24 + inBand * 0.74));
  }

  if (typeof prevGear === 'number' && typeof state.gear === 'number' && state.gear !== prevGear) {
    state.shifted = state.gear > prevGear ? 'up' : 'down';
  }

  state.braking = isBrakingLight;
  state.reverse = isReverse;
}

