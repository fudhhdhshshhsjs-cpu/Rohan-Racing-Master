import {
  BumperStyle,
  DashboardStyle,
  DecalStyle,
  DoorStyle,
  ExhaustStyle,
  FenderStyle,
  GrilleStyle,
  HeadlightStyle,
  HoodStyle,
  MirrorStyle,
  PaintFinish,
  RimStyle,
  RoofAccessory,
  SpoilerOverride,
  SteeringWheelStyle,
  TaillightStyle,
  TireStyle,
  TyreCompound,
  VehicleCustomization,
  VehicleSpecs,
  WindowTint,
} from './types';

export const PAINT_FINISH_OPTIONS: Array<{ id: PaintFinish; label: string }> = [
  { id: 'glossy', label: 'Gloss' },
  { id: 'metallic', label: 'Metallic' },
  { id: 'satin', label: 'Satin' },
  { id: 'matte', label: 'Matte' },
  { id: 'chrome', label: 'Chrome' },
];

export const RIM_COLOR_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Factory', hex: '' },
  { name: 'Silver', hex: '#D1D5DB' },
  { name: 'Gunmetal', hex: '#4B5563' },
  { name: 'Gloss Black', hex: '#111827' },
  { name: 'Bronze', hex: '#A16207' },
  { name: 'Gold', hex: '#CA8A04' },
  { name: 'White', hex: '#F3F4F6' },
];

export const INTERIOR_COLOR_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Charcoal', hex: '#1f242d' },
  { name: 'Tan', hex: '#9a6b42' },
  { name: 'Oxblood', hex: '#6e1f26' },
  { name: 'Cream', hex: '#c8bfb0' },
  { name: 'Slate', hex: '#334155' },
];

export const TYRE_OPTIONS: Array<{ id: TyreCompound; label: string; desc: string }> = [
  { id: 'street', label: 'Street', desc: 'Balanced' },
  { id: 'sport', label: 'Sport', desc: '+Asphalt Grip' },
  { id: 'offroad', label: 'Off-Road', desc: '+Dirt/Snow Grip' },
];

export const TIRE_STYLE_OPTIONS: Array<{ id: TireStyle; label: string }> = [
  { id: 'street', label: 'Street' },
  { id: 'sport', label: 'Slick' },
  { id: 'offroad', label: 'Mud' },
  { id: 'whitewall', label: 'Whitewall' },
];

export const RIM_STYLE_OPTIONS: Array<{ id: RimStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'multi_spoke', label: 'Multi' },
  { id: 'deep_dish', label: 'Deep' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'aero', label: 'Aero' },
];

export const TINT_OPTIONS: Array<{ id: WindowTint; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'smoke', label: 'Smoke' },
  { id: 'dark', label: 'Dark' },
];

export const SPOILER_OPTIONS: Array<{ id: SpoilerOverride; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'none', label: 'None' },
  { id: 'lip', label: 'Lip' },
  { id: 'gt_wing', label: 'GT Wing' },
];

export const DECAL_OPTIONS: Array<{ id: DecalStyle; label: string }> = [
  { id: 'none', label: 'Clean' },
  { id: 'racing_stripe', label: 'Center' },
  { id: 'dual_stripe', label: 'Twin' },
  { id: 'side_band', label: 'Side' },
  { id: 'livery_sport', label: 'Sport' },
  { id: 'hood_accent', label: 'Hood' },
];

export const BUMPER_OPTIONS: Array<{ id: BumperStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'sport', label: 'Sport' },
  { id: 'aggressive', label: 'GT' },
  { id: 'rally', label: 'Rally' },
];

export const HOOD_OPTIONS: Array<{ id: HoodStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'vented', label: 'Vented' },
  { id: 'scoop', label: 'Scoop' },
  { id: 'carbon', label: 'Carbon' },
];

export const ROOF_OPTIONS: Array<{ id: RoofAccessory; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'rack', label: 'Rack' },
  { id: 'light_bar', label: 'LED Bar' },
  { id: 'cargo_box', label: 'Cargo' },
];

export const DOOR_OPTIONS: Array<{ id: DoorStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'carbon_trim', label: 'Carbon' },
  { id: 'wide_blade', label: 'Aero' },
];

export const MIRROR_OPTIONS: Array<{ id: MirrorStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'aero', label: 'Aero' },
  { id: 'carbon', label: 'Carbon' },
];

export const FENDER_OPTIONS: Array<{ id: FenderStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'flared', label: 'Flared' },
  { id: 'widebody', label: 'Widebody' },
];

export const GRILLE_OPTIONS: Array<{ id: GrilleStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'blackout', label: 'Blackout' },
];

export const HEADLIGHT_OPTIONS: Array<{ id: HeadlightStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'halo', label: 'Halo' },
  { id: 'yellow_gt', label: 'GT Yellow' },
  { id: 'smoked', label: 'Smoked' },
];

