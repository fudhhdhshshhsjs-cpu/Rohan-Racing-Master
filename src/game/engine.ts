import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraViewMode,
  GameSettings,
  HudSnapshot,
  MapDef,
  MinimapPoint,
  RaceResult,
  StandingEntry,
  VehicleCustomization,
  VehicleSpecs,
} from './types';
import { VEHICLE_BY_ID } from './vehicles';
import { applyUpgradesToSpec } from './customization';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { createVehicleRig, VehicleLightingMode, VehicleRig } from './vehicleModels';
import {
  buildGarageShowroom,
  buildRacingWorld,
  DestructibleProp,
  JumpRamp,
  MudPatchZone,
  NitroPickup,
  StreetLightNode,
  TrackData,
  TunnelZone,
  buildTrackData,
} from './worldBuilder';
import { buildTrafficVehicleRig, TrafficKind, TrafficRig } from './trafficModels';
import { createInitialVehicleState, stepVehiclePhysics, VehicleInput, VehicleState } from './physics';
import { AI_DIFFICULTY_PROFILES, computeAiSteering, selectMatchedAiOpponents } from './ai';
import { DebrisPool, DetachedPartManager, ParticlePool, SkidMarkPool } from './particles';
import { AudioEngine } from './audio';
import {
  applyCollisionDamage,
  buildDamageSummary,
  computeDamagePenalties,
  createVehicleDamageState,
  DamagePenalties,
  repairEngineForRespawn,
  VehicleDamageState,
} from './damage';
import {
  CollidableBody,
  resolveBarrierCollision,
  resolveObbCollision,
  resolveObbVsCircle,
  StaticObstacle,
} from './collision';
import {
  buildMapEnvironmentMap,
  createPostPipeline,
  getColorGradePreset,
  PostPipeline,
} from './rendering';

const FIXED_DT = 1 / 60;

interface RacerRuntime {
  id: string;
  name: string;
  spec: VehicleSpecs;
  color: string;
  isPlayer: boolean;
  rig: VehicleRig;
  state: VehicleState;
  closestIdx: number;
  lastProgressIdx: number;
  lap: number; // 1..totalLaps
  totalProgress: number; // cumulative meters
  finished: boolean;
  finishTime: number;
  laneOffset: number;
  skill: number;
  damage: VehicleDamageState;
  respawnTimer: number; // >0 while counting down 5s ENGINE DAMAGE respawn
  aiDisabled: boolean;
  nitroCooldown: number;
  lastCheckpointIdx: number;
  hasValidCheckpoint: boolean;
  wasOnRamp: boolean;
  lastRampT: number;
  lastRampHeight: number;
  lastRampSlopeAngle: number;
  lastRampFwdSpeed: number;
}

interface TrafficRuntime {
  rig: TrafficRig;
  distance: number;
  baseSpeed: number;
  speed: number;
  laneOffset: number;
  mass: number;
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onRaceFinish: (result: RaceResult) => void;
  onPauseRequest: () => void;
  onMinimapUpdate: (points: MinimapPoint[]) => void;
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ProceduralTextureSet;
  private readonly audio = new AudioEngine();
  private readonly particles: ParticlePool;
  private readonly skids: SkidMarkPool;
  private readonly debris: DebrisPool;
  private readonly detachedParts: DetachedPartManager;
  private readonly isSoftwareGl: boolean;
  private studioEnvMap: THREE.Texture | null = null;
  private activeMapEnvMap: THREE.Texture | null = null;
  private postPipeline: PostPipeline | null = null;
  private envElapsed = 0;

  private mode: 'showroom' | 'race' = 'showroom';
  private paused = false;
  private isFreeRoam = false;
  private settings: GameSettings;

  // Showroom state
  private showroomGroup: THREE.Group | null = null;
  private showroomTurntable: THREE.Group | null = null;
  private showroomLights: THREE.Object3D[] = [];
  private showroomVehicleRig: VehicleRig | null = null;
  private showroomDispose: (() => void) | null = null;
  private showroomYaw = 0.68; // flattering front three-quarter angle
  private showroomPitch = 0.2;
  private showroomZoom = 6.2;
  private showroomBaseZoom = 6.2;
  private showroomTargetY = 0.85;
  private showroomAutoRotate = true;
  private showroomInsets = { left: 0, right: 0, top: 0, bottom: 0 };
  private readonly activeTouchPointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Race state
  private worldGroup: THREE.Group | null = null;
  private worldLights: THREE.Object3D[] = [];
  private playerHeadlightSpot: THREE.SpotLight | null = null;
  private playerHeadlightTarget: THREE.Object3D | null = null;
  private playerHeadlightBaseIntensity = 0;
  private playerTaillightGlow: THREE.PointLight | null = null;
  private worldWeather: THREE.Points | null = null;
  private worldObstacles: StaticObstacle[] = [];
  private worldMudPatches: MudPatchZone[] = [];
  private worldNitroPickups: NitroPickup[] = [];
  private worldRamps: JumpRamp[] = [];
  private worldDestructibles: DestructibleProp[] = [];
  private worldStreetLights: StreetLightNode[] = [];
  private worldTunnels: TunnelZone[] = [];
  private tunnelLightBlend = 0;
  private baseExposure = 0.97;
  private streetPointLights: THREE.PointLight[] = [];
  private streetLightSkip = 0;
  private checkpointIndices: number[] = [];
  private weatherSkip = 0;
  private worldUpdateEnv: ((time: number) => void) | null = null;
  private worldDispose: (() => void) | null = null;
  private track: TrackData | null = null;
  private racers: RacerRuntime[] = [];
  private traffic: TrafficRuntime[] = [];
  private playerRacer: RacerRuntime | null = null;
  private raceTimer = 0;
  private countdownTimer = 0; // counts down from 3.4 -> 0 -> -1
  private lastBeepInt = 4;
  private raceFinished = false;
  private distanceMeters = 0;
  private driftScore = 0;
  private hitstopTimer = 0;
  private shakeAmp = 0;
  private wrongWayTimer = 0;

