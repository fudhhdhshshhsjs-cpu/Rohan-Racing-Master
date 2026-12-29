export type VehicleCategory = 'car' | 'motorcycle';

export type CarArchetype =
  | 'mini_hatch'
  | 'tall_hatch'
  | 'sport_hatch'
  | 'compact_suv'
  | 'rugged_suv'
  | 'full_suv'
  | 'sedan'
  | 'sport_sedan'
  | 'supercar'
  | 'hypercar';

export type BikeArchetype = 'commuter' | 'naked' | 'cruiser' | 'superbike';

export type RacingMode = 'dirt' | 'snow' | 'highway';

export type ScreenState =
  | 'home'
  | 'mode_select'
  | 'map_select'
  | 'free_roam_select'
  | 'garage'
  | 'settings'
  | 'racing'
  | 'paused'
  | 'results'
  | 'exited';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type ControlScheme = 'wasd' | 'arrows' | 'both';
export type CameraViewMode = 'chase_far' | 'chase_close' | 'cockpit' | 'hood';
export type AiDifficulty = 'easy' | 'normal' | 'hard' | 'expert' | 'professional';
export type FpsLimit = 30 | 60 | 90 | 120 | 0; // 0 = unlimited / native refresh
export type PaintFinish = 'glossy' | 'metallic' | 'matte' | 'satin' | 'chrome';
export type TyreCompound = 'street' | 'sport' | 'offroad';
export type TireStyle = 'street' | 'sport' | 'offroad' | 'whitewall';
export type RimStyle = 'stock' | 'multi_spoke' | 'deep_dish' | 'mesh' | 'aero';
export type WindowTint = 'clear' | 'smoke' | 'dark';
export type SpoilerOverride = 'stock' | 'none' | 'lip' | 'gt_wing';
export type DecalStyle = 'none' | 'racing_stripe' | 'dual_stripe' | 'side_band' | 'livery_sport' | 'hood_accent';
export type BumperStyle = 'stock' | 'sport' | 'aggressive' | 'rally';
export type HoodStyle = 'stock' | 'vented' | 'scoop' | 'carbon';
export type RoofAccessory = 'none' | 'rack' | 'light_bar' | 'cargo_box';
export type DoorStyle = 'stock' | 'carbon_trim' | 'wide_blade';
export type MirrorStyle = 'stock' | 'aero' | 'carbon';
export type FenderStyle = 'stock' | 'flared' | 'widebody';
export type GrilleStyle = 'stock' | 'mesh' | 'blackout';
export type HeadlightStyle = 'stock' | 'halo' | 'yellow_gt' | 'smoked';
export type TaillightStyle = 'stock' | 'smoked' | 'clear';
export type ExhaustStyle = 'stock' | 'dual_chrome' | 'quad_sport' | 'titanium_burn';
export type SteeringWheelStyle = 'stock' | 'sport' | 'flat_bottom' | 'wood';
export type DashboardStyle = 'standard' | 'digital' | 'carbon' | 'classic';

export interface VehicleCustomization {
  paintHex: string; // '' = factory default
  paintFinish: PaintFinish;
  rimColor: string; // '' = factory default
  rimStyle?: RimStyle;
  rimSize?: number; // 0.92..1.12
  tireStyle?: TireStyle;
  tyreCompound: TyreCompound;
  windowTint: WindowTint;
  spoilerStyle: SpoilerOverride;
  decal: DecalStyle;
  frontBumper?: BumperStyle;
  rearBumper?: BumperStyle;
  hoodStyle?: HoodStyle;
  roofAccessory?: RoofAccessory;
  doorStyle?: DoorStyle;
  mirrorStyle?: MirrorStyle;
  fenderStyle?: FenderStyle;
  grilleStyle?: GrilleStyle;
  headlightStyle?: HeadlightStyle;
  taillightStyle?: TaillightStyle;
  exhaustStyle?: ExhaustStyle;
  interiorColor?: string;
  steeringWheelStyle?: SteeringWheelStyle;
  dashboardStyle?: DashboardStyle;
  plateText?: string;
  rideHeight?: number; // -0.05..+0.08 meters
  engineLevel: number; // 0..3
  brakeLevel: number; // 0..3
  suspensionLevel: number; // 0..3
  gripLevel: number; // 0..3
}

export interface VehicleDimensions {
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelBase: number;
  groundClearance: number;
}

export interface VehicleSpecs {
  id: string;
  brand: string;
  model: string;
  name: string;
  category: VehicleCategory;
  archetype: CarArchetype | BikeArchetype;
  price: number; // 0 = starting owned vehicle
  starter: boolean;
  defaultColor: string;
  secondaryColor?: string;
  accentColor?: string;
  yearLabel: string;
  // Real-world inspired specs
  horsepower: number;
  weightKg: number;
  topSpeedKmh: number;
  accelZeroToHundred: number; // seconds
  brakingRating: number; // 1 - 10
  handlingRating: number; // 1 - 10
  offroadRating: number; // 1 - 10
  drivetrain: 'FWD' | 'RWD' | 'AWD' | '4WD' | 'Chain' | 'Shaft';
  cylinders: number; // for audio pitch/character
  // Visual detail flags
  spoiler?: 'none' | 'lip' | 'gt_wing' | 'swan_neck';
  quadExhaust?: boolean;
  roofRack?: boolean;
  bullbar?: boolean;
  spareWheel?: boolean;
  sideIntakes?: boolean;
  splitHeadlight?: boolean;
  dimensions: VehicleDimensions;
  // Physics derived params
  maxForce: number;
  brakeForce: number;
  grip: number;
  dragCoeff: number;
  steerSpeed: number;
  suspensionStiffness: number;
  description: string;
}