export const TAILLIGHT_OPTIONS: Array<{ id: TaillightStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'smoked', label: 'Smoked' },
  { id: 'clear', label: 'Clear' },
];

export const EXHAUST_OPTIONS: Array<{ id: ExhaustStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'dual_chrome', label: 'Dual' },
  { id: 'quad_sport', label: 'Quad' },
  { id: 'titanium_burn', label: 'Titanium' },
];

export const STEERING_WHEEL_OPTIONS: Array<{ id: SteeringWheelStyle; label: string }> = [
  { id: 'stock', label: 'Stock' },
  { id: 'sport', label: 'Sport' },
  { id: 'flat_bottom', label: 'Flat' },
  { id: 'wood', label: 'Wood' },
];

export const DASHBOARD_OPTIONS: Array<{ id: DashboardStyle; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'digital', label: 'Digital' },
  { id: 'carbon', label: 'Carbon' },
  { id: 'classic', label: 'Classic' },
];

export type UpgradeKey = 'engineLevel' | 'brakeLevel' | 'suspensionLevel' | 'gripLevel';

export const UPGRADE_META: Array<{ key: UpgradeKey; label: string; short: string }> = [
  { key: 'engineLevel', label: 'Engine & Power', short: 'ENG' },
  { key: 'brakeLevel', label: 'Brakes', short: 'BRK' },
  { key: 'suspensionLevel', label: 'Suspension', short: 'SUS' },
  { key: 'gripLevel', label: 'Grip & Tyres', short: 'GRP' },
];

export function createDefaultCustomization(paintHex = ''): VehicleCustomization {
  return {
    paintHex,
    paintFinish: 'metallic',
    rimColor: '',
    rimStyle: 'stock',
    rimSize: 1.0,
    tireStyle: 'street',
    tyreCompound: 'street',
    windowTint: 'clear',
    spoilerStyle: 'stock',
    decal: 'none',
    frontBumper: 'stock',
    rearBumper: 'stock',
    hoodStyle: 'stock',
    roofAccessory: 'none',
    doorStyle: 'stock',
    mirrorStyle: 'stock',
    fenderStyle: 'stock',
    grilleStyle: 'stock',
    headlightStyle: 'stock',
    taillightStyle: 'stock',
    exhaustStyle: 'stock',
    interiorColor: '#1f242d',
    steeringWheelStyle: 'stock',
    dashboardStyle: 'standard',
    plateText: 'RRM 01',
    rideHeight: 0,
    engineLevel: 0,
    brakeLevel: 0,
    suspensionLevel: 0,
    gripLevel: 0,
  };
}

function pick<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val) ? (val as T) : fallback;
}

