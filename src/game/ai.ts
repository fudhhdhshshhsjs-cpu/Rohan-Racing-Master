import { AiDifficulty, MapDef, VehicleCategory, VehicleSpecs } from './types';
import { getVehiclesByCategory } from './vehicles';

export interface AiDifficultyProfile {
  label: string;
  baseSkill: number;
  skillSpread: number;
  cornerFactor: number; // higher = carries more speed cleanly through turns
  steerGain: number;
  rubberBandRange: [number, number];
  nitroUseChance: number; // 0..1 willingness to trigger collected nitro on straights
  seekNitro: boolean;
}

export const AI_DIFFICULTY_PROFILES: Record<AiDifficulty, AiDifficultyProfile> = {
  easy: {
    label: 'Easy',
    baseSkill: 0.8,
    skillSpread: 0.09,
    cornerFactor: 0.86,
    steerGain: 1.9,
    rubberBandRange: [0.84, 0.94],
    nitroUseChance: 0.25,
    seekNitro: false,
  },
  normal: {
    label: 'Normal',
    baseSkill: 0.92,
    skillSpread: 0.09,
    cornerFactor: 0.96,
    steerGain: 2.25,
    rubberBandRange: [0.92, 1.02],
    nitroUseChance: 0.6,
    seekNitro: true,
  },
  hard: {
    label: 'Hard',
    baseSkill: 0.99,
    skillSpread: 0.07,
    cornerFactor: 1.03,
    steerGain: 2.5,
    rubberBandRange: [0.96, 1.05],
    nitroUseChance: 0.85,
    seekNitro: true,
  },
  expert: {
    label: 'Expert',
    baseSkill: 1.04,
    skillSpread: 0.05,
    cornerFactor: 1.09,
    steerGain: 2.75,
    rubberBandRange: [0.99, 1.08],
    nitroUseChance: 0.95,
    seekNitro: true,
  },
  professional: {
    label: 'Professional',
    baseSkill: 1.08,
    skillSpread: 0.04,
    cornerFactor: 1.14,
    steerGain: 2.95,
    rubberBandRange: [1.01, 1.1],
    nitroUseChance: 1.0,
    seekNitro: true,
  },
};

export interface AiRacerConfig {
  id: string;
  driverName: string;
  vehicle: VehicleSpecs;
  color: string;
  laneOffset: number; // lateral offset from center line
  skill: number; // derived from difficulty profile
}

const DRIVER_NAMES = ['Aarav', 'Vikram', 'Kabir', 'Neha', 'Arjun', 'Priya', 'Karan', 'Dev'];

const AI_PAINTS = ['#E53935', '#1E88E5', '#F59E0B', '#10B981', '#ECEFF1', '#6366F1', '#D946EF', '#64748B'];

/**
 * MANDATORY AI VEHICLE MATCHING RULE:
 * - If the player selects a car, EVERY AI opponent MUST be a car.
 * - If the player selects a motorcycle, EVERY AI opponent MUST be a motorcycle.
 * Never mix motorcycles and cars in the same race.
 */
export function selectMatchedAiOpponents(
  playerVehicle: VehicleSpecs,
  count: number,
  difficulty: AiDifficulty = 'normal'
): AiRacerConfig[] {
  const category: VehicleCategory = playerVehicle.category;
  const pool = getVehiclesByCategory(category);
  const profile = AI_DIFFICULTY_PROFILES[difficulty] || AI_DIFFICULTY_PROFILES.normal;

  // Pick rivals near the player's performance bracket so races stay competitive and exciting
  const sortedBySpeed = [...pool].sort(
    (a, b) => Math.abs(a.topSpeedKmh - playerVehicle.topSpeedKmh) - Math.abs(b.topSpeedKmh - playerVehicle.topSpeedKmh)
  );

  // Build candidate pool of closest 7 vehicles (always same category!)
  const candidates = sortedBySpeed.slice(0, Math.min(7, sortedBySpeed.length));

  const opponents: AiRacerConfig[] = [];
  for (let i = 0; i < count; i++) {
    const picked = candidates[i % candidates.length];
    // Runtime safety assertion enforcing mandatory rule
    if (picked.category !== category) {
      throw new Error(`AI vehicle category mismatch: expected ${category}, got ${picked.category}`);
    }
    const laneSign = i % 2 === 0 ? -1 : 1;
    const laneMag = 1.8 + (Math.floor(i / 2) % 2) * 1.9;
    opponents.push({
      id: `ai_${i}`,
      driverName: DRIVER_NAMES[i % DRIVER_NAMES.length],
      vehicle: picked,
      color: i === 0 && picked.id === playerVehicle.id ? AI_PAINTS[(i + 2) % AI_PAINTS.length] : AI_PAINTS[i % AI_PAINTS.length],
      laneOffset: laneSign * laneMag,
      skill: profile.baseSkill + (i / Math.max(1, count - 1)) * profile.skillSpread,
    });
  }

  return opponents;
}

