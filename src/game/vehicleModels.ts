import * as THREE from 'three';
import { CarArchetype, BikeArchetype, VehicleCustomization, VehicleSpecs } from './types';
import { ProceduralTextureSet } from './textures';
import { createVolumetricBeamMaterial } from './rendering';
import { CarProfileSpec, getCarProfile } from './carProfiles';
import { computeDamagePenalties, DetachedPartId, VehicleDamageState } from './damage';
import {
  buildAeroMirrorShell,
  buildAirfoilWingBlade,
  buildCabinPillarStrut,
  buildCurvedDoorSkin,
  buildCurvedHoodPanel,
  buildCurvedHoodStripe,
  buildCurvedLightLens,
  buildCurvedRoofStripe,
  buildFenderFlareLip,
  buildSculptedBodyShell,
  buildSculptedGlasshouse,
  buildSculptedRoofCap,
  buildWheelWellLiner,
  buildWraparoundBumperArc,
  computeCarBodyMetrics,
  sampleBodyHalfWidth,
  sampleCabinStation,
  sampleDeckSurfaceY,
  sampleFasciaMount,
} from './carGeometry';
import {
  buildArticulatedRider,
  createCurvedWindscreenGeo,
  createNakedShroudGeo,
  createSculptedNoseFairingGeo,
  createSculptedSeatGeo,
  createSculptedTailGeo,
  createSideFairingGeo,
  createSweptHandlebarGeo,
} from './bikeGeometry';

export type VehicleLod = 'hero' | 'ai' | 'traffic';
export type VehicleLightingMode = 'day' | 'dusk' | 'night';

export interface DetachedPartPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  size: THREE.Vector3;
  colorHex: number;
  emissiveHex?: number;
}

export interface VehicleRig {
  root: THREE.Group; // Positioned flush on ground y=0, facing -Z
  bodyPivot: THREE.Group; // Receives suspension pitch/roll (cars) or lean angle (bikes)
  steerPivots: THREE.Group[]; // Front wheel steering pivots (or handlebar fork for bike)
  wheels: THREE.Object3D[]; // Rotating wheel assemblies
  brakeLights: THREE.MeshStandardMaterial[];
  paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>;
  detailGroup: THREE.Group; // Fine accents hidden automatically when vehicle is far (>75m)
  beamGroup: THREE.Group; // Volumetric headlight beams + road light pools (night/dusk)
  riderGroup?: THREE.Group; // Articulated motorcycle rider for dynamic lean/tuck animation
  cockpitEyeLocal: [number, number, number]; // Driver/rider eye offset inside vehicle local space
  setColor: (hex: string) => void;
  setBraking: (on: boolean) => void;
  setDetailLevel: (near: boolean) => void;
  setHeadlightBeams: (on: boolean) => void;
  setLightingMode: (mode: VehicleLightingMode) => void;
  applyCustomization: (custom: VehicleCustomization | undefined) => void;
  setMudLevel: (level: number) => void;
  setWheelDroop: (droop: number) => void;
  setWheelOffsets?: (fl: number, fr: number, rl: number, rr: number) => void;
  setOpenState?: (open: { doors?: boolean; hood?: boolean; trunk?: boolean }) => void;
  updateOpenAnimation?: (dt: number) => void;
  updateRiderPose?: (steerAngle: number, leanAngle: number, weightTransfer: number) => void;
  getRiderFitPoints?: () => {
    leftHand: THREE.Vector3;
    rightHand: THREE.Vector3;
    leftGrip: THREE.Vector3;
    rightGrip: THREE.Vector3;
    leftFoot: THREE.Vector3;
    rightFoot: THREE.Vector3;
    leftPeg: THREE.Vector3;
    rightPeg: THREE.Vector3;
    hipY: number;
    seatTopY: number;
  };
  getPartWorldPose: (partId: DetachedPartId) => DetachedPartPose | null;
  updateCockpit: (steerAngle: number, speedKmh: number, maxSpeedKmh: number, rpmRatio: number, warnOn: boolean) => void;
  applyDamage: (damage: VehicleDamageState, time: number) => void;
  resetDamage: () => void;
  dispose: () => void;
}

interface SharedMaterials {
  trimDark: THREE.MeshStandardMaterial;
  trimMatte: THREE.MeshStandardMaterial;
  wheelWell: THREE.MeshBasicMaterial;
  carbon: THREE.MeshStandardMaterial;
  glassHero: THREE.MeshPhysicalMaterial;
  glassAi: THREE.MeshPhysicalMaterial;
  glassSimple: THREE.MeshStandardMaterial;
  mirrorGlass: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  brushedMetal: THREE.MeshStandardMaterial;
  exhaustInner: THREE.MeshBasicMaterial;
  rimLight: THREE.MeshStandardMaterial;
  rimDark: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  disc: THREE.MeshStandardMaterial;
  suspensionCoil: THREE.MeshStandardMaterial;
  headlightHousing: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  amberSignal: THREE.MeshStandardMaterial;
  drl: THREE.MeshBasicMaterial;
  plate: THREE.MeshStandardMaterial;
  dashScreen: THREE.MeshBasicMaterial;
  dashGauge: THREE.MeshStandardMaterial;
  interiorDark: THREE.MeshStandardMaterial;
  interiorSeat: THREE.MeshStandardMaterial;
  shadow: THREE.MeshBasicMaterial;
  goldFork: THREE.MeshStandardMaterial;
  engine: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  suit: THREE.MeshStandardMaterial;
  riderJacket: THREE.MeshStandardMaterial;
  riderPants: THREE.MeshStandardMaterial;
  riderSkin: THREE.MeshStandardMaterial;
  riderGlove: THREE.MeshStandardMaterial;
  riderBoot: THREE.MeshStandardMaterial;
  visor: THREE.MeshStandardMaterial;
  brakeOff: THREE.MeshStandardMaterial;
  brakeOn: THREE.MeshStandardMaterial;
  trafficBrake: THREE.MeshStandardMaterial;
  beamMat: THREE.ShaderMaterial;
  lightPoolMat: THREE.MeshBasicMaterial;
}

let cachedMats: SharedMaterials | null = null;
let cachedTexRef: ProceduralTextureSet | null = null;

function getSharedMaterials(textures: ProceduralTextureSet, isSoftwareGl: boolean): SharedMaterials {
  if (cachedMats && cachedTexRef === textures) return cachedMats;
  cachedTexRef = textures;
  cachedMats = {
    trimDark: new THREE.MeshStandardMaterial({ color: 0x1a1f27, metalness: 0.1, roughness: 0.72, envMapIntensity: 0.18 }),
    trimMatte: new THREE.MeshStandardMaterial({ color: 0x14171d, metalness: 0.02, roughness: 0.92, envMapIntensity: 0.08 }),
    wheelWell: new THREE.MeshBasicMaterial({ color: 0x07090d }),
    carbon: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      normalMap: textures.carbonNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      metalness: 0.34,
      roughness: 0.24,
      envMapIntensity: 1.15,
    }),
    glassHero: new THREE.MeshPhysicalMaterial({
      color: 0x102238,
      metalness: 0.18,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
      transparent: true,
      opacity: isSoftwareGl ? 0.56 : 0.5,
      depthWrite: false,
      envMapIntensity: 1.85,
    }),
    glassAi: new THREE.MeshPhysicalMaterial({
      color: 0x11243a,
      metalness: 0.22,
      roughness: 0.06,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      envMapIntensity: 1.5,
    }),
    glassSimple: new THREE.MeshStandardMaterial({
      color: 0x14243a,
      metalness: 0.72,
      roughness: 0.08,
      envMapIntensity: 1.45,
    }),
    mirrorGlass: new THREE.MeshStandardMaterial({
      color: 0xe2eef8,
      metalness: 1.0,
      roughness: 0.03,
      envMapIntensity: 2.2,
    }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf4f7fb, metalness: 0.98, roughness: 0.07, envMapIntensity: 2.05 }),
    brushedMetal: new THREE.MeshStandardMaterial({ color: 0x9aa5b4, metalness: 0.88, roughness: 0.31, envMapIntensity: 1.35 }),
    exhaustInner: new THREE.MeshBasicMaterial({ color: 0x050608 }),
    rimLight: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      map: textures.alloyRimMap,
      metalness: 0.9,
      roughness: 0.18,
      envMapIntensity: 1.5,
    }),
    rimDark: new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      map: textures.alloyRimMap,
      metalness: 0.86,
      roughness: 0.24,
      envMapIntensity: 1.35,
    }),
    tire: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.tireTreadMap,
      normalMap: textures.tireTreadNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      metalness: 0.01,
      roughness: 0.94,
      envMapIntensity: 0.05,
    }),
    disc: new THREE.MeshStandardMaterial({
      map: textures.brakeDiscMap,
      metalness: 0.9,
      roughness: 0.22,
      envMapIntensity: 1.3,
    }),
    suspensionCoil: new THREE.MeshStandardMaterial({
      color: 0xd97706,
      metalness: 0.65,
      roughness: 0.3,
      envMapIntensity: 0.8,
    }),
    headlightHousing: new THREE.MeshStandardMaterial({ color: 0x11151d, metalness: 0.6, roughness: 0.32, envMapIntensity: 0.9 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.headlightMap,
      emissive: 0xdbeafe,
      emissiveMap: textures.headlightMap,
      emissiveIntensity: 1.4,
      roughness: 0.05,
      metalness: 0.25,
      envMapIntensity: 1.6,
    }),
    amberSignal: new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.5,
      roughness: 0.2,
      envMapIntensity: 0.6,
    }),
    drl: new THREE.MeshBasicMaterial({ color: 0xf8fbff }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.1, envMapIntensity: 0.25 }),
    dashScreen: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    dashGauge: new THREE.MeshStandardMaterial({
      map: textures.dashboardGaugeMap,
      emissiveMap: textures.dashboardGaugeMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.72,
      roughness: 0.35,
      metalness: 0.1,
      envMapIntensity: 0.2,
    }),
    interiorDark: new THREE.MeshStandardMaterial({
      color: 0x181c23,
      metalness: 0.06,
      roughness: 0.86,
      envMapIntensity: 0.12,
    }),
    interiorSeat: new THREE.MeshStandardMaterial({
      color: 0xd0d4dc,
      map: textures.interiorLeatherMap,
      metalness: 0.03,
      roughness: 0.82,
      envMapIntensity: 0.08,
    }),
    shadow: new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    }),
    goldFork: new THREE.MeshStandardMaterial({ color: 0xdfb13e, metalness: 0.92, roughness: 0.17, envMapIntensity: 1.65 }),
    engine: new THREE.MeshStandardMaterial({ color: 0x454e5e, metalness: 0.82, roughness: 0.36, envMapIntensity: 1.25 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x1d2129, metalness: 0.03, roughness: 0.88, envMapIntensity: 0.08 }),
    suit: new THREE.MeshStandardMaterial({ color: 0x262c38, roughness: 0.62, metalness: 0.08, envMapIntensity: 0.15 }),
    riderJacket: new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.64, metalness: 0.06, envMapIntensity: 0.14 }),
    riderPants: new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.76, metalness: 0.04, envMapIntensity: 0.08 }),
    riderSkin: new THREE.MeshStandardMaterial({ color: 0xc68b59, roughness: 0.62, metalness: 0.0, envMapIntensity: 0.08 }),
    riderGlove: new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.56, metalness: 0.08, envMapIntensity: 0.16 }),
    riderBoot: new THREE.MeshStandardMaterial({ color: 0x23201e, roughness: 0.52, metalness: 0.12, envMapIntensity: 0.2 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x0b1628, metalness: 0.88, roughness: 0.05, envMapIntensity: 2.0 }),
    brakeOff: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.taillightMap,
      emissive: 0xef4444,
      emissiveMap: textures.taillightMap,
      emissiveIntensity: 0.72,
      roughness: 0.14,
      envMapIntensity: 0.8,
    }),
    brakeOn: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.taillightMap,
      emissive: 0xff2222,
      emissiveMap: textures.taillightMap,
      emissiveIntensity: 2.7,
      roughness: 0.08,
      envMapIntensity: 0.9,
    }),
    trafficBrake: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.taillightMap,
      emissive: 0xef4444,
      emissiveMap: textures.taillightMap,
      emissiveIntensity: 0.82,
      roughness: 0.18,
    }),
    beamMat: createVolumetricBeamMaterial(0xfff5dc, 0.125),
    lightPoolMat: new THREE.MeshBasicMaterial({
      map: textures.lightPoolMap,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.72,
    }),
  };
  return cachedMats;
}

const sharedGeoCache = new Map<string, THREE.BufferGeometry>();
const sharedCaliperMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getCachedGeo(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geo = sharedGeoCache.get(key);
  if (!geo) {
    geo = create();
    geo.userData.shared = true;
    sharedGeoCache.set(key, geo);
  }
  return geo;
}

function getCaliperMat(hex: string): THREE.MeshStandardMaterial {
  const key = hex || '#E53935';
  let m = sharedCaliperMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(key), roughness: 0.28, metalness: 0.4 });
    sharedCaliperMatCache.set(key, m);
  }
  return m;
}