export function sanitizeCustomization(raw: unknown, fallbackPaint = ''): VehicleCustomization {
  const def = createDefaultCustomization(fallbackPaint);
  if (!raw || typeof raw !== 'object') return def;
  const s = raw as Partial<VehicleCustomization>;

  const validPaint = typeof s.paintHex === 'string' && (s.paintHex === '' || /^#[0-9a-fA-F]{6}$/.test(s.paintHex));
  const validRim = typeof s.rimColor === 'string' && (s.rimColor === '' || /^#[0-9a-fA-F]{6}$/.test(s.rimColor));
  const validInt = typeof s.interiorColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.interiorColor);
  const clampLvl = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(3, Math.floor(v))) : 0);
  const clampNum = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;
  const safePlate =
    typeof s.plateText === 'string'
      ? s.plateText.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 10).trim() || 'RRM 01'
      : 'RRM 01';

  return {
    paintHex: validPaint ? s.paintHex! : fallbackPaint,
    paintFinish: pick(s.paintFinish, ['glossy', 'metallic', 'matte', 'satin', 'chrome'] as const, def.paintFinish),
    rimColor: validRim ? s.rimColor! : '',
    rimStyle: pick(s.rimStyle, ['stock', 'multi_spoke', 'deep_dish', 'mesh', 'aero'] as const, 'stock'),
    rimSize: clampNum(s.rimSize, 0.92, 1.12, 1.0),
    tireStyle: pick(s.tireStyle, ['street', 'sport', 'offroad', 'whitewall'] as const, 'street'),
    tyreCompound: pick(s.tyreCompound, ['street', 'sport', 'offroad'] as const, def.tyreCompound),
    windowTint: pick(s.windowTint, ['clear', 'smoke', 'dark'] as const, def.windowTint),
    spoilerStyle: pick(s.spoilerStyle, ['stock', 'none', 'lip', 'gt_wing'] as const, 'stock'),
    decal: pick(
      s.decal,
      ['none', 'racing_stripe', 'dual_stripe', 'side_band', 'livery_sport', 'hood_accent'] as const,
      'none'
    ),
    frontBumper: pick(s.frontBumper, ['stock', 'sport', 'aggressive', 'rally'] as const, 'stock'),
    rearBumper: pick(s.rearBumper, ['stock', 'sport', 'aggressive', 'rally'] as const, 'stock'),
    hoodStyle: pick(s.hoodStyle, ['stock', 'vented', 'scoop', 'carbon'] as const, 'stock'),
    roofAccessory: pick(s.roofAccessory, ['none', 'rack', 'light_bar', 'cargo_box'] as const, 'none'),
    doorStyle: pick(s.doorStyle, ['stock', 'carbon_trim', 'wide_blade'] as const, 'stock'),
    mirrorStyle: pick(s.mirrorStyle, ['stock', 'aero', 'carbon'] as const, 'stock'),
    fenderStyle: pick(s.fenderStyle, ['stock', 'flared', 'widebody'] as const, 'stock'),
    grilleStyle: pick(s.grilleStyle, ['stock', 'mesh', 'blackout'] as const, 'stock'),
    headlightStyle: pick(s.headlightStyle, ['stock', 'halo', 'yellow_gt', 'smoked'] as const, 'stock'),
    taillightStyle: pick(s.taillightStyle, ['stock', 'smoked', 'clear'] as const, 'stock'),
    exhaustStyle: pick(s.exhaustStyle, ['stock', 'dual_chrome', 'quad_sport', 'titanium_burn'] as const, 'stock'),
    interiorColor: validInt ? s.interiorColor! : '#1f242d',
    steeringWheelStyle: pick(s.steeringWheelStyle, ['stock', 'sport', 'flat_bottom', 'wood'] as const, 'stock'),
    dashboardStyle: pick(s.dashboardStyle, ['standard', 'digital', 'carbon', 'classic'] as const, 'standard'),
    plateText: safePlate,
    rideHeight: clampNum(s.rideHeight, -0.05, 0.08, 0),
    engineLevel: clampLvl(s.engineLevel),
    brakeLevel: clampLvl(s.brakeLevel),
    suspensionLevel: clampLvl(s.suspensionLevel),
    gripLevel: clampLvl(s.gripLevel),
  };
}

/**
 * Computes fair RC upgrade cost scaled smoothly by vehicle price bracket.
 * Starters have affordable 3,500–9,500 RC tiers so players can customize early with 50,000 RC.
 */
export function getUpgradeCost(spec: VehicleSpecs, nextLevel: number): number {
  const tierBase = Math.max(3500, Math.min(95000, Math.round(spec.price * 0.045 + 3500)));
  const mult = nextLevel === 1 ? 1.0 : nextLevel === 2 ? 1.75 : 2.8;
  return Math.round((tierBase * mult) / 500) * 500;
}

/**
 * Returns a derived VehicleSpecs reflecting genuine saved performance upgrades & tyre compound.
 * Does NOT mutate the base spec object.
 */
export function applyUpgradesToSpec(spec: VehicleSpecs, custom: VehicleCustomization | undefined | null): VehicleSpecs {
  if (!custom) return spec;
  const eng = custom.engineLevel || 0;
  const brk = custom.brakeLevel || 0;
  const sus = custom.suspensionLevel || 0;
  const grp = custom.gripLevel || 0;
  const tyre = custom.tyreCompound || 'street';

  if (eng === 0 && brk === 0 && sus === 0 && grp === 0 && tyre === 'street') {
    return spec;
  }

  const gripBonus = tyre === 'sport' ? 0.065 : tyre === 'offroad' ? 0.025 : 0;
  const offroadBonus = tyre === 'offroad' ? 1.6 : tyre === 'sport' ? -0.35 : 0;

  return {
    ...spec,
    horsepower: Math.round(spec.horsepower * (1 + eng * 0.065)),
    topSpeedKmh: Math.round(spec.topSpeedKmh * (1 + eng * 0.032)),
    accelZeroToHundred: Math.max(1.8, +(spec.accelZeroToHundred * (1 - eng * 0.055)).toFixed(1)),
    brakingRating: Math.min(10, +(spec.brakingRating + brk * 0.55).toFixed(1)),
    handlingRating: Math.min(10, +(spec.handlingRating + grp * 0.45 + sus * 0.28).toFixed(1)),
    offroadRating: Math.max(1, Math.min(10, +(spec.offroadRating + offroadBonus + sus * 0.22).toFixed(1))),
    maxForce: spec.maxForce * (1 + eng * 0.072),
    brakeForce: spec.brakeForce * (1 + brk * 0.085),
    grip: spec.grip * (1 + grp * 0.055 + gripBonus),
    steerSpeed: spec.steerSpeed * (1 + sus * 0.045 + grp * 0.025),
    suspensionStiffness: spec.suspensionStiffness * (1 + sus * 0.09),
  };
}