export interface MapDef {
  id: string;
  mode: RacingMode;
  name: string;
  subtitle: string;
  surfaceType: 'dirt' | 'snow' | 'asphalt';
  lengthMeters: number;
  laps: number;
  roadWidth: number;
  gripMultiplier: number;
  rollingResistance: number;
  bumpiness: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  rewards: [number, number, number, number]; // 1st, 2nd, 3rd, 4th+
  freeRoamBonusLabel: string;
  trafficCount: number;
  aiCount: number;
  timeOfDay: 'day' | 'golden' | 'overcast' | 'night';
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  terrainColor: string;
  roadColor: string;
  lineColor: string;
  weatherParticles: 'none' | 'dust' | 'snow';
  propTheme: 'canyon' | 'forest' | 'quarry' | 'alpine' | 'fjord' | 'switchback' | 'coast' | 'desert' | 'ringway';
  // Closed loop control points in XZ plane (scaled to realistic track size)
  controlPoints: Array<[number, number, number]>;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  resolutionScale: number; // 0.5, 0.75, 1.0
  shadowQuality: ShadowQuality;
  motionBlur: boolean;
  adaptiveQuality: boolean;
  fpsLimit: FpsLimit;
  masterVolume: number; // 0..1
  sfxEnabled: boolean;
  sfxVolume: number; // 0..1
  musicEnabled: boolean;
  musicVolume: number; // 0..1
  controlScheme: ControlScheme;
  steeringSensitivity: number; // 0.5..1.5
  touchSensitivity: number; // 0.6..1.4
  steeringAssist: boolean;
  aiDifficulty: AiDifficulty;
  cameraDistance: number; // 0.8..1.3
  cameraFov: number; // 55..80
  cameraShake: boolean;
  cameraView: CameraViewMode;
  showFps: boolean;
}

export interface SaveHistoryEntry {
  id: string;
  mapId: string;
  mapName: string;
  mode: RacingMode;
  position: number;
  totalRacers: number;
  timeSeconds: number;
  creditsEarned: number;
  vehicleId: string;
  vehicleName: string;
  category: VehicleCategory;
  completedAt: string;
}

export interface StorageStatus {
  engine: 'indexeddb' | 'localstorage' | 'unavailable';
  available: boolean;
  lastSavedAt: string | null;
  lastError: string | null;
}

export interface SaveData {
  version: number;
  credits: number;
  ownedVehicleIds: string[];
  purchasedCarIds: string[];
  purchasedMotorcycleIds: string[];
  selectedVehicleId: string;
  paintOverrides: Record<string, string>;
  customizations: Record<string, VehicleCustomization>;
  bestTimes: Record<string, number>;
  racesWon: number;
  racesCompleted: number;
  raceResults: SaveHistoryEntry[];
  totalDistanceKm: number;
  lastSavedAt: string | null;
  settings: GameSettings;
}

export interface StandingEntry {
  id: string;
  name: string;
  vehicleName: string;
  category: VehicleCategory;
  isPlayer: boolean;
  position: number;
  finished: boolean;
  finishTime: number;
  distanceProgress: number;
  lap: number;
  color: string;
}

export interface RaceResult {
  mapId: string;
  mapName: string;
  mode: RacingMode;
  position: number;
  totalRacers: number;
  timeSeconds: number;
  bestTimeSeconds: number | null;
  isNewBest: boolean;
  creditsEarned: number;
  playerVehicleName: string;
  category: VehicleCategory;
  standings: StandingEntry[];
}

export interface MinimapPoint {
  x: number;
  z: number;
}

export interface MinimapRacer {
  x: number;
  z: number;
  isPlayer: boolean;
  color: string;
}

export interface VehicleDamageSummary {
  overallPct: number; // 0..100
  front: number; // 0..1
  rear: number;
  left: number;
  right: number;
  windshield: number;
  flWheel: number;
  frWheel: number;
  rlWheel: number;
  rrWheel: number;
  engineDamaged: boolean;
  engineDisabled?: boolean;
  respawnCountdown?: number; // >0 while displaying ENGINE DAMAGE 5s countdown
}

export interface HudSnapshot {
  speedKmh: number;
  maxSpeedKmh: number;
  rpmRatio: number;
  gear: number | 'R' | 'N';
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  raceTime: number;
  countdown: number; // 3, 2, 1, 0 = GO, -1 = active
  wrongWay: boolean;
  drifting: boolean;
  driftScore: number;
  fps: number;
  isFreeRoam: boolean;
  mode: RacingMode;
  mapName: string;
  vehicleCategory: VehicleCategory;
  vehicleName: string;
  surfaceName: string;
  motionBlurIntensity: number; // 0..1 (>60 km/h)
  gpuMotionBlurActive?: boolean;
  distanceKm: number;
  freeRoamCreditsEarned: number;
  minimapRacers: MinimapRacer[];
  standings: StandingEntry[];
  leanAngleDeg: number;
  damage?: VehicleDamageSummary;
  nitro?: number; // 0..100
  nitroActive?: boolean;
  nitroArmed?: boolean;
  inMud?: boolean;
  mudLevel?: number; // 0..1 accumulated on body
  airborne?: boolean;
  engineRespawnTimer?: number; // >0 => show ENGINE DAMAGE countdown
  aiDifficulty?: AiDifficulty;
}