  // Reusable zero-GC collision scratch structs
  private readonly _bodyA: CollidableBody = {
    x: 0, z: 0, vx: 0, vz: 0, heading: 0, speed: 0, mass: 1200, halfWidth: 0.9, halfLength: 2.1,
  };
  private readonly _bodyB: CollidableBody = {
    x: 0, z: 0, vx: 0, vz: 0, heading: 0, speed: 0, mass: 1200, halfWidth: 0.9, halfLength: 2.1,
  };
  private readonly _playerDmgPen: DamagePenalties = {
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

  // Camera smoothing helpers (zero GC)
  private readonly camPos = new THREE.Vector3(0, 2.2, 6.2);
  private readonly camLook = new THREE.Vector3(0, 0.9, 0);
  private readonly _vec3A = new THREE.Vector3();
  private readonly _vec3B = new THREE.Vector3();
  private readonly _cockpitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _cockpitUp = new THREE.Vector3(0, 1, 0);
  private camLag = 0;
  private currentFov = 62;

  // Input state (merged keyboard + mobile multi-touch controller)
  private readonly heldKeys = new Set<string>();
  private touchInput: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  private nitroToggled = false;
  private prevNitroActive = false;
  private hudAccum = 0;
  private physAccum = 0;
  private skidAccum = 0;
  private particleAccum = 0;
  private lastTime = 0;
  private lastRenderTime = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private fpsValue = 60;
  private adaptiveDprMult = 1.0;
  private adaptiveLowTimer = 0;
  private adaptiveHighTimer = 0;
  private frameId = 0;
  private disposed = false;

  // Saved showroom vehicle info
  private currentShowroomVehicleId = 'alto_800';
  private currentShowroomPaint: string | undefined;
  private currentShowroomCustom: VehicleCustomization | undefined;

  constructor(container: HTMLElement, settings: GameSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = { ...settings };
    this.callbacks = callbacks;

    // Detect software WebGL strictly by renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.applyQualitySettings();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090c11');

    // Studio Environment Map (RoomEnvironment PMREM) on EVERY device for rich PBR reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.studioEnvMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.studioEnvMap;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(this.settings.cameraFov, width / height, 0.35, 1550);
    this.camera.position.set(4.2, 2.1, 4.6);
    this.camera.lookAt(0, 0.85, 0);

    // Combined GPU post-processing pipeline (speed-sensitive radial motion blur + colour grading)
    if (!this.isSoftwareGl) {
      try {
        this.postPipeline = createPostPipeline(this.renderer, this.scene, this.camera, width, height);
        this.postPipeline.setGrade(getColorGradePreset(null));
      } catch {
        this.postPipeline = null;
      }
    }

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.particles = new ParticlePool(180, this.textures.particlePuff);
    this.skids = new SkidMarkPool(180);
    this.debris = new DebrisPool(48);
    this.detachedParts = new DetachedPartManager(18);
    this.scene.add(this.particles.points);
    this.scene.add(this.skids.mesh);
    this.scene.add(this.debris.mesh);
    this.scene.add(this.detachedParts.group);

    this.audio.configure(
      this.settings.sfxEnabled,
      this.settings.sfxVolume,
      this.settings.musicEnabled,
      this.settings.musicVolume,
      this.settings.masterVolume ?? 1.0
    );

    // Handle WebGL context loss safely
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Bind events
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.renderer.domElement.addEventListener('wheel', this.handleWheel, { passive: true });

    // Initialize showroom right away
    this.enterShowroom(this.currentShowroomVehicleId, undefined, false);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public playUiClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
  }

  public playPurchaseSfx(): void {
    this.audio.unlock();
    this.audio.playPurchase();
  }

  public updateSettings(next: GameSettings): void {
    this.settings = { ...next };
    if (!next.adaptiveQuality) {
      this.adaptiveDprMult = 1.0;
    }
    this.applyQualitySettings();
    this.audio.configure(
      next.sfxEnabled,
      next.sfxVolume,
      next.musicEnabled,
      next.musicVolume,
      next.masterVolume ?? 1.0
    );
  }

  public cycleCameraView(): CameraViewMode {
    const order: CameraViewMode[] = ['chase_far', 'chase_close', 'cockpit', 'hood'];
    const idx = order.indexOf(this.settings.cameraView);
    const next = order[(idx + 1) % order.length];
    this.settings = { ...this.settings, cameraView: next };
    return next;
  }

  private applyQualitySettings(): void {
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const qMult =
      this.settings.graphicsQuality === 'low'
        ? 0.65
        : this.settings.graphicsQuality === 'medium'
          ? 0.78
          : this.settings.graphicsQuality === 'high'
            ? 0.86
            : 1.0;
    const adMult = this.settings.adaptiveQuality ? this.adaptiveDprMult : 1.0;
    const pixelRatio = Math.max(0.5, baseDpr * this.settings.resolutionScale * qMult * adMult);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : pixelRatio);

    // Adjust mobile render distance by graphics preset
    const farDist =
      this.settings.graphicsQuality === 'low'
        ? 480
        : this.settings.graphicsQuality === 'medium'
          ? 700
          : this.settings.graphicsQuality === 'high'
            ? 920
            : 1320;
    if (this.camera && this.camera.far !== farDist) {
      this.camera.far = farDist;
      this.camera.updateProjectionMatrix();
    }

    const shadowsOn = !this.isSoftwareGl && this.settings.shadowQuality !== 'off';
    this.renderer.shadowMap.enabled = shadowsOn;
    // Fast crisp PCF shadows on Medium/High; soft PCF only on Ultra to eliminate mobile High lag
    this.renderer.shadowMap.type =
      this.settings.shadowQuality === 'high' && this.settings.graphicsQuality === 'ultra'
        ? THREE.PCFSoftShadowMap
        : THREE.PCFShadowMap;
    const mapSize =
      this.settings.shadowQuality === 'high'
        ? this.settings.graphicsQuality === 'ultra'
          ? 2048
          : 1024
        : this.settings.shadowQuality === 'medium'
          ? 1024
          : 512;
    for (const light of [...this.showroomLights, ...this.worldLights]) {
      if ((light as THREE.DirectionalLight).isDirectionalLight) {
        const dl = light as THREE.DirectionalLight;
        dl.castShadow = shadowsOn;
        if (this.mode === 'race') {
          const halfFrustum = this.settings.graphicsQuality === 'low' ? 30 : this.settings.graphicsQuality === 'medium' ? 36 : 42;
          if (dl.shadow.camera.right !== halfFrustum) {
            dl.shadow.camera.left = -halfFrustum;
            dl.shadow.camera.right = halfFrustum;
            dl.shadow.camera.top = halfFrustum;
            dl.shadow.camera.bottom = -halfFrustum;
            dl.shadow.camera.updateProjectionMatrix();
          }
        }
        if (dl.shadow.mapSize.x !== mapSize && shadowsOn) {
          dl.shadow.mapSize.set(mapSize, mapSize);
          dl.shadow.map?.dispose();
          dl.shadow.map = null;
        }
        dl.shadow.bias = -0.0004;
        dl.shadow.normalBias = 0.025;
      }
    }
    if (this.textures) {
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      const targetAniso =
        this.settings.graphicsQuality === 'low'
          ? 2
          : this.settings.graphicsQuality === 'medium'
            ? 4
            : this.settings.graphicsQuality === 'high'
              ? Math.min(8, maxAniso)
              : Math.min(16, maxAniso);
      this.textures.setAnisotropy(targetAniso);
    }
    if (this.postPipeline && this.container) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      // Always render post-processing at full crisp native resolution (never downscale/blur!)
      this.postPipeline.resize(w, h, this.isSoftwareGl ? 1 : pixelRatio);
    }
  }

  public enterShowroom(
    vehicleId: string,
    paintHex?: string,
    interactive = false,
    customization?: VehicleCustomization
  ): void {
    this.clearRaceWorld();
    this.mode = 'showroom';
    this.paused = false;
    this.audio.setDrivingActive(false);
    this.showroomAutoRotate = !interactive;
    this.particles.clear();
    this.skids.clear();
    this.debris.clear();
    this.detachedParts.clear();

    // Neutral studio backdrop & zero heavy fog so every paint color reads clearly
    this.scene.background = new THREE.Color('#2d3542');
    this.scene.fog = null;
    if (this.studioEnvMap) this.scene.environment = this.studioEnvMap;
    this.postPipeline?.setGrade(getColorGradePreset(null));
    this.postPipeline?.setMotionBlur(0);
    this.renderer.toneMappingExposure = 1.08;

    if (!this.showroomGroup) {
      const built = buildGarageShowroom(this.textures, this.isSoftwareGl);
      this.showroomGroup = built.group;
      this.showroomTurntable = built.turntable;
      this.showroomLights = built.lights;
      this.showroomDispose = built.dispose;
      this.scene.add(this.showroomGroup);
      for (const l of this.showroomLights) this.scene.add(l);
    }

    this.showroomGroup.visible = true;
    for (const l of this.showroomLights) l.visible = true;

    this.setShowroomVehicle(vehicleId, paintHex, customization);

    if (interactive) {
      this.resetShowroomView();
    } else {
      this.showroomYaw = 0.66;
      this.showroomPitch = 0.19;
      this.fitShowroomCamera(true);
    }
  }

  public setShowroomInteractive(interactive: boolean): void {
    this.showroomAutoRotate = !interactive;
  }

  public setShowroomAutoRotate(enabled: boolean): void {
    this.showroomAutoRotate = enabled;
  }

  public setShowroomOpenState(open: { doors?: boolean; hood?: boolean; trunk?: boolean }): void {
    this.showroomVehicleRig?.setOpenState?.(open);
  }

  public setShowroomInsets(left: number, right: number, top: number, bottom: number): void {
    this.showroomInsets = { left, right, top, bottom };
    if (this.mode === 'showroom') {
      this.fitShowroomCamera(false);
    }
  }

  public resetShowroomView(): void {
    this.showroomYaw = 0.66;
    this.showroomPitch = 0.2;
    if (this.showroomTurntable) {
      this.showroomTurntable.rotation.y = 0;
    }
    this.fitShowroomCamera(true);
  }

  private fitShowroomCamera(snapZoom: boolean): void {
    if (!this.showroomVehicleRig) return;

    // Measure actual 3D vehicle bounding box in unrotated local coordinates
    const prevRot = this.showroomTurntable ? this.showroomTurntable.rotation.y : 0;
    if (this.showroomTurntable) this.showroomTurntable.rotation.y = 0;
    this.showroomVehicleRig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.showroomVehicleRig.root);
    if (this.showroomTurntable) this.showroomTurntable.rotation.y = prevRot;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const openW = Math.max(220, w - this.showroomInsets.left - this.showroomInsets.right);
    const openH = Math.max(180, h - this.showroomInsets.top - this.showroomInsets.bottom);

    const fovDeg = 36;
    const vFovRad = THREE.MathUtils.degToRad(fovDeg);
    const fullAspect = Math.max(0.5, w / Math.max(1, h));
    const effVFov = vFovRad * (openH / Math.max(1, h));
    const effHFov = 2 * Math.atan(Math.tan(vFovRad * 0.5) * fullAspect * (openW / Math.max(1, w)));

    // Projected 3/4 diagonal extents so the ENTIRE vehicle (front bumper to rear wing / wheel) fits cleanly
    const horizSpan = Math.hypot(size.x, size.z) * 0.92;
    const vertSpan = Math.max(1.1, size.y) * 1.15;

    const distV = (vertSpan * 0.5) / Math.tan(Math.max(0.18, effVFov * 0.5));
    const distH = (horizSpan * 0.5) / Math.tan(Math.max(0.18, effHFov * 0.5));
    const fitDist = Math.max(distV, distH) * 1.18;

    this.showroomTargetY = Math.max(0.58, center.y * 0.96);
    this.showroomBaseZoom = Math.max(3.1, Math.min(12.5, fitDist));
    if (snapZoom || this.showroomZoom < this.showroomBaseZoom * 0.72 || this.showroomZoom > this.showroomBaseZoom * 1.55) {
      this.showroomZoom = this.showroomBaseZoom;
    }
  }

  public setShowroomVehicle(
    vehicleId: string,
    paintHex?: string,
    customization?: VehicleCustomization
  ): void {
    this.currentShowroomVehicleId = vehicleId;
    this.currentShowroomPaint = paintHex ?? customization?.paintHex ?? undefined;
    this.currentShowroomCustom = customization;
    const spec = VEHICLE_BY_ID[vehicleId];
    if (!spec || !this.showroomTurntable) return;

    if (this.showroomVehicleRig) {
      this.showroomTurntable.remove(this.showroomVehicleRig.root);
      this.showroomVehicleRig.dispose();
      this.showroomVehicleRig = null;
    }

    const rig = createVehicleRig(
      spec,
      customization?.paintHex || paintHex,
      this.textures,
      this.isSoftwareGl,
      'hero'
    );
    if (customization) rig.applyCustomization(customization);
    rig.root.position.y = 0.12; // sits cleanly atop the brushed turntable dais
    this.showroomTurntable.add(rig.root);
    this.showroomTurntable.rotation.y = 0; // face clean three-quarter hero angle on switch
    this.showroomVehicleRig = rig;
    this.fitShowroomCamera(true);
  }

  public setShowroomPaint(paintHex: string | undefined): void {
    this.currentShowroomPaint = paintHex;
    const spec = VEHICLE_BY_ID[this.currentShowroomVehicleId];
    if (!spec || !this.showroomVehicleRig) return;
    this.showroomVehicleRig.setColor(paintHex || spec.defaultColor);
  }

  public setShowroomCustomization(customization: VehicleCustomization | undefined): void {
    this.currentShowroomCustom = customization;
    if (!this.showroomVehicleRig) return;
    this.showroomVehicleRig.applyCustomization(customization);
  }

  private clearShowroom(): void {
    if (this.showroomGroup) this.showroomGroup.visible = false;
    for (const l of this.showroomLights) l.visible = false;
  }

  private clearRaceWorld(): void {
    for (const r of this.racers) {
      this.scene.remove(r.rig.root);
      r.rig.dispose();
    }
    this.racers = [];
    this.playerRacer = null;

    for (const t of this.traffic) {
      this.scene.remove(t.rig.root);
      t.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
    }
    this.traffic = [];

    if (this.worldGroup) {
      this.scene.remove(this.worldGroup);
      this.worldDispose?.();
      this.worldGroup = null;
      this.worldDispose = null;
      this.worldWeather = null;
      this.worldObstacles = [];
      this.worldMudPatches = [];
      this.worldNitroPickups = [];
      this.worldRamps = [];
      this.worldDestructibles = [];
      this.worldStreetLights = [];
      this.worldTunnels = [];
      this.tunnelLightBlend = 0;
      this.checkpointIndices = [];
      this.worldUpdateEnv = null;
    }
    if (this.activeMapEnvMap) {
      this.activeMapEnvMap.dispose();
      this.activeMapEnvMap = null;
    }
    for (const l of this.worldLights) {
      this.scene.remove(l);
    }
    this.worldLights = [];
    for (const pl of this.streetPointLights) {
      this.scene.remove(pl);
    }
    this.streetPointLights = [];
    if (this.playerHeadlightSpot) {
      this.scene.remove(this.playerHeadlightSpot);
      this.playerHeadlightSpot = null;
    }
    if (this.playerHeadlightTarget) {
      this.scene.remove(this.playerHeadlightTarget);
      this.playerHeadlightTarget = null;
    }
    if (this.playerTaillightGlow) {
      this.scene.remove(this.playerTaillightGlow);
      this.playerTaillightGlow = null;
    }
    this.playerHeadlightBaseIntensity = 0;
    this.track = null;
  }

  public startRace(
    map: MapDef,
    playerVehicleId: string,
    playerPaint: string | undefined,
    isFreeRoam: boolean,
    playerCustomization?: VehicleCustomization
  ): void {
    this.audio.unlock();
    this.clearShowroom();
    this.clearRaceWorld();

    this.mode = 'race';
    this.isFreeRoam = isFreeRoam;
    this.paused = false;
    this.raceFinished = false;
    this.raceTimer = 0;
    this.physAccum = 0;
    this.countdownTimer = isFreeRoam ? -1 : 3.35;
    this.lastBeepInt = 4;
    this.distanceMeters = 0;
    this.driftScore = 0;
    this.hitstopTimer = 0;
    this.shakeAmp = 0;
    this.wrongWayTimer = 0;
    this.nitroToggled = false;
    this.prevNitroActive = false;
    this.heldKeys.clear();
    this.particles.clear();
    this.skids.clear();
    this.debris.clear();
    this.detachedParts.clear();
    this.skids.setSurfaceColor(map.surfaceType);

    const basePlayerSpec = VEHICLE_BY_ID[playerVehicleId] || VEHICLE_BY_ID['alto_800'];
    const playerSpec = applyUpgradesToSpec(basePlayerSpec, playerCustomization);
    const effectivePaint = playerCustomization?.paintHex || playerPaint || basePlayerSpec.defaultColor;
    const track = buildTrackData(map);
    this.track = track;
    this.callbacks.onMinimapUpdate(track.minimapPoints);

    // Balanced outdoor exposure: rich sunlit contrast without blowing out snow/desert highlights, clear night roads
    this.baseExposure =
      map.timeOfDay === 'night' ? 1.24 : map.timeOfDay === 'overcast' ? 1.02 : map.surfaceType === 'snow' ? 0.94 : 0.98;
    this.renderer.toneMappingExposure = this.baseExposure;
    this.camera.clearViewOffset();

    // Match fog & background seamlessly to horizon + install per-map procedural HDRI PMREM reflections
    this.scene.background = new THREE.Color(map.fogColor);
    this.scene.fog = new THREE.FogExp2(map.fogColor, map.fogDensity);
    this.activeMapEnvMap = buildMapEnvironmentMap(this.renderer, map);
    this.scene.environment = this.activeMapEnvMap;
    this.postPipeline?.setGrade(getColorGradePreset(map));

    const world = buildRacingWorld(track, this.textures, this.isSoftwareGl, this.settings.graphicsQuality);
    this.worldGroup = world.group;
    this.worldLights = world.lights;
    this.worldWeather = world.weatherPoints;
    this.worldObstacles = world.obstacles;
    this.worldMudPatches = world.mudPatches;
    this.worldNitroPickups = world.nitroPickups;
    this.worldRamps = world.ramps;
    this.worldDestructibles = world.destructibles;
    this.worldStreetLights = world.streetLights;
    this.worldTunnels = world.tunnels;
    this.tunnelLightBlend = 0;
    this.streetLightSkip = 0;
    this.weatherSkip = 0;
    this.worldUpdateEnv = world.updateEnvironment;
    this.worldDispose = world.dispose;
    this.scene.add(world.group);
    for (const l of world.lights) this.scene.add(l);

    // Build 10 evenly spaced validated checkpoints around loop (never includes index 0 start line!)
    this.checkpointIndices = [];
    const cpTotal = 10;
    for (let ci = 1; ci <= cpTotal; ci++) {
      const idx = Math.min(track.samples.length - 1, Math.floor((ci / (cpTotal + 1)) * track.samples.length));
      if (idx > 0) this.checkpointIndices.push(idx);
    }

    const lightMode: VehicleLightingMode =
      map.timeOfDay === 'night' ? 'night' : map.timeOfDay === 'overcast' ? 'dusk' : 'day';
    if (lightMode !== 'day') {
      const baseInt = lightMode === 'night' ? 11.8 : 3.8;
      const dist = lightMode === 'night' ? 118 : 66;
      const angle = lightMode === 'night' ? Math.PI / 3.55 : Math.PI / 4.4;
      const spot = new THREE.SpotLight(0xfff5e2, baseInt, dist, angle, 0.92, 1.0);
      spot.castShadow = false;
      const target = new THREE.Object3D();
      spot.target = target;
      this.scene.add(spot);
      this.scene.add(target);
      this.playerHeadlightSpot = spot;
      this.playerHeadlightTarget = target;
      this.playerHeadlightBaseIntensity = baseInt;

      // Lightweight rear taillight/brake road reflection light on night maps (zero shadows)
      if (lightMode === 'night' && !this.isSoftwareGl) {
        const rearGlow = new THREE.PointLight(0xff2a2a, 1.6, 11, 1.9);
        rearGlow.castShadow = false;
        this.scene.add(rearGlow);
        this.playerTaillightGlow = rearGlow;
      }
    }

    // Tiny leapfrogging real PointLight pool for dynamic streetlight reflections on car clearcoat & road at night
    if (
      map.timeOfDay === 'night' &&
      !this.isSoftwareGl &&
      this.settings.graphicsQuality !== 'low' &&
      this.worldStreetLights.length > 0
    ) {
      const plCount = this.settings.graphicsQuality === 'ultra' ? 3 : 2;
      for (let i = 0; i < plCount; i++) {
        const pl = new THREE.PointLight(0xffd28a, 34, 34, 1.7);
        pl.castShadow = false;
        this.scene.add(pl);
        this.streetPointLights.push(pl);
      }
    }

    // Spawn player + matched AI opponents (STRICT CATEGORY MATCHING)
    const startSampleIdx = 0;
    if (isFreeRoam) {
      const s = track.samples[startSampleIdx];
      const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
      const rig = createVehicleRig(basePlayerSpec, effectivePaint, this.textures, this.isSoftwareGl, 'hero');
      if (playerCustomization) rig.applyCustomization(playerCustomization);
      rig.setLightingMode(lightMode);
      this.scene.add(rig.root);
      const state = createInitialVehicleState(s.pos.x, s.pos.y + 0.14, s.pos.z, heading);
      const pRacer: RacerRuntime = {
        id: 'player',
        name: 'You',
        spec: playerSpec,
        color: effectivePaint,
        isPlayer: true,
        rig,
        state,
        closestIdx: 0,
        lastProgressIdx: 0,
        lap: 1,
        totalProgress: 0,
        finished: false,
        finishTime: 0,
        laneOffset: 0,
        skill: 1,
        damage: createVehicleDamageState(),
        respawnTimer: 0,
        aiDisabled: false,
        nitroCooldown: 0,
        lastCheckpointIdx: 0,
        hasValidCheckpoint: false,
        wasOnRamp: false,
        lastRampT: 0,
        lastRampHeight: 0,
        lastRampSlopeAngle: 0,
        lastRampFwdSpeed: 0,
      };
      this.racers.push(pRacer);
      this.playerRacer = pRacer;
    } else {
      // MANDATORY RULE: AI opponents MUST match player vehicle category (car vs motorcycle)
      const aiDifficulty = this.settings.aiDifficulty || 'normal';
      const aiList = selectMatchedAiOpponents(basePlayerSpec, map.aiCount, aiDifficulty);
      const totalSlots = aiList.length + 1;
      for (let i = 0; i < totalSlots; i++) {
        const isPlayer = i === totalSlots - 1; // start from back row of compact grid for exciting overtaking
        const row = Math.floor(i / 2);
        const col = i % 2 === 0 ? -1 : 1;
        const backDist = 6 + row * 8.2;
        const sample = track.getSampleAtDistance(track.totalLength - backDist);
        const lateral = col * Math.min(3.2, map.roadWidth * 0.22);
        const sx = sample.pos.x + sample.right.x * lateral;
        const sz = sample.pos.z + sample.right.z * lateral;
        const sy = sample.pos.y + 0.14;
        const heading = Math.atan2(-sample.tangent.x, -sample.tangent.z);

        const aiCfg = isPlayer ? null : aiList[i];
        const rigSpec = isPlayer ? basePlayerSpec : aiCfg!.vehicle;
        const spec = isPlayer ? playerSpec : aiCfg!.vehicle;
        const color = isPlayer ? effectivePaint : aiCfg!.color;

        const rig = createVehicleRig(rigSpec, color, this.textures, this.isSoftwareGl, isPlayer ? 'hero' : 'ai');
        if (isPlayer && playerCustomization) rig.applyCustomization(playerCustomization);
        rig.setLightingMode(lightMode);
        this.scene.add(rig.root);

        const racer: RacerRuntime = {
          id: isPlayer ? 'player' : aiCfg!.id,
          name: isPlayer ? 'You' : aiCfg!.driverName,
          spec,
          color,
          isPlayer,
          rig,
          state: createInitialVehicleState(sx, sy, sz, heading),
          closestIdx: track.samples.length - 1,
          lastProgressIdx: track.samples.length - 1,
          lap: 1,
          totalProgress: -backDist,
          finished: false,
          finishTime: 0,
          laneOffset: aiCfg ? aiCfg.laneOffset : 0,
          skill: aiCfg ? aiCfg.skill : 1,
          damage: createVehicleDamageState(),
          respawnTimer: 0,
          aiDisabled: false,
          nitroCooldown: 0,
          lastCheckpointIdx: 0,
          hasValidCheckpoint: false,
          wasOnRamp: false,
          lastRampT: 0,
          lastRampHeight: 0,
          lastRampSlopeAngle: 0,
          lastRampFwdSpeed: 0,
        };
        this.racers.push(racer);
        if (isPlayer) this.playerRacer = racer;
      }
    }

    // STRICT RULE: Ambient traffic (sedans, SUVs, buses, trucks) spawns ONLY in Free Roam — NEVER in Racing mode!
    if (isFreeRoam) {
      const trafficCount = map.mode === 'highway' ? 8 : 5;
      const mix: TrafficKind[] =
        map.mode === 'highway'
          ? ['sedan', 'bus', 'suv', 'truck', 'sedan', 'suv', 'truck', 'bus']
          : ['suv', 'sedan', 'truck', 'suv', 'bus'];
      const safeStart = 105; // Never spawn directly in front of player start
      const span = Math.max(240, track.totalLength - safeStart - 90);
      for (let i = 0; i < trafficCount; i++) {
        const kind = mix[i % mix.length];
        const rig = buildTrafficVehicleRig(kind, i * 17 + map.id.length);
        rig.setNight(lightMode === 'night' || lightMode === 'dusk');
        this.scene.add(rig.root);
        const dist = safeStart + (i / trafficCount) * span;
        const laneSide = i % 2 === 0 ? -1 : 1;
        const baseSpeed =
          kind === 'bus'
            ? map.mode === 'highway' ? 14.5 : 10.5
            : kind === 'truck'
              ? map.mode === 'highway' ? 15.5 : 11.2
              : map.mode === 'highway' ? 20 + (i % 3) * 2.5 : 12.5 + (i % 2) * 2;
        const mass = kind === 'bus' ? 9500 : kind === 'truck' ? 6800 : kind === 'suv' ? 2100 : 1400;
        this.traffic.push({
          rig,
          distance: dist,
          baseSpeed,
          speed: baseSpeed,
          laneOffset: laneSide * (map.roadWidth * 0.25),
          mass,
          x: 0,
          y: 0,
          z: 0,
          heading: 0,
        });
      }
    }

    // Sync initial visual transforms & snap chase camera behind player
    for (const r of this.racers) this.syncRigTransform(r);
    if (this.playerRacer) {
      const p = this.playerRacer.state;
      const dist = (this.playerRacer.spec.category === 'motorcycle' ? 4.8 : 6.8) * this.settings.cameraDistance;
      this.camPos.set(
        p.x + Math.sin(p.heading) * dist,
        p.y + (this.playerRacer.spec.category === 'motorcycle' ? 2.1 : 2.65),
        p.z + Math.cos(p.heading) * dist
      );
      this.camLook.set(p.x - Math.sin(p.heading) * 6, p.y + 1.0, p.z - Math.cos(p.heading) * 6);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }

    this.audio.setDrivingActive(true);
    this.emitHud();
  }

  public setTouchInput(partial: Partial<VehicleInput>): void {
    this.touchInput = { ...this.touchInput, ...partial, nitro: this.nitroToggled };
  }

  public toggleNitro(): void {
    if (this.mode !== 'race' || this.paused || this.raceFinished) return;
    if (!this.playerRacer) return;
    if (this.nitroToggled) {
      this.nitroToggled = false;
    } else if (this.playerRacer.state.nitro > 0.25 && !this.playerRacer.damage.engineDisabled) {
      this.nitroToggled = true;
    } else {
      this.nitroToggled = false;
    }
    this.touchInput.nitro = this.nitroToggled;
  }

  public clearAllInputs(): void {
    this.heldKeys.clear();
    this.nitroToggled = false;
    this.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.audio.setDrivingActive(!paused && this.mode === 'race');
    if (paused) this.clearAllInputs();
  }

  public resetPlayerToTrack(): void {
    if (!this.playerRacer || !this.track) return;
    const s = this.track.samples[this.playerRacer.closestIdx];
    this.playerRacer.state.x = s.pos.x;
    this.playerRacer.state.y = s.pos.y + 0.15;
    this.playerRacer.state.z = s.pos.z;
    this.playerRacer.state.vx = 0;
    this.playerRacer.state.vz = 0;
    this.playerRacer.state.speed = 0;
    this.playerRacer.state.heading = Math.atan2(-s.tangent.x, -s.tangent.z);
    this.playerRacer.state.leanAngle = 0;
    this.nitroToggled = false;
    this.touchInput.nitro = false;
  }

  private syncCollidableFromRacer(r: RacerRuntime, out: CollidableBody): void {
    const d = r.spec.dimensions;
    const isBike = r.spec.category === 'motorcycle';
    out.x = r.state.x;
    out.z = r.state.z;
    out.vx = r.state.vx;
    out.vz = r.state.vz;
    out.heading = r.state.heading;
    out.speed = r.state.speed;
    out.mass = r.spec.weightKg;
    out.halfWidth = isBike ? Math.max(0.42, d.width * 0.56) : d.width * 0.49;
    out.halfLength = d.length * 0.48;
    out.isStatic = false;
  }

  private applyCollidableToRacer(r: RacerRuntime, body: CollidableBody): void {
    r.state.x = body.x;
    r.state.z = body.z;
    r.state.vx = body.vx;
    r.state.vz = body.vz;
    r.state.speed = body.speed;
    r.state.speedKmh = Math.abs(body.speed) * 3.6;
  }

  private getPlayerInput(): VehicleInput {
    const scheme = this.settings.controlScheme;
    const allowWasd = scheme === 'wasd' || scheme === 'both';
    const allowArrows = scheme === 'arrows' || scheme === 'both';

    const up = (allowWasd && this.heldKeys.has('KeyW')) || (allowArrows && this.heldKeys.has('ArrowUp'));
    const down = (allowWasd && this.heldKeys.has('KeyS')) || (allowArrows && this.heldKeys.has('ArrowDown'));
    const left = (allowWasd && this.heldKeys.has('KeyA')) || (allowArrows && this.heldKeys.has('ArrowLeft'));
    const right = (allowWasd && this.heldKeys.has('KeyD')) || (allowArrows && this.heldKeys.has('ArrowRight'));
    const handbrake = this.heldKeys.has('Space') || this.touchInput.handbrake;
    const nitro = this.nitroToggled;

    const kbSteer = (left ? 1 : 0) - (right ? 1 : 0);
    const steer = this.touchInput.steer !== 0 ? this.touchInput.steer : kbSteer;
    return {
      throttle: Math.max(up ? 1 : 0, this.touchInput.throttle),
      brake: Math.max(down ? 1 : 0, this.touchInput.brake),
      steer,
      handbrake,
      nitro,
    };
  }

  private stepSimulation(dt: number): void {
    if (!this.track || !this.playerRacer) return;
    const map = this.track.map;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    // Countdown handling
    if (!this.isFreeRoam && this.countdownTimer > -1) {
      this.countdownTimer -= dt;
      const ceilVal = Math.ceil(this.countdownTimer);
      if (ceilVal <= 3 && ceilVal >= 1 && ceilVal < this.lastBeepInt) {
        this.lastBeepInt = ceilVal;
        this.audio.playCountdownBeep(false);
      } else if (this.countdownTimer <= 0 && this.lastBeepInt > 0) {
        this.lastBeepInt = 0;
        this.audio.playCountdownBeep(true);
      }
      if (this.countdownTimer <= -0.55) {
        this.countdownTimer = -1;
      }
    }

    const canDrive = this.isFreeRoam || this.countdownTimer <= 0;
    if (canDrive && !this.raceFinished) {
      this.raceTimer += dt;
    }

    // Update Nitro pickup respawn timers
    for (let i = 0; i < this.worldNitroPickups.length; i++) {
      const np = this.worldNitroPickups[i];
      if (!np.active) {
        np.respawnTimer -= dt;
        if (np.respawnTimer <= 0) {
          np.active = true;
          np.mesh.visible = true;
        }
      }
    }

    // Update knocked destructible roadside props (tumble, bounce, settle cleanly)
    for (let i = 0; i < this.worldDestructibles.length; i++) {
      const d = this.worldDestructibles[i];
      if (!d.knocked || d.settled) continue;
      d.vy -= 18 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;
      if (d.y < d.baseY - 0.14) {
        d.y = d.baseY - 0.14;
        d.vy = Math.abs(d.vy) > 1.2 ? -d.vy * 0.34 : 0;
        d.vx *= 0.72;
        d.vz *= 0.72;
        d.vrx *= 0.72;
        d.vry *= 0.72;
        d.vrz *= 0.72;
        if (Math.hypot(d.vx, d.vz) < 0.18 && Math.abs(d.vy) < 0.15) {
          d.settled = true;
        }
      }
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.set(d.rx, d.ry, d.rz);
    }

    // Update racers
    const halfRoad = map.roadWidth * 0.5;
    const playerProgress = this.playerRacer.totalProgress;
    const aiDifficulty = this.settings.aiDifficulty || 'normal';
    const aiProfile = AI_DIFFICULTY_PROFILES[aiDifficulty] || AI_DIFFICULTY_PROFILES.normal;

    for (const r of this.racers) {
      const prevX = r.state.x;
      const prevZ = r.state.z;

      if (r.damage.respawnCooldown > 0) {
        r.damage.respawnCooldown = Math.max(0, r.damage.respawnCooldown - dt);
      }
      if (r.nitroCooldown > 0) {
        r.nitroCooldown = Math.max(0, r.nitroCooldown - dt);
      }

      const near = this.track.findClosestSample(r.state.x, r.state.z, r.closestIdx);
      r.closestIdx = near.index;
      const onRoad = Math.abs(near.lateralOffset) <= halfRoad + 1.2;

      // Engine damage trigger (repeated serious impacts only — never from small taps)
      if (canDrive && r.damage.engineDisabled) {
        if (r.isPlayer) {
          if (r.respawnTimer <= 0) {
            r.respawnTimer = 5.0;
            this.audio.playImpact(0.75);
          } else {
            r.respawnTimer -= dt;
            if (Math.random() < 0.45) {
              this.particles.spawn(
                r.state.x - Math.sin(r.state.heading) * (r.spec.dimensions.length * 0.3),
                r.state.y + 0.85,
                r.state.z - Math.cos(r.state.heading) * (r.spec.dimensions.length * 0.3),
                (Math.random() - 0.5) * 0.8,
                1.5 + Math.random() * 1.4,
                (Math.random() - 0.5) * 0.8,
                0.85,
                0.6,
                2.0,
                0x374151
              );
            }
            if (r.respawnTimer <= 0) {
              r.respawnTimer = 0;
              repairEngineForRespawn(r.damage);
              // Respawn at the latest valid passed checkpoint (or nearest safe track sample if none passed yet)
              const safeIdx = r.hasValidCheckpoint ? r.lastCheckpointIdx : r.closestIdx;
              const safeS = this.track.samples[Math.max(0, Math.min(this.track.samples.length - 1, safeIdx))];
              r.state.x = safeS.pos.x;
              r.state.y = safeS.pos.y + 0.14;
              r.state.z = safeS.pos.z;
              r.state.vx = 0;
              r.state.vz = 0;
              r.state.speed = 0;
              r.state.speedKmh = 0;
              r.state.vy = 0;
              r.state.airHeight = 0;
              r.state.airborne = false;
              r.state.heading = Math.atan2(-safeS.tangent.x, -safeS.tangent.z);
              r.state.leanAngle = 0;
              r.state.nitroActive = false;
              r.closestIdx = safeIdx;
              r.lastProgressIdx = safeIdx;
              r.wasOnRamp = false;
              r.lastRampT = 0;
              r.lastRampHeight = 0;
            }
          }
        } else {
          r.aiDisabled = true;
          if (Math.random() < 0.25) {
            this.particles.spawn(
              r.state.x,
              r.state.y + 0.8,
              r.state.z,
              (Math.random() - 0.5) * 0.6,
              1.4,
              (Math.random() - 0.5) * 0.6,
              0.7,
              0.5,
              1.7,
              0x4b5563
            );
          }
        }
      }

      // Check mud patches (dirt tracks edge-only, >60% road width remains dry)
      let inMud = false;
      for (let m = 0; m < this.worldMudPatches.length; m++) {
        const mp = this.worldMudPatches[m];
        const dx = r.state.x - mp.x;
        const dz = r.state.z - mp.z;
        const localFwd = dx * -mp.sinH + dz * -mp.cosH;
        const localLat = dx * mp.cosH + dz * -mp.sinH;
        if (Math.abs(localFwd) <= mp.halfLength && Math.abs(localLat) <= mp.halfWidth) {
          inMud = true;
          break;
        }
      }

      // Check jump ramps: velocity-aligned launch anchored at ramp exit height with anti-tunnel lip detection
      let rampLaunchVy = 0;
      let rampExitHeight = 0;
      let rampSurfaceOffset = 0;
      let onAnyRamp = false;
      for (let ri = 0; ri < this.worldRamps.length; ri++) {
        const rm = this.worldRamps[ri];
        const dx = r.state.x - rm.x;
        const dz = r.state.z - rm.z;
        const localFwd = dx * -rm.sinH + dz * -rm.cosH;
        const localLat = dx * rm.cosH + dz * -rm.sinH;
        if (Math.abs(localFwd) <= rm.halfLength && Math.abs(localLat) <= rm.halfWidth) {
          onAnyRamp = true;
          const t = Math.max(0, Math.min(1, (localFwd + rm.halfLength) / (2 * rm.halfLength)));
          const localFwdSpeed = r.state.vx * -rm.sinH + r.state.vz * -rm.cosH;
          const slopeAngle = Math.atan2(rm.height, 2 * rm.halfLength);
          const surfH = t * rm.height;
          if (!r.state.airborne) {
            rampSurfaceOffset = Math.max(rampSurfaceOffset, surfH);
            r.wasOnRamp = true;
            r.lastRampT = t;
            r.lastRampHeight = surfH;
            r.lastRampSlopeAngle = slopeAngle;
            r.lastRampFwdSpeed = localFwdSpeed;
            if (t >= 0.88 && localFwdSpeed > 5.5) {
              rampLaunchVy = localFwdSpeed * Math.sin(slopeAngle) * 1.48;
              rampExitHeight = surfH;
              rampSurfaceOffset = 0;
              r.wasOnRamp = false;
            }
          }
          break;
        }
      }
      if (!onAnyRamp && r.wasOnRamp) {
        // High-speed anti-tunneling launch if vehicle stepped cleanly past the ramp lip between physics frames
        if (!r.state.airborne && r.lastRampT > 0.65 && r.lastRampFwdSpeed > 5.0) {
          rampLaunchVy = r.lastRampFwdSpeed * Math.sin(r.lastRampSlopeAngle) * 1.48;
          rampExitHeight = r.lastRampHeight;
          rampSurfaceOffset = 0;
        }
        r.wasOnRamp = false;
        r.lastRampT = 0;
        r.lastRampHeight = 0;
      }
      if (r.state.airborne) {
        rampSurfaceOffset = 0;
      }

      // Check Nitro canister pickups (collects into reserve; NEVER auto-activates!)
      if (canDrive) {
        for (let ni = 0; ni < this.worldNitroPickups.length; ni++) {
          const np = this.worldNitroPickups[ni];
          if (!np.active) continue;
          const dx = r.state.x - np.x;
          const dz = r.state.z - np.z;
          if (dx * dx + dz * dz < 2.4 * 2.4) {
            np.active = false;
            np.respawnTimer = 12.0;
            np.mesh.visible = false;
            r.state.nitro = Math.min(100, r.state.nitro + 45);
            if (r.isPlayer) {
              this.audio.playPickup();
              for (let k = 0; k < 7; k++) {
                this.particles.spawn(
                  np.x,
                  np.y,
                  np.z,
                  (Math.random() - 0.5) * 4,
                  1.5 + Math.random() * 2,
                  (Math.random() - 0.5) * 4,
                  0.45,
                  0.4,
                  1.1,
                  0x38bdf8
                );
              }
            }
          }
        }
      }

      const locked = !canDrive || (r.isPlayer && (this.raceFinished || r.respawnTimer > 0)) || r.aiDisabled;
      let input: VehicleInput;
      if (!canDrive) {
        // Allow player to rev engine audibly during countdown while remaining strictly locked stationary
        input = r.isPlayer
          ? { throttle: this.getPlayerInput().throttle, brake: 1, steer: 0, handbrake: true, nitro: false }
          : { throttle: 0, brake: 1, steer: 0, handbrake: true, nitro: false };
      } else if (r.isPlayer && this.raceFinished) {
        input = { throttle: 0, brake: 1, steer: 0, handbrake: true, nitro: false };
      } else if (r.aiDisabled) {
        input = { throttle: 0, brake: 0.65, steer: 0, handbrake: false, nitro: false };
      } else if (r.isPlayer) {
        input = this.getPlayerInput();
        if (r.respawnTimer > 0) {
          input = { throttle: 0, brake: 1, steer: 0, handbrake: true, nitro: false };
        }
      } else {
        // AI Look-ahead steering + 5-difficulty profile + rubber-banding + Nitro seeking/use
        const lookSteps = Math.max(5, Math.min(14, Math.floor(r.state.speedKmh / 24) + 5));
        const targetIdx = (near.index + lookSteps) % this.track.samples.length;
        const targetSample = this.track.samples[targetIdx];
        let desiredLat = r.laneOffset;

        if (aiProfile.seekNitro && r.state.nitro < 80) {
          let bestDistSq = 48 * 48;
          for (let ni = 0; ni < this.worldNitroPickups.length; ni++) {
            const np = this.worldNitroPickups[ni];
            if (!np.active) continue;
            const dx = np.x - r.state.x;
            const dz = np.z - r.state.z;
            const fwdDot = dx * near.sample.tangent.x + dz * near.sample.tangent.z;
            const dSq = dx * dx + dz * dz;
            if (fwdDot > 4 && dSq < bestDistSq) {
              bestDistSq = dSq;
              const lat = (np.x - targetSample.pos.x) * targetSample.right.x + (np.z - targetSample.pos.z) * targetSample.right.z;
              desiredLat = Math.max(-halfRoad * 0.65, Math.min(halfRoad * 0.65, lat));
            }
          }
        }

        // Smart overtaking lane bias when approaching a slower rival directly ahead
        for (let oi = 0; oi < this.racers.length; oi++) {
          const other = this.racers[oi];
          if (other === r || other.finished) continue;
          const dx = other.state.x - r.state.x;
          const dz = other.state.z - r.state.z;
          const fwd = dx * near.sample.tangent.x + dz * near.sample.tangent.z;
          if (fwd > 4 && fwd < 26 && other.state.speed < r.state.speed + 4) {
            const otherLat =
              (other.state.x - near.sample.pos.x) * near.sample.right.x +
              (other.state.z - near.sample.pos.z) * near.sample.right.z;
            if (Math.abs(otherLat - desiredLat) < 3.4) {
              const passSign = otherLat > 0 ? -1 : 1;
              desiredLat = Math.max(-halfRoad * 0.68, Math.min(halfRoad * 0.68, otherLat + passSign * 4.4));
              break;
            }
          }
        }

        // Avoid shallow edge mud patches on dirt tracks when room permits
        if (this.worldMudPatches.length > 0 && map.surfaceType === 'dirt') {
          for (let mi = 0; mi < this.worldMudPatches.length; mi++) {
            const mp = this.worldMudPatches[mi];
            const mdx = mp.x - r.state.x;
            const mdz = mp.z - r.state.z;
            const mfwd = mdx * near.sample.tangent.x + mdz * near.sample.tangent.z;
            if (mfwd > 6 && mfwd < 32) {
              const mlat =
                (mp.x - targetSample.pos.x) * targetSample.right.x +
                (mp.z - targetSample.pos.z) * targetSample.right.z;
              if (Math.abs(mlat - desiredLat) < mp.halfWidth + 2.1) {
                desiredLat = mlat > 0 ? Math.max(-halfRoad * 0.6, mlat - mp.halfWidth - 2.6) : Math.min(halfRoad * 0.6, mlat + mp.halfWidth + 2.6);
                break;
              }
            }
          }
        }

        const tx = targetSample.pos.x + targetSample.right.x * desiredLat;
        const tz = targetSample.pos.z + targetSample.right.z * desiredLat;
        const sharp = Math.max(near.sample.curvature, targetSample.curvature);
        const upcomingSample = this.track.samples[(r.closestIdx + 16) % this.track.samples.length];
        const upcomingSharp = upcomingSample.curvature;

        const gap = playerProgress - r.totalProgress; // positive => AI behind player
        const [rbMin, rbMax] = aiProfile.rubberBandRange;
        const rb = Math.max(rbMin, Math.min(rbMax, r.skill + gap * 0.001));

        const ai = computeAiSteering(
          r.state.x,
          r.state.z,
          r.state.heading,
          tx,
          tz,
          sharp,
          r.spec.topSpeedKmh / 3.6,
          Math.max(0, r.state.speed),
          map,
          rb,
          aiDifficulty,
          upcomingSharp
        );
        const aiUseNitro =
          sharp < 0.16 &&
          ai.throttle > 0.7 &&
          r.state.nitro > 30 &&
          r.nitroCooldown <= 0 &&
          aiProfile.nitroUseChance > 0 &&
          (aiProfile.nitroUseChance >= 0.99 || Math.sin(this.envElapsed * 1.7 + r.laneOffset) * 0.5 + 0.5 < aiProfile.nitroUseChance);
        if (aiUseNitro) r.nitroCooldown = 1.5;

        input = {
          throttle: ai.throttle,
          brake: ai.brake,
          steer: ai.steer,
          handbrake: false,
          nitro: aiUseNitro || (r.state.nitroActive && sharp < 0.22 && r.state.nitro > 2),
        };
      }

      stepVehiclePhysics(
        r.state,
        r.spec,
        input,
        map,
        r.isPlayer ? this.settings : null,
        dt,
        onRoad,
        locked,
        r.damage,
        { inMud, rampLaunchVy, rampExitHeight }
      );

      // Player Nitro auto-disarm on tank empty / engine disabled + sound edge trigger
      if (r.isPlayer && canDrive) {
        if (this.nitroToggled && (r.state.nitro <= 0.25 || r.damage.engineDisabled)) {
          this.nitroToggled = false;
          this.touchInput.nitro = false;
        }
        if (r.state.nitroActive && !this.prevNitroActive) {
          this.audio.playNitroBoost();
        }
        this.prevNitroActive = r.state.nitroActive;
        if (r.state.shifted) {
          this.audio.playGearShift(
            r.state.shifted === 'up',
            input.throttle > 0.7 || r.spec.topSpeedKmh > 250
          );
        }
        if (r.state.bumpImpulseHit > 0.25) {
          this.audio.playBump(r.state.bumpImpulseHit);
        }
      }

      // Oriented Bounding Box track boundary / guardrail collision with velocity reflection & scrape friction
      const postNear = this.track.findClosestSample(r.state.x, r.state.z, r.closestIdx);
      r.closestIdx = postNear.index;
      if (canDrive) {
        const wallHalfDist = halfRoad + (this.isFreeRoam ? 9.5 : 2.6);
        this.syncCollidableFromRacer(r, this._bodyA);
        const barrierImpact = resolveBarrierCollision(
          this._bodyA,
          postNear.lateralOffset,
          postNear.sample.right.x,
          postNear.sample.right.z,
          wallHalfDist,
          0.24,
          0.18
        );
        if (barrierImpact > 0 || this._bodyA.x !== r.state.x || this._bodyA.z !== r.state.z) {
          this.applyCollidableToRacer(r, this._bodyA);
          if (barrierImpact > 3.6) {
            const wallSign = postNear.lateralOffset >= 0 ? 1 : -1;
            const outNx = postNear.sample.right.x * wallSign;
            const outNz = postNear.sample.right.z * wallSign;
            this.applyImpactEffects(
              r,
              r.state.x + outNx * this._bodyA.halfWidth,
              r.state.y + 0.55,
              r.state.z + outNz * this._bodyA.halfWidth,
              outNx,
              outNz,
              barrierImpact,
              1.35,
              map
            );
          }
          if (r.isPlayer && barrierImpact > 4.2) {
            this.shakeAmp = Math.min(0.38, barrierImpact * 0.022);
            this.audio.playImpact(Math.min(1, barrierImpact / 18));
            if (barrierImpact > 6.5) {
              this.spawnImpactSparks(r.state.x, r.state.y + 0.55, r.state.z);
            }
          }
        }
      }

      // Ground height flush to raised road surface (+0.14) + ramp slope (0 while airborne) + parabolic jump height
      r.state.y = postNear.sample.pos.y + 0.14 + r.state.airHeight + (r.state.airborne ? 0 : rampSurfaceOffset);

      // Lap & progress tracking
      const sampleCount = this.track.samples.length;
      const prevIdx = r.lastProgressIdx;
      const currIdx = postNear.index;
      let deltaIdx = currIdx - prevIdx;
      if (deltaIdx < -sampleCount * 0.5) deltaIdx += sampleCount;
      if (deltaIdx > sampleCount * 0.5) deltaIdx -= sampleCount;

      if (prevIdx > sampleCount * 0.8 && currIdx < sampleCount * 0.2 && deltaIdx > 0) {
        // Crossed finish line forward!
        if (!this.isFreeRoam && this.raceTimer > 6) {
          r.lap += 1;
          if (r.lap > map.laps && !r.finished) {
            r.finished = true;
            r.finishTime = this.raceTimer;
            if (r.isPlayer) {
              this.finishRace();
            }
          }
        }
      } else if (prevIdx < sampleCount * 0.2 && currIdx > sampleCount * 0.8 && deltaIdx < 0) {
        if (!this.isFreeRoam && r.lap > 1 && r.totalProgress > 40) {
          r.lap -= 1;
        }
      }

      // Update latest valid passed checkpoint (forward progression only; never snaps back to start line)
      if (deltaIdx > 0 && this.checkpointIndices.length > 0) {
        for (let ci = 0; ci < this.checkpointIndices.length; ci++) {
          const cpIdx = this.checkpointIndices[ci];
          if (prevIdx < cpIdx && currIdx >= cpIdx) {
            r.lastCheckpointIdx = cpIdx;
            r.hasValidCheckpoint = true;
          }
        }
      }

      r.lastProgressIdx = currIdx;
      const lapBase = (r.lap - 1) * this.track.totalLength;
      r.totalProgress = lapBase + postNear.sample.dist;

      if (r.isPlayer) {
        const stepDist = Math.hypot(r.state.x - prevX, r.state.z - prevZ);
        if (canDrive) this.distanceMeters += stepDist;
        if (r.state.drifting && canDrive) {
          this.driftScore += Math.round(r.state.speedKmh * dt * 1.4);
        }

        // Wrong way detection
        const fwdDot =
          -Math.sin(r.state.heading) * postNear.sample.tangent.x +
          -Math.cos(r.state.heading) * postNear.sample.tangent.z;
        if (fwdDot < -0.35 && r.state.speedKmh > 12) {
          this.wrongWayTimer += dt;
        } else {
          this.wrongWayTimer = 0;
        }
      }
    }

    // 2-Pass OBB Vehicle-to-Vehicle Collision Solver (Player vs AI AND AI vs AI)
    let playerImpactSpeed = 0;
    let impactX = 0;
    let impactY = 0;
    let impactZ = 0;

    if (canDrive) {
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < this.racers.length; i++) {
          const a = this.racers[i];
          this.syncCollidableFromRacer(a, this._bodyA);
          for (let j = i + 1; j < this.racers.length; j++) {
            const b = this.racers[j];
            this.syncCollidableFromRacer(b, this._bodyB);

            const hit = resolveObbCollision(this._bodyA, this._bodyB, 0.28, 0.24);
            if (hit) {
              this.applyCollidableToRacer(a, this._bodyA);
              this.applyCollidableToRacer(b, this._bodyB);
              if (iter === 0) {
                const cy = (a.state.y + b.state.y) * 0.5 + 0.6;
                if (hit.relSpeed > 3.6) {
                  this.applyImpactEffects(
                    a,
                    hit.contactX,
                    cy,
                    hit.contactZ,
                    hit.nx,
                    hit.nz,
                    hit.relSpeed,
                    b.spec.weightKg / Math.max(100, a.spec.weightKg),
                    map
                  );
                  this.applyImpactEffects(
                    b,
                    hit.contactX,
                    cy,
                    hit.contactZ,
                    -hit.nx,
                    -hit.nz,
                    hit.relSpeed,
                    a.spec.weightKg / Math.max(100, b.spec.weightKg),
                    map
                  );
                }
                if ((a.isPlayer || b.isPlayer) && hit.relSpeed > playerImpactSpeed) {
                  playerImpactSpeed = hit.relSpeed;
                  impactX = hit.contactX;
                  impactY = cy + 0.05;
                  impactZ = hit.contactZ;
                }
              }
            }
          }
        }
      }
    }

    if (playerImpactSpeed > 3.8) {
      this.hitstopTimer = 0.022;
      this.shakeAmp = Math.min(0.45, playerImpactSpeed * 0.026);
      this.audio.playImpact(Math.min(1, playerImpactSpeed / 20));
      this.spawnImpactSparks(impactX, impactY, impactZ);
    }

    // Free Roam Ambient Traffic movement (sedans, SUVs, buses, trucks) with headway spacing & OBB collision
    const trackLen = this.track.totalLength;
    for (let ti = 0; ti < this.traffic.length; ti++) {
      const t = this.traffic[ti];
      let targetSpeed = t.baseSpeed;
      // Smooth traffic spacing & congestion avoidance (including slowing cleanly for a stopped/slower player ahead)
      for (let oi = 0; oi < this.traffic.length; oi++) {
        if (oi === ti) continue;
        const o = this.traffic[oi];
        if (Math.abs(o.laneOffset - t.laneOffset) > 2.4) continue;
        let ahead = o.distance - t.distance;
        if (ahead < 0) ahead += trackLen;
        const minGap = (t.rig.length + o.rig.length) * 0.5 + 18;
        if (ahead < minGap) {
          targetSpeed = Math.min(targetSpeed, ahead < minGap * 0.5 ? 0 : o.speed * 0.9);
        }
      }
      if (this.playerRacer && canDrive) {
        const pdx = this.playerRacer.state.x - t.x;
        const pdz = this.playerRacer.state.z - t.z;
        const fwdX = -Math.sin(t.heading);
        const fwdZ = -Math.cos(t.heading);
        const pFwd = pdx * fwdX + pdz * fwdZ;
        const pLat = Math.abs(pdx * fwdZ - pdz * fwdX);
        const stopGap = t.rig.length * 0.5 + 14;
        if (pFwd > 2 && pFwd < stopGap + 10 && pLat < t.rig.width * 0.72 + 1.4) {
          const pSpeed = Math.max(0, this.playerRacer.state.speed);
          targetSpeed = Math.min(targetSpeed, pFwd < stopGap ? 0 : pSpeed * 0.92);
        }
      }
      t.speed += (targetSpeed - t.speed) * Math.min(1, dt * (targetSpeed < t.speed ? 4.8 : 2.8));
      t.rig.setBraking(t.speed < t.baseSpeed * 0.85 || targetSpeed < t.speed - 0.8);

      if (canDrive) {
        t.distance = (t.distance + t.speed * dt) % trackLen;
      }
      const sample = this.track.getSampleAtDistance(t.distance);
      t.x = sample.pos.x + sample.right.x * t.laneOffset;
      t.y = sample.pos.y + 0.14;
      t.z = sample.pos.z + sample.right.z * t.laneOffset;
      t.heading = Math.atan2(-sample.tangent.x, -sample.tangent.z);
      t.rig.root.position.set(t.x, t.y, t.z);
      t.rig.root.rotation.y = t.heading;
      if (canDrive) {
        for (const w of t.rig.wheels) w.rotation.x -= t.speed * dt * 2.2;
      }

      if (!canDrive) continue;

      this._bodyB.x = t.x;
      this._bodyB.z = t.z;
      this._bodyB.vx = -Math.sin(t.heading) * t.speed;
      this._bodyB.vz = -Math.cos(t.heading) * t.speed;
      this._bodyB.heading = t.heading;
      this._bodyB.speed = t.speed;
      this._bodyB.mass = t.mass;
      this._bodyB.halfWidth = t.rig.width * 0.48;
      this._bodyB.halfLength = t.rig.length * 0.48;
      this._bodyB.isStatic = true;

      for (const r of this.racers) {
        this.syncCollidableFromRacer(r, this._bodyA);
        const hit = resolveObbCollision(this._bodyA, this._bodyB, 0.25, 0.28);
        if (hit) {
          this.applyCollidableToRacer(r, this._bodyA);
          if (hit.relSpeed > 3.6) {
            this.applyImpactEffects(
              r,
              hit.contactX,
              r.state.y + 0.65,
              hit.contactZ,
              hit.nx,
              hit.nz,
              hit.relSpeed,
              t.mass / Math.max(100, r.spec.weightKg),
              map
            );
          }
          if (r.isPlayer && hit.relSpeed > 3.5) {
            this.hitstopTimer = 0.036;
            this.shakeAmp = Math.min(0.55, hit.relSpeed * 0.03);
            this.audio.playImpact(Math.min(1, hit.relSpeed / 18));
            this.spawnImpactSparks(hit.contactX, r.state.y + 0.7, hit.contactZ);
          }
        }
      }
      this._bodyB.isStatic = false;
    }

    // Trackside static obstacles (trees, boulders, gantry pillars)
    if (canDrive && this.worldObstacles.length > 0) {
      for (const r of this.racers) {
        this.syncCollidableFromRacer(r, this._bodyA);
        let maxObsImpact = 0;
        let ox = 0;
        let oz = 0;
        for (let k = 0; k < this.worldObstacles.length; k++) {
          const obs = this.worldObstacles[k];
          const hit = resolveObbVsCircle(this._bodyA, obs.x, obs.z, obs.radius, 0.26, 0.35);
          if (hit) {
            this.applyCollidableToRacer(r, this._bodyA);
            if (hit.relSpeed > 3.6) {
              this.applyImpactEffects(
                r,
                hit.contactX,
                r.state.y + 0.6,
                hit.contactZ,
                hit.nx,
                hit.nz,
                hit.relSpeed,
                1.35,
                map
              );
            }
            if (r.isPlayer && hit.relSpeed > maxObsImpact) {
              maxObsImpact = hit.relSpeed;
              ox = hit.contactX;
              oz = hit.contactZ;
            }
          }
        }
        if (r.isPlayer && maxObsImpact > 3.8) {
          this.shakeAmp = Math.min(0.45, maxObsImpact * 0.025);
          this.audio.playImpact(Math.min(1, maxObsImpact / 18));
          this.spawnImpactSparks(ox, r.state.y + 0.6, oz);
        }
      }
    }

    // Destructible roadside props (knock, spin, bounce physically on contact; distance-culled for distant AI)
    if (canDrive && this.worldDestructibles.length > 0) {
      const pPos = this.playerRacer.state;
      for (const r of this.racers) {
        if (r.state.airHeight > 0.7) continue;
        if (!r.isPlayer) {
          const pdx = r.state.x - pPos.x;
          const pdz = r.state.z - pPos.z;
          if (pdx * pdx + pdz * pdz > 50 * 50) continue;
        }
        for (let di = 0; di < this.worldDestructibles.length; di++) {
          const d = this.worldDestructibles[di];
          if (d.knocked && d.settled) continue;
          const dx = d.x - r.state.x;
          const dz = d.z - r.state.z;
          const hitR = r.spec.dimensions.width * 0.5 + d.radius;
          if (dx * dx + dz * dz < hitR * hitR) {
            const dist = Math.max(0.05, Math.hypot(dx, dz));
            const nx = dx / dist;
            const nz = dz / dist;
            const launch = Math.max(6, Math.abs(r.state.speed) * 0.95);
            d.knocked = true;
            d.settled = false;
            d.vx = r.state.vx * 0.7 + nx * launch * 0.65;
            d.vz = r.state.vz * 0.7 + nz * launch * 0.65;
            d.vy = 2.6 + Math.min(5.5, launch * 0.25);
            d.vrx = (Math.random() - 0.5) * 14;
            d.vry = (Math.random() - 0.5) * 10;
            d.vrz = (Math.random() - 0.5) * 14;
            // Gentle 4% momentum dip — never brick-walls the racer
            r.state.vx *= 0.96;
            r.state.vz *= 0.96;
            r.state.speed *= 0.96;
            if (r.isPlayer) this.audio.playBump(0.55);
          }
        }
      }
    }

    // Pooled ground-hugging surface particles & wheel-positioned fading tyre marks
    this.particleAccum += dt;
    this.skidAccum += dt;
    const pState = this.playerRacer.state;
    const particleStep =
      this.settings.graphicsQuality === 'low'
        ? 0.068
        : this.settings.graphicsQuality === 'medium'
          ? 0.052
          : 0.038;
    if (this.particleAccum > particleStep) {
      this.particleAccum = 0;
      const camX = this.camera.position.x;
      const camZ = this.camera.position.z;
      for (const r of this.racers) {
        const rs = r.state;
        // Skip particle work for distant AI racers beyond 68m
        if (!r.isPlayer) {
          const pdx = rs.x - camX;
          const pdz = rs.z - camZ;
          if (pdx * pdx + pdz * pdz > 68 * 68) continue;
        }
        const speedKmh = rs.speedKmh;
        const speedRatio = Math.min(1, speedKmh / 140);
        const emitMud = rs.inMud && speedKmh > 10 && !rs.airborne;
        const emitNitro = rs.nitroActive;
        const nearSample = this.track.samples[r.closestIdx];
        const offRoadHere = Math.hypot(rs.x - nearSample.pos.x, rs.z - nearSample.pos.z) > halfRoad + 1.0;
        const emitSand = map.propTheme === 'desert' && offRoadHere && speedKmh > 18 && !rs.airborne;
        const emitDust = map.surfaceType === 'dirt' && speedKmh > 22 && !rs.airborne;
        const emitSnow = map.surfaceType === 'snow' && speedKmh > 20 && !rs.airborne;
        const emitSmoke = (rs.drifting || (rs.slip > 0.36 && speedKmh > 28)) && !rs.airborne;
        if (!emitDust && !emitSand && !emitSnow && !emitSmoke && !emitMud && !emitNitro) continue;

        const backX = Math.sin(rs.heading) * (r.spec.dimensions.length * 0.44);
        const backZ = Math.cos(rs.heading) * (r.spec.dimensions.length * 0.44);
        const sides =
          r.spec.category === 'motorcycle' ? [0] : [-r.spec.dimensions.width * 0.38, r.spec.dimensions.width * 0.38];

        if (emitNitro) {
          // Rich twin-tone nitro exhaust flame + bright cyan-white afterburner core + trailing sparks!
          const exhaustOffsets =
            r.spec.category === 'motorcycle' ? [0] : [-r.spec.dimensions.width * 0.26, r.spec.dimensions.width * 0.26];
          for (const exOff of exhaustOffsets) {
            const ox = Math.cos(rs.heading) * exOff;
            const oz = -Math.sin(rs.heading) * exOff;
            this.particles.spawn(
              rs.x + backX * 1.06 + ox,
              rs.y + 0.3,
              rs.z + backZ * 1.06 + oz,
              Math.sin(rs.heading) * 5.2 + (Math.random() - 0.5) * 0.4,
              0.04 + Math.random() * 0.14,
              Math.cos(rs.heading) * 5.2 + (Math.random() - 0.5) * 0.4,
              0.16,
              0.38,
              0.05,
              Math.random() > 0.35 ? 0x38bdf8 : 0xe0f2fe,
              0,
              rs.y
            );
            if (Math.random() > 0.45) {
              this.particles.spawn(
                rs.x + backX * 1.12 + ox,
                rs.y + 0.28,
                rs.z + backZ * 1.12 + oz,
                Math.sin(rs.heading) * (7.2 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.1,
                0.25 + Math.random() * 0.55,
                Math.cos(rs.heading) * (7.2 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.1,
                0.22,
                0.1,
                0.02,
                0xfbbf24,
                5.5,
                rs.y
              );
            }
          }
        }

        if (emitMud || emitDust || emitSand || emitSnow || emitSmoke) {
          // On dirt, keep light cruising dust subtle and denser only at higher speeds or drifting
          if (emitDust && !emitSmoke && !emitMud && Math.random() > 0.42 + speedRatio * 0.55) continue;
          const baseGroundY = rs.y;
          const mudIntensity = emitMud ? Math.min(1, 0.35 + speedRatio * 0.65 + (rs.drifting ? 0.35 : 0)) : 0;
          for (const s of sides) {
            const sx = Math.cos(rs.heading) * s;
            const sz = -Math.sin(rs.heading) * s;
            if (emitMud) {
              // Strictly in mud: rich dark clods + lighter wet brown spray droplets (zero mud on clean asphalt!)
              const clodCount = mudIntensity > 0.72 ? 2 : 1;
              for (let mc = 0; mc < clodCount; mc++) {
                const isSpray = mc > 0 || Math.random() > 0.58;
                const color = isSpray ? 0x6e4b2b : 0x3b2412;
                this.particles.spawn(
                  rs.x + backX + sx + (Math.random() - 0.5) * 0.22,
                  baseGroundY + 0.09,
                  rs.z + backZ + sz + (Math.random() - 0.5) * 0.22,
                  (Math.random() - 0.5) * (1.1 + mudIntensity * 0.9) + Math.sin(rs.heading) * (1.2 + speedRatio * 2.2),
                  (isSpray ? 0.85 : 1.15) + Math.random() * (0.95 + mudIntensity * 0.9),
                  (Math.random() - 0.5) * (1.1 + mudIntensity * 0.9) + Math.cos(rs.heading) * (1.2 + speedRatio * 2.2),
                  isSpray ? 0.42 : 0.48,
                  isSpray ? 0.14 : 0.2,
                  isSpray ? 0.48 : 0.34,
                  color,
                  isSpray ? 6.8 : 9.5,
                  baseGroundY
                );
              }
            } else {
              const color = emitSand
                ? 0xdab47c
                : map.surfaceType === 'dirt'
                  ? map.propTheme === 'canyon'
                    ? 0xbd754e
                    : 0x9c7a5c
                  : map.surfaceType === 'snow'
                    ? 0xeff7ff
                    : 0xc8cfd8;
              const spread = emitSand ? 0.68 + speedRatio * 0.35 : emitDust ? 0.55 + speedRatio * 0.35 : 0.48;
              const upVel = emitSand
                ? 0.18 + Math.random() * (0.26 + speedRatio * 0.14)
                : emitDust
                  ? 0.16 + Math.random() * (0.24 + speedRatio * 0.14)
                  : 0.1 + Math.random() * 0.18;
              const life = emitSand ? 0.46 + speedRatio * 0.14 : emitDust ? 0.42 + speedRatio * 0.14 : emitSnow ? 0.38 : 0.36;
              const sStart = emitSand ? 0.24 : emitDust ? 0.22 : 0.18;
              const sEnd = emitSand ? 0.66 + speedRatio * 0.18 : emitDust ? 0.58 + speedRatio * 0.18 : 0.48;
              this.particles.spawn(
                rs.x + backX + sx + (Math.random() - 0.5) * 0.18,
                baseGroundY + 0.08,
                rs.z + backZ + sz + (Math.random() - 0.5) * 0.18,
                (Math.random() - 0.5) * spread + Math.sin(rs.heading) * (0.8 + speedRatio * 1.4),
                upVel,
                (Math.random() - 0.5) * spread + Math.cos(rs.heading) * (0.8 + speedRatio * 1.4),
                life,
                sStart,
                sEnd,
                color,
                2.6,
                baseGroundY
              );
            }
          }
        }
      }
    }

    if (
      this.skidAccum > 0.045 &&
      !pState.airborne &&
      (pState.drifting || pState.inMud || (pState.braking && pState.speedKmh > 38))
    ) {
      this.skidAccum = 0;
      const spec = this.playerRacer.spec;
      const nearP = this.track.samples[this.playerRacer.closestIdx];
      const onRoadP = Math.hypot(pState.x - nearP.pos.x, pState.z - nearP.pos.z) <= halfRoad + 1.2;
      const markSurface: 'asphalt' | 'dirt' | 'snow' | 'grass' | 'mud' | 'sand' = pState.inMud
        ? 'mud'
        : !onRoadP
          ? map.propTheme === 'desert'
            ? 'sand'
            : 'grass'
          : map.surfaceType;
      const groundY = nearP.pos.y + 0.14;
      const halfWB = spec.dimensions.wheelBase * 0.5;
      const sinH = Math.sin(pState.heading);
      const cosH = Math.cos(pState.heading);

      if (spec.category === 'motorcycle') {
        for (const fb of [-halfWB, halfWB]) {
          this.skids.addMark(pState.x + sinH * fb, groundY, pState.z + cosH * fb, pState.heading, 0.55, markSurface);
        }
      } else {
        const halfTrack = spec.dimensions.width * 0.42;
        for (const s of [-halfTrack, halfTrack]) {
          const rx = cosH * s;
          const rz = -sinH * s;
          // Rear wheels always leave marks; front wheels join on mud or hard braking
          this.skids.addMark(pState.x + sinH * halfWB + rx, groundY, pState.z + cosH * halfWB + rz, pState.heading, 1.0, markSurface);
          if (pState.inMud || pState.braking) {
            this.skids.addMark(pState.x - sinH * halfWB + rx, groundY, pState.z - cosH * halfWB + rz, pState.heading, 0.9, markSurface);
          }
        }
      }
    }

    // Audio update
    const pInput = this.getPlayerInput();
    this.audio.updateDriving(
      this.playerRacer.spec,
      pState.rpmRatio,
      pInput.throttle,
      pState.slip,
      pState.speedKmh,
      map.surfaceType,
      pState.braking,
      pState.nitroBlend
    );

    // Sync visual rigs + mud coating + cockpit instruments + dirty-checked component damage visuals
    for (const r of this.racers) {
      this.syncRigTransform(r);
      r.rig.setMudLevel(r.state.mudLevel);
      r.rig.applyDamage(r.damage, this.envElapsed);
      if (r.isPlayer) {
        r.rig.updateCockpit(
          r.state.steerAngle,
          r.state.speedKmh,
          r.spec.topSpeedKmh,
          r.state.rpmRatio,
          r.damage.engineHealth < 45 || r.damage.engineDisabled
        );
      }
    }
  }

  private applyImpactEffects(
    r: RacerRuntime,
    contactX: number,
    contactY: number,
    contactZ: number,
    outNx: number,
    outNz: number,
    relSpeed: number,
    massRatio: number,
    map: MapDef
  ): void {
    const isBike = r.spec.category === 'motorcycle';
    const d = r.spec.dimensions;
    const halfW = isBike ? Math.max(0.42, d.width * 0.56) : d.width * 0.49;
    const halfL = d.length * 0.48;

    const dmgDelta = applyCollisionDamage(
      r.damage,
      r.state.x,
      r.state.z,
      r.state.heading,
      halfW,
      halfL,
      contactX,
      contactZ,
      outNx,
      outNz,
      relSpeed,
      massRatio,
      isBike
    );

    // Apply physical impact body jolt (nose dive / side rock) from local normal
    const sinH = Math.sin(r.state.heading);
    const cosH = Math.cos(r.state.heading);
    const nF = outNx * -sinH + outNz * -cosH;
    const nR = outNx * cosH + outNz * -sinH;
    const joltAmp = Math.min(0.11, Math.max(0, relSpeed - 2.5) * 0.0052);
    r.state.impactPitchJolt = Math.max(-0.12, Math.min(0.12, r.state.impactPitchJolt + nF * joltAmp));
    r.state.impactRollJolt = Math.max(-0.15, Math.min(0.15, r.state.impactRollJolt - nR * joltAmp * 1.25));

    if (dmgDelta <= 0) return;

    // Collision-dependent low dust puff matching ground surface
    const dustColor =
      map.surfaceType === 'dirt' ? 0xb57c50 : map.surfaceType === 'snow' ? 0xeaf4ff : 0x9aa3ad;
    const dustCount = relSpeed > 12 ? 4 : 2;
    const impactGroundY = r.state.y - 0.08;
    for (let i = 0; i < dustCount; i++) {
      this.particles.spawn(
        contactX + (Math.random() - 0.5) * 0.4,
        Math.max(impactGroundY + 0.08, contactY - 0.16),
        contactZ + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 2.2,
        0.38 + Math.random() * 0.65,
        (Math.random() - 0.5) * 2.2,
        0.42 + Math.random() * 0.18,
        0.28,
        0.85,
        dustColor,
        3.2,
        impactGroundY
      );
    }

    // Spawn REAL full-scale tumbling detached car components from their exact world attachment pose!
    if (r.damage.detachedEvents.length > 0) {
      const groundY = r.state.y - 0.14;
      for (let ei = 0; ei < r.damage.detachedEvents.length; ei++) {
        const partId = r.damage.detachedEvents[ei];
        const pose = r.rig.getPartWorldPose(partId);
        if (!pose) continue;
        // Outward direction from vehicle center to attachment point mixed with impact normal
        let dx = pose.position.x - r.state.x;
        let dz = pose.position.z - r.state.z;
        const dl = Math.max(0.1, Math.hypot(dx, dz));
        dx = dx / dl * 0.72 + outNx * 0.28;
        dz = dz / dl * 0.72 + outNz * 0.28;
        this.detachedParts.spawnPart(
          pose.position,
          pose.quaternion,
          pose.size,
          pose.colorHex,
          r.state.vx,
          r.state.vy,
          r.state.vz,
          dx,
          dz,
          relSpeed,
          groundY,
          pose.emissiveHex || 0
        );
      }
      r.damage.detachedEvents.length = 0;
    }

    // Spawn 3D tumbling debris fragments matched to broken component
    const kind = r.damage.lastBrokenKind;
    if (kind !== 'none') {
      let debrisColor = 0x94a3b8;
      let count = 5;
      let large = false;
      if (kind === 'glass') {
        debrisColor = 0xdceeff;
        count = 8;
      } else if (kind === 'mirror') {
        debrisColor = 0x94a3b8;
        count = 4;
      } else if (kind === 'bumper') {
        debrisColor = parseInt(r.color.replace('#', ''), 16) || 0x475569;
        count = 6;
        large = true;
      } else {
        debrisColor = parseInt(r.color.replace('#', ''), 16) || 0x64748b;
        count = 4;
      }
      this.debris.spawnBurst(
        contactX,
        contactY,
        contactZ,
        r.state.y - 0.14,
        count,
        debrisColor,
        Math.min(9, 3.2 + relSpeed * 0.28),
        large
      );
    }
  }

  private spawnImpactSparks(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) {
      this.particles.spawn(
        x,
        y,
        z,
        (Math.random() - 0.5) * 6,
        1.5 + Math.random() * 3.5,
        (Math.random() - 0.5) * 6,
        0.35,
        0.35,
        0.9,
        0xfbbf24
      );
    }
  }

  private syncRigTransform(r: RacerRuntime): void {
    const s = r.state;
    r.rig.root.position.set(s.x, s.y, s.z);
    r.rig.root.rotation.y = s.heading;
    if (r.spec.category === 'motorcycle') {
      r.rig.bodyPivot.rotation.set(s.bodyPitch, 0, s.leanAngle);
      r.rig.bodyPivot.position.y = s.suspBounce * 0.52;
      if (r.rig.steerPivots[0]) {
        r.rig.steerPivots[0].rotation.y = s.steerAngle * 0.65;
      }
      if (r.rig.updateRiderPose) {
        r.rig.updateRiderPose(s.steerAngle, s.leanAngle, s.weightTransfer);
      } else if (r.rig.riderGroup) {
        r.rig.riderGroup.rotation.z = s.leanAngle * 0.22;
        r.rig.riderGroup.rotation.x = Math.max(-0.08, Math.min(0.14, s.weightTransfer * 0.08));
      }
      r.rig.setWheelDroop(s.wheelDroop);
    } else {
      r.rig.bodyPivot.rotation.set(s.bodyPitch, 0, s.bodyRoll);
      r.rig.bodyPivot.position.y = s.suspBounce;
      for (const sp of r.rig.steerPivots) {
        sp.rotation.y = s.steerAngle;
      }
      if (r.rig.setWheelOffsets) {
        r.rig.setWheelOffsets(s.wheelDroopFL, s.wheelDroopFR, s.wheelDroopRL, s.wheelDroopRR);
      } else {
        r.rig.setWheelDroop(s.wheelDroop);
      }
    }
    for (const w of r.rig.wheels) {
      w.rotation.x = -s.wheelSpin;
    }
    r.rig.setBraking(s.braking);
  }

  private getStandings(): StandingEntry[] {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    return sorted.map((r, i) => ({
      id: r.id,
      name: r.name,
      vehicleName: r.spec.name,
      category: r.spec.category,
      isPlayer: r.isPlayer,
      position: i + 1,
      finished: r.finished,
      finishTime: r.finishTime,
      distanceProgress: r.totalProgress,
      lap: r.lap,
      color: r.color,
    }));
  }

  private finishRace(): void {
    if (this.raceFinished || !this.track || !this.playerRacer) return;
    this.raceFinished = true;
    this.nitroToggled = false;
    this.touchInput.nitro = false;
    const map = this.track.map;
    const standings = this.getStandings();
    const playerEntry = standings.find((s) => s.isPlayer)!;
    const pos = playerEntry.position;
    const rewardIdx = Math.min(3, pos - 1);
    const baseReward = map.rewards[rewardIdx];
    const driftBonus = Math.min(15000, Math.round(this.driftScore * 0.4));
    const creditsEarned = baseReward + driftBonus;

    this.audio.playPurchase();
    this.callbacks.onRaceFinish({
      mapId: map.id,
      mapName: map.name,
      mode: map.mode,
      position: pos,
      totalRacers: standings.length,
      timeSeconds: this.raceTimer,
      bestTimeSeconds: null,
      isNewBest: false,
      creditsEarned,
      playerVehicleName: this.playerRacer.spec.name,
      category: this.playerRacer.spec.category,
      standings,
    });
  }

  private updateCamera(dt: number): void {
    if (this.mode === 'showroom') {
      if (this.showroomAutoRotate && this.showroomTurntable) {
        this.showroomTurntable.rotation.y += dt * 0.3;
      }
      this.showroomVehicleRig?.updateOpenAnimation?.(dt);

      // Shift optical center cleanly into the open window between Garage side panels (zero cropping!)
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const shiftX = (this.showroomInsets.right - this.showroomInsets.left) * 0.5;
      const shiftY = (this.showroomInsets.bottom - this.showroomInsets.top) * 0.5;
      if (Math.abs(shiftX) > 2 || Math.abs(shiftY) > 2) {
        this.camera.setViewOffset(w, h, shiftX, shiftY, w, h);
      } else {
        this.camera.clearViewOffset();
      }

      const dist = this.showroomZoom;
      const targetX = Math.sin(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      const targetY = this.showroomTargetY + Math.sin(this.showroomPitch) * dist;
      const targetZ = Math.cos(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      const lambda = this.isSoftwareGl ? 100 : 9;
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, targetX, lambda, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, targetY, lambda, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, targetZ, lambda, dt);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(0, this.showroomTargetY, 0);
      if (Math.abs(this.camera.fov - 36) > 0.15) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 36, 7, dt);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (!this.playerRacer) return;
    const p = this.playerRacer.state;
    const spec = this.playerRacer.spec;
    const isBike = spec.category === 'motorcycle';
    const view = this.settings.cameraView;

    // Stable FOV: subtle max +3.5 deg speed sense + smooth nitro zoom-out kick
    const speedRatio = Math.min(1, p.speedKmh / Math.max(120, spec.topSpeedKmh));
    const baseFov = THREE.MathUtils.clamp(this.settings.cameraFov, 52, 70);
    const nitroKick = p.nitroBlend * 7.4;
    const targetFov = baseFov + speedRatio * 4.0 + nitroKick;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 5.5, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.06) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Subtle speed-based distance adjustment + smooth Nitro pull-back (restores gracefully after Nitro ends)
    const targetLag = (p.braking ? -0.12 : p.speedKmh > 25 ? speedRatio * 0.26 : 0) + p.nitroBlend * 0.62;
    this.camLag = THREE.MathUtils.damp(this.camLag, targetLag, 4.5, dt);

    const fwdX = -Math.sin(p.heading);
    const fwdZ = -Math.cos(p.heading);
    const distScale = THREE.MathUtils.clamp(this.settings.cameraDistance, 0.85, 1.18);

    if (view === 'cockpit') {
      const eye = this.playerRacer.rig.cockpitEyeLocal;
      this._vec3A.set(eye[0], eye[1], eye[2]);
      // Apply body pitch/roll/lean around pivot then world heading
      this._cockpitEuler.set(p.bodyPitch * 0.6, 0, isBike ? p.leanAngle * 0.45 : p.bodyRoll * 0.55);
      this._vec3A.applyEuler(this._cockpitEuler);
      this._vec3A.y += p.suspBounce * 0.6;
      this._vec3A.applyAxisAngle(this._cockpitUp, p.heading);
      this._vec3A.x += p.x;
      this._vec3A.y += p.y;
      this._vec3A.z += p.z;
      this._vec3B.set(this._vec3A.x + fwdX * 22, this._vec3A.y - 0.16, this._vec3A.z + fwdZ * 22);
      this.camera.position.copy(this._vec3A);
      this.camera.lookAt(this._vec3B);
    } else if (view === 'hood') {
      this._vec3A.set(
        p.x + fwdX * (isBike ? 0.15 : spec.dimensions.length * 0.18),
        p.y + (isBike ? 1.38 : spec.dimensions.height * 0.82),
        p.z + fwdZ * (isBike ? 0.15 : spec.dimensions.length * 0.18)
      );
      this._vec3B.set(p.x + fwdX * 18, p.y + 0.9, p.z + fwdZ * 18);
      this.camera.position.copy(this._vec3A);
      this.camera.lookAt(this._vec3B);
    } else {
      const minChase = isBike ? 3.5 : 4.8;
      const maxChase = (isBike ? 5.6 : 7.6) + p.nitroBlend * 0.75;
      const rawDist = (view === 'chase_close' ? (isBike ? 3.8 : 5.2) : isBike ? 4.8 : 6.5) * distScale + this.camLag;
      const baseDist = THREE.MathUtils.clamp(rawDist, minChase, maxChase);
      const baseH = (view === 'chase_close' ? (isBike ? 1.58 : 1.95) : isBike ? 2.02 : 2.52) * (0.94 + distScale * 0.06);
      this._vec3A.set(p.x - fwdX * baseDist, p.y + baseH, p.z - fwdZ * baseDist);
      this._vec3B.set(p.x + fwdX * 8.2, p.y + (isBike ? 1.02 : 0.95), p.z + fwdZ * 8.2);

      const followRate = isBike ? 11.5 : 10.5;
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, this._vec3A.x, followRate, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, this._vec3A.y, followRate, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, this._vec3A.z, followRate, dt);
      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, this._vec3B.x, 14, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, this._vec3B.y, 14, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, this._vec3B.z, 14, dt);

      // Camera shake decay
      let sx = 0;
      let sy = 0;
      if (this.settings.cameraShake && this.shakeAmp > 0.01) {
        sx = (Math.random() - 0.5) * this.shakeAmp;
        sy = (Math.random() - 0.5) * this.shakeAmp;
        this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.4);
      }

      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
    }

    // Move weather points to follow player (update buffer every 2nd frame on Low preset to save mobile bandwidth)
    if (this.worldWeather) {
      this.worldWeather.position.set(p.x, p.y, p.z);
      const isLow = this.settings.graphicsQuality === 'low';
      this.weatherSkip = (this.weatherSkip + 1) & 1;
      if (!isLow || this.weatherSkip === 0) {
        const stepDt = isLow ? dt * 2 : dt;
        const posAttr = this.worldWeather.geometry.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const fallSpeed = this.track?.map.weatherParticles === 'snow' ? 8.5 : 1.5;
        for (let i = 1; i < arr.length; i += 3) {
          arr[i] -= fallSpeed * stepDt;
          if (arr[i] < -2) arr[i] = 44;
        }
        posAttr.needsUpdate = true;
      }
    }

    // Keep directional sun shadow frustum centered near player
    const sunLight = this.worldLights[0] as THREE.DirectionalLight | undefined;
    if (sunLight && sunLight.isDirectionalLight && this.track) {
      const sp = this.track.map.sunPos;
      sunLight.position.set(p.x + sp[0] * 0.45, p.y + sp[1] * 0.55, p.z + sp[2] * 0.45);
      sunLight.target.position.set(p.x, p.y, p.z);
      sunLight.target.updateMatrixWorld();
    }

    // Leapfrog tiny dynamic PointLight pool to nearest night streetlights ahead of player (zero allocations!)
    if (this.streetPointLights.length > 0 && this.worldStreetLights.length > 0) {
      if (this.streetLightSkip <= 0) {
        this.streetLightSkip = 5;
        const nodes = this.worldStreetLights;
        const count = this.streetPointLights.length;
        const lookX = p.x + fwdX * 14;
        const lookZ = p.z + fwdZ * 14;
        let usedA = -1;
        let usedB = -1;
        for (let li = 0; li < count; li++) {
          let bestIdx = 0;
          let bestDistSq = Infinity;
          for (let ni = 0; ni < nodes.length; ni++) {
            if (ni === usedA || ni === usedB) continue;
            const dx = nodes[ni].x - lookX;
            const dz = nodes[ni].z - lookZ;
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestIdx = ni;
            }
          }
          if (li === 0) usedA = bestIdx;
          else if (li === 1) usedB = bestIdx;
          const n = nodes[bestIdx];
          this.streetPointLights[li].position.set(n.x, n.y, n.z);
        }
      } else {
        this.streetLightSkip--;
      }
    }

    // Smooth outdoor <-> indoor lighting transition when driving inside any TunnelZone
    let inTunnelNow = false;
    if (this.worldTunnels.length > 0 && this.playerRacer) {
      const ci = this.playerRacer.closestIdx;
      for (let ti = 0; ti < this.worldTunnels.length; ti++) {
        const tz = this.worldTunnels[ti];
        if (ci >= tz.startIdx && ci <= tz.endIdx) {
          inTunnelNow = true;
          break;
        }
      }
    }
    const targetTunnelBlend = inTunnelNow ? 1 : 0;
    this.tunnelLightBlend += (targetTunnelBlend - this.tunnelLightBlend) * Math.min(1, dt * 4.2);
    if (this.tunnelLightBlend > 0.004 || targetTunnelBlend > 0) {
      this.renderer.toneMappingExposure = this.baseExposure * (1 + this.tunnelLightBlend * 0.16);
    } else if (Math.abs(this.renderer.toneMappingExposure - this.baseExposure) > 0.005) {
      this.renderer.toneMappingExposure = this.baseExposure;
    }

    // Track player vehicle with dynamic headlight SpotLight on night/overcast maps (dims/flickers with damage)
    if (this.playerHeadlightSpot && this.playerHeadlightTarget) {
      const frontOff = isBike ? 0.85 : spec.dimensions.length * 0.44;
      const headH = isBike ? 0.92 : 0.78;
      this.playerHeadlightSpot.position.set(p.x + fwdX * frontOff, p.y + headH, p.z + fwdZ * frontOff);
      this.playerHeadlightTarget.position.set(p.x + fwdX * 42, p.y + 0.04, p.z + fwdZ * 42);
      this.playerHeadlightTarget.updateMatrixWorld();

      computeDamagePenalties(this.playerRacer.damage, this._playerDmgPen);
      let hlMult = (this._playerDmgPen.leftHeadlightMult + this._playerDmgPen.rightHeadlightMult) * 0.5;
      if (hlMult > 0 && hlMult < 1) {
        const flicker = Math.sin(this.envElapsed * 37) > -0.25 ? 1 : 0.3;
        hlMult *= flicker;
      }
      this.playerHeadlightSpot.intensity = this.playerHeadlightBaseIntensity * hlMult * (1 + this.tunnelLightBlend * 0.25);

      // Rear taillight / brake road reflection glow on night maps
      if (this.playerTaillightGlow) {
        const rearOff = isBike ? 0.95 : spec.dimensions.length * 0.54;
        const tlMult = (this._playerDmgPen.leftTaillightMult + this._playerDmgPen.rightTaillightMult) * 0.5;
        this.playerTaillightGlow.position.set(p.x - fwdX * rearOff, p.y + 0.62, p.z - fwdZ * rearOff);
        this.playerTaillightGlow.intensity = (p.braking ? 5.8 : 1.7) * tlMult;
      }
    }
  }

  private emitHud(): void {
    if (!this.playerRacer || !this.track) return;
    const p = this.playerRacer.state;
    const standings = this.getStandings();
    const myEntry = standings.find((s) => s.isPlayer);
    const speedKmh = Math.round(p.speedKmh);

    // Motion Blur Rule: Activate strictly above 60 km/h, scale up gradually, disable if toggle off
    const motionBlurIntensity =
      this.settings.motionBlur && speedKmh > 60
        ? Math.min(1, (speedKmh - 60) / 220)
        : 0;

    this.callbacks.onHudUpdate({
      speedKmh,
      maxSpeedKmh: this.playerRacer.spec.topSpeedKmh,
      rpmRatio: p.rpmRatio,
      gear: p.gear,
      position: myEntry ? myEntry.position : 1,
      totalRacers: standings.length,
      lap: Math.min(this.playerRacer.lap, this.track.map.laps),
      totalLaps: this.track.map.laps,
      raceTime: this.raceTimer,
      countdown: this.isFreeRoam ? -1 : this.countdownTimer <= -0.5 ? -1 : Math.max(0, Math.ceil(this.countdownTimer)),
      wrongWay: this.wrongWayTimer > 1.1,
      drifting: p.drifting,
      driftScore: this.driftScore,
      fps: this.fpsValue,
      isFreeRoam: this.isFreeRoam,
      mode: this.track.map.mode,
      mapName: this.track.map.name,
      vehicleCategory: this.playerRacer.spec.category,
      vehicleName: this.playerRacer.spec.name,
      surfaceName:
        this.track.map.surfaceType === 'dirt'
          ? 'Dirt / Gravel'
          : this.track.map.surfaceType === 'snow'
            ? 'Snow / Ice'
            : 'Asphalt',
      motionBlurIntensity,
      gpuMotionBlurActive: Boolean(this.postPipeline && this.settings.graphicsQuality !== 'low'),
      distanceKm: this.distanceMeters / 1000,
      freeRoamCreditsEarned: Math.floor(this.driftScore * 0.25 + (this.distanceMeters / 100) * 18),
      minimapRacers: this.racers.map((r) => ({
        x: r.state.x,
        z: r.state.z,
        isPlayer: r.isPlayer,
        color: r.color,
      })),
      standings,
      leanAngleDeg: Math.round((p.leanAngle * 180) / Math.PI),
      damage: buildDamageSummary(this.playerRacer.damage),
      nitro: Math.round(p.nitro),
      nitroActive: p.nitroActive,
      nitroArmed: this.nitroToggled,
      inMud: p.inMud,
      mudLevel: p.mudLevel,
      airborne: p.airborne,
      engineRespawnTimer: this.playerRacer.respawnTimer > 0 ? this.playerRacer.respawnTimer : 0,
      aiDifficulty: this.settings.aiDifficulty || 'normal',
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      this.lastTime = performance.now();
      this.frameId = window.setTimeout(() => this.scheduleNextFrame(), 250);
      return;
    }

    const now = performance.now();
    // Enforce user FPS limit (30 / 60 / 90 / 120 / Unlimited) cleanly on non-software WebGL
    const limit = this.settings.fpsLimit;
    if (!this.isSoftwareGl && (limit === 30 || limit === 60 || limit === 90 || limit === 120)) {
      const minIntervalMs = 1000 / limit - 1.2;
      if (this.lastRenderTime > 0 && now - this.lastRenderTime < minIntervalMs) {
        this.scheduleNextFrame();
        return;
      }
    }
    this.lastRenderTime = now;

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.045);

    this.fpsFrames++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.fpsValue = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;

      // Adaptive quality scaler (only when enabled on real GPUs)
      if (!this.isSoftwareGl && this.settings.adaptiveQuality) {
        if (this.fpsValue < 28) {
          this.adaptiveLowTimer += 0.5;
          this.adaptiveHighTimer = 0;
          if (this.adaptiveLowTimer >= 2.0 && this.adaptiveDprMult > 0.62) {
            this.adaptiveDprMult = Math.max(0.62, +(this.adaptiveDprMult - 0.1).toFixed(2));
            this.adaptiveLowTimer = 0;
            this.applyQualitySettings();
          }
        } else if (this.fpsValue > 48) {
          this.adaptiveHighTimer += 0.5;
          this.adaptiveLowTimer = 0;
          if (this.adaptiveHighTimer >= 4.0 && this.adaptiveDprMult < 1.0) {
            this.adaptiveDprMult = Math.min(1.0, +(this.adaptiveDprMult + 0.08).toFixed(2));
            this.adaptiveHighTimer = 0;
            this.applyQualitySettings();
          }
        } else {
          this.adaptiveLowTimer = 0;
          this.adaptiveHighTimer = 0;
        }
      }
    }

    if (this.mode === 'race' && !this.paused) {
      this.physAccum = Math.min(this.physAccum + dt, FIXED_DT * 4);
      let substeps = 0;
      while (this.physAccum >= FIXED_DT && substeps < 4) {
        this.stepSimulation(FIXED_DT);
        this.physAccum -= FIXED_DT;
        substeps++;
      }
      this.particles.update(dt);
      this.debris.update(dt);
      this.detachedParts.update(dt);
      this.skids.update(dt);
    }

    this.envElapsed += dt;
    if (this.mode === 'race' && this.worldUpdateEnv) {
      this.worldUpdateEnv(this.envElapsed);
    }

    // Distance-based LOD on AI racers (keeps full detailed interior/suspension within 75m!)
    if (this.mode === 'race' && this.playerRacer) {
      for (const r of this.racers) {
        if (r.isPlayer) continue;
        const dx = r.state.x - this.camera.position.x;
        const dz = r.state.z - this.camera.position.z;
        r.rig.setDetailLevel(dx * dx + dz * dz < 75 * 75);
      }
    }

    this.updateCamera(dt);

    // Use GPU EffectComposer only when actively needed (high-speed motion blur or Ultra grading)
    // Bypassing composer on High/Medium below 60 km/h saves an entire HDR render target + 2 fullscreen passes!
    const spdKmh = this.mode === 'race' && this.playerRacer ? this.playerRacer.state.speedKmh : 0;
    const blurVal =
      this.mode === 'race' && !this.paused && this.settings.motionBlur && spdKmh > 60
        ? Math.min(1, (spdKmh - 60) / 220)
        : 0;
    const usePostFx = Boolean(
      this.postPipeline &&
        this.settings.graphicsQuality !== 'low' &&
        (this.settings.graphicsQuality === 'ultra' || blurVal > 0.004)
    );
    if (usePostFx && this.postPipeline) {
      this.postPipeline.setMotionBlur(blurVal);
      this.postPipeline.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.mode === 'race' && !this.paused) {
      this.hudAccum += dt;
      if (this.hudAccum >= 0.07) {
        this.hudAccum = 0;
        this.emitHud();
      }
    }

    this.scheduleNextFrame();
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.postPipeline) {
      this.postPipeline.resize(w, h, this.isSoftwareGl ? 1 : this.renderer.getPixelRatio());
    }
    if (this.mode === 'showroom') {
      this.fitShowroomCamera(false);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Escape' && this.mode === 'race') {
      this.callbacks.onPauseRequest();
      return;
    }
    if (e.code === 'KeyC' && this.mode === 'race' && !this.paused) {
      this.cycleCameraView();
      return;
    }
    if (e.code === 'KeyR' && this.mode === 'race' && !this.paused) {
      this.resetPlayerToTrack();
      return;
    }
    if ((e.code === 'KeyN' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && this.mode === 'race' && !this.paused) {
      this.toggleNitro();
      return;
    }
    this.heldKeys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.clearAllInputs();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.mode !== 'showroom') return;
    this.activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activeTouchPointers.size === 1) {
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.lastPinchDist = null;
    } else if (this.activeTouchPointers.size === 2) {
      const pts = Array.from(this.activeTouchPointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.mode !== 'showroom') return;
    if (this.activeTouchPointers.has(e.pointerId)) {
      this.activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.activeTouchPointers.size === 2) {
      const pts = Array.from(this.activeTouchPointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist !== null) {
        const delta = this.lastPinchDist - dist;
        this.showroomZoom = Math.max(
          this.showroomBaseZoom * 0.65,
          Math.min(this.showroomBaseZoom * 1.6, this.showroomZoom + delta * 0.015)
        );
      }
      this.lastPinchDist = dist;
      return;
    }
    if (!this.dragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.showroomYaw -= dx * 0.0085;
    this.showroomPitch = Math.max(0.06, Math.min(0.62, this.showroomPitch + dy * 0.0055));
    this.showroomAutoRotate = false;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activeTouchPointers.delete(e.pointerId);
    if (this.activeTouchPointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.activeTouchPointers.size === 0) {
      this.dragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.mode !== 'showroom') return;
    this.showroomZoom = Math.max(
      this.showroomBaseZoom * 0.65,
      Math.min(this.showroomBaseZoom * 1.6, this.showroomZoom + e.deltaY * 0.004)
    );
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextRestored = (): void => {
    this.applyQualitySettings();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.clearRaceWorld();
    if (this.showroomVehicleRig) this.showroomVehicleRig.dispose();
    this.showroomDispose?.();
    this.postPipeline?.dispose();
    if (this.studioEnvMap) this.studioEnvMap.dispose();
    if (this.activeMapEnvMap) this.activeMapEnvMap.dispose();
    this.particles.dispose();
    this.skids.dispose();
    this.debris.dispose();
    this.detachedParts.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