function extrudeSideProfile(shape: THREE.Shape, width: number, bevel: number, bevelSegs: number): THREE.ExtrudeGeometry {
  const depth = Math.max(0.18, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSegs > 0,
    bevelSegments: bevelSegs,
    curveSegments: 10,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createWheel(
  radius: number,
  width: number,
  spokeCount: number,
  rimMat: THREE.Material,
  mats: SharedMaterials,
  caliperHex: string,
  lod: VehicleLod,
  isBike = false
): { assembly: THREE.Group; spinGroup: THREE.Group } {
  const assembly = new THREE.Group();
  const spinGroup = new THREE.Group();
  assembly.add(spinGroup);

  const qR = Math.round(radius * 100);
  const qW = Math.round(width * 100);
  const detailed = lod !== 'traffic';
  const segs = lod === 'hero' ? 22 : lod === 'ai' ? 16 : 12;

  // Rounded LatheGeometry tire sidewall on BOTH hero & AI vehicles!
  const tireGeo = getCachedGeo(`tire3_${qR}_${qW}_${detailed ? 1 : 0}_${isBike ? 1 : 0}`, () => {
    if (detailed) {
      const innerR = radius * 0.63;
      const hw = width / 2;
      const sh = width * 0.16;
      const pts = [
        new THREE.Vector2(innerR, -hw + sh),
        new THREE.Vector2(radius * 0.89, -hw),
        new THREE.Vector2(radius, -hw + sh),
        new THREE.Vector2(radius, hw - sh),
        new THREE.Vector2(radius * 0.89, hw),
        new THREE.Vector2(innerR, hw - sh),
        new THREE.Vector2(innerR, -hw + sh),
      ];
      const g = new THREE.LatheGeometry(pts, lod === 'hero' ? 22 : 16);
      g.rotateZ(Math.PI / 2);
      return g;
    }
    const g = new THREE.CylinderGeometry(radius, radius, width, segs);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  spinGroup.add(new THREE.Mesh(tireGeo, mats.tire));

  const innerR = radius * 0.65;
  const rimBarrelGeo = getCachedGeo(`rim3_${qR}_${qW}_${segs}`, () => {
    const g = new THREE.CylinderGeometry(innerR, innerR, width * 0.74, segs);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  spinGroup.add(new THREE.Mesh(rimBarrelGeo, mats.trimMatte));

  // Machined alloy outer lip ring
  const lipGeo = getCachedGeo(`rlip_${qR}_${qW}`, () => {
    const g = new THREE.TorusGeometry(innerR * 0.96, Math.max(0.014, radius * 0.042), 6, segs);
    g.rotateY(Math.PI / 2);
    return g;
  });
  const lip = new THREE.Mesh(lipGeo, rimMat);
  if (!isBike) lip.position.x = width * 0.36;
  spinGroup.add(lip);

  // Center lock / hub cap with chrome lug ring
  const hubGeo = getCachedGeo(`hub3_${qR}_${qW}`, () => {
    const g = new THREE.CylinderGeometry(radius * 0.16, radius * 0.19, width * 0.88, 10);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  spinGroup.add(new THREE.Mesh(hubGeo, mats.chrome));

  if (detailed) {
    // Detailed split/twin alloy spokes
    const spokeBars = Math.min(6, Math.max(4, Math.ceil(spokeCount / 2)));
    const spokeGeo = getCachedGeo(`spoke3_${qR}_${qW}`, () =>
      new THREE.BoxGeometry(width * 0.12, innerR * 1.9, Math.max(0.022, radius * 0.085))
    );
    for (let i = 0; i < spokeBars; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i / spokeBars) * Math.PI;
      if (!isBike) spoke.position.x = width * 0.34;
      spinGroup.add(spoke);
    }

    // Lug bolts (hero & AI)
    if (!isBike) {
      const lugGeo = getCachedGeo(`lug_${qR}`, () => {
        const g = new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6);
        g.rotateZ(Math.PI / 2);
        return g;
      });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const lug = new THREE.Mesh(lugGeo, mats.chrome);
        lug.position.set(width * 0.42, Math.sin(a) * radius * 0.22, Math.cos(a) * radius * 0.22);
        spinGroup.add(lug);
      }
    }

    // Drilled brake rotor disc & painted multi-piston caliper (BOTH player AND AI!)
    const discGeo = getCachedGeo(`disc3_${qR}`, () => {
      const g = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.028, 16);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    const disc = new THREE.Mesh(discGeo, mats.disc);
    disc.position.x = isBike ? width * 0.54 : width * 0.1;
    spinGroup.add(disc);

    const cal = new THREE.Mesh(
      getCachedGeo(`cal3_${qR}`, () => new THREE.BoxGeometry(0.082, radius * 0.34, radius * 0.2)),
      getCaliperMat(caliperHex)
    );
    cal.position.set(isBike ? width * 0.54 : width * 0.16, radius * 0.24, -radius * 0.29);
    assembly.add(cal);
  }

  return { assembly, spinGroup };
}

interface CockpitHandles {
  steeringPivot: THREE.Group;
  rpmBar: THREE.Mesh;
  speedBar: THREE.Mesh;
  warnLight: THREE.Mesh;
  rpmMat: THREE.MeshBasicMaterial;
  warnMat: THREE.MeshBasicMaterial;
  speedMat: THREE.MeshBasicMaterial;
  seatMat?: THREE.MeshStandardMaterial;
  dashMatLocal?: THREE.MeshStandardMaterial;
  swRimMat?: THREE.MeshStandardMaterial;
  swTopMark?: THREE.Mesh;
  swRim?: THREE.Mesh;
  dashStripMat?: THREE.MeshStandardMaterial;
}

function makePlateCanvasTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 58);
  // Subtle blue country strip on left
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(6, 6, 22, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IN', 17, 46);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || 'RRM 01').slice(0, 10), 140, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function addCarInterior(
  detailGroup: THREE.Group,
  arch: CarArchetype,
  L: number,
  W: number,
  H: number,
  gc: number,
  cabinWidth: number,
  mats: SharedMaterials,
  isHero: boolean
): CockpitHandles | null {
  const floorY = gc + 0.16;
  const beltY = gc + (H - gc) * 0.52;
  const isLow = arch === 'supercar' || arch === 'hypercar';
  const isSuv = arch === 'rugged_suv' || arch === 'full_suv' || arch === 'compact_suv';
  const isSport = arch === 'sport_sedan' || arch === 'sport_hatch' || isLow;
  const seatY = floorY + (isLow ? 0.16 : 0.24);
  const dashZ = -L * (isLow ? 0.19 : 0.16);
  const intW = cabinWidth * 0.84;

  const seatMatLocal = isHero ? mats.interiorSeat.clone() : mats.interiorSeat;
  const dashMatLocal = isHero
    ? new THREE.MeshStandardMaterial({
        color: isLow ? 0x1b2029 : isSuv ? 0x22262e : 0x1f242d,
        roughness: 0.72,
        metalness: 0.14,
      })
    : undefined;
  const dashMat = dashMatLocal ?? (isLow ? mats.carbon : isSuv ? mats.trimMatte : mats.interiorDark);
  const dashStripMat = isHero
    ? new THREE.MeshStandardMaterial({
        color: isSport ? 0xdc2626 : 0x94a3b8,
        roughness: 0.35,
        metalness: 0.45,
      })
    : undefined;
  const accentTrimMat = dashStripMat ?? (isSport ? mats.brakeOff : mats.brushedMetal);
  const swRimMat = isHero ? new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.65, metalness: 0.15 }) : undefined;

  // Floor tub / center console tunnel + armrest + gear shifter + handbrake
  const tub = new THREE.Mesh(
    getCachedGeo(`int_tub_${Math.round(intW * 10)}_${Math.round(L * 10)}`, () =>
      new THREE.BoxGeometry(intW, 0.12, L * 0.48)
    ),
    mats.interiorDark
  );
  tub.position.set(0, floorY, L * 0.02);
  detailGroup.add(tub);

  const consoleBox = new THREE.Mesh(
    getCachedGeo(`int_con_${Math.round(L * 10)}`, () => new THREE.BoxGeometry(isSuv ? 0.28 : 0.22, 0.24, L * 0.32)),
    dashMat
  );
  consoleBox.position.set(0, floorY + 0.16, L * 0.0);
  detailGroup.add(consoleBox);

  const shifter = new THREE.Mesh(
    getCachedGeo('int_shift', () => new THREE.CylinderGeometry(0.014, 0.01, 0.14, 6)),
    mats.brushedMetal
  );
  shifter.position.set(0, floorY + 0.33, dashZ + 0.36);
  shifter.rotation.x = 0.15;
  detailGroup.add(shifter);

  const shiftKnob = new THREE.Mesh(
    getCachedGeo('int_sknob', () => new THREE.SphereGeometry(0.024, 8, 6)),
    isSport ? accentTrimMat : mats.trimMatte
  );
  shiftKnob.position.set(0, floorY + 0.4, dashZ + 0.37);
  detailGroup.add(shiftKnob);

  // Handbrake lever beside center console
  const hbrake = new THREE.Mesh(
    getCachedGeo('int_hb', () => new THREE.BoxGeometry(0.024, 0.032, 0.16)),
    mats.trimMatte
  );
  hbrake.position.set(0.08, floorY + 0.29, dashZ + 0.52);
  hbrake.rotation.x = -0.18;
  detailGroup.add(hbrake);

  // Foot pedals (accelerator & brake)
  for (const px of [-0.08, 0.02]) {
    const pedal = new THREE.Mesh(
      getCachedGeo('int_ped', () => new THREE.BoxGeometry(0.05, 0.08, 0.015)),
      isSport ? mats.brushedMetal : mats.trimMatte
    );
    pedal.position.set(-intW * 0.26 + px, floorY + 0.14, dashZ - 0.02);
    pedal.rotation.x = -0.45;
    detailGroup.add(pedal);
  }

  // Dashboard cowl + archetype accent strip + air vents + center infotainment screen
  const dash = new THREE.Mesh(
    getCachedGeo(`int_dash_${Math.round(intW * 10)}`, () => new THREE.BoxGeometry(intW * 0.96, 0.24, 0.36)),
    dashMat
  );
  dash.position.set(0, beltY - 0.04, dashZ);
  detailGroup.add(dash);

  const dashStrip = new THREE.Mesh(
    getCachedGeo(`int_dstrip_${Math.round(intW * 10)}`, () => new THREE.BoxGeometry(intW * 0.94, 0.018, 0.03)),
    accentTrimMat
  );
  dashStrip.position.set(0, beltY + 0.02, dashZ + 0.18);
  detailGroup.add(dashStrip);

  const gaugeCluster = new THREE.Mesh(
    getCachedGeo('int_gauge', () => new THREE.PlaneGeometry(0.32, 0.11)),
    mats.dashGauge
  );
  gaugeCluster.position.set(-intW * 0.26, beltY + 0.06, dashZ + 0.185);
  detailGroup.add(gaugeCluster);

  // Live animated digital RPM bar, speed bar, & warning indicator light (hero only for zero overhead)
  const rpmMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const speedMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const warnMat = new THREE.MeshBasicMaterial({ color: 0x222933 });

  const rpmBar = new THREE.Mesh(
    getCachedGeo('int_rpmbar', () => new THREE.PlaneGeometry(0.24, 0.016)),
    isHero ? rpmMat : mats.dashScreen
  );
  rpmBar.position.set(-intW * 0.26, beltY + 0.095, dashZ + 0.189);
  if (isHero) detailGroup.add(rpmBar);

  const speedBar = new THREE.Mesh(
    getCachedGeo('int_spdbar', () => new THREE.PlaneGeometry(0.18, 0.016)),
    isHero ? speedMat : mats.dashScreen
  );
  speedBar.position.set(-intW * 0.26, beltY + 0.065, dashZ + 0.189);
  if (isHero) detailGroup.add(speedBar);

  const warnLight = new THREE.Mesh(
    getCachedGeo('int_warn', () => new THREE.PlaneGeometry(0.028, 0.022)),
    warnMat
  );
  warnLight.position.set(-intW * 0.26 + 0.125, beltY + 0.04, dashZ + 0.189);
  if (isHero) detailGroup.add(warnLight);

  const screen = new THREE.Mesh(
    getCachedGeo('int_scr', () => new THREE.BoxGeometry(isSuv ? 0.34 : 0.28, 0.12, 0.03)),
    mats.dashScreen
  );
  screen.position.set(0, beltY + 0.09, dashZ + 0.15);
  detailGroup.add(screen);

  // Air vents
  const ventGeo = getCachedGeo('int_vent', () => new THREE.BoxGeometry(0.09, 0.045, 0.025));
  for (const vx of [-intW * 0.42, intW * 0.42]) {
    const vent = new THREE.Mesh(ventGeo, mats.trimMatte);
    vent.position.set(vx, beltY + 0.06, dashZ + 0.182);
    detailGroup.add(vent);
  }

  // Articulated Steering Wheel Pivot (turns live with state.steerAngle!)
  const swX = -intW * 0.26;
  const swY = beltY + 0.06;
  const swZ = dashZ + 0.27;
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(swX, swY, swZ);
  steeringPivot.rotation.x = -0.35;

  const wheelRim = new THREE.Mesh(
    getCachedGeo('int_stwheel', () => new THREE.TorusGeometry(0.15, 0.02, 6, 16)),
    swRimMat ?? mats.trimMatte
  );
  steeringPivot.add(wheelRim);

  // Sport top-center stripe marker on steering wheel
  const topMark = new THREE.Mesh(
    getCachedGeo('int_swmark', () => new THREE.BoxGeometry(0.032, 0.045, 0.045)),
    isSport ? mats.brakeOn : mats.brushedMetal
  );
  topMark.position.set(0, 0.148, 0);
  steeringPivot.add(topMark);

  const swHub = new THREE.Mesh(
    getCachedGeo('int_swhub', () => new THREE.CylinderGeometry(0.052, 0.052, 0.04, 10)),
    dashMat
  );
  swHub.rotation.x = Math.PI / 2;
  steeringPivot.add(swHub);

  const spokeBar = new THREE.Mesh(
    getCachedGeo('int_swspk', () => new THREE.BoxGeometry(0.26, 0.026, 0.018)),
    mats.brushedMetal
  );
  steeringPivot.add(spokeBar);

  const spokeVert = new THREE.Mesh(
    getCachedGeo('int_swspkv', () => new THREE.BoxGeometry(0.028, 0.13, 0.018)),
    mats.brushedMetal
  );
  spokeVert.position.set(0, -0.075, 0);
  steeringPivot.add(spokeVert);
  detailGroup.add(steeringPivot);

  // Inner door trim panels + armrests
  const doorGeo = getCachedGeo(`int_door_${Math.round(L * 10)}`, () => new THREE.BoxGeometry(0.06, 0.26, L * 0.34));
  for (const side of [-1, 1]) {
    const dp = new THREE.Mesh(doorGeo, mats.interiorDark);
    dp.position.set(side * (intW * 0.48), floorY + 0.24, L * 0.02);
    detailGroup.add(dp);
  }

  // Front sport bucket seats (stitched leather texture) with bolsters, seatbelts & headrests
  const seatBackGeo = getCachedGeo('int_sback', () => new THREE.BoxGeometry(0.38, 0.46, 0.11));
  const seatBaseGeo = getCachedGeo('int_sbase', () => new THREE.BoxGeometry(0.38, 0.1, 0.4));
  const headRestGeo = getCachedGeo('int_hrest', () => new THREE.BoxGeometry(0.2, 0.14, 0.09));
  const beltGeo = getCachedGeo('int_sbelt', () => new THREE.BoxGeometry(0.038, 0.44, 0.02));
  for (const side of [-1, 1]) {
    const sx = side * (intW * 0.26);
    const cushion = new THREE.Mesh(seatBaseGeo, seatMatLocal);
    cushion.position.set(sx, seatY, L * 0.0);
    detailGroup.add(cushion);

    const back = new THREE.Mesh(seatBackGeo, seatMatLocal);
    back.position.set(sx, seatY + 0.23, L * 0.05);
    back.rotation.x = -0.2;
    detailGroup.add(back);

    const belt = new THREE.Mesh(beltGeo, isSport ? mats.brakeOff : mats.trimMatte);
    belt.position.set(sx + side * 0.06, seatY + 0.24, L * 0.04 - 0.055);
    belt.rotation.z = side * 0.28;
    detailGroup.add(belt);

    const hr = new THREE.Mesh(headRestGeo, mats.interiorDark);
    hr.position.set(sx, seatY + 0.5, L * 0.08);
    detailGroup.add(hr);
  }

  // Rear bench seat (for non-mid-engine cars)
  if (!isLow) {
    const bench = new THREE.Mesh(
      getCachedGeo(`int_bench_${Math.round(intW * 10)}`, () => new THREE.BoxGeometry(intW * 0.88, 0.36, 0.14)),
      mats.interiorSeat
    );
    bench.position.set(0, seatY + 0.18, L * 0.24);
    bench.rotation.x = -0.15;
    detailGroup.add(bench);
  }

  // Interior rearview mirror hanging from windshield header
  const rvMirror = new THREE.Mesh(
    getCachedGeo('int_rvm', () => new THREE.BoxGeometry(0.18, 0.055, 0.04)),
    mats.trimMatte
  );
  rvMirror.position.set(0, H - 0.16, -L * 0.06);
  detailGroup.add(rvMirror);
  void W;

  if (!isHero) {
    rpmMat.dispose();
    speedMat.dispose();
    warnMat.dispose();
    return null;
  }
  return {
    steeringPivot,
    rpmBar,
    speedBar,
    warnLight,
    rpmMat,
    warnMat,
    speedMat,
    seatMat: seatMatLocal,
    dashMatLocal,
    swRimMat,
    swTopMark: topMark,
    swRim: wheelRim,
    dashStripMat,
  };
}

function buildCarRig(
  spec: VehicleSpecs,
  paintHex: string,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  lod: VehicleLod
): VehicleRig {
  const mats = getSharedMaterials(textures, isSoftwareGl);
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const detailGroup = new THREE.Group();
  const beamGroup = new THREE.Group();
  beamGroup.visible = false;
  root.add(bodyPivot);
  bodyPivot.add(detailGroup);
  bodyPivot.add(beamGroup);

  const { length: L, width: W, height: H, wheelRadius: r, wheelWidth: ww, wheelBase: wb, groundClearance: gc } =
    spec.dimensions;
  const archetype = spec.archetype as CarArchetype;
  const isHero = lod === 'hero';
  const isAi = lod === 'ai';
  const isDetailed = isHero || isAi;
  const safeHex = paintHex && /^#[0-9a-fA-F]{6}$/.test(paintHex) ? paintHex : spec.defaultColor || '#C62828';

  const isExotic = archetype === 'supercar' || archetype === 'hypercar';
  const profile = getCarProfile(spec.id);
  const metrics = computeCarBodyMetrics(spec.id, archetype, profile, spec.dimensions);
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(safeHex),
    metalness: isExotic ? 0.42 : 0.28,
    roughness: isExotic ? 0.18 : 0.23,
    clearcoat: isHero ? 1.0 : 0.88,
    clearcoatRoughness: isHero ? 0.045 : 0.09,
    clearcoatNormalMap: isDetailed ? textures.paintFlakeNormal : null,
    clearcoatNormalScale: isDetailed ? new THREE.Vector2(0.024, 0.024) : undefined,
    normalMap: isDetailed ? textures.paintFlakeNormal : null,
    normalScale: isDetailed ? new THREE.Vector2(0.036, 0.036) : undefined,
    iridescence: isExotic && isHero ? 0.14 : 0,
    iridescenceIOR: 1.32,
    envMapIntensity: isHero ? 1.15 : 0.86,
  });

  const roofPaintMat = profile.twoToneRoof ? mats.trimDark : paintMat;

  const glassMat = isHero ? mats.glassHero.clone() : isAi ? mats.glassAi : mats.glassSimple;
  const baseGlassOpacity = glassMat.opacity;
  const aeroMat = isExotic ? mats.carbon : mats.trimDark;
  let cockpitHandles: CockpitHandles | null = null;
  const brakeMeshesL: THREE.Mesh[] = [];
  const brakeMeshesR: THREE.Mesh[] = [];
  const brakeMeshesCenter: THREE.Mesh[] = [];
  const makeBrakeMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.taillightMap,
      emissive: 0xff2222,
      emissiveMap: textures.taillightMap,
      emissiveIntensity: 0.9,
      roughness: 0.12,
    });
  const brakeMatL = isHero ? makeBrakeMat() : mats.trafficBrake;
  const brakeMatR = isHero ? makeBrakeMat() : mats.trafficBrake;
  const brakeMatCenter = isHero ? makeBrakeMat() : mats.trafficBrake;
  const hlMatL = isHero ? mats.headlight.clone() : mats.headlight;
  const hlMatR = isHero ? mats.headlight.clone() : mats.headlight;

  // Component-based damage visual handles (zero overhead when undamaged!)
  const frontBumperGroup = new THREE.Group();
  const rearBumperGroup = new THREE.Group();
  const hoodGroup = new THREE.Group();
  const leftMirrorGroup = new THREE.Group();
  const rightMirrorGroup = new THREE.Group();
  const frontLeftDoorGroup = new THREE.Group();
  const frontRightDoorGroup = new THREE.Group();
  const rearLeftDoorGroup = new THREE.Group();
  const rearRightDoorGroup = new THREE.Group();
  bodyPivot.add(
    frontBumperGroup,
    rearBumperGroup,
    hoodGroup,
    leftMirrorGroup,
    rightMirrorGroup,
    frontLeftDoorGroup,
    frontRightDoorGroup,
    rearLeftDoorGroup,
    rearRightDoorGroup
  );
  let leftBeamMesh: THREE.Mesh | null = null;
  let rightBeamMesh: THREE.Mesh | null = null;
  let leftHlMesh: THREE.Mesh | null = null;
  let rightHlMesh: THREE.Mesh | null = null;
  let engBayMesh: THREE.Mesh | null = null;

  // Transparent crack/scuff materials (only created for detailed cars)
  const wsCrackMat = isDetailed
    ? new THREE.MeshBasicMaterial({
        map: textures.crackOverlayMap,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    : null;
  const makeScuffMat = () =>
    new THREE.MeshBasicMaterial({
      map: textures.scuffOverlayMap,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  const hoodScuffMat = isDetailed ? makeScuffMat() : null;
  const leftDoorScuffMat = isDetailed ? makeScuffMat() : null;
  const rightDoorScuffMat = isDetailed ? makeScuffMat() : null;
  const rearScuffMat = isDetailed ? makeScuffMat() : null;
  let wsCrackMesh: THREE.Mesh | null = null;
  let hoodScuffMesh: THREE.Mesh | null = null;
  let leftDoorScuffMesh: THREE.Mesh | null = null;
  let rightDoorScuffMesh: THREE.Mesh | null = null;
  let rearScuffMesh: THREE.Mesh | null = null;

  // Ground contact shadow (AO grounding)
  const shadowGeo = getCachedGeo(`cshad3_${Math.round(W * 10)}_${Math.round(L * 10)}`, () => {
    const g = new THREE.PlaneGeometry(W * 1.52, L * 1.36);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, mats.shadow);
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  // 1. Sculpted Lofted Lower Body Shell (true curved nose/tail, tumblehome, carved wheel arches!)
  const lowerGeo = getCachedGeo(`clow5_${spec.id}_${lod}`, () => buildSculptedBodyShell(metrics, lod));
  const lowerBody = new THREE.Mesh(lowerGeo, paintMat);
  lowerBody.castShadow = lod !== 'traffic';
  lowerBody.receiveShadow = isDetailed;
  bodyPivot.add(lowerBody);

  // 2. Visible Interior Cabin (dashboard gauges, steering spokes, stitched seats, console)
  const cabinWidth = metrics.cabinBaseHalfW * 2;
  if (isDetailed) {
    cockpitHandles = addCarInterior(detailGroup, archetype, L, W, H, gc, cabinWidth * 0.94, mats, isHero);
  }

  // 3. Curved Wraparound Glasshouse (realistic tumblehome + convex windshield & backlight)
  const cabinGeo = getCachedGeo(`ccab5_${spec.id}_${lod}`, () => buildSculptedGlasshouse(metrics, lod));
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.renderOrder = 2;
  bodyPivot.add(cabin);

  // 4. Sculpted Crowned Painted Roof Cap + Contoured A/B/C Pillars + Roof Cant Rails
  const roofGeo = getCachedGeo(`croof5_${spec.id}_${lod}`, () => buildSculptedRoofCap(metrics, lod));
  const roof = new THREE.Mesh(roofGeo, roofPaintMat);
  roof.castShadow = isHero;
  bodyPivot.add(roof);

  if (isDetailed) {
    const pillarMat = profile.twoToneRoof ? mats.trimDark : paintMat;
    const pillarR = isExotic ? 0.026 : metrics.isRugged ? 0.036 : 0.03;
    for (const side of [-1, 1] as const) {
      const aPillar = new THREE.Mesh(
        getCachedGeo(`cpil_a5_${spec.id}_${side}`, () => buildCabinPillarStrut(metrics, side, 'a', pillarR)),
        pillarMat
      );
      bodyPivot.add(aPillar);

      const bPillar = new THREE.Mesh(
        getCachedGeo(`cpil_b5_${spec.id}_${side}`, () => buildCabinPillarStrut(metrics, side, 'b', pillarR * 0.9)),
        mats.trimMatte
      );
      detailGroup.add(bPillar);

      const cPillar = new THREE.Mesh(
        getCachedGeo(`cpil_c5_${spec.id}_${side}`, () => buildCabinPillarStrut(metrics, side, 'c', pillarR * 1.32)),
        pillarMat
      );
      bodyPivot.add(cPillar);

      const cant = new THREE.Mesh(
        getCachedGeo(`cpil_cant5_${spec.id}_${side}`, () => buildCabinPillarStrut(metrics, side, 'cant', pillarR * 0.88)),
        pillarMat
      );
      bodyPivot.add(cant);
    }

    // Sleek sculpted shark-fin antenna aligned to rear roof curvature
    const finAnchor = sampleCabinStation(metrics, 0.84, 1.0);
    const fin = new THREE.Mesh(
      getCachedGeo('cfin5', () => {
        const s = new THREE.Shape();
        s.moveTo(-0.08, 0);
        s.lineTo(0.06, 0);
        s.lineTo(0.03, 0.078);
        s.quadraticCurveTo(-0.02, 0.05, -0.08, 0);
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
        g.translate(0, 0, -0.011);
        g.rotateY(Math.PI / 2);
        return g;
      }),
      roofPaintMat
    );
    fin.position.set(0, finAnchor.y + 0.042, finAnchor.z);
    detailGroup.add(fin);
  }

  // 5. Rocker Aero Side Skirts (strictly BETWEEN wheel arches so they never clip tires!)
  const skirtSpan = Math.max(0.4, metrics.rZ - metrics.fZ - metrics.archR * 2.02);
  const skirtZ = (metrics.fZ + metrics.rZ) * 0.5;
  const skirtGeo = getCachedGeo(`cskirt5_${spec.id}`, () => new THREE.BoxGeometry(0.095, 0.065, skirtSpan));
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, aeroMat);
    skirt.position.set(side * (sampleBodyHalfWidth(metrics, skirtZ) * 0.89), gc + 0.048, skirtZ);
    bodyPivot.add(skirt);
  }

  // Dark inner crash beam revealed underneath if front bumper detaches
  if (isDetailed) {
    const crashBar = new THREE.Mesh(
      getCachedGeo(`cbar_f_${spec.id}`, () => new THREE.BoxGeometry(W * 0.64, 0.1, 0.11)),
      mats.brushedMetal
    );
    crashBar.position.set(0, gc + 0.17, -L / 2 + 0.24);
    detailGroup.add(crashBar);
  }

  // Curved Wraparound Front Bumper Sub-Assembly (splitter + painted fascia lip)
  frontBumperGroup.position.set(0, gc + 0.12, -L / 2 + 0.11);
  const splitter = new THREE.Mesh(
    getCachedGeo(`csplit5_${spec.id}`, () =>
      buildWraparoundBumperArc(metrics, true, gc + 0.12, -L / 2 + 0.11, 0.048, 0.19, 0.99, -0.055, -0.012)
    ),
    aeroMat
  );
  frontBumperGroup.add(splitter);
  const fBumperLip = new THREE.Mesh(
    getCachedGeo(`fbump5_${spec.id}`, () =>
      buildWraparoundBumperArc(metrics, true, gc + 0.12, -L / 2 + 0.11, 0.115, 0.14, 0.96, 0.02, 0.01)
    ),
    paintMat
  );
  frontBumperGroup.add(fBumperLip);

  // Curved Wraparound Rear Bumper Sub-Assembly (diffuser + painted wrap lip)
  rearBumperGroup.position.set(0, gc + 0.12, L / 2 - 0.11);
  const diffuser = new THREE.Mesh(
    getCachedGeo(`cdiff5_${spec.id}`, () =>
      buildWraparoundBumperArc(metrics, false, gc + 0.12, L / 2 - 0.11, 0.11, 0.15, 0.88, -0.035, 0.0)
    ),
    aeroMat
  );
  rearBumperGroup.add(diffuser);
  const rBumperLip = new THREE.Mesh(
    getCachedGeo(`rbump5_${spec.id}`, () =>
      buildWraparoundBumperArc(metrics, false, gc + 0.12, L / 2 - 0.11, 0.11, 0.13, 0.96, 0.06, -0.01)
    ),
    paintMat
  );
  rearBumperGroup.add(rBumperLip);

  if (isDetailed) {
    const finGeo = getCachedGeo('cdiff_fin5', () => new THREE.BoxGeometry(0.026, 0.1, 0.16));
    for (const fx of [-W * 0.24, -W * 0.08, W * 0.08, W * 0.24]) {
      const df = new THREE.Mesh(finGeo, aeroMat);
      df.position.set(fx, -0.04, 0.08);
      rearBumperGroup.add(df);
    }

    // Crisp recessed door panel seam shut-lines + windshield wipers seated along curved cowl
    const wsBase = sampleCabinStation(metrics, 0.02, 0.05);
    const seamGeo = getCachedGeo(`dseam5_${spec.id}`, () => new THREE.BoxGeometry(0.012, Math.max(0.24, (metrics.beltY - gc) * 0.68), 0.016));
    for (const side of [-1, 1]) {
      for (const sz of [metrics.fZ + metrics.archR * 1.12, (metrics.fZ + metrics.rZ) * 0.52, metrics.rZ - metrics.archR * 1.08]) {
        const hw = sampleBodyHalfWidth(metrics, sz) * 0.975;
        const seam = new THREE.Mesh(seamGeo, mats.trimMatte);
        seam.position.set(side * hw, gc + (metrics.beltY - gc) * 0.5, sz);
        detailGroup.add(seam);
      }
    }
    const wiperGeo = getCachedGeo('cwiper', () => new THREE.BoxGeometry(0.4, 0.02, 0.022));
    for (const wx of [-cabinWidth * 0.19, cabinWidth * 0.14]) {
      const wp = new THREE.Mesh(wiperGeo, mats.trimMatte);
      wp.position.set(wx, wsBase.y + 0.02, wsBase.z - 0.01);
      wp.rotation.y = 0.16;
      detailGroup.add(wp);
    }

    // Damage overlays: windshield crack, door/rear scuffs aligned to curved glass/panels
    const wsMid = sampleCabinStation(metrics, 0.0, 0.52);
    const wsCrack = new THREE.Mesh(
      getCachedGeo(`wscrack_${spec.id}`, () => new THREE.PlaneGeometry(wsMid.halfW * 1.62, Math.max(0.28, (H - metrics.beltY) * 0.85))),
      wsCrackMat!
    );
    wsCrack.position.set(0, wsMid.y, wsMid.z - 0.05);
    wsCrack.rotation.x = -Math.atan2(metrics.wsTopZ - metrics.cowlZ, H - metrics.beltY) - 0.06;
    wsCrack.visible = false;
    wsCrack.renderOrder = 4;
    bodyPivot.add(wsCrack);
    wsCrackMesh = wsCrack;

    const sideScuffGeo = getCachedGeo(`sscuff_${spec.id}`, () => new THREE.PlaneGeometry(L * 0.34, Math.max(0.24, (metrics.beltY - gc) * 0.65)));
    const doorMidZ = (metrics.fZ + metrics.rZ) * 0.5;
    const doorMidHW = sampleBodyHalfWidth(metrics, doorMidZ) * 0.99;
    const lScuff = new THREE.Mesh(sideScuffGeo, leftDoorScuffMat!);
    lScuff.position.set(-doorMidHW - 0.014, gc + (metrics.beltY - gc) * 0.52, doorMidZ);
    lScuff.rotation.y = -Math.PI / 2;
    lScuff.visible = false;
    lScuff.renderOrder = 3;
    bodyPivot.add(lScuff);
    leftDoorScuffMesh = lScuff;

    const rScuff = new THREE.Mesh(sideScuffGeo, rightDoorScuffMat!);
    rScuff.position.set(doorMidHW + 0.014, gc + (metrics.beltY - gc) * 0.52, doorMidZ);
    rScuff.rotation.y = Math.PI / 2;
    rScuff.visible = false;
    rScuff.renderOrder = 3;
    bodyPivot.add(rScuff);
    rightDoorScuffMesh = rScuff;

    const rearScuff = new THREE.Mesh(
      getCachedGeo(`rscuff_${spec.id}`, () => new THREE.PlaneGeometry(W * 0.68, Math.max(0.2, (metrics.beltY - gc) * 0.5))),
      rearScuffMat!
    );
    rearScuff.position.set(0, gc + (metrics.beltY - gc) * 0.48, L / 2 + 0.036);
    rearScuff.visible = false;
    rearScuff.renderOrder = 3;
    bodyPivot.add(rearScuff);
    rearScuffMesh = rearScuff;

    // Internal engine bay block kept strictly hidden inside the hood compartment unless hood detaches
    const engBay = new THREE.Mesh(
      getCachedGeo(`engbay_${spec.id}`, () => new THREE.BoxGeometry(W * 0.52, 0.09, Math.max(0.32, (metrics.cowlZ - (-L * 0.42)) * 0.85))),
      mats.trimMatte
    );
    engBay.position.set(0, metrics.beltY - 0.14, (metrics.cowlZ - L * 0.42) * 0.5);
    engBay.visible = false;
    detailGroup.add(engBay);
    engBayMesh = engBay;

    // Sculpted Curved Articulated Hood Panel Cap (conforms flush to hood curvature & fender peaks!)
    const hoodHingeY = sampleDeckSurfaceY(metrics, metrics.cowlZ, 0);
    hoodGroup.position.set(0, hoodHingeY, metrics.cowlZ);
    const hoodPanel = new THREE.Mesh(
      getCachedGeo(`chood5_${spec.id}`, () => buildCurvedHoodPanel(metrics, hoodHingeY, metrics.cowlZ)),
      paintMat
    );
    hoodGroup.add(hoodPanel);

    const hScuff = new THREE.Mesh(
      getCachedGeo(`hscuff5_${spec.id}`, () => buildCurvedHoodPanel(metrics, hoodHingeY - 0.008, metrics.cowlZ)),
      hoodScuffMat!
    );
    hScuff.scale.set(0.92, 1.0, 0.88);
    hScuff.visible = false;
    hScuff.renderOrder = 3;
    hoodGroup.add(hScuff);
    hoodScuffMesh = hScuff;

    // Flush Curved Detachable Front & Rear Doors (sampled directly from body side contour!)
    const doorY = gc + (metrics.beltY - gc) * 0.5;
    const isFourDoorCar = !isExotic && archetype !== 'mini_hatch';
    const doorZoneStart = metrics.fZ + metrics.archR * 1.1;
    const doorZoneEnd = metrics.rZ - metrics.archR * 1.06;
    const doorTotalLen = Math.max(0.55, doorZoneEnd - doorZoneStart);
    const fDoorL = isFourDoorCar ? doorTotalLen * 0.52 : doorTotalLen * 0.94;
    const rDoorL = doorTotalLen * 0.46;
    const fDoorZ0 = doorZoneStart;
    const rDoorZ0 = doorZoneStart + fDoorL + 0.02;
    const dHandleGeo = getCachedGeo('cdhandle_att', () => new THREE.BoxGeometry(0.02, 0.028, 0.135));

    for (const side of [-1, 1] as const) {
      const fGrp = side < 0 ? frontLeftDoorGroup : frontRightDoorGroup;
      const rGrp = side < 0 ? rearLeftDoorGroup : rearRightDoorGroup;
      const fHingeX = side * sampleBodyHalfWidth(metrics, fDoorZ0) * 0.96;
      fGrp.position.set(fHingeX, doorY, fDoorZ0);
      const fSkin = new THREE.Mesh(
        getCachedGeo(`cdoor_f5_${spec.id}_${side}`, () => buildCurvedDoorSkin(metrics, side, fDoorZ0, fDoorL, fHingeX, doorY, fDoorZ0)),
        paintMat
      );
      fGrp.add(fSkin);
      const fHdlZ = fDoorZ0 + fDoorL * 0.72;
      const fHdl = new THREE.Mesh(dHandleGeo, isExotic ? mats.trimDark : mats.chrome);
      fHdl.position.set(side * (sampleBodyHalfWidth(metrics, fHdlZ) * 0.97 + 0.015) - fHingeX, (metrics.beltY - doorY) * 0.65, fHdlZ - fDoorZ0);
      fGrp.add(fHdl);

      if (isFourDoorCar) {
        const rHingeX = side * sampleBodyHalfWidth(metrics, rDoorZ0) * 0.96;
        rGrp.position.set(rHingeX, doorY, rDoorZ0);
        const rSkin = new THREE.Mesh(
          getCachedGeo(`cdoor_r5_${spec.id}_${side}`, () => buildCurvedDoorSkin(metrics, side, rDoorZ0, rDoorL, rHingeX, doorY, rDoorZ0)),
          paintMat
        );
        rGrp.add(rSkin);
        const rHdlZ = rDoorZ0 + rDoorL * 0.72;
        const rHdl = new THREE.Mesh(dHandleGeo, mats.chrome);
        rHdl.position.set(side * (sampleBodyHalfWidth(metrics, rHdlZ) * 0.97 + 0.015) - rHingeX, (metrics.beltY - doorY) * 0.65, rHdlZ - rDoorZ0);
        rGrp.add(rHdl);
      } else {
        rGrp.visible = false;
      }
    }
  }

  // 6. Deep Recessed Dark Wheel Wells, Contoured Fender Flare Lips & Suspension Arms/Coilovers
  const fZ = metrics.fZ;
  const rZ = metrics.rZ;
  const wellDepth = ww * 1.18;
  const wellGeo = getCachedGeo(`ww5_${spec.id}`, () => buildWheelWellLiner(metrics.archR, wellDepth));
  const flareMat = archetype === 'rugged_suv' || archetype === 'compact_suv' ? mats.trimDark : paintMat;
  const armGeo = getCachedGeo('susp_arm', () => new THREE.BoxGeometry(0.28, 0.036, 0.065));
  const coilGeo = getCachedGeo('susp_coil', () => new THREE.CylinderGeometry(0.032, 0.032, 0.22, 6));

  for (const sgn of [-1, 1] as const) {
    for (const az of [fZ, rZ]) {
      const wellX = sgn * (metrics.trackHalf - ww * 0.08);
      if (isDetailed) {
        const well = new THREE.Mesh(wellGeo, mats.wheelWell);
        well.position.set(wellX, r, az);
        bodyPivot.add(well);

        const arm = new THREE.Mesh(armGeo, mats.brushedMetal);
        arm.position.set(sgn * (metrics.trackHalf - 0.16), r * 0.88, az);
        detailGroup.add(arm);

        const coil = new THREE.Mesh(coilGeo, mats.suspensionCoil);
        coil.position.set(sgn * (metrics.trackHalf - 0.12), r + 0.14, az);
        detailGroup.add(coil);
      }
      // Sculpted contoured fender flare lip hugging the carved wheel-arch edge flush!
      const arch = new THREE.Mesh(
        getCachedGeo(`arch5_${spec.id}_${sgn}_${az > 0 ? 'r' : 'f'}`, () => buildFenderFlareLip(metrics, sgn, az)),
        flareMat
      );
      bodyPivot.add(arch);
    }
  }

  // 7. Model-Specific Multi-part Headlights, Taillights, Volumetric Cones & Road Light Pools
  const hlY = gc + (H - gc) * (profile.headlight === 'round' ? 0.4 : isExotic ? 0.33 : 0.35);
  const hlW =
    W *
    (profile.headlight === 'sharp_wedge'
      ? 0.24
      : profile.headlight === 'vertical_tall'
        ? 0.15
        : profile.headlight === 'split_suv'
          ? 0.21
          : 0.2);
  const hlH =
    profile.headlight === 'vertical_tall'
      ? 0.145
      : profile.headlight === 'sharp_wedge' || profile.headlight === 'split_suv'
        ? 0.062
        : isExotic
          ? 0.066
          : 0.092;
  const hlWrap = isExotic ? 0.07 : 0.048;
  const hlHousingGeo = getCachedGeo(`hlh5_${Math.round(hlW * 100)}_${Math.round(hlH * 100)}`, () =>
    buildCurvedLightLens(hlW + 0.036, hlH + 0.026, 0.088, hlWrap)
  );
  const hlGeo = getCachedGeo(`hl5_${Math.round(hlW * 100)}_${Math.round(hlH * 100)}`, () =>
    buildCurvedLightLens(hlW, hlH, 0.082, hlWrap)
  );
  const drlGeo = getCachedGeo(`drl5_${Math.round(hlW * 100)}`, () => buildCurvedLightLens(hlW * 0.9, 0.022, 0.032, hlWrap * 0.9));
  const amberGeo = getCachedGeo('amber_sig', () => new THREE.BoxGeometry(0.052, 0.054, 0.06));

  const isLightBar = profile.taillight === 'light_bar';
  const tlW = isLightBar ? W * 0.72 : profile.taillight === 'vertical_stack' ? 0.135 : W * 0.26;
  const tlH = isLightBar ? 0.046 : profile.taillight === 'vertical_stack' ? 0.23 : 0.078;
  const tlGeo = getCachedGeo(`tl5_${Math.round(tlW * 100)}_${Math.round(tlH * 100)}`, () =>
    buildCurvedLightLens(tlW, tlH, 0.068, isLightBar ? -0.055 : -0.032)
  );

  // Volumetric headlight cone geometry + additive road glow pool decal ahead of the car
  const beamGeo = getCachedGeo('car_hbeam_v2', () => {
    const g = new THREE.ConeGeometry(3.2, 18.0, 14, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, -9.0);
    return g;
  });
  const poolGeo = getCachedGeo('car_lpool_v2', () => {
    const g = new THREE.PlaneGeometry(7.8, 28.5);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const roadPool = new THREE.Mesh(poolGeo, mats.lightPoolMat);
  roadPool.position.set(0, 0.048, -L / 2 - 13.6);
  roadPool.renderOrder = 1;
  beamGroup.add(roadPool);

  for (const side of [-1, 1]) {
    const sideHlMat = side < 0 ? hlMatL : hlMatR;
    const sideBrakeMat = side < 0 ? brakeMatL : brakeMatR;
    const sideBrakeArr = side < 0 ? brakeMeshesL : brakeMeshesR;
    const fMount = sampleFasciaMount(metrics, true, side * 0.68, hlY);
    const rMount = sampleFasciaMount(metrics, false, side * 0.66, hlY + 0.06);

    if (profile.headlight === 'round' || profile.headlight === 'porsche_oval') {
      const rRad = profile.headlight === 'porsche_oval' ? 0.132 : 0.106;
      const pY = profile.headlight === 'porsche_oval' ? sampleDeckSurfaceY(metrics, -L * 0.42, side * 0.72) - 0.015 : hlY;
      const pZ = profile.headlight === 'porsche_oval' ? -L * 0.42 : fMount.z;
      const bezel = new THREE.Mesh(
        getCachedGeo(`round_hl_b_${Math.round(rRad * 100)}`, () => {
          const g = new THREE.CylinderGeometry(rRad + 0.02, rRad + 0.02, 0.072, 16);
          g.rotateX(Math.PI / 2);
          return g;
        }),
        mats.headlightHousing
      );
      bezel.position.set(fMount.x * 0.96, pY, pZ);
      bezel.rotation.y = fMount.yaw * 0.65;
      if (profile.headlight === 'porsche_oval') bezel.rotation.x = -0.44;
      bodyPivot.add(bezel);
      const roundHl = new THREE.Mesh(
        getCachedGeo(`round_hl4_${Math.round(rRad * 100)}`, () => {
          const g = new THREE.CylinderGeometry(rRad, rRad, 0.078, 16);
          g.rotateX(Math.PI / 2);
          return g;
        }),
        sideHlMat
      );
      roundHl.position.set(fMount.x * 0.96, pY, pZ - 0.008);
      roundHl.rotation.y = bezel.rotation.y;
      if (profile.headlight === 'porsche_oval') roundHl.rotation.x = -0.44;
      bodyPivot.add(roundHl);
      if (side < 0) leftHlMesh = roundHl;
      else rightHlMesh = roundHl;
    } else {
      const housing = new THREE.Mesh(hlHousingGeo, mats.headlightHousing);
      housing.position.set(fMount.x, hlY, fMount.z + 0.022);
      housing.rotation.y = fMount.yaw + side * (profile.headlight === 'swept' ? 0.14 : 0.05);
      bodyPivot.add(housing);

      const hl = new THREE.Mesh(hlGeo, sideHlMat);
      hl.position.set(fMount.x, hlY, fMount.z + 0.008);
      hl.rotation.y = housing.rotation.y;
      bodyPivot.add(hl);
      if (side < 0) leftHlMesh = hl;
      else rightHlMesh = hl;

      if (isDetailed) {
        const drl = new THREE.Mesh(drlGeo, mats.drl);
        drl.position.set(
          fMount.x,
          profile.headlight === 'split_suv' ? hlY + 0.088 : hlY - hlH * 0.56,
          fMount.z - 0.005
        );
        drl.rotation.y = housing.rotation.y;
        detailGroup.add(drl);

        const sigMount = sampleFasciaMount(metrics, true, side * 0.88, hlY);
        const sig = new THREE.Mesh(amberGeo, mats.amberSignal);
        sig.position.set(sigMount.x, hlY, sigMount.z + 0.028);
        sig.rotation.y = sigMount.yaw;
        detailGroup.add(sig);
      }
    }

    // Smooth feathered night headlight beam cone (independently toggleable when headlight breaks!)
    const beam = new THREE.Mesh(beamGeo, mats.beamMat);
    beam.position.set(fMount.x * 0.85, hlY - 0.1, -L / 2 - 0.18);
    beam.rotation.x = 0.065;
    beam.rotation.y = side * -0.02;
    beamGroup.add(beam);
    if (side < 0) leftBeamMesh = beam;
    else rightBeamMesh = beam;

    // Model-specific Curved Wraparound Taillights
    if (isLightBar) {
      if (side < 0) {
        const rCenter = sampleFasciaMount(metrics, false, 0, hlY + 0.07);
        const tl = new THREE.Mesh(tlGeo, brakeMatCenter);
        tl.position.set(0, rCenter.y, rCenter.z + 0.004);
        bodyPivot.add(tl);
        brakeMeshesCenter.push(tl);
      }
    } else if (profile.taillight === 'y_blade') {
      const tl = new THREE.Mesh(tlGeo, sideBrakeMat);
      tl.position.set(rMount.x, rMount.y, rMount.z - 0.004);
      tl.rotation.y = rMount.yaw;
      bodyPivot.add(tl);
      sideBrakeArr.push(tl);
      const yArm = new THREE.Mesh(getCachedGeo('tl_yarm', () => new THREE.BoxGeometry(0.135, 0.03, 0.068)), sideBrakeMat);
      yArm.position.set(rMount.x * 0.72, rMount.y + 0.02, rMount.z + 0.012);
      yArm.rotation.z = side * 0.42;
      detailGroup.add(yArm);
      sideBrakeArr.push(yArm);
    } else {
      const vsMount = sampleFasciaMount(metrics, false, side * (profile.taillight === 'vertical_stack' ? 0.82 : 0.66), hlY + (profile.taillight === 'vertical_stack' ? 0.14 : 0.06));
      const tl = new THREE.Mesh(tlGeo, sideBrakeMat);
      tl.position.set(vsMount.x, vsMount.y, vsMount.z - 0.004);
      tl.rotation.y = vsMount.yaw;
      bodyPivot.add(tl);
      sideBrakeArr.push(tl);
    }
  }

  // Center high-mount third brake light bar tucked cleanly inside rear roof edge
  if (isDetailed) {
    const chmslAnchor = sampleCabinStation(metrics, 0.96, 0.98);
    const chmsl = new THREE.Mesh(
      getCachedGeo('chmsl', () => new THREE.BoxGeometry(0.36, 0.024, 0.036)),
      brakeMatCenter
    );
    chmsl.position.set(0, chmslAnchor.y - 0.02, chmslAnchor.z + 0.02);
    detailGroup.add(chmsl);
    brakeMeshesCenter.push(chmsl);
  }

  // Hero customizable license plate material (lazily updated canvas texture)
  const heroPlateMat = isHero ? mats.plate.clone() : mats.plate;
  let currentPlateTex: THREE.CanvasTexture | null = null;
  let currentPlateText = '';

  // 8. Model-Specific Grille Identity, Vented Fenders, Mirrors, Handles, Exhausts
  if (isDetailed) {
    const grilleY = gc + (H - gc) * 0.24;
    const gW = W * (archetype === 'rugged_suv' || archetype === 'full_suv' ? 0.52 : 0.44);
    const gH = Math.max(0.13, (H - gc) * 0.18);
    const fGrilleM = sampleFasciaMount(metrics, true, 0, grilleY);
    const gZ = fGrilleM.z - 0.02;
    if (profile.grille === 'horseshoe') {
      const hs = new THREE.Mesh(
        getCachedGeo('chiron_hs3', () => new THREE.TorusGeometry(0.22, 0.038, 8, 20, Math.PI * 1.25)),
        mats.chrome
      );
      hs.position.set(0, grilleY, gZ - 0.02);
      hs.rotation.z = -Math.PI * 0.125;
      bodyPivot.add(hs);
    } else if (profile.grille === 'bmw_kidney') {
      const kidneyGeo = getCachedGeo('bmw_kidney5', () => buildCurvedLightLens(0.22, 0.3, 0.068, 0.025));
      for (const side of [-1, 1]) {
        const km = sampleFasciaMount(metrics, true, side * 0.2, grilleY + 0.02);
        const k = new THREE.Mesh(kidneyGeo, mats.trimDark);
        k.position.set(km.x, grilleY + 0.02, km.z - 0.012);
        k.rotation.y = km.yaw;
        bodyPivot.add(k);
      }
    } else if (profile.grille === 'seven_slot') {
      const frame = new THREE.Mesh(getCachedGeo(`gr_7s5_${spec.id}`, () => buildCurvedLightLens(gW, gH * 1.2, 0.06, 0.025)), mats.trimDark);
      frame.position.set(0, grilleY + 0.05, gZ);
      bodyPivot.add(frame);
      const slotGeo = getCachedGeo('gr_slot', () => new THREE.BoxGeometry(0.05, gH * 0.9, 0.072));
      for (let si = -3; si <= 3; si++) {
        const sl = new THREE.Mesh(slotGeo, mats.wheelWell);
        sl.position.set(si * 0.105, grilleY + 0.05, gZ - 0.004);
        detailGroup.add(sl);
      }
    } else if (profile.grille === 'panamericana' || profile.grille === 'vertical_slats') {
      const grille = new THREE.Mesh(
        getCachedGeo(`grille5_${spec.id}`, () => buildCurvedLightLens(gW, gH, 0.068, 0.04)),
        mats.trimDark
      );
      grille.position.set(0, grilleY, gZ);
      bodyPivot.add(grille);
      const vSlatGeo = getCachedGeo('gr_vslat', () => new THREE.BoxGeometry(0.018, gH * 0.85, 0.076));
      for (let si = -3; si <= 3; si++) {
        const sm = sampleFasciaMount(metrics, true, (si * 0.115), grilleY);
        const vs = new THREE.Mesh(vSlatGeo, mats.chrome);
        vs.position.set(sm.x, grilleY, sm.z - 0.018);
        detailGroup.add(vs);
      }
    } else {
      const grille = new THREE.Mesh(
        getCachedGeo(`grille5_${spec.id}`, () => buildCurvedLightLens(gW, gH, 0.068, 0.042)),
        mats.trimDark
      );
      grille.position.set(0, grilleY, gZ);
      bodyPivot.add(grille);

      const slat = new THREE.Mesh(
        getCachedGeo(`gslat5_${spec.id}`, () => buildCurvedLightLens(gW * 0.92, 0.022, 0.074, 0.042)),
        isExotic ? mats.carbon : mats.chrome
      );
      slat.position.set(0, grilleY + (profile.grille === 'tiger_nose' ? 0.018 : 0.006), gZ - 0.004);
      detailGroup.add(slat);
    }

    if (profile.ventedFenders) {
      const ventFGeo = getCachedGeo('fend_vent', () => new THREE.BoxGeometry(0.036, 0.095, 0.22));
      const fvz = -L * 0.26;
      for (const side of [-1, 1]) {
        const fv = new THREE.Mesh(ventFGeo, mats.trimMatte);
        fv.position.set(side * (sampleBodyHalfWidth(metrics, fvz) * 0.968), gc + (metrics.beltY - gc) * 0.72, fvz);
        detailGroup.add(fv);
      }
    }

    // Lower front bumper side air intakes hugging the rounded bumper curve
    const ventGeo = getCachedGeo('bvent5', () => buildCurvedLightLens(0.24, 0.105, 0.068, 0.045));
    for (const side of [-1, 1]) {
      const vm = sampleFasciaMount(metrics, true, side * 0.68, gc + 0.17);
      const v = new THREE.Mesh(ventGeo, mats.trimMatte);
      v.position.set(vm.x, gc + 0.17, vm.z + 0.02);
      v.rotation.y = vm.yaw;
      detailGroup.add(v);
    }

    // Hood vent / power bulge contoured smoothly onto curved hoodGroup!
    if (isExotic || archetype === 'sport_sedan' || archetype === 'sport_hatch' || archetype === 'rugged_suv') {
      const scoopZ = (metrics.cowlZ - L * 0.44) * 0.52;
      const scoopY = sampleDeckSurfaceY(metrics, scoopZ, 0) - sampleDeckSurfaceY(metrics, metrics.cowlZ, 0);
      const scoop = new THREE.Mesh(
        getCachedGeo(`hscoop5_${spec.id}`, () => new THREE.BoxGeometry(W * 0.28, 0.026, L * 0.12)),
        isExotic ? mats.carbon : mats.trimDark
      );
      scoop.position.set(0, scoopY + 0.008, scoopZ - metrics.cowlZ);
      scoop.rotation.x = isExotic ? 0.14 : 0.08;
      hoodGroup.add(scoop);
    }

    // Aerodynamic teardrop wing mirrors on angled swept stalks WITH reflective mirror glass
    const mirrorGeo = getCachedGeo(`cmirror5_${isExotic ? 'ex' : 'st'}`, () => buildAeroMirrorShell(isExotic));
    const stalkGeo = getCachedGeo('cmstalk5', () => new THREE.BoxGeometry(0.085, 0.038, 0.045));
    const mFaceGeo = getCachedGeo('cmface5', () => new THREE.CircleGeometry(0.048, 12));
    const mirrorAnchorZ = metrics.cowlZ + 0.12;
    const mirrorBaseX = sampleCabinStation(metrics, 0.08, 0.05).halfW * 1.0;
    for (const side of [-1, 1]) {
      const mg = side < 0 ? leftMirrorGroup : rightMirrorGroup;
      mg.position.set(side * (mirrorBaseX + 0.015), metrics.beltY + 0.04, mirrorAnchorZ);

      const stalk = new THREE.Mesh(stalkGeo, mats.trimMatte);
      stalk.position.set(side * 0.025, 0.01, 0);
      stalk.rotation.z = side * 0.35;
      mg.add(stalk);

      const m = new THREE.Mesh(mirrorGeo, paintMat);
      m.position.set(side * 0.095, 0.038, 0.01);
      m.rotation.y = side * -0.14;
      mg.add(m);

      const mFace = new THREE.Mesh(mFaceGeo, mats.mirrorGlass);
      mFace.position.set(side * 0.095, 0.038, 0.072);
      mFace.scale.set(1.55, 0.72, 1);
      mFace.rotation.y = side * -0.14;
      mg.add(mFace);
    }

    // Recessed door handles + fuel filler cap aligned to curved side flank
    const handleGeo = getCachedGeo('chandle', () => new THREE.BoxGeometry(0.028, 0.03, 0.155));
    const isFourDoor = !isExotic && archetype !== 'mini_hatch';
    for (const side of [-1, 1]) {
      const fhz = -L * 0.02;
      const frontHandle = new THREE.Mesh(handleGeo, isExotic ? mats.trimDark : mats.chrome);
      frontHandle.position.set(side * (sampleBodyHalfWidth(metrics, fhz) * 0.968), gc + (metrics.beltY - gc) * 0.78, fhz);
      detailGroup.add(frontHandle);

      if (isFourDoor) {
        const rhz = L * 0.18;
        const rearHandle = new THREE.Mesh(handleGeo, mats.chrome);
        rearHandle.position.set(side * (sampleBodyHalfWidth(metrics, rhz) * 0.968), gc + (metrics.beltY - gc) * 0.78, rhz);
        detailGroup.add(rearHandle);
      }
    }
    const fuelZ = L * 0.3;
    const fuelCap = new THREE.Mesh(
      getCachedGeo('cfuel', () => {
        const g = new THREE.CylinderGeometry(0.052, 0.052, 0.018, 12);
        g.rotateZ(Math.PI / 2);
        return g;
      }),
      mats.trimDark
    );
    fuelCap.position.set(sampleBodyHalfWidth(metrics, fuelZ) * 0.962, gc + (metrics.beltY - gc) * 0.78, fuelZ);
    detailGroup.add(fuelCap);

    // Side intakes contoured flush to waist (Valtor X10, Veloza Tempesta, Aureon Hyperion C-line)
    if (spec.sideIntakes) {
      if (metrics.isChiron) {
        for (const side of [-1, 1] as const) {
          const hw = sampleBodyHalfWidth(metrics, L * 0.08) * 0.95;
          const cPts = [
            new THREE.Vector3(side * hw, metrics.beltY + 0.02, -L * 0.04),
            new THREE.Vector3(side * (hw + 0.03), (metrics.beltY + gc) * 0.56, L * 0.16),
            new THREE.Vector3(side * hw, gc + 0.13, -L * 0.02),
          ];
          const cCurve = new THREE.CatmullRomCurve3(cPts);
          const cLine = new THREE.Mesh(
            getCachedGeo(`chiron_cline_${side}`, () => new THREE.TubeGeometry(cCurve, 12, 0.022, 6, false)),
            mats.chrome
          );
          bodyPivot.add(cLine);
        }
      } else {
        const bladeGeo = getCachedGeo(`cint5_${spec.id}`, () => new THREE.BoxGeometry(0.06, (metrics.beltY - gc) * 0.62, L * 0.2));
        for (const side of [-1, 1]) {
          const bz = L * 0.09;
          const blade = new THREE.Mesh(bladeGeo, mats.carbon);
          blade.position.set(side * (sampleBodyHalfWidth(metrics, bz) * 0.935), gc + (metrics.beltY - gc) * 0.56, bz);
          bodyPivot.add(blade);
        }
      }
    }

    // Sculpted Airfoil Spoilers / Wings with stock + custom override groups (lip / gt_wing / none)
    const stockSpoilerGroup = new THREE.Group();
    const customLipGroup = new THREE.Group();
    const customWingGroup = new THREE.Group();
    customLipGroup.visible = false;
    customWingGroup.visible = false;
    bodyPivot.add(stockSpoilerGroup, customLipGroup, customWingGroup);

    const rearLipZ = L / 2 - 0.12;
    const rearLipY = sampleDeckSurfaceY(metrics, rearLipZ, 0) + 0.022;
    const lipMesh = new THREE.Mesh(
      getCachedGeo(`clip5_${spec.id}`, () => buildAirfoilWingBlade(W * 0.8, 0.14, 0.034)),
      mats.carbon
    );
    lipMesh.position.set(0, rearLipY, rearLipZ);
    if (spec.spoiler === 'lip') stockSpoilerGroup.add(lipMesh);
    else if (isHero) customLipGroup.add(lipMesh);

    if (spec.spoiler === 'gt_wing' || spec.spoiler === 'swan_neck' || isHero) {
      const wingTarget = spec.spoiler === 'gt_wing' || spec.spoiler === 'swan_neck' ? stockSpoilerGroup : customWingGroup;
      const wingY = spec.spoiler === 'swan_neck' ? H + 0.025 : H - 0.095;
      const wingW = W * (spec.spoiler === 'swan_neck' ? 1.02 : 0.92);
      const blade = new THREE.Mesh(
        getCachedGeo(`cwing5_${spec.id}`, () => buildAirfoilWingBlade(wingW, 0.28, 0.042)),
        mats.carbon
      );
      blade.position.set(0, wingY, L / 2 - 0.16);
      blade.rotation.x = 0.12;
      blade.castShadow = isHero;
      wingTarget.add(blade);

      const pylonBaseY = sampleDeckSurfaceY(metrics, L / 2 - 0.2, 0.35);
      const pylonH = Math.max(0.18, wingY - pylonBaseY);
      const pylonGeo = getCachedGeo(`cpyl5_${spec.id}`, () => new THREE.BoxGeometry(0.034, pylonH, 0.13));
      const endplateGeo = getCachedGeo('cwend5', () => new THREE.BoxGeometry(0.026, 0.18, 0.33));
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(pylonGeo, mats.carbon);
        p.position.set(side * (W * 0.26), pylonBaseY + pylonH * 0.5, L / 2 - 0.18);
        wingTarget.add(p);
        const ep = new THREE.Mesh(endplateGeo, paintMat);
        ep.position.set(side * (wingW * 0.5), wingY, L / 2 - 0.16);
        wingTarget.add(ep);
      }
    }
    if (isHero) {
      (bodyPivot.userData as Record<string, unknown>).spoilerGroups = {
        stock: stockSpoilerGroup,
        lip: customLipGroup,
        wing: customWingGroup,
      };
    }

    // SUV hardware (roof rack + crossbars, bullbar + rally lamps, tailgate spare wheel)
    if (spec.roofRack) {
      const railGeo = getCachedGeo(`crail3_${spec.id}`, () => new THREE.BoxGeometry(0.05, 0.052, (metrics.roofRearZ - metrics.wsTopZ) * 0.72));
      const midRoofZ = (metrics.wsTopZ + metrics.roofRearZ) * 0.52;
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, mats.trimDark);
        rail.position.set(side * (metrics.cabinRoofHalfW * 0.78), H + 0.045, midRoofZ);
        bodyPivot.add(rail);
      }
      const xBarGeo = getCachedGeo(`cxbar_${spec.id}`, () => new THREE.BoxGeometry(metrics.cabinRoofHalfW * 1.56, 0.036, 0.064));
      for (const bz of [midRoofZ - 0.22, midRoofZ + 0.22]) {
        const xb = new THREE.Mesh(xBarGeo, mats.brushedMetal);
        xb.position.set(0, H + 0.062, bz);
        detailGroup.add(xb);
      }
    }
    if (spec.bullbar) {
      const bar = new THREE.Mesh(
        getCachedGeo(`cbull5_${spec.id}`, () => new THREE.BoxGeometry(W * 0.68, 0.095, 0.1)),
        mats.trimDark
      );
      bar.position.set(0, gc + 0.28, -L / 2 - 0.075);
      bodyPivot.add(bar);
      const auxGeo = getCachedGeo('caux_l', () => {
        const g = new THREE.CylinderGeometry(0.062, 0.062, 0.058, 12);
        g.rotateX(Math.PI / 2);
        return g;
      });
      for (const side of [-0.21, 0.21]) {
        const aux = new THREE.Mesh(auxGeo, mats.headlight);
        aux.position.set(side, gc + 0.37, -L / 2 - 0.09);
        detailGroup.add(aux);
      }
    }
    if (spec.spareWheel) {
      const spare = createWheel(r * 0.82, ww * 0.82, 5, mats.rimLight, mats, spec.accentColor || '#E53935', 'ai');
      spare.assembly.rotation.y = Math.PI / 2;
      spare.assembly.position.set(0, gc + r * 1.15, L / 2 + ww * 0.46);
      bodyPivot.add(spare.assembly);
    }

    // Hollow dual / quad chrome exhaust tips nestled under curved rear diffuser
    const exOffsets = spec.quadExhaust ? [-W * 0.27, -W * 0.17, W * 0.17, W * 0.27] : [-W * 0.2, W * 0.2];
    const exGeo = getCachedGeo('exhaust_pipe3', () => {
      const g = new THREE.CylinderGeometry(0.042, 0.042, 0.16, 12);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const exBoreGeo = getCachedGeo('exhaust_bore', () => {
      const g = new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10);
      g.rotateX(Math.PI / 2);
      return g;
    });
    for (const ox of exOffsets) {
      const em = sampleFasciaMount(metrics, false, ox / Math.max(0.4, W * 0.48), gc + 0.12);
      const ex = new THREE.Mesh(exGeo, mats.chrome);
      ex.position.set(ox, gc + 0.12, em.z - 0.01);
      bodyPivot.add(ex);
      const bore = new THREE.Mesh(exBoreGeo, mats.exhaustInner);
      bore.position.set(ox, gc + 0.12, em.z + 0.058);
      detailGroup.add(bore);
    }

    // Hero customizable license plate material (lazily updated canvas texture)
    // Front & rear license plates seated cleanly on rounded fascia center (dynamic text canvas for hero!)
    const plateFrameGeo = getCachedGeo('pframe', () => new THREE.BoxGeometry(0.5, 0.14, 0.025));
    const plateGeo = getCachedGeo('rear_plate3', () => new THREE.BoxGeometry(0.46, 0.11, 0.028));
    const rPM = sampleFasciaMount(metrics, false, 0, gc + 0.26);
    const fPM = sampleFasciaMount(metrics, true, 0, gc + 0.18);
    const rFrame = new THREE.Mesh(plateFrameGeo, mats.trimMatte);
    rFrame.position.set(0, gc + 0.26, rPM.z + 0.02);
    detailGroup.add(rFrame);
    const rPlate = new THREE.Mesh(plateGeo, isHero ? heroPlateMat : mats.plate);
    rPlate.position.set(0, gc + 0.26, rPM.z + 0.024);
    detailGroup.add(rPlate);
    const fPlate = new THREE.Mesh(plateGeo, isHero ? heroPlateMat : mats.plate);
    fPlate.position.set(0, gc + 0.18, fPM.z - 0.022);
    detailGroup.add(fPlate);
  }

  // Four articulated wheels positioned FLUSH inside the carved flared wheel arches (zero poke!)
  const steerPivots: THREE.Group[] = [];
  const wheels: THREE.Object3D[] = [];
  const wheelAssemblies: THREE.Group[] = [];
  const spokeCount = isExotic ? 10 : 6;
  const trackHalf = metrics.trackHalf;
  const baseRimMat = archetype === 'hypercar' ? mats.rimDark : mats.rimLight;
  const rimMat = isHero ? baseRimMat.clone() : baseRimMat;
  const defaultRimHex = rimMat.color.getHex();

  // Animated showroom trunk lid pivot (positioned flush at rear deck edge!)
  const trunkPivot = new THREE.Group();
  const trunkHingeY = sampleDeckSurfaceY(metrics, L * 0.24, 0);
  trunkPivot.position.set(0, trunkHingeY, L * 0.24);
  if (isHero) {
    const trunkLen = Math.max(0.42, L * 0.22);
    const trunkLid = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.66, 0.045, trunkLen),
      paintMat
    );
    trunkLid.position.set(0, 0.015, trunkLen * 0.5);
    trunkPivot.add(trunkLid);
    const trunkBay = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.62, 0.16, trunkLen * 0.85),
      mats.trimMatte
    );
    trunkBay.position.set(0, trunkHingeY - 0.09, L * 0.24 + trunkLen * 0.45);
    trunkBay.visible = false;
    bodyPivot.add(trunkBay);
    trunkPivot.userData.bay = trunkBay;
    trunkPivot.visible = false;
    bodyPivot.add(trunkPivot);
  }

  // Hero Detailed Modification Part Groups (proportion-matched to EVERY car!)
  const modGroups: Record<string, THREE.Group> = {};
  const tireStyleAccents: THREE.Mesh[] = [];
  const rimStyleDiscs: Array<{ multi: THREE.Group; dish: THREE.Group; mesh: THREE.Group; aero: THREE.Group }> = [];
  const makeModGroup = (name: string, parent: THREE.Object3D = bodyPivot): THREE.Group => {
    const g = new THREE.Group();
    g.visible = false;
    parent.add(g);
    modGroups[name] = g;
    return g;
  };
  const midRoofZMod = (metrics.wsTopZ + metrics.roofRearZ) * 0.52;
  if (isHero) {
    // 1. Front Bumper Mods
    const fbSport = makeModGroup('fb_sport');
    const fbLip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.045, 0.24), mats.carbon);
    fbLip.position.set(0, gc + 0.055, -L / 2 - 0.07);
    fbSport.add(fbLip);
    for (const side of [-1, 1]) {
      const can = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.22), mats.carbon);
      can.position.set(side * (W * 0.46), gc + 0.18, -L / 2 + 0.06);
      can.rotation.z = side * 0.24;
      fbSport.add(can);
    }

    const fbAgg = makeModGroup('fb_aggressive');
    const aggLip = new THREE.Mesh(new THREE.BoxGeometry(W * 1.02, 0.055, 0.34), mats.carbon);
    aggLip.position.set(0, gc + 0.048, -L / 2 - 0.12);
    fbAgg.add(aggLip);
    for (const side of [-1, 1]) {
      const end = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.3), mats.carbon);
      end.position.set(side * (W * 0.5), gc + 0.11, -L / 2 - 0.08);
      fbAgg.add(end);
    }

    const fbRally = makeModGroup('fb_rally');
    const skid = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.08, 0.28), mats.brushedMetal);
    skid.position.set(0, gc + 0.08, -L / 2 - 0.04);
    skid.rotation.x = 0.28;
    fbRally.add(skid);
    const fogMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    for (const fx of [-0.28, 0.28]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 12), fogMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(fx, gc + 0.32, -L / 2 - 0.08);
      fbRally.add(pod);
    }

    // 2. Rear Bumper Mods
    const rbSport = makeModGroup('rb_sport');
    const diffBase = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.06, 0.22), mats.carbon);
    diffBase.position.set(0, gc + 0.07, L / 2 + 0.04);
    rbSport.add(diffBase);
    for (let fi = -2; fi <= 2; fi++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.11, 0.2), mats.carbon);
      fin.position.set(fi * (W * 0.14), gc + 0.09, L / 2 + 0.06);
      rbSport.add(fin);
    }

    const rbAgg = makeModGroup('rb_aggressive');
    const diffAgg = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.14, 0.28), mats.carbon);
    diffAgg.position.set(0, gc + 0.085, L / 2 + 0.06);
    rbAgg.add(diffAgg);
    for (const side of [-1, 1]) {
      const spat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.34), mats.carbon);
      spat.position.set(side * (W * 0.46), gc + 0.1, L / 2 - 0.06);
      rbAgg.add(spat);
    }

    const rbRally = makeModGroup('rb_rally');
    const bashBar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.76, 0.09, 0.12), mats.trimDark);
    bashBar.position.set(0, gc + 0.16, L / 2 + 0.08);
    rbRally.add(bashBar);
    for (const side of [-1, 1]) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.025), mats.brakeOff);
      flap.position.set(side * (W * 0.42), gc + 0.08, rZ + r * 0.92);
      rbRally.add(flap);
    }

    // 3. Hood Style Mods (attached to hoodGroup so they lift cleanly with animated hood!)
    const hLenLocal = Math.max(0.55, (metrics.cowlZ - (-L / 2)) * 0.72);
    const hoodVented = makeModGroup('hood_vented', hoodGroup);
    for (const side of [-1, 1]) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(W * 0.18, 0.032, hLenLocal * 0.34), mats.trimMatte);
      v.position.set(side * (W * 0.19), 0.022, -hLenLocal * 0.48);
      hoodVented.add(v);
    }
    const hoodScoop = makeModGroup('hood_scoop', hoodGroup);
    const scoopBody = new THREE.Mesh(new THREE.BoxGeometry(W * 0.28, 0.075, hLenLocal * 0.42), mats.carbon);
    scoopBody.position.set(0, 0.042, -hLenLocal * 0.44);
    hoodScoop.add(scoopBody);
    const scoopIn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, 0.04, 0.03), mats.trimMatte);
    scoopIn.position.set(0, 0.046, -hLenLocal * 0.65);
    hoodScoop.add(scoopIn);

    const hoodCarbon = makeModGroup('hood_carbon', hoodGroup);
    const cSkin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.68, 0.022, hLenLocal * 0.92), mats.carbon);
    cSkin.position.set(0, 0.014, -hLenLocal * 0.48);
    hoodCarbon.add(cSkin);

    // 4. Roof Accessories
    const rfRack = makeModGroup('roof_rack');
    const rLen = Math.max(0.65, (metrics.roofRearZ - metrics.wsTopZ) * 0.7);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.055, rLen), mats.trimDark);
      rail.position.set(side * (metrics.cabinRoofHalfW * 0.76), H + 0.05, midRoofZMod);
      rfRack.add(rail);
    }
    for (const bz of [-rLen * 0.28, rLen * 0.28]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(metrics.cabinRoofHalfW * 1.56, 0.035, 0.06), mats.brushedMetal);
      bar.position.set(0, H + 0.07, midRoofZMod + bz);
      rfRack.add(bar);
    }

    const rfLed = makeModGroup('roof_light_bar');
    const barBody = new THREE.Mesh(new THREE.BoxGeometry(metrics.cabinRoofHalfW * 1.4, 0.085, 0.11), mats.trimDark);
    barBody.position.set(0, H + 0.06, metrics.wsTopZ + 0.12);
    rfLed.add(barBody);
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(metrics.cabinRoofHalfW * 1.32, 0.045, 0.025),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    ledStrip.position.set(0, H + 0.06, metrics.wsTopZ + 0.062);
    rfLed.add(ledStrip);

    const rfCargo = makeModGroup('roof_cargo_box');
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(metrics.cabinRoofHalfW * 0.92, 0.28, rLen * 1.15), mats.trimDark);
    cargo.position.set(0, H + 0.17, midRoofZMod);
    rfCargo.add(cargo);
    const cargoCap = new THREE.Mesh(new THREE.BoxGeometry(metrics.cabinRoofHalfW * 0.86, 0.09, rLen * 1.05), paintMat);
    cargoCap.position.set(0, H + 0.31, midRoofZMod);
    rfCargo.add(cargoCap);

    // 5. Door Side Skirts / Blades
    const skirtLen = Math.max(0.65, rZ - fZ - metrics.archR * 1.9);
    const skirtMidZ = (fZ + rZ) * 0.5;
    const dCarbon = makeModGroup('door_carbon_trim');
    const dWide = makeModGroup('door_wide_blade');
    for (const side of [-1, 1]) {
      const skX = side * (W * 0.49);
      const cSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, skirtLen), mats.carbon);
      cSkirt.position.set(skX, gc + 0.065, skirtMidZ);
      dCarbon.add(cSkirt);

      const wBlade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.072, skirtLen * 1.04), paintMat);
      wBlade.position.set(side * (W * 0.525), gc + 0.07, skirtMidZ);
      dWide.add(wBlade);
    }

    // 6. Mirror Caps
    const mAero = makeModGroup('mirror_aero');
    const mCarbon = makeModGroup('mirror_carbon');
    for (const side of [-1, 1]) {
      const mx = side * (W * 0.52);
      const my = metrics.beltY + 0.06;
      const mz = metrics.cowlZ + 0.28;
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.14), mats.carbon);
      wing.position.set(mx, my + 0.045, mz);
      mAero.add(wing);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.095, 0.115), mats.carbon);
      cap.position.set(mx, my, mz);
      mCarbon.add(cap);
    }

    // 7. Fender Flares / Widebody Arches
    const fFlared = makeModGroup('fender_flared');
    const fWide = makeModGroup('fender_widebody');
    const archGeoF = new THREE.TorusGeometry(metrics.archR + 0.035, 0.055, 6, 18, Math.PI);
    const archGeoW = new THREE.TorusGeometry(metrics.archR + 0.06, 0.095, 7, 18, Math.PI);
    for (const wz of [fZ, rZ]) {
      for (const side of [-1, 1]) {
        const ax = side * (W * 0.495);
        const f1 = new THREE.Mesh(archGeoF, mats.trimDark);
        f1.rotation.y = Math.PI / 2;
        f1.position.set(ax, r + 0.02, wz);
        fFlared.add(f1);

        const f2 = new THREE.Mesh(archGeoW, paintMat);
        f2.rotation.y = Math.PI / 2;
        f2.position.set(side * (W * 0.525), r + 0.03, wz);
        fWide.add(f2);
      }
    }

    // 8. Grille Insert Styles
    const gMesh = makeModGroup('grille_mesh');
    const gBlack = makeModGroup('grille_blackout');
    const grY = gc + 0.25;
    const grM = new THREE.Mesh(new THREE.BoxGeometry(W * 0.52, 0.19, 0.06), mats.carbon);
    grM.position.set(0, grY, -L / 2 - 0.025);
    gMesh.add(grM);
    const grB = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 0.22, 0.065), mats.trimMatte);
    grB.position.set(0, grY, -L / 2 - 0.028);
    gBlack.add(grB);

    // 9. Headlight Halo Ring Mod
    const hlHalo = makeModGroup('hl_halo');
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    for (const side of [-1, 1]) {
      const hm = sampleFasciaMount(metrics, true, side * 0.68, hlY);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.015, 6, 18), haloMat);
      ring.position.set(hm.x * 0.96, hlY, hm.z - 0.018);
      ring.rotation.y = hm.yaw * 0.6;
      hlHalo.add(ring);
    }

    // 10. Exhaust Tip Styles
    const exDual = makeModGroup('exhaust_dual_chrome');
    const exQuad = makeModGroup('exhaust_quad_sport');
    const exTi = makeModGroup('exhaust_titanium_burn');
    const tipGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.18, 12);
    tipGeo.rotateX(Math.PI / 2);
    const tiMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.95, roughness: 0.15 });
    for (const tx of [-W * 0.24, W * 0.24]) {
      const t = new THREE.Mesh(tipGeo, mats.chrome);
      t.position.set(tx, gc + 0.095, L / 2 + 0.05);
      exDual.add(t);
      const tb = new THREE.Mesh(tipGeo, tiMat);
      tb.position.set(tx, gc + 0.095, L / 2 + 0.06);
      exTi.add(tb);
    }
    for (const tx of [-W * 0.3, -W * 0.21, W * 0.21, W * 0.3]) {
      const t = new THREE.Mesh(tipGeo, mats.chrome);
      t.scale.set(0.84, 0.84, 1);
      t.position.set(tx, gc + 0.095, L / 2 + 0.055);
      exQuad.add(t);
    }
  }

  // Curve-conforming Custom Decals (hug curved hood, arched roof, and side flanks smoothly!)
  const decalMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const accentDecalMat = new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.28, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const centerStripeGroup = new THREE.Group();
  const dualStripeGroup = new THREE.Group();
  const sideBandGroup = new THREE.Group();
  const liverySportGroup = new THREE.Group();
  const hoodAccentGroup = new THREE.Group();
  centerStripeGroup.visible = false;
  dualStripeGroup.visible = false;
  sideBandGroup.visible = false;
  liverySportGroup.visible = false;
  hoodAccentGroup.visible = false;
  if (isHero) {
    centerStripeGroup.add(
      new THREE.Mesh(getCachedGeo(`d_cs_h_${spec.id}`, () => buildCurvedHoodStripe(metrics, 0.26, 0)), decalMat),
      new THREE.Mesh(getCachedGeo(`d_cs_r_${spec.id}`, () => buildCurvedRoofStripe(metrics, 0.26, 0)), decalMat)
    );

    for (const ox of [-0.14, 0.14]) {
      dualStripeGroup.add(
        new THREE.Mesh(getCachedGeo(`d_ds_h_${spec.id}_${ox}`, () => buildCurvedHoodStripe(metrics, 0.11, ox)), decalMat),
        new THREE.Mesh(getCachedGeo(`d_ds_r_${spec.id}_${ox}`, () => buildCurvedRoofStripe(metrics, 0.11, ox)), decalMat)
      );
    }
    const doorLen = Math.max(0.55, metrics.rZ - metrics.fZ - metrics.archR * 2.1);
    const doorStart = metrics.fZ + metrics.archR * 1.05;
    const bandMidY = gc + (metrics.beltY - gc) * 0.42;
    for (const side of [-1, 1] as const) {
      const sb = new THREE.Mesh(
        getCachedGeo(`d_sb5_${spec.id}_${side}`, () => buildCurvedDoorSkin(metrics, side, doorStart, doorLen, 0, bandMidY, 0)),
        decalMat
      );
      sb.scale.set(1.004, 0.26, 0.96);
      sb.position.y = bandMidY;
      sideBandGroup.add(sb);

      const liv = new THREE.Mesh(
        getCachedGeo(`d_lv5_${spec.id}_${side}`, () => buildCurvedDoorSkin(metrics, side, doorStart, doorLen, 0, bandMidY, 0)),
        accentDecalMat
      );
      liv.scale.set(1.005, 0.16, 0.92);
      liv.position.y = bandMidY - 0.06;
      liverySportGroup.add(liv);
    }
    liverySportGroup.add(
      new THREE.Mesh(getCachedGeo(`d_lv_h_${spec.id}`, () => buildCurvedHoodStripe(metrics, 0.34, 0)), accentDecalMat)
    );
    hoodAccentGroup.add(
      new THREE.Mesh(getCachedGeo(`d_ha_h_${spec.id}`, () => buildCurvedHoodStripe(metrics, W * 0.42, 0)), mats.carbon)
    );
    bodyPivot.add(centerStripeGroup, dualStripeGroup, sideBandGroup, liverySportGroup, hoodAccentGroup);
  }

  // Lower-body mud splash coating overlay hugging curved sills between wheel arches
  const mudCoatMat = new THREE.MeshStandardMaterial({
    color: 0x4b321d,
    roughness: 0.94,
    metalness: 0.02,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const mudCoatGroup = new THREE.Group();
  mudCoatGroup.visible = false;
  const mudSpanZ = Math.max(0.45, metrics.rZ - metrics.fZ - metrics.archR * 2.02);
  const mudMidZ = (metrics.fZ + metrics.rZ) * 0.5;
  for (const side of [-1, 1]) {
    const mSide = new THREE.Mesh(new THREE.BoxGeometry(0.016, Math.max(0.16, (metrics.beltY - gc) * 0.42), mudSpanZ), mudCoatMat);
    mSide.position.set(side * (sampleBodyHalfWidth(metrics, mudMidZ) * 0.968), gc + 0.16, mudMidZ);
    mudCoatGroup.add(mSide);
  }
  const mRear = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.22, 0.018), mudCoatMat);
  mRear.position.set(0, gc + 0.16, L / 2 + 0.028);
  mudCoatGroup.add(mRear);
  bodyPivot.add(mudCoatGroup);

  const wheelDefs: Array<[number, number, boolean]> = [
    [-trackHalf, fZ, true],
    [trackHalf, fZ, true],
    [-trackHalf, rZ, false],
    [trackHalf, rZ, false],
  ];

  for (const [wx, wz, isFront] of wheelDefs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, r, wz);
    const wheel = createWheel(r, ww, spokeCount, rimMat, mats, spec.accentColor || '#E53935', lod);
    if (isHero) {
      // Optional Tire Style Sidewall Accent Ring (Whitewall / Sport Red Line / Mud Tread Collar)
      const tireRing = new THREE.Mesh(
        new THREE.TorusGeometry(r * 0.82, r * 0.048, 6, 20),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72 })
      );
      tireRing.rotation.y = Math.PI / 2;
      tireRing.position.x = ww * 0.47;
      tireRing.visible = false;
      wheel.spinGroup.add(tireRing);
      tireStyleAccents.push(tireRing);

      // Optional Rim Design Overlay Faces mounted cleanly on wheel face
      const makeOverlay = (child: THREE.Object3D): THREE.Group => {
        const g = new THREE.Group();
        g.position.x = ww * 0.4;
        g.visible = false;
        g.add(child);
        wheel.spinGroup.add(g);
        return g;
      };
      const multiGrp = new THREE.Group();
      for (let si = 0; si < 12; si++) {
        const a = (si / 12) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.025, r * 0.56, 0.026), rimMat);
        sp.position.set(0, Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
        sp.rotation.x = a;
        multiGrp.add(sp);
      }
      const dishGrp = new THREE.Mesh(new THREE.TorusGeometry(r * 0.58, r * 0.065, 8, 22), mats.chrome);
      dishGrp.rotation.y = Math.PI / 2;
      const meshGrp = new THREE.Group();
      for (let si = 0; si < 8; si++) {
        const a = (si / 8) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.024, r * 0.58, 0.022), rimMat);
        bar.position.set(0, Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24);
        bar.rotation.x = a + 0.45;
        meshGrp.add(bar);
      }
      const aeroGrp = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.028, 18), rimMat);
      aeroGrp.rotation.z = Math.PI / 2;
      rimStyleDiscs.push({
        multi: makeOverlay(multiGrp),
        dish: makeOverlay(dishGrp),
        mesh: makeOverlay(meshGrp),
        aero: makeOverlay(aeroGrp),
      });
    }
    if (wx < 0) wheel.assembly.rotation.y = Math.PI;
    steerPivot.add(wheel.assembly);
    root.add(steerPivot);
    if (isFront) steerPivots.push(steerPivot);
    wheels.push(wheel.spinGroup);
    wheelAssemblies.push(wheel.assembly);
  }

  let lightMode: VehicleLightingMode = 'day';
  let brakingNow = false;
  let lastDmgVer = -1;
  let lHlMult = 1;
  let rHlMult = 1;
  let lTlMult = 1;
  let rTlMult = 1;
  let lHlCrack = 0;
  let rHlCrack = 0;

  const applyHeadlightVisual = (time = 0) => {
    const baseInt = lightMode === 'night' ? 2.8 : lightMode === 'dusk' ? 1.9 : 0.72;
    const lFlick = lHlCrack > 0.35 && lHlCrack < 0.85 ? (Math.sin(time * 24) > -0.3 ? 1 : 0.2) : 1;
    const rFlick = rHlCrack > 0.35 && rHlCrack < 0.85 ? (Math.sin(time * 19 + 1.4) > -0.3 ? 1 : 0.2) : 1;
    if (isHero) {
      hlMatL.emissiveIntensity = baseInt * lHlMult * lFlick;
      hlMatR.emissiveIntensity = baseInt * rHlMult * rFlick;
    }
    if (leftHlMesh) leftHlMesh.visible = lHlMult > 0 || isHero;
    if (rightHlMesh) rightHlMesh.visible = rHlMult > 0 || isHero;
    const beamsOn = lightMode === 'night' || lightMode === 'dusk';
    if (leftBeamMesh) leftBeamMesh.visible = beamsOn && lHlMult * lFlick > 0.1;
    if (rightBeamMesh) rightBeamMesh.visible = beamsOn && rHlMult * rFlick > 0.1;
  };

  const applyBrakeVisual = () => {
    const idleRear = lightMode === 'night' ? 1.15 : lightMode === 'dusk' ? 0.92 : 0.55;
    const activeRear = brakingNow ? 2.8 : idleRear;
    if (isHero) {
      brakeMatL.emissiveIntensity = activeRear * lTlMult;
      brakeMatR.emissiveIntensity = activeRear * rTlMult;
      brakeMatCenter.emissiveIntensity = activeRear * Math.max(lTlMult, rTlMult);
    } else {
      const matL = lTlMult <= 0 ? mats.trimMatte : brakingNow ? mats.brakeOn : mats.brakeOff;
      const matR = rTlMult <= 0 ? mats.trimMatte : brakingNow ? mats.brakeOn : mats.brakeOff;
      for (const m of brakeMeshesL) m.material = matL;
      for (const m of brakeMeshesR) m.material = matR;
      const matC = Math.max(lTlMult, rTlMult) <= 0 ? mats.trimMatte : brakingNow ? mats.brakeOn : mats.brakeOff;
      for (const m of brakeMeshesCenter) m.material = matC;
    }
  };

  const dmgPenScratch = {
    engineMult: 1, topSpeedMult: 1, steerLagMult: 1, steerPull: 0, gripMult: 1,
    leftHeadlightMult: 1, rightHeadlightMult: 1, leftTaillightMult: 1, rightTaillightMult: 1,
  };

  const allWheelPivots: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const p = wheelAssemblies[i].parent as THREE.Group;
    if (p) allWheelPivots.push(p);
  }

  const getCarPartWorldPose = (partId: DetachedPartId): DetachedPartPose | null => {
    root.updateMatrixWorld(true);
    const colorHex = paintMat.color.getHex();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const size = new THREE.Vector3();

    if (partId === 'front_bumper') {
      frontBumperGroup.getWorldPosition(pos);
      frontBumperGroup.getWorldQuaternion(quat);
      size.set(W * 0.96, 0.19, 0.28);
      return { position: pos, quaternion: quat, size, colorHex };
    }
    if (partId === 'rear_bumper') {
      rearBumperGroup.getWorldPosition(pos);
      rearBumperGroup.getWorldQuaternion(quat);
      size.set(W * 0.94, 0.18, 0.24);
      return { position: pos, quaternion: quat, size, colorHex };
    }
    if (partId === 'hood') {
      hoodGroup.getWorldPosition(pos);
      hoodGroup.getWorldQuaternion(quat);
      pos.y -= 0.01;
      const offset = new THREE.Vector3(0, 0, -L * 0.14).applyQuaternion(quat);
      pos.add(offset);
      size.set(W * 0.76, 0.045, L * 0.28);
      return { position: pos, quaternion: quat, size, colorHex };
    }
    if (partId === 'door_fl' || partId === 'door_fr' || partId === 'door_rl' || partId === 'door_rr') {
      const grp =
        partId === 'door_fl'
          ? frontLeftDoorGroup
          : partId === 'door_fr'
            ? frontRightDoorGroup
            : partId === 'door_rl'
              ? rearLeftDoorGroup
              : rearRightDoorGroup;
      if (!isDetailed) return null;
      const doorLen = partId === 'door_fl' || partId === 'door_fr' ? L * 0.18 : L * 0.165;
      grp.getWorldPosition(pos);
      grp.getWorldQuaternion(quat);
      const off = new THREE.Vector3(0, 0, doorLen * 0.5).applyQuaternion(quat);
      pos.add(off);
      size.set(0.055, (H - gc) * 0.39, doorLen);
      return { position: pos, quaternion: quat, size, colorHex };
    }
    if (partId === 'mirror_l' || partId === 'mirror_r') {
      const grp = partId === 'mirror_l' ? leftMirrorGroup : rightMirrorGroup;
      grp.getWorldPosition(pos);
      grp.getWorldQuaternion(quat);
      size.set(0.22, 0.1, 0.13);
      return { position: pos, quaternion: quat, size, colorHex };
    }
    if (partId === 'headlight_l' || partId === 'headlight_r') {
      const m = partId === 'headlight_l' ? leftHlMesh : rightHlMesh;
      if (!m) return null;
      m.getWorldPosition(pos);
      m.getWorldQuaternion(quat);
      size.set(0.22, 0.1, 0.1);
      return { position: pos, quaternion: quat, size, colorHex: 0xf8fafc, emissiveHex: 0xe2e8f0 };
    }
    if (partId === 'taillight_l' || partId === 'taillight_r') {
      const arr = partId === 'taillight_l' ? brakeMeshesL : brakeMeshesR;
      const m = arr[0] || brakeMeshesCenter[0];
      if (!m) return null;
      m.getWorldPosition(pos);
      m.getWorldQuaternion(quat);
      size.set(0.24, 0.09, 0.08);
      return { position: pos, quaternion: quat, size, colorHex: 0xdc2626, emissiveHex: 0xff2222 };
    }
    return null;
  };

  const resetDamage = () => {
    lastDmgVer = -1;
    lHlMult = 1; rHlMult = 1; lTlMult = 1; rTlMult = 1;
    lHlCrack = 0; rHlCrack = 0;
    frontBumperGroup.visible = true;
    frontBumperGroup.position.set(0, gc + 0.12, -L / 2 + 0.11);
    frontBumperGroup.rotation.set(0, 0, 0);
    rearBumperGroup.visible = true;
    rearBumperGroup.position.set(0, gc + 0.12, L / 2 - 0.11);
    rearBumperGroup.rotation.set(0, 0, 0);
    hoodGroup.visible = true;
    hoodGroup.rotation.set(0, 0, 0);
    if (engBayMesh) engBayMesh.visible = false;
    leftMirrorGroup.visible = true;
    leftMirrorGroup.rotation.set(0, 0, 0);
    rightMirrorGroup.visible = true;
    rightMirrorGroup.rotation.set(0, 0, 0);
    const isFourDoorCar = !isExotic && archetype !== 'mini_hatch';
    frontLeftDoorGroup.visible = isDetailed;
    frontLeftDoorGroup.rotation.set(0, 0, 0);
    frontRightDoorGroup.visible = isDetailed;
    frontRightDoorGroup.rotation.set(0, 0, 0);
    rearLeftDoorGroup.visible = isDetailed && isFourDoorCar;
    rearLeftDoorGroup.rotation.set(0, 0, 0);
    rearRightDoorGroup.visible = isDetailed && isFourDoorCar;
    rearRightDoorGroup.rotation.set(0, 0, 0);
    if (leftHlMesh) leftHlMesh.visible = true;
    if (rightHlMesh) rightHlMesh.visible = true;
    for (const m of brakeMeshesL) m.visible = true;
    for (const m of brakeMeshesR) m.visible = true;
    if (wsCrackMesh) wsCrackMesh.visible = false;
    if (hoodScuffMesh) hoodScuffMesh.visible = false;
    if (leftDoorScuffMesh) leftDoorScuffMesh.visible = false;
    if (rightDoorScuffMesh) rightDoorScuffMesh.visible = false;
    if (rearScuffMesh) rearScuffMesh.visible = false;
    wheelAssemblies[0].rotation.set(0, Math.PI, 0);
    wheelAssemblies[1].rotation.set(0, 0, 0);
    wheelAssemblies[2].rotation.set(0, Math.PI, 0);
    wheelAssemblies[3].rotation.set(0, 0, 0);
    applyHeadlightVisual(0);
    applyBrakeVisual();
  };

  const cockpitEyeLocal: [number, number, number] = [
    -cabinWidth * 0.21,
    gc + (H - gc) * (archetype === 'supercar' || archetype === 'hypercar' ? 0.72 : 0.77),
    -L * 0.02,
  ];
  let currentMudLevel = 0;

  return {
    root,
    bodyPivot,
    steerPivots,
    wheels,
    brakeLights: isHero ? [brakeMatL, brakeMatR, brakeMatCenter] : [],
    paintMaterials: [paintMat],
    detailGroup,
    beamGroup,
    cockpitEyeLocal,
    setColor(hex: string) {
      if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) paintMat.color.set(hex);
    },
    setBraking(on: boolean) {
      brakingNow = on;
      applyBrakeVisual();
    },
    setDetailLevel(near: boolean) {
      detailGroup.visible = near;
    },
    setHeadlightBeams(on: boolean) {
      beamGroup.visible = on;
    },
    setLightingMode(mode: VehicleLightingMode) {
      lightMode = mode;
      beamGroup.visible = mode === 'night' || mode === 'dusk';
      applyHeadlightVisual(0);
      applyBrakeVisual();
    },
    applyCustomization(custom: VehicleCustomization | undefined) {
      const hex = custom?.paintHex || spec.defaultColor;
      if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) paintMat.color.set(hex);
      const finish = custom?.paintFinish || 'metallic';
      if (finish === 'matte') {
        paintMat.metalness = 0.06;
        paintMat.roughness = 0.72;
        paintMat.clearcoat = 0.05;
        paintMat.clearcoatRoughness = 0.7;
      } else if (finish === 'satin') {
        paintMat.metalness = 0.28;
        paintMat.roughness = 0.42;
        paintMat.clearcoat = 0.35;
        paintMat.clearcoatRoughness = 0.35;
      } else if (finish === 'chrome') {
        paintMat.metalness = 0.96;
        paintMat.roughness = 0.08;
        paintMat.clearcoat = 1.0;
        paintMat.clearcoatRoughness = 0.02;
      } else if (finish === 'glossy') {
        paintMat.metalness = 0.14;
        paintMat.roughness = 0.16;
        paintMat.clearcoat = 1.0;
        paintMat.clearcoatRoughness = 0.04;
      } else {
        paintMat.metalness = isExotic ? 0.38 : 0.28;
        paintMat.roughness = isExotic ? 0.2 : 0.24;
        paintMat.clearcoat = isHero ? 1.0 : 0.86;
        paintMat.clearcoatRoughness = isHero ? 0.06 : 0.11;
      }
      if (isHero) {
        if (custom?.rimColor && /^#[0-9a-fA-F]{6}$/.test(custom.rimColor)) {
          rimMat.color.set(custom.rimColor);
        } else {
          rimMat.color.setHex(defaultRimHex);
        }
        const tint = custom?.windowTint || 'clear';
        glassMat.opacity = tint === 'dark' ? 0.84 : tint === 'smoke' ? 0.68 : baseGlassOpacity;

        centerStripeGroup.visible = custom?.decal === 'racing_stripe';
        dualStripeGroup.visible = custom?.decal === 'dual_stripe';
        sideBandGroup.visible = custom?.decal === 'side_band';
        liverySportGroup.visible = custom?.decal === 'livery_sport';
        hoodAccentGroup.visible = custom?.decal === 'hood_accent';

        const sg = (bodyPivot.userData as Record<string, { stock: THREE.Group; lip: THREE.Group; wing: THREE.Group }>).spoilerGroups;
        if (sg) {
          const sp = custom?.spoilerStyle || 'stock';
          sg.stock.visible = sp === 'stock';
          sg.lip.visible = sp === 'lip' && spec.spoiler !== 'lip';
          if (sp === 'lip' && spec.spoiler === 'lip') sg.stock.visible = true;
          sg.wing.visible = sp === 'gt_wing' && spec.spoiler !== 'gt_wing' && spec.spoiler !== 'swan_neck';
          if (sp === 'gt_wing' && (spec.spoiler === 'gt_wing' || spec.spoiler === 'swan_neck')) sg.stock.visible = true;
        }

        // Toggle exterior body modification groups
        const show = (k: string, on: boolean) => {
          if (modGroups[k]) modGroups[k].visible = on;
        };
        show('fb_sport', custom?.frontBumper === 'sport');
        show('fb_aggressive', custom?.frontBumper === 'aggressive');
        show('fb_rally', custom?.frontBumper === 'rally');
        show('rb_sport', custom?.rearBumper === 'sport');
        show('rb_aggressive', custom?.rearBumper === 'aggressive');
        show('rb_rally', custom?.rearBumper === 'rally');
        show('hood_vented', custom?.hoodStyle === 'vented');
        show('hood_scoop', custom?.hoodStyle === 'scoop');
        show('hood_carbon', custom?.hoodStyle === 'carbon');
        show('roof_rack', custom?.roofAccessory === 'rack');
        show('roof_light_bar', custom?.roofAccessory === 'light_bar');
        show('roof_cargo_box', custom?.roofAccessory === 'cargo_box');
        show('door_carbon_trim', custom?.doorStyle === 'carbon_trim');
        show('door_wide_blade', custom?.doorStyle === 'wide_blade');
        show('mirror_aero', custom?.mirrorStyle === 'aero');
        show('mirror_carbon', custom?.mirrorStyle === 'carbon');
        show('fender_flared', custom?.fenderStyle === 'flared');
        show('fender_widebody', custom?.fenderStyle === 'widebody');
        show('grille_mesh', custom?.grilleStyle === 'mesh');
        show('grille_blackout', custom?.grilleStyle === 'blackout');
        show('hl_halo', custom?.headlightStyle === 'halo');
        show('exhaust_dual_chrome', custom?.exhaustStyle === 'dual_chrome');
        show('exhaust_quad_sport', custom?.exhaustStyle === 'quad_sport');
        show('exhaust_titanium_burn', custom?.exhaustStyle === 'titanium_burn');

        // Headlight & taillight tints
        const hlStyle = custom?.headlightStyle || 'stock';
        const hlCol = hlStyle === 'yellow_gt' ? 0xfde047 : hlStyle === 'smoked' ? 0x94a3b8 : 0xfff8e7;
        hlMatL.emissive.setHex(hlCol);
        hlMatR.emissive.setHex(hlCol);
        const tlStyle = custom?.taillightStyle || 'stock';
        const tlCol = tlStyle === 'smoked' ? 0x7f1d1d : tlStyle === 'clear' ? 0xf87171 : 0xef4444;
        brakeMatL.emissive.setHex(tlCol);
        brakeMatR.emissive.setHex(tlCol);
        brakeMatCenter.emissive.setHex(tlCol);

        // Wheel rim design & subtle rim scaling (keeps tires grounded!)
        const rStyle = custom?.rimStyle || 'stock';
        const rScale = Math.max(0.92, Math.min(1.12, custom?.rimSize ?? 1.0));
        for (const rs of rimStyleDiscs) {
          rs.multi.visible = rStyle === 'multi_spoke';
          rs.dish.visible = rStyle === 'deep_dish';
          rs.mesh.visible = rStyle === 'mesh';
          rs.aero.visible = rStyle === 'aero';
          rs.multi.scale.set(1, rScale, rScale);
          rs.dish.scale.set(1, rScale, rScale);
          rs.mesh.scale.set(1, rScale, rScale);
          rs.aero.scale.set(1, rScale, rScale);
        }

        // Tire sidewall accent ring (whitewall / sport redline / offroad dark collar)
        const tStyle = custom?.tireStyle || 'street';
        for (const acc of tireStyleAccents) {
          const mat = acc.material as THREE.MeshStandardMaterial;
          if (tStyle === 'whitewall') {
            acc.visible = true;
            mat.color.setHex(0xf8fafc);
          } else if (tStyle === 'sport') {
            acc.visible = true;
            mat.color.setHex(0xef4444);
          } else if (tStyle === 'offroad') {
            acc.visible = true;
            mat.color.setHex(0x27272a);
          } else {
            acc.visible = false;
          }
        }

        // Interior color, steering wheel style & dashboard trim
        if (cockpitHandles?.seatMat && custom?.interiorColor && /^#[0-9a-fA-F]{6}$/.test(custom.interiorColor)) {
          cockpitHandles.seatMat.color.set(custom.interiorColor);
        }
        if (cockpitHandles?.dashMatLocal) {
          const ds = custom?.dashboardStyle || 'standard';
          cockpitHandles.dashMatLocal.color.setHex(
            ds === 'carbon' ? 0x16191f : ds === 'classic' ? 0x4b2e1b : ds === 'digital' ? 0x111827 : 0x1f242d
          );
          if (cockpitHandles.dashStripMat) {
            cockpitHandles.dashStripMat.color.setHex(
              ds === 'digital' ? 0x38bdf8 : ds === 'classic' ? 0xd97706 : ds === 'carbon' ? 0xef4444 : 0x94a3b8
            );
          }
        }
        if (cockpitHandles?.swRimMat) {
          const sw = custom?.steeringWheelStyle || 'stock';
          cockpitHandles.swRimMat.color.setHex(
            sw === 'wood' ? 0x7c4722 : sw === 'sport' ? 0x18181b : 0x1f242d
          );
          if (cockpitHandles.swTopMark) {
            cockpitHandles.swTopMark.visible = sw === 'sport' || sw === 'flat_bottom';
          }
          if (cockpitHandles.swRim) {
            cockpitHandles.swRim.scale.set(1, sw === 'flat_bottom' ? 0.88 : 1, 1);
          }
        }

        // Suspension ride height offset
        bodyPivot.position.y = Math.max(-0.05, Math.min(0.08, custom?.rideHeight ?? 0));

        // Dynamic canvas license plate text
        const nextPlate = (custom?.plateText || 'RRM 01').toUpperCase().slice(0, 10);
        if (nextPlate !== currentPlateText) {
          currentPlateText = nextPlate;
          const nextTex = makePlateCanvasTexture(nextPlate);
          if (currentPlateTex) currentPlateTex.dispose();
          currentPlateTex = nextTex;
          heroPlateMat.map = nextTex;
          heroPlateMat.needsUpdate = true;
        }
      }
    },
    setOpenState(open: { doors?: boolean; hood?: boolean; trunk?: boolean }) {
      const st = (bodyPivot.userData.openState as { doors: boolean; hood: boolean; trunk: boolean } | undefined) || {
        doors: false,
        hood: false,
        trunk: false,
      };
      if (typeof open.doors === 'boolean') st.doors = open.doors;
      if (typeof open.hood === 'boolean') st.hood = open.hood;
      if (typeof open.trunk === 'boolean') st.trunk = open.trunk;
      bodyPivot.userData.openState = st;
    },
    updateOpenAnimation(dt: number) {
      if (!isHero) return;
      const st = bodyPivot.userData.openState as { doors: boolean; hood: boolean; trunk: boolean } | undefined;
      if (!st) return;
      const k = 1 - Math.exp(-6.5 * dt);
      const tDoor = st.doors ? 0.92 : 0;
      const tHood = st.hood ? -0.78 : 0;
      const tTrunk = st.trunk ? 0.82 : 0;
      if (isDetailed) {
        frontLeftDoorGroup.rotation.y += (-tDoor - frontLeftDoorGroup.rotation.y) * k;
        frontRightDoorGroup.rotation.y += (tDoor - frontRightDoorGroup.rotation.y) * k;
        if (rearLeftDoorGroup.visible) rearLeftDoorGroup.rotation.y += (-tDoor * 0.82 - rearLeftDoorGroup.rotation.y) * k;
        if (rearRightDoorGroup.visible) rearRightDoorGroup.rotation.y += (tDoor * 0.82 - rearRightDoorGroup.rotation.y) * k;
      }
      hoodGroup.rotation.x += (tHood - hoodGroup.rotation.x) * k;
      if (engBayMesh) engBayMesh.visible = Math.abs(hoodGroup.rotation.x) > 0.08;
      trunkPivot.visible = st.trunk || trunkPivot.rotation.x > 0.02;
      trunkPivot.rotation.x += (tTrunk - trunkPivot.rotation.x) * k;
      const tBay = trunkPivot.userData.bay as THREE.Mesh | undefined;
      if (tBay) tBay.visible = trunkPivot.rotation.x > 0.08;
    },
    setMudLevel(level: number) {
      const clamped = Math.max(0, Math.min(1, level));
      if (Math.abs(clamped - currentMudLevel) < 0.02 && (clamped === 0) === !mudCoatGroup.visible) return;
      currentMudLevel = clamped;
      mudCoatGroup.visible = clamped > 0.03;
      mudCoatMat.opacity = clamped * 0.82;
    },
    setWheelDroop(droop: number) {
      const d = Math.max(-0.18, Math.min(0.2, droop));
      for (let i = 0; i < allWheelPivots.length; i++) {
        allWheelPivots[i].position.y = r - d;
      }
    },
    setWheelOffsets(fl: number, fr: number, rl: number, rr: number) {
      if (allWheelPivots.length >= 4) {
        allWheelPivots[0].position.y = r - Math.max(-0.15, Math.min(0.18, fl));
        allWheelPivots[1].position.y = r - Math.max(-0.15, Math.min(0.18, fr));
        allWheelPivots[2].position.y = r - Math.max(-0.15, Math.min(0.18, rl));
        allWheelPivots[3].position.y = r - Math.max(-0.15, Math.min(0.18, rr));
      }
    },
    getPartWorldPose: getCarPartWorldPose,
    updateCockpit(steerAngle: number, speedKmh: number, maxSpeedKmh: number, rpmRatio: number, warnOn: boolean) {
      if (!cockpitHandles) return;
      cockpitHandles.steeringPivot.rotation.z = steerAngle * 2.2;
      const rpmFrac = Math.max(0.08, Math.min(1, rpmRatio));
      cockpitHandles.rpmBar.scale.x = rpmFrac;
      cockpitHandles.rpmMat.color.setHex(rpmFrac > 0.85 ? 0xef4444 : 0xfbbf24);
      const spdFrac = Math.max(0.06, Math.min(1, speedKmh / Math.max(80, maxSpeedKmh)));
      cockpitHandles.speedBar.scale.x = spdFrac;
      cockpitHandles.warnMat.color.setHex(warnOn ? 0xef4444 : 0x1e293b);
    },
    applyDamage(d: VehicleDamageState, time: number) {
      // Only refresh flicker if either headlight is cracked (0.35..0.85)
      if ((lHlCrack > 0.35 && lHlCrack < 0.85) || (rHlCrack > 0.35 && rHlCrack < 0.85)) {
        applyHeadlightVisual(time);
      }
      if (d.version === lastDmgVer) return;
      lastDmgVer = d.version;

      computeDamagePenalties(d, dmgPenScratch);
      lHlMult = dmgPenScratch.leftHeadlightMult;
      rHlMult = dmgPenScratch.rightHeadlightMult;
      lTlMult = dmgPenScratch.leftTaillightMult;
      rTlMult = dmgPenScratch.rightTaillightMult;
      lHlCrack = d.leftHeadlight;
      rHlCrack = d.rightHeadlight;

      // Front bumper: bend/sag progressively, detach cleanly at >= 0.82
      if (d.frontBumper >= 0.82 || d.detachedParts.front_bumper) {
        frontBumperGroup.visible = false;
      } else {
        frontBumperGroup.visible = true;
        frontBumperGroup.position.set(0, gc + 0.12 - d.frontBumper * 0.085, -L / 2 + 0.11 + d.frontBumper * 0.05);
        frontBumperGroup.rotation.set(d.frontBumper * 0.12, (d.rightHeadlight - d.leftHeadlight) * 0.06, d.frontBumper * 0.06);
      }

      // Rear bumper: bend/sag progressively, detach cleanly at >= 0.82
      if (d.rearBumper >= 0.82 || d.detachedParts.rear_bumper) {
        rearBumperGroup.visible = false;
      } else {
        rearBumperGroup.visible = true;
        rearBumperGroup.position.set(0, gc + 0.12 - d.rearBumper * 0.08, L / 2 - 0.11 - d.rearBumper * 0.05);
        rearBumperGroup.rotation.set(-d.rearBumper * 0.12, 0, -d.rearBumper * 0.05);
      }

      // Hood: crease/pop upward, detach cleanly on severe front collision (internal bay stays hidden until hood detaches)
      if (d.hood >= 0.82 || d.detachedParts.hood) {
        hoodGroup.visible = false;
        if (engBayMesh) engBayMesh.visible = true;
      } else {
        hoodGroup.visible = true;
        hoodGroup.rotation.set(-d.hood * 0.14, 0, (d.leftHeadlight - d.rightHeadlight) * 0.03);
        if (engBayMesh) engBayMesh.visible = false;
      }

      // Front & rear doors: pop slightly ajar before detaching cleanly on serious side collisions
      const isFourDoorCar = !isExotic && archetype !== 'mini_hatch';
      if (isDetailed) {
        if (d.frontLeftDoor >= 0.78 || d.detachedParts.door_fl) {
          frontLeftDoorGroup.visible = false;
        } else {
          frontLeftDoorGroup.visible = true;
          frontLeftDoorGroup.rotation.y = -Math.max(0, d.frontLeftDoor - 0.35) * 0.34;
        }
        if (d.frontRightDoor >= 0.78 || d.detachedParts.door_fr) {
          frontRightDoorGroup.visible = false;
        } else {
          frontRightDoorGroup.visible = true;
          frontRightDoorGroup.rotation.y = Math.max(0, d.frontRightDoor - 0.35) * 0.34;
        }
        if (isFourDoorCar) {
          if (d.rearLeftDoor >= 0.78 || d.detachedParts.door_rl) {
            rearLeftDoorGroup.visible = false;
          } else {
            rearLeftDoorGroup.visible = true;
            rearLeftDoorGroup.rotation.y = -Math.max(0, d.rearLeftDoor - 0.35) * 0.32;
          }
          if (d.rearRightDoor >= 0.78 || d.detachedParts.door_rr) {
            rearRightDoorGroup.visible = false;
          } else {
            rearRightDoorGroup.visible = true;
            rearRightDoorGroup.rotation.y = Math.max(0, d.rearRightDoor - 0.35) * 0.32;
          }
        }
      }

      // Hide detached headlight/taillight lenses on extreme hits
      if (leftHlMesh) leftHlMesh.visible = !(d.detachedParts.headlight_l || d.leftHeadlight >= 0.85);
      if (rightHlMesh) rightHlMesh.visible = !(d.detachedParts.headlight_r || d.rightHeadlight >= 0.85);
      const lTlVisible = !(d.detachedParts.taillight_l || d.leftTaillight >= 0.85);
      const rTlVisible = !(d.detachedParts.taillight_r || d.rightTaillight >= 0.85);
      for (const m of brakeMeshesL) m.visible = lTlVisible;
      for (const m of brakeMeshesR) m.visible = rTlVisible;

      // Side mirrors: tilt on bruise, snap off cleanly at >= 0.65
      leftMirrorGroup.visible = !(d.leftMirror >= 0.65 || d.detachedParts.mirror_l);
      if (leftMirrorGroup.visible) leftMirrorGroup.rotation.set(d.leftMirror * 0.35, -d.leftMirror * 0.45, -d.leftMirror * 0.25);
      rightMirrorGroup.visible = !(d.rightMirror >= 0.65 || d.detachedParts.mirror_r);
      if (rightMirrorGroup.visible) rightMirrorGroup.rotation.set(d.rightMirror * 0.35, d.rightMirror * 0.45, -d.rightMirror * 0.25);

      // Scuff & crack decals fade in smoothly with localized component damage
      if (wsCrackMesh && wsCrackMat) {
        wsCrackMesh.visible = d.windshield > 0.16;
        wsCrackMat.opacity = Math.min(0.92, d.windshield * 1.1);
      }
      if (hoodScuffMesh && hoodScuffMat) {
        hoodScuffMesh.visible = d.hood > 0.15;
        hoodScuffMat.opacity = Math.min(0.9, d.hood * 1.05);
      }
      if (leftDoorScuffMesh && leftDoorScuffMat) {
        leftDoorScuffMesh.visible = d.leftDoor > 0.14;
        leftDoorScuffMat.opacity = Math.min(0.9, d.leftDoor * 1.05);
      }
      if (rightDoorScuffMesh && rightDoorScuffMat) {
        rightDoorScuffMesh.visible = d.rightDoor > 0.14;
        rightDoorScuffMat.opacity = Math.min(0.9, d.rightDoor * 1.05);
      }
      if (rearScuffMesh && rearScuffMat) {
        rearScuffMesh.visible = d.rearPanels > 0.14;
        rearScuffMat.opacity = Math.min(0.9, d.rearPanels * 1.05);
      }

      // Damaged wheels exhibit subtle realistic camber/toe misalignment synced with physics
      wheelAssemblies[0].rotation.set(0, Math.PI - d.frontLeftWheel * 0.14, d.frontLeftWheel * 0.16);
      wheelAssemblies[1].rotation.set(0, d.frontRightWheel * 0.14, -d.frontRightWheel * 0.16);
      wheelAssemblies[2].rotation.set(0, Math.PI - d.rearLeftWheel * 0.08, d.rearLeftWheel * 0.12);
      wheelAssemblies[3].rotation.set(0, d.rearRightWheel * 0.08, -d.rearRightWheel * 0.12);

      applyHeadlightVisual(time);
      applyBrakeVisual();
    },
    resetDamage,
    dispose() {
      paintMat.dispose();
      decalMat.dispose();
      accentDecalMat.dispose();
      mudCoatMat.dispose();
      if (isHero) {
        rimMat.dispose();
        glassMat.dispose();
        heroPlateMat.dispose();
        currentPlateTex?.dispose();
        cockpitHandles?.rpmMat.dispose();
        cockpitHandles?.speedMat.dispose();
        cockpitHandles?.warnMat.dispose();
        cockpitHandles?.seatMat?.dispose();
        cockpitHandles?.dashMatLocal?.dispose();
        cockpitHandles?.swRimMat?.dispose();
        cockpitHandles?.dashStripMat?.dispose();
        brakeMatL.dispose();
        brakeMatR.dispose();
        brakeMatCenter.dispose();
        hlMatL.dispose();
        hlMatR.dispose();
      }
      wsCrackMat?.dispose();
      hoodScuffMat?.dispose();
      leftDoorScuffMat?.dispose();
      rightDoorScuffMat?.dispose();
      rearScuffMat?.dispose();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (!m.geometry.userData.shared) m.geometry.dispose();
        }
      });
    },
  };
}