export function selectHighwayTrafficVehicles(count: number): Array<{ vehicle: VehicleSpecs; color: string }> {
  // Realistic civilian highway traffic cars (hatchbacks, sedans, SUVs)
  const civilianIds = [
    'alto_800',
    'wagonr',
    'swift',
    'grand_i10_nios',
    'tiago',
    'nexon',
    'creta',
    'seltos',
    'honda_city',
    'slavia',
    'virtus',
    'fortuner',
  ];
  const pool = getVehiclesByCategory('car').filter((v) => civilianIds.includes(v.id));
  const trafficColors = ['#CBD5E1', '#64748B', '#334155', '#1E3A5F', '#7F1D1D', '#E2E8F0', '#475569'];
  const list: Array<{ vehicle: VehicleSpecs; color: string }> = [];
  for (let i = 0; i < count; i++) {
    list.push({
      vehicle: pool[i % pool.length],
      color: trafficColors[i % trafficColors.length],
    });
  }
  return list;
}

export function computeAiSteering(
  currentX: number,
  currentZ: number,
  currentHeading: number,
  targetX: number,
  targetZ: number,
  cornerSharpness: number,
  maxSpeedMs: number,
  currentSpeedMs: number,
  map: MapDef,
  rubberBandFactor: number,
  difficulty: AiDifficulty = 'normal',
  upcomingSharpness = 0
): { throttle: number; brake: number; steer: number } {
  const profile = AI_DIFFICULTY_PROFILES[difficulty] || AI_DIFFICULTY_PROFILES.normal;
  const dx = targetX - currentX;
  const dz = targetZ - currentZ;
  const desiredHeading = Math.atan2(-dx, -dz);
  let diff = desiredHeading - currentHeading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const steer = Math.max(-1, Math.min(1, diff * profile.steerGain));
  // Smooth lookahead braking using both immediate curve and approaching apex
  const effectiveCurve = Math.max(cornerSharpness, upcomingSharpness * 0.85);
  const surfaceFactor = map.surfaceType === 'snow' ? 0.85 : map.surfaceType === 'dirt' ? 0.92 : 1.0;
  const cornerBrake = Math.max(0.54, 1.0 - Math.max(0, effectiveCurve - 0.12) * 0.44);
  const paceCap = Math.min(1.1, profile.cornerFactor * rubberBandFactor);
  const safeSpeed = Math.max(14, maxSpeedMs * surfaceFactor * cornerBrake * paceCap);

  const overspeed = currentSpeedMs - safeSpeed;
  if (overspeed > 4.5 && (Math.abs(diff) > 0.14 || effectiveCurve > 0.24)) {
    // Progressive trail braking proportional to excess entry speed
    const brakeAmt = Math.min(0.88, 0.32 + (overspeed / 18) * 0.56);
    return { throttle: 0.0, brake: brakeAmt, steer };
  }
  if (overspeed > 0.8) {
    // Smooth lift-and-modulate corner balancing
    const lift = Math.min(1, overspeed / 6.5);
    return { throttle: 0.72 - lift * 0.44, brake: lift * 0.22, steer };
  }
  // Full power on straights and gentle throttle roll-in exiting tight bends
  const exitThrottle = Math.abs(diff) > 0.42 ? 0.78 : 1.0;
  return { throttle: exitThrottle, brake: 0.0, steer };
}