function makeTankShape(arch: BikeArchetype): THREE.Shape {
  const s = new THREE.Shape();
  if (arch === 'cruiser') {
    s.moveTo(-0.26, 0.0);
    s.quadraticCurveTo(-0.18, 0.14, 0.02, 0.2);
    s.quadraticCurveTo(0.24, 0.22, 0.28, 0.04);
    s.lineTo(0.22, -0.02);
    s.lineTo(-0.26, -0.02);
  } else if (arch === 'superbike') {
    s.moveTo(-0.28, 0.02);
    s.quadraticCurveTo(-0.08, 0.22, 0.18, 0.24);
    s.lineTo(0.32, 0.08);
    s.lineTo(0.24, -0.04);
    s.lineTo(-0.28, -0.02);
  } else {
    s.moveTo(-0.24, 0.0);
    s.quadraticCurveTo(-0.06, 0.16, 0.14, 0.2);
    s.quadraticCurveTo(0.28, 0.18, 0.28, 0.0);
    s.lineTo(-0.24, -0.02);
  }
  s.closePath();
  return s;
}

function buildMotorcycleRig(
  spec: VehicleSpecs,
  paintHex: string,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  lod: VehicleLod
): VehicleRig {
  const mats = getSharedMaterials(textures, isSoftwareGl);
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const detailGroup = new THREE.Group();
  const beamGroup = new THREE.Group();
  beamGroup.visible = false;
  root.add(bodyPivot);
  bodyPivot.add(detailGroup);
  bodyPivot.add(beamGroup);

  const { length: L, wheelRadius: r, wheelWidth: ww, wheelBase: wb } = spec.dimensions;
  const archetype = spec.archetype as BikeArchetype;
  const isHero = lod === 'hero';
  const safeHex = paintHex && /^#[0-9a-fA-F]{6}$/.test(paintHex) ? paintHex : spec.defaultColor || '#DC2626';

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(safeHex),
    metalness: archetype === 'superbike' ? 0.38 : 0.28,
    roughness: archetype === 'superbike' ? 0.2 : 0.25,
    clearcoat: isHero ? 1.0 : 0.84,
    clearcoatRoughness: isHero ? 0.055 : 0.11,
    clearcoatNormalMap: textures.paintFlakeNormal,
    clearcoatNormalScale: new THREE.Vector2(0.022, 0.022),
    normalMap: textures.paintFlakeNormal,
    normalScale: new THREE.Vector2(0.035, 0.035),
    envMapIntensity: isHero ? 0.92 : 0.72,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.id === 'duke_390' ? '#EA580C' : spec.secondaryColor || '#1C2026'),
    metalness: 0.72,
    roughness: 0.3,
  });

  const brakeMat = isHero
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.taillightMap,
        emissive: 0xff2222,
        emissiveMap: textures.taillightMap,
        emissiveIntensity: 0.9,
        roughness: 0.12,
      })
    : mats.brakeOff;

  const shadowPlane = new THREE.Mesh(
    getCachedGeo(`bshad3_${Math.round(L * 10)}`, () => {
      const g = new THREE.PlaneGeometry(1.05, L * 1.28);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    mats.shadow
  );
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  const fZ = -wb * 0.5;
  const rZ = wb * 0.5;
  const baseBikeRimMat = archetype === 'superbike' ? mats.rimDark : mats.rimLight;
  const rimMat = isHero ? baseBikeRimMat.clone() : baseBikeRimMat;
  const defaultBikeRimHex = rimMat.color.getHex();
  const bikeMudMat = new THREE.MeshStandardMaterial({
    color: 0x4b321d,
    roughness: 0.94,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const bikeMudGroup = new THREE.Group();
  bikeMudGroup.visible = false;
  for (const side of [-1, 1]) {
    const bm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.24, 0.55), bikeMudMat);
    bm.position.set(side * 0.16, r + 0.18, 0);
    bikeMudGroup.add(bm);
  }
  bodyPivot.add(bikeMudGroup);

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, r, fZ);
  bodyPivot.add(frontSteer);

  // Detailed wheels WITH drilled rotors & calipers on BOTH player & AI motorcycles!
  const rearWheel = createWheel(r, ww * 1.15, archetype === 'cruiser' ? 10 : 6, rimMat, mats, spec.accentColor || '#E53935', lod === 'traffic' ? 'ai' : lod, true);
  rearWheel.assembly.position.set(0, r, rZ);
  bodyPivot.add(rearWheel.assembly);

  // Rear drive sprocket & chain guard
  const sprocket = new THREE.Mesh(
    getCachedGeo(`bsprock_${Math.round(r * 100)}`, () => {
      const g = new THREE.CylinderGeometry(r * 0.34, r * 0.34, 0.022, 12);
      g.rotateZ(Math.PI / 2);
      return g;
    }),
    mats.brushedMetal
  );
  sprocket.position.set(-ww * 0.62, r, rZ);
  bodyPivot.add(sprocket);

  const frontWheel = createWheel(r, ww, archetype === 'cruiser' ? 10 : 6, rimMat, mats, spec.accentColor || '#E53935', lod === 'traffic' ? 'ai' : lod, true);
  frontSteer.add(frontWheel.assembly);

  // Twin inverted telescopic forks + triple clamp
  const forkGeo = getCachedGeo('bfork3', () => new THREE.CylinderGeometry(0.028, 0.022, 0.7, 10));
  const forkMat = archetype === 'superbike' || archetype === 'naked' ? mats.goldFork : mats.chrome;
  for (const side of [-0.1, 0.1]) {
    const fork = new THREE.Mesh(forkGeo, forkMat);
    fork.position.set(side, 0.31, 0.09);
    fork.rotation.x = 0.3;
    frontSteer.add(fork);
  }
  const tripleClamp = new THREE.Mesh(
    getCachedGeo('bclamp', () => new THREE.BoxGeometry(0.26, 0.036, 0.11)),
    mats.trimDark
  );
  tripleClamp.position.set(0, 0.56, 0.17);
  tripleClamp.rotation.x = 0.3;
  frontSteer.add(tripleClamp);

  // Front mudguard fender
  const fFender = new THREE.Mesh(
    getCachedGeo(`bfend3_${Math.round(r * 100)}`, () => {
      const g = new THREE.TorusGeometry(r * 1.07, ww * 0.44, 6, 14, Math.PI * 0.6);
      g.rotateY(Math.PI / 2);
      g.rotateZ(Math.PI * 0.2);
      return g;
    }),
    paintMat
  );
  frontSteer.add(fFender);

  // Swept curved handlebars + rubber grips + brake/clutch levers + teardrop mirrors + TFT dash cluster
  const barWidth = archetype === 'superbike' ? 0.58 : archetype === 'cruiser' ? 0.74 : 0.7;
  const barSweep = archetype === 'superbike' ? 0.08 : archetype === 'cruiser' ? 0.14 : 0.095;
  const barRise = archetype === 'superbike' ? -0.025 : archetype === 'cruiser' ? 0.085 : 0.04;
  const barY = archetype === 'superbike' ? 0.56 : archetype === 'cruiser' ? 0.64 : 0.61;
  const barZ = archetype === 'superbike' ? 0.16 : 0.175;
  const bar = new THREE.Mesh(
    getCachedGeo(`bbar4_${archetype}_${Math.round(barWidth * 100)}`, () =>
      createSweptHandlebarGeo(barWidth, barSweep, barRise)
    ),
    mats.chrome
  );
  bar.position.set(0, barY, barZ);
  frontSteer.add(bar);

  const gripGeo = getCachedGeo('bgrip4', () => {
    const g = new THREE.CylinderGeometry(0.022, 0.022, 0.115, 10);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const leverGeo = getCachedGeo('blever', () => new THREE.BoxGeometry(0.095, 0.011, 0.014));
  const stalkGeo = getCachedGeo('bmstalk', () => new THREE.CylinderGeometry(0.006, 0.006, 0.115, 6));
  const mirrorGeo = getCachedGeo('bmir4', () => {
    const g = new THREE.SphereGeometry(0.048, 10, 8);
    g.scale(1.18, 0.66, 0.42);
    return g;
  });
  const gripLocalX = barWidth * 0.44;
  const gripLocalY = barY + barRise * 0.92;
  const gripLocalZ = barZ + barSweep * 0.88;
  const bikeMirrors: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(gripGeo, mats.trimMatte);
    grip.position.set(side * gripLocalX, gripLocalY, gripLocalZ);
    grip.rotation.y = -side * 0.22;
    frontSteer.add(grip);

    // Brake & clutch levers right ahead of each grip
    const lever = new THREE.Mesh(leverGeo, mats.brushedMetal);
    lever.position.set(side * (gripLocalX - 0.03), gripLocalY - 0.005, gripLocalZ - 0.045);
    lever.rotation.y = -side * 0.28;
    frontSteer.add(lever);

    // Teardrop mirror on angled slender stalk
    const mirGroup = new THREE.Group();
    mirGroup.position.set(side * (barWidth * 0.36), gripLocalY + 0.01, gripLocalZ - 0.02);
    const stalk = new THREE.Mesh(stalkGeo, mats.trimDark);
    stalk.position.set(side * 0.04, 0.048, -0.015);
    stalk.rotation.z = -side * 0.56;
    mirGroup.add(stalk);
    const mirHead = new THREE.Mesh(mirrorGeo, mats.trimDark);
    mirHead.position.set(side * 0.088, 0.092, -0.026);
    mirHead.rotation.y = side * 0.22;
    mirGroup.add(mirHead);
    frontSteer.add(mirGroup);
    bikeMirrors.push(mirGroup);
  }
  const tft = new THREE.Mesh(
    getCachedGeo('btft', () => new THREE.BoxGeometry(0.14, 0.07, 0.03)),
    mats.dashScreen
  );
  tft.position.set(0, barY + 0.04, 0.075);
  tft.rotation.x = -0.5;
  frontSteer.add(tft);

  // Headlight nacelle + DRL + amber turn signals (per-bike clone on hero for damage blackout)
  const bikeHlMat = isHero ? mats.headlight.clone() : mats.headlight;
  const hl = new THREE.Mesh(
    getCachedGeo(`bhl3_${archetype}`, () =>
      archetype === 'cruiser' || archetype === 'commuter'
        ? new THREE.CylinderGeometry(0.092, 0.076, 0.115, 14)
        : new THREE.BoxGeometry(0.19, 0.088, 0.095)
    ),
    bikeHlMat
  );
  if (archetype === 'cruiser' || archetype === 'commuter') hl.rotation.x = Math.PI / 2;
  hl.position.set(0, 0.49, -0.03);
  frontSteer.add(hl);

  // Single smooth volumetric headlight beam for motorcycles on night maps
  const bBeam = new THREE.Mesh(
    getCachedGeo('bike_hbeam_v2', () => {
      const g = new THREE.ConeGeometry(2.4, 16.0, 14, 1, true);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, -8.0);
      return g;
    }),
    mats.beamMat
  );
  bBeam.position.set(0, r + 0.42, fZ - 0.22);
  bBeam.rotation.x = 0.065;
  beamGroup.add(bBeam);

  // Twin-spar frame rails, swingarm, monoshock spring, detailed engine & radiator
  const frameRailGeo = getCachedGeo(`bfrail_${Math.round(wb * 100)}`, () => new THREE.BoxGeometry(0.055, 0.11, wb * 0.58));
  for (const side of [-0.115, 0.115]) {
    const rail = new THREE.Mesh(frameRailGeo, frameMat);
    rail.position.set(side, r + 0.34, 0.0);
    rail.rotation.x = -0.18;
    rail.castShadow = isHero;
    bodyPivot.add(rail);
  }

  const swingGeo = getCachedGeo(`bswing3_${Math.round(wb * 100)}`, () => new THREE.BoxGeometry(0.044, 0.075, wb * 0.44));
  for (const side of [-0.125, 0.125]) {
    const arm = new THREE.Mesh(swingGeo, mats.brushedMetal);
    arm.position.set(side, r + 0.04, rZ - wb * 0.2);
    arm.rotation.x = -0.14;
    bodyPivot.add(arm);
  }

  // Visible rear monoshock coil spring
  const shock = new THREE.Mesh(
    getCachedGeo('bshock', () => new THREE.CylinderGeometry(0.036, 0.036, 0.26, 8)),
    mats.suspensionCoil
  );
  shock.position.set(0, r + 0.24, rZ - wb * 0.3);
  shock.rotation.x = 0.45;
  detailGroup.add(shock);

  // Engine block + clutch case + radiator core
  const engine = new THREE.Mesh(
    getCachedGeo('beng3', () => new THREE.BoxGeometry(0.28, 0.3, 0.38)),
    mats.engine
  );
  engine.position.set(0, r + 0.14, 0.02);
  bodyPivot.add(engine);

  const clutchCase = new THREE.Mesh(
    getCachedGeo('bclutch', () => {
      const g = new THREE.CylinderGeometry(0.095, 0.095, 0.06, 12);
      g.rotateZ(Math.PI / 2);
      return g;
    }),
    mats.trimDark
  );
  clutchCase.position.set(0.15, r + 0.08, 0.06);
  detailGroup.add(clutchCase);

  const radiator = new THREE.Mesh(
    getCachedGeo('brad', () => new THREE.BoxGeometry(0.28, 0.18, 0.045)),
    mats.trimMatte
  );
  radiator.position.set(0, r + 0.2, -0.24);
  radiator.rotation.x = 0.3;
  detailGroup.add(radiator);

  // Sculpted extruded fuel tank + filler cap + knee grip pads
  const tankGeo = getCachedGeo(`btank3_${archetype}`, () =>
    extrudeSideProfile(makeTankShape(archetype), archetype === 'superbike' ? 0.35 : 0.29, 0.055, 2)
  );
  const tank = new THREE.Mesh(tankGeo, paintMat);
  tank.position.set(0, r + 0.39, -0.12);
  tank.castShadow = isHero;
  bodyPivot.add(tank);

  const cap = new THREE.Mesh(
    getCachedGeo('btcap', () => new THREE.CylinderGeometry(0.045, 0.045, 0.02, 10)),
    mats.chrome
  );
  cap.position.set(0, r + 0.59, -0.16);
  detailGroup.add(cap);

  // Superbike sculpted aero fairings + curved double-bubble windscreen OR naked radiator shrouds
  if (archetype === 'superbike') {
    const fairingGeo = getCachedGeo('bfair4', createSideFairingGeo);
    for (const side of [-1, 1]) {
      const f = new THREE.Mesh(fairingGeo, paintMat);
      f.position.set(side * 0.168, r + 0.3, -0.2);
      f.rotation.y = side * 0.05;
      f.castShadow = isHero;
      bodyPivot.add(f);
    }
    const nose = new THREE.Mesh(getCachedGeo('bnose4', createSculptedNoseFairingGeo), paintMat);
    nose.position.set(0, r + 0.52, -0.47);
    nose.castShadow = isHero;
    bodyPivot.add(nose);

    const screen = new THREE.Mesh(getCachedGeo('bscr4', createCurvedWindscreenGeo), mats.glassHero);
    screen.position.set(0, r + 0.69, -0.44);
    bodyPivot.add(screen);
  } else if (archetype === 'naked') {
    const shroudGeo = getCachedGeo('bshroud4', createNakedShroudGeo);
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(shroudGeo, paintMat);
      sh.position.set(side * 0.165, r + 0.36, -0.22);
      sh.rotation.y = side * 0.08;
      bodyPivot.add(sh);
    }
  }

  // Sculpted exhaust pipe + brushed heat shield + hollow dark bore
  const exhaust = new THREE.Mesh(
    getCachedGeo('bex3', () => {
      const g = new THREE.CylinderGeometry(0.038, 0.052, 0.74, 12);
      g.rotateX(Math.PI / 2 - 0.18);
      return g;
    }),
    mats.chrome
  );
  exhaust.position.set(0.165, r + 0.06, rZ - 0.26);
  bodyPivot.add(exhaust);

  const exShield = new THREE.Mesh(
    getCachedGeo('bex_sh', () => {
      const g = new THREE.CylinderGeometry(0.054, 0.058, 0.34, 10, 1, true, 0, Math.PI);
      g.rotateX(Math.PI / 2 - 0.18);
      g.rotateZ(-Math.PI * 0.5);
      return g;
    }),
    mats.trimDark
  );
  exShield.position.set(0.175, r + 0.075, rZ - 0.14);
  detailGroup.add(exShield);

  const exTip = new THREE.Mesh(
    getCachedGeo('bex_tip', () => {
      const g = new THREE.CylinderGeometry(0.028, 0.028, 0.03, 10);
      g.rotateX(Math.PI / 2 - 0.18);
      return g;
    }),
    mats.exhaustInner
  );
  exTip.position.set(0.165, r + 0.125, rZ + 0.1);
  detailGroup.add(exTip);

  // Sculpted stepped rider + pillion seat, aerodynamic tail cowl, license plate tidy & LED taillight
  const seatGeo = getCachedGeo(`bseat4_${archetype}`, () => createSculptedSeatGeo(archetype));
  const seat = new THREE.Mesh(seatGeo, mats.seat);
  seat.position.set(0, r + 0.45, 0.28);
  seat.castShadow = isHero;
  bodyPivot.add(seat);

  const tailGeo = getCachedGeo(`btail4_${archetype}`, () => createSculptedTailGeo(archetype));
  const tail = new THREE.Mesh(tailGeo, paintMat);
  tail.position.set(0, r + 0.51, 0.56);
  tail.rotation.x = 0.14;
  tail.castShadow = isHero;
  bodyPivot.add(tail);

  const tlMesh = new THREE.Mesh(getCachedGeo('btl3', () => new THREE.BoxGeometry(0.15, 0.048, 0.04)), brakeMat);
  tlMesh.position.set(0, r + 0.53, 0.77);
  bodyPivot.add(tlMesh);

  const plateTidy = new THREE.Mesh(
    getCachedGeo('btidy', () => new THREE.BoxGeometry(0.14, 0.1, 0.02)),
    mats.plate
  );
  plateTidy.position.set(0, r + 0.39, 0.82);
  plateTidy.rotation.x = 0.45;
  detailGroup.add(plateTidy);

  // Footpegs
  const pegGeo = getCachedGeo('bpeg', () => {
    const g = new THREE.CylinderGeometry(0.015, 0.015, 0.11, 6);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  for (const side of [-1, 1]) {
    const peg = new THREE.Mesh(pegGeo, mats.brushedMetal);
    peg.position.set(side * 0.21, r + 0.08, 0.12);
    detailGroup.add(peg);
  }

  // Smooth ground light-pool decal ahead of motorcycle on night/dusk maps
  const bPool = new THREE.Mesh(
    getCachedGeo('bike_lpool_v2', () => {
      const g = new THREE.PlaneGeometry(5.2, 23.0);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    mats.lightPoolMat
  );
  bPool.position.set(0, 0.048, fZ - 11.2);
  bPool.renderOrder = 1;
  beamGroup.add(bPool);

  // Articulated 2-Bone IK Racing Rider: hands locked EXACTLY to steering handlebar grips, boots planted on footpegs!
  const pegX = 0.21;
  const pegY = r + 0.08;
  const pegZ = archetype === 'superbike' ? 0.24 : archetype === 'cruiser' ? -0.14 : 0.12;
  // Move physical peg meshes to match archetype ergonomic rearset/forward position
  detailGroup.children.forEach((c) => {
    if ((c as THREE.Mesh).geometry === pegGeo) {
      c.position.z = pegZ;
    }
  });

  const jacketStripeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.accentColor || '#E53935'),
    roughness: 0.45,
    metalness: 0.12,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.accentColor || '#E53935'),
    roughness: 0.14,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.1,
  });

  const seatTopY = archetype === 'cruiser' ? r + 0.46 : r + 0.485;
  const riderHipZ = archetype === 'superbike' ? 0.24 : archetype === 'cruiser' ? 0.28 : 0.22;
  const riderIK = buildArticulatedRider(
    {
      archetype,
      seatTopY,
      hipZ: riderHipZ,
      hipX: 0.125,
      pegX,
      pegY,
      pegZ,
      frontSteerX: 0,
      frontSteerY: r,
      frontSteerZ: fZ,
      gripLocalX,
      gripLocalY,
      gripLocalZ,
      baseTorsoLean: archetype === 'superbike' ? 0.68 : archetype === 'naked' ? 0.34 : archetype === 'cruiser' ? 0.06 : 0.18,
      torsoLen: 0.48,
      shoulderHalfW: 0.175,
      upperArmLen: archetype === 'superbike' ? 0.34 : 0.33,
      foreArmLen: archetype === 'superbike' ? 0.32 : 0.31,
      thighLen: archetype === 'cruiser' ? 0.42 : 0.38,
      shinLen: archetype === 'cruiser' ? 0.4 : 0.37,
    },
    {
      jacket: mats.riderJacket,
      accent: jacketStripeMat,
      pants: mats.riderPants,
      skin: mats.riderSkin,
      glove: mats.riderGlove,
      boot: mats.riderBoot,
      helmet: helmetMat,
      visor: mats.visor,
      darkTrim: mats.trimDark,
    },
    isHero,
    getCachedGeo
  );
  const riderGroup = riderIK.root;
  bodyPivot.add(riderGroup);

  let bikeLightMode: VehicleLightingMode = 'day';
  let bikeBraking = false;
  let bikeLastDmgVer = -1;
  let bikeHlMult = 1;
  let bikeTlMult = 1;
  let bikeHlCrack = 0;

  const applyBikeHeadlight = (time = 0) => {
    const baseInt = bikeLightMode === 'night' ? 2.6 : bikeLightMode === 'dusk' ? 1.8 : 0.72;
    const flick = bikeHlCrack > 0.35 && bikeHlCrack < 0.85 ? (Math.sin(time * 22) > -0.3 ? 1 : 0.2) : 1;
    if (isHero) bikeHlMat.emissiveIntensity = baseInt * bikeHlMult * flick;
    const beamsOn = bikeLightMode === 'night' || bikeLightMode === 'dusk';
    bBeam.visible = beamsOn && bikeHlMult * flick > 0.1;
  };

  const applyBikeBrake = () => {
    const idleRear = bikeLightMode === 'night' ? 1.15 : bikeLightMode === 'dusk' ? 0.92 : 0.55;
    if (isHero) {
      brakeMat.emissiveIntensity = (bikeBraking ? 2.8 : idleRear) * bikeTlMult;
    } else {
      tlMesh.material = bikeTlMult <= 0 ? mats.trimMatte : bikeBraking ? mats.brakeOn : mats.brakeOff;
    }
  };

  let bikeMudLevel = 0;

  return {
    root,
    bodyPivot,
    steerPivots: [frontSteer],
    wheels: [frontWheel.spinGroup, rearWheel.spinGroup],
    brakeLights: isHero ? [brakeMat] : [],
    paintMaterials: [paintMat],
    detailGroup,
    beamGroup,
    riderGroup,
    cockpitEyeLocal: [0, r + 0.96, 0.08],
    setColor(hex: string) {
      if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) paintMat.color.set(hex);
    },
    setBraking(on: boolean) {
      bikeBraking = on;
      applyBikeBrake();
    },
    setDetailLevel(near: boolean) {
      detailGroup.visible = near;
    },
    setHeadlightBeams(on: boolean) {
      beamGroup.visible = on;
    },
    setLightingMode(mode: VehicleLightingMode) {
      bikeLightMode = mode;
      beamGroup.visible = mode === 'night' || mode === 'dusk';
      applyBikeHeadlight(0);
      applyBikeBrake();
    },
    applyCustomization(custom: VehicleCustomization | undefined) {
      const hex = custom?.paintHex || spec.defaultColor;
      if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) paintMat.color.set(hex);
      const finish = custom?.paintFinish || 'metallic';
      if (finish === 'matte') {
        paintMat.metalness = 0.06;
        paintMat.roughness = 0.72;
        paintMat.clearcoat = 0.06;
        paintMat.clearcoatRoughness = 0.65;
      } else if (finish === 'glossy') {
        paintMat.metalness = 0.14;
        paintMat.roughness = 0.16;
        paintMat.clearcoat = 1.0;
        paintMat.clearcoatRoughness = 0.04;
      } else {
        paintMat.metalness = archetype === 'superbike' ? 0.34 : 0.26;
        paintMat.roughness = archetype === 'superbike' ? 0.22 : 0.27;
        paintMat.clearcoat = isHero ? 0.96 : 0.82;
        paintMat.clearcoatRoughness = isHero ? 0.07 : 0.13;
      }
      if (isHero) {
        if (custom?.rimColor && /^#[0-9a-fA-F]{6}$/.test(custom.rimColor)) {
          rimMat.color.set(custom.rimColor);
        } else {
          rimMat.color.setHex(defaultBikeRimHex);
        }
      }
    },
    setMudLevel(level: number) {
      const clamped = Math.max(0, Math.min(1, level));
      if (Math.abs(clamped - bikeMudLevel) < 0.02 && (clamped === 0) === !bikeMudGroup.visible) return;
      bikeMudLevel = clamped;
      bikeMudGroup.visible = clamped > 0.03;
      bikeMudMat.opacity = clamped * 0.8;
    },
    setWheelDroop(droop: number) {
      const d = Math.max(-0.16, Math.min(0.18, droop));
      frontSteer.position.y = r - d;
      rearWheel.assembly.position.y = r - d;
    },
    updateRiderPose(steerAngle: number, leanAngle: number, weightTransfer: number) {
      riderIK.updatePose(steerAngle, leanAngle, weightTransfer);
    },
    getRiderFitPoints: () => riderIK.getFitPoints(),
    getPartWorldPose(partId: DetachedPartId): DetachedPartPose | null {
      root.updateMatrixWorld(true);
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const size = new THREE.Vector3();
      if (partId === 'mirror_l' || partId === 'mirror_r') {
        const grp = partId === 'mirror_l' ? bikeMirrors[0] : bikeMirrors[1];
        grp.getWorldPosition(pos);
        grp.getWorldQuaternion(quat);
        size.set(0.12, 0.08, 0.07);
        return { position: pos, quaternion: quat, size, colorHex: 0x1e293b };
      }
      return null;
    },
    updateCockpit() {
      // Bike handlebar fork already rotates via steerPivots[0]
    },
    applyDamage(d: VehicleDamageState, time: number) {
      if (bikeHlCrack > 0.35 && bikeHlCrack < 0.85) applyBikeHeadlight(time);
      if (d.version === bikeLastDmgVer) return;
      bikeLastDmgVer = d.version;
      const hlD = Math.max(d.leftHeadlight, d.rightHeadlight);
      const tlD = Math.max(d.leftTaillight, d.rightTaillight);
      bikeHlCrack = hlD;
      bikeHlMult = hlD >= 0.85 ? 0 : hlD >= 0.4 ? 0.45 : 1;
      bikeTlMult = tlD >= 0.85 ? 0 : tlD >= 0.4 ? 0.5 : 1;
      bikeMirrors[0].visible = d.leftMirror < 0.65;
      bikeMirrors[0].rotation.z = -d.leftMirror * 0.4;
      bikeMirrors[1].visible = d.rightMirror < 0.65;
      bikeMirrors[1].rotation.z = d.rightMirror * 0.4;
      fFender.rotation.x = d.frontBumper * 0.12;
      exhaust.rotation.z = -d.rightDoor * 0.14 - d.rearPanels * 0.1;
      tail.rotation.x = 0.14 - d.rearBumper * 0.16;
      frontWheel.assembly.rotation.z = (d.frontRightWheel - d.frontLeftWheel) * 0.12;
      rearWheel.assembly.rotation.z = (d.rearRightWheel - d.rearLeftWheel) * 0.1;
      applyBikeHeadlight(time);
      applyBikeBrake();
    },
    resetDamage() {
      bikeLastDmgVer = -1;
      bikeHlMult = 1; bikeTlMult = 1; bikeHlCrack = 0;
      bikeMirrors[0].visible = true; bikeMirrors[0].rotation.set(0, 0, 0);
      bikeMirrors[1].visible = true; bikeMirrors[1].rotation.set(0, 0, 0);
      fFender.rotation.x = 0;
      exhaust.rotation.z = 0;
      tail.rotation.x = 0.14;
      frontWheel.assembly.rotation.z = 0;
      rearWheel.assembly.rotation.z = 0;
      applyBikeHeadlight(0);
      applyBikeBrake();
    },
    dispose() {
      paintMat.dispose();
      bikeMudMat.dispose();
      frameMat.dispose();
      helmetMat.dispose();
      jacketStripeMat.dispose();
      riderIK.dispose();
      if (isHero) {
        rimMat.dispose();
        brakeMat.dispose();
        bikeHlMat.dispose();
      }
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (!m.geometry.userData.shared) m.geometry.dispose();
        }
      });
    },
  };
}

export function createVehicleRig(
  spec: VehicleSpecs,
  paintHex: string | undefined,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  lod: VehicleLod = 'hero'
): VehicleRig {
  const color = paintHex || spec.defaultColor;
  if (spec.category === 'motorcycle') {
    return buildMotorcycleRig(spec, color, textures, isSoftwareGl, lod);
  }
  return buildCarRig(spec, color, textures, isSoftwareGl, lod);
}
