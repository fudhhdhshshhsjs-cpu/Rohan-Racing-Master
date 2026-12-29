import * as THREE from 'three';
import { BikeArchetype } from './types';

// Pre-allocated zero-GC scratch vectors & quaternions for IK and limb placement
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _perp = new THREE.Vector3();

/**
 * Analytical 2-bone Inverse Kinematics solver (law of cosines).
 * Given root joint A, target end-effector B, segment lengths l1 & l2, and preferred bend pole vector,
 * writes the exact intermediate joint (elbow or knee) into `out`.
 */
export function solveTwoBoneIK(
  a: THREE.Vector3,
  b: THREE.Vector3,
  l1: number,
  l2: number,
  poleDir: THREE.Vector3,
  out: THREE.Vector3
): THREE.Vector3 {
  _u.subVectors(b, a);
  const rawDist = _u.length();
  const minDist = Math.abs(l1 - l2) + 0.015;
  const maxDist = l1 + l2 - 0.008;
  const d = Math.max(minDist, Math.min(maxDist, rawDist));

  if (rawDist > 0.0001) {
    _u.divideScalar(rawDist);
  } else {
    _u.set(0, -1, 0);
  }

  // Orthogonalize pole direction relative to A->B axis
  const proj = poleDir.dot(_u);
  _perp.copy(poleDir).addScaledVector(_u, -proj);
  if (_perp.lengthSq() < 0.0001) {
    _perp.set(1, 0, 0).addScaledVector(_u, -_u.x);
  }
  _perp.normalize();

  const cosAngle = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const along = l1 * cosAngle;
  const across = l1 * Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  return out.copy(a).addScaledVector(_u, along).addScaledVector(_perp, across);
}

/**
 * Orient & stretch a unit-height (length=1 along +Y) cylinder/capsule limb mesh
 * so its two endpoints sit EXACTLY on points `a` and `b`. Zero allocations!
 */
export function orientLimbMesh(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  _dir.subVectors(b, a);
  const len = _dir.length();
  if (len < 0.0005) {
    mesh.scale.set(1, 0.001, 1);
    mesh.position.copy(a);
    return;
  }
  _mid.copy(a).addScaledVector(_dir, 0.5);
  mesh.position.copy(_mid);
  mesh.scale.set(1, len, 1);
  _v.copy(_dir).divideScalar(len);
  mesh.quaternion.setFromUnitVectors(_up, _v);
}

/**
 * Unit-height tapered limb geometry (radius 1->1? actual radius baked in XZ, height=1 along +Y)
 * so scaling Y strictly preserves circular limb thickness without distorting cross-sections.
 */
export function createUnitLimbGeo(rBottom: number, rTop: number, radialSegs = 10): THREE.CylinderGeometry {
  return new THREE.CylinderGeometry(rTop, rBottom, 1.0, radialSegs, 1, false);
}

/**
 * Sculpted stepped motorcycle seat contour (side profile extruded along X, centered at origin).
 */
export function createSculptedSeatGeo(arch: BikeArchetype): THREE.BufferGeometry {
  const s = new THREE.Shape();
  if (arch === 'cruiser') {
    s.moveTo(-0.3, -0.035);
    s.quadraticCurveTo(-0.18, -0.015, -0.06, -0.025);
    s.quadraticCurveTo(0.08, -0.035, 0.16, 0.045);
    s.quadraticCurveTo(0.24, 0.075, 0.3, 0.045);
    s.lineTo(0.28, -0.035);
    s.lineTo(-0.3, -0.045);
  } else if (arch === 'superbike') {
    s.moveTo(-0.27, -0.03);
    s.quadraticCurveTo(-0.14, 0.015, 0.02, 0.015);
    s.quadraticCurveTo(0.11, 0.03, 0.16, 0.072);
    s.quadraticCurveTo(0.24, 0.085, 0.29, 0.055);
    s.lineTo(0.27, -0.03);
    s.lineTo(-0.27, -0.04);
  } else {
    s.moveTo(-0.28, -0.032);
    s.quadraticCurveTo(-0.14, 0.012, 0.02, 0.014);
    s.quadraticCurveTo(0.12, 0.028, 0.18, 0.062);
    s.quadraticCurveTo(0.25, 0.072, 0.3, 0.045);
    s.lineTo(0.28, -0.032);
    s.lineTo(-0.28, -0.042);
  }
  s.closePath();

  const width = arch === 'cruiser' ? 0.27 : arch === 'superbike' ? 0.23 : 0.25;
  const g = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.translate(0, 0, -width * 0.5);
  g.rotateY(-Math.PI / 2); // Shape +X maps to +Z (rear), +Y stays up
  g.computeVertexNormals();
  return g;
}

/**
 * Sculpted aerodynamic tail cowl fairing (side profile extruded along X).
 */
export function createSculptedTailGeo(arch: BikeArchetype): THREE.BufferGeometry {
  const s = new THREE.Shape();
  if (arch === 'superbike') {
    s.moveTo(-0.22, -0.035);
    s.quadraticCurveTo(-0.1, 0.055, 0.06, 0.062);
    s.lineTo(0.24, 0.038);
    s.quadraticCurveTo(0.27, 0.02, 0.22, -0.01);
    s.lineTo(-0.08, -0.055);
    s.closePath();
  } else if (arch === 'cruiser') {
    s.moveTo(-0.2, -0.02);
    s.quadraticCurveTo(-0.04, 0.05, 0.14, 0.035);
    s.quadraticCurveTo(0.24, 0.01, 0.25, -0.045);
    s.lineTo(0.08, -0.055);
    s.lineTo(-0.2, -0.035);
    s.closePath();
  } else {
    s.moveTo(-0.22, -0.03);
    s.quadraticCurveTo(-0.08, 0.045, 0.09, 0.048);
    s.lineTo(0.24, 0.022);
    s.lineTo(0.21, -0.02);
    s.lineTo(-0.1, -0.05);
    s.closePath();
  }
  const w = arch === 'cruiser' ? 0.24 : arch === 'superbike' ? 0.18 : 0.2;
  const g = new THREE.ExtrudeGeometry(s, {
    depth: w,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.translate(0, 0, -w * 0.5);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Sculpted superbike nose fairing + aero winglet profile (extruded along X).
 */
export function createSculptedNoseFairingGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.18, -0.09);
  s.quadraticCurveTo(0.08, 0.09, -0.1, 0.13);
  s.quadraticCurveTo(-0.21, 0.11, -0.25, 0.01);
  s.quadraticCurveTo(-0.22, -0.075, -0.04, -0.095);
  s.closePath();
  const w = 0.28;
  const g = new THREE.ExtrudeGeometry(s, {
    depth: w,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.024,
    bevelSegments: 3,
    curveSegments: 12,
  });
  g.translate(0, 0, -w * 0.5);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Sculpted double-bubble windscreen curved along width & swept rearward.
 */
export function createCurvedWindscreenGeo(): THREE.BufferGeometry {
  const w = 0.27;
  const h = 0.26;
  const geo = new THREE.PlaneGeometry(w, h, 8, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const xn = x / (w * 0.5); // -1..1
    const yn = (y + h * 0.5) / h; // 0 (bottom) .. 1 (top)
    // Taper top slightly narrower & bow outward like a real aero dome screen
    const widthScale = 1.0 - yn * 0.22;
    const bubbleZ = -Math.cos(xn * Math.PI * 0.5) * 0.055 - Math.sin(yn * Math.PI) * 0.018;
    const sweepZ = yn * 0.175;
    pos.setXYZ(i, x * widthScale, y, bubbleZ + sweepZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted superbike lower side fairing panel with smooth tapered silhouette.
 */
export function createSideFairingGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.34, 0.19);
  s.quadraticCurveTo(-0.18, 0.25, 0.08, 0.21);
  s.lineTo(0.28, 0.11);
  s.lineTo(0.32, -0.15);
  s.quadraticCurveTo(0.14, -0.22, -0.16, -0.21);
  s.lineTo(-0.32, -0.06);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.translate(0, 0, -0.018);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Sculpted naked-bike radiator shroud.
 */
export function createNakedShroudGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.19, 0.09);
  s.quadraticCurveTo(-0.04, 0.14, 0.12, 0.1);
  s.lineTo(0.18, -0.02);
  s.quadraticCurveTo(0.06, -0.12, -0.09, -0.11);
  s.lineTo(-0.2, 0.0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 8,
  });
  g.translate(0, 0, -0.016);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Smooth aerodynamic curved full-face motorcycle helmet shell (built via LatheGeometry, zero boxes).
 */
export function createAerodynamicHelmetGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.002, -0.125),
    new THREE.Vector2(0.065, -0.118),
    new THREE.Vector2(0.105, -0.088),
    new THREE.Vector2(0.125, -0.04),
    new THREE.Vector2(0.132, 0.015),
    new THREE.Vector2(0.126, 0.068),
    new THREE.Vector2(0.102, 0.108),
    new THREE.Vector2(0.062, 0.13),
    new THREE.Vector2(0.002, 0.138),
  ];
  const g = new THREE.LatheGeometry(pts, 18);
  // Elongate slightly front-to-back & subtly narrower laterally like a real racing helmet
  g.scale(0.92, 0.98, 1.15);
  // Push front chin/brow slightly forward (-Z) for authentic racing silhouette
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (z < -0.04 && y < -0.02) {
      // Integrated smooth chin bar taper forward
      pos.setZ(i, z - Math.max(0, -y) * 0.28 * (1 - Math.min(1, Math.abs(x) / 0.12)));
    }
    if (z > 0.06 && y > 0.0) {
      // Subtle rear aero tail taper
      pos.setZ(i, z + Math.sin(Math.min(1, y / 0.12) * Math.PI) * 0.028);
    }
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Curved wraparound tinted helmet visor hugging the front contour (-Z face).
 */
export function createHelmetVisorGeo(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(
    0.124,
    0.121,
    0.078,
    14,
    1,
    true,
    Math.PI * 0.62,
    Math.PI * 0.76
  );
  // Cylinder arc centered around +Z by default? No: theta=0 is +X? In Three.js CylinderGeometry, x = r*sin(t), z = r*cos(t).
  // So theta = Math.PI is -Z (front face!). Centered at Math.PI with span 0.76*PI spans [0.62*PI, 1.38*PI].
  g.scale(0.96, 1.0, 1.19);
  g.translate(0, 0.012, -0.008);
  g.computeVertexNormals();
  return g;
}

/**
 * Swept curved tubular motorcycle handlebar (centered along X, bends naturally back toward rider).
 */
export function createSweptHandlebarGeo(barWidth: number, sweepBack: number, rise: number): THREE.BufferGeometry {
  const hw = barWidth * 0.5;
  const pts = [
    new THREE.Vector3(-hw, rise, sweepBack),
    new THREE.Vector3(-hw * 0.52, rise * 0.85, sweepBack * 0.42),
    new THREE.Vector3(-hw * 0.18, 0, 0),
    new THREE.Vector3(hw * 0.18, 0, 0),
    new THREE.Vector3(hw * 0.52, rise * 0.85, sweepBack * 0.42),
    new THREE.Vector3(hw, rise, sweepBack),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 16, 0.0145, 8, false);
}

export interface RiderIKConfig {
  archetype: BikeArchetype;
  seatTopY: number;
  hipZ: number;
  hipX: number;
  pegX: number;
  pegY: number;
  pegZ: number;
  frontSteerX: number;
  frontSteerY: number;
  frontSteerZ: number;
  gripLocalX: number;
  gripLocalY: number;
  gripLocalZ: number;
  baseTorsoLean: number;
  torsoLen: number;
  shoulderHalfW: number;
  upperArmLen: number;
  foreArmLen: number;
  thighLen: number;
  shinLen: number;
}

export interface ArticulatedRiderResult {
  root: THREE.Group;
  updatePose: (steerAngle: number, leanAngle: number, weightTransfer: number) => void;
  /** Exact diagnostic helper for automated fit/alignment verification */
  getFitPoints: () => {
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
  dispose: () => void;
}

export interface RiderMaterials {
  jacket: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  pants: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  glove: THREE.MeshStandardMaterial;
  boot: THREE.MeshStandardMaterial;
  helmet: THREE.MeshPhysicalMaterial;
  visor: THREE.MeshStandardMaterial;
  darkTrim: THREE.MeshStandardMaterial;
}

/**
 * Builds a properly proportioned, fully connected articulated motorcycle rider
 * using analytical 2-bone IK so BOTH gloved hands stay welded onto the steering handlebar grips
 * and BOTH boots stay planted flush on the footpegs across every motorcycle archetype.
 */
export function buildArticulatedRider(
  cfg: RiderIKConfig,
  mats: RiderMaterials,
  isHero: boolean,
  getCachedGeo: (key: string, make: () => THREE.BufferGeometry) => THREE.BufferGeometry
): ArticulatedRiderResult {
  const root = new THREE.Group();

  // Shared tapered limb geometries (height=1 along +Y, scaled strictly on Y by orientLimbMesh)
  const upperArmGeo = getCachedGeo('rik_uarm', () => createUnitLimbGeo(0.044, 0.052, 8));
  const foreArmGeo = getCachedGeo('rik_farm', () => createUnitLimbGeo(0.033, 0.043, 8));
  const thighGeo = getCachedGeo('rik_thigh', () => createUnitLimbGeo(0.056, 0.072, 10));
  const shinGeo = getCachedGeo('rik_shin', () => createUnitLimbGeo(0.044, 0.056, 10));
  const jointElbowGeo = getCachedGeo('rik_elbow', () => new THREE.SphereGeometry(0.044, 8, 6));
  const jointKneeGeo = getCachedGeo('rik_knee', () => new THREE.SphereGeometry(0.056, 8, 8));
  const shoulderGeo = getCachedGeo('rik_shldr', () => new THREE.SphereGeometry(0.062, 8, 8));
  const gloveGeo = getCachedGeo('rik_glove', () => {
    const g = new THREE.CapsuleGeometry(0.034, 0.042, 3, 8);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const bootGeo = getCachedGeo('rik_boot', () => {
    const g = new THREE.CapsuleGeometry(0.041, 0.135, 3, 8);
    g.rotateX(Math.PI / 2);
    return g;
  });
  const bootSoleGeo = getCachedGeo('rik_bsole', () => new THREE.BoxGeometry(0.078, 0.024, 0.18));
  const pelvisGeo = getCachedGeo('rik_pelvis', () => {
    const g = new THREE.SphereGeometry(0.145, 12, 10);
    g.scale(1.12, 0.68, 0.94);
    return g;
  });
  const torsoGeo = getCachedGeo('rik_torso', () => {
    const g = new THREE.CapsuleGeometry(0.138, cfg.torsoLen * 0.56, 5, 12);
    g.scale(1.14, 1.0, 0.78);
    return g;
  });
  const humpGeo = getCachedGeo('rik_hump', () => {
    const g = new THREE.SphereGeometry(0.082, 10, 8);
    g.scale(0.88, 1.35, 0.58);
    return g;
  });
  const neckGeo = getCachedGeo('rik_neck', () => new THREE.CylinderGeometry(0.052, 0.062, 0.1, 10));
  const helmetGeo = getCachedGeo('rik_helm', createAerodynamicHelmetGeo);
  const visorGeo = getCachedGeo('rik_visor', createHelmetVisorGeo);
  const spoilerGeo = getCachedGeo('rik_hspoil', () => new THREE.BoxGeometry(0.11, 0.022, 0.065));

  // Pelvis seated flush right on top of saddle contour
  const hipCenterY = cfg.seatTopY + 0.08;
  const pelvis = new THREE.Mesh(pelvisGeo, mats.pants);
  pelvis.position.set(0, hipCenterY, cfg.hipZ);
  pelvis.castShadow = isHero;
  root.add(pelvis);

  // Articulated upper-body pivot rooted directly at rider pelvis (leans smoothly into corners/accel/brake)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, hipCenterY + 0.02, cfg.hipZ - 0.01);
  root.add(torsoPivot);

  const torso = new THREE.Mesh(torsoGeo, mats.jacket);
  torso.position.set(0, cfg.torsoLen * 0.5, 0);
  torso.castShadow = isHero;
  torsoPivot.add(torso);

  // Sporty jacket chest accent stripe + aero racing back hump
  const hump = new THREE.Mesh(humpGeo, mats.accent);
  hump.position.set(0, cfg.torsoLen * 0.68, 0.095);
  torsoPivot.add(hump);

  // Shoulders anchored to torso upper frame
  const shoulderNodes: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-cfg.shoulderHalfW, cfg.torsoLen * 0.86, 0.0),
    new THREE.Vector3(cfg.shoulderHalfW, cfg.torsoLen * 0.86, 0.0),
  ];
  const shoulderMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const sm = new THREE.Mesh(shoulderGeo, mats.accent);
    sm.position.copy(shoulderNodes[i]);
    torsoPivot.add(sm);
    shoulderMeshes.push(sm);
  }

  // Head/neck group anchored at top of torso so helmet counter-tilts upright naturally toward road horizon
  const headPivot = new THREE.Group();
  headPivot.position.set(0, cfg.torsoLen * 0.96, -0.01);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(neckGeo, mats.skin);
  neck.position.set(0, 0.045, 0);
  headPivot.add(neck);

  const helmet = new THREE.Mesh(helmetGeo, mats.helmet);
  helmet.position.set(0, 0.14, -0.015);
  helmet.castShadow = isHero;
  headPivot.add(helmet);

  const visor = new THREE.Mesh(visorGeo, mats.visor);
  visor.position.set(0, 0.14, -0.015);
  headPivot.add(visor);

  if (cfg.archetype === 'superbike' || cfg.archetype === 'naked') {
    const hSpoiler = new THREE.Mesh(spoilerGeo, mats.darkTrim);
    hSpoiler.position.set(0, 0.175, 0.145);
    hSpoiler.rotation.x = 0.25;
    headPivot.add(hSpoiler);
  }

  // Limb meshes living in `root` (bike bodyPivot local space) for exact world-aligned IK placement
  const upperArms: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(upperArmGeo, mats.jacket),
    new THREE.Mesh(upperArmGeo, mats.jacket),
  ];
  const foreArms: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(foreArmGeo, mats.jacket),
    new THREE.Mesh(foreArmGeo, mats.jacket),
  ];
  const elbows: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(jointElbowGeo, mats.darkTrim),
    new THREE.Mesh(jointElbowGeo, mats.darkTrim),
  ];
  const gloves: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(gloveGeo, mats.glove),
    new THREE.Mesh(gloveGeo, mats.glove),
  ];

  const thighs: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(thighGeo, mats.pants),
    new THREE.Mesh(thighGeo, mats.pants),
  ];
  const shins: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(shinGeo, mats.pants),
    new THREE.Mesh(shinGeo, mats.pants),
  ];
  const knees: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(jointKneeGeo, mats.darkTrim),
    new THREE.Mesh(jointKneeGeo, mats.darkTrim),
  ];
  const boots: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(bootGeo, mats.boot),
    new THREE.Mesh(bootGeo, mats.boot),
  ];
  const bootSoles: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(bootSoleGeo, mats.darkTrim),
    new THREE.Mesh(bootSoleGeo, mats.darkTrim),
  ];

  for (let i = 0; i < 2; i++) {
    root.add(upperArms[i], foreArms[i], elbows[i], gloves[i]);
    root.add(thighs[i], shins[i], knees[i], boots[i], bootSoles[i]);
  }

  // Persistent target/joint vectors for zero-GC pose updates & exact fit reporting
  const gripTargets: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const pegTargets: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-cfg.pegX, cfg.pegY + 0.042, cfg.pegZ - 0.015),
    new THREE.Vector3(cfg.pegX, cfg.pegY + 0.042, cfg.pegZ - 0.015),
  ];
  const hipWorldPos: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-cfg.hipX, hipCenterY - 0.01, cfg.hipZ - 0.04),
    new THREE.Vector3(cfg.hipX, hipCenterY - 0.01, cfg.hipZ - 0.04),
  ];
  const tmpSh = new THREE.Vector3();
  const tmpJoint = new THREE.Vector3();
  const tmpPole = new THREE.Vector3();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'ZYX');

  const updatePose = (steerAngle: number, leanAngle: number, weightTransfer: number) => {
    const forkYaw = steerAngle * 0.65;
    const cosY = Math.cos(forkYaw);
    const sinY = Math.sin(forkYaw);

    // Dynamic upper-body motion: accel tucks rider forward/down, braking braces upright, cornering leans into turn
    const leanTuck = Math.abs(leanAngle) * 0.14;
    const accelTuck = Math.max(-0.1, Math.min(0.16, weightTransfer * 0.14));
    const torsoPitch = cfg.baseTorsoLean + accelTuck + leanTuck;
    const torsoRoll = leanAngle * 0.24;
    const torsoShiftX = -leanAngle * 0.095;

    // Slight forward pitch is NEGATIVE X? Wait: local +Y points up from pelvis.
    // Right-handed +X rotates +Y toward +Z (BACKWARD)!
    // So leaning FORWARD toward handlebars (-Z) is **NEGATIVE** rotation.x!
    torsoPivot.position.set(torsoShiftX, hipCenterY + 0.02, cfg.hipZ - 0.01);
    torsoPivot.rotation.set(-torsoPitch, -leanAngle * 0.12, torsoRoll);
    // Counter-pitch head so rider looks straight down the road ahead instead of staring at fuel tank
    headPivot.rotation.set(torsoPitch * 0.86, leanAngle * 0.22, -torsoRoll * 0.65);

    tmpEuler.set(-torsoPitch, -leanAngle * 0.12, torsoRoll, 'XYZ');

    // Compute exact rotated handlebar grip coordinates in bike `bodyPivot` space
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const gx = side * cfg.gripLocalX;
      const gz = cfg.gripLocalZ;
      // Rotate (gx, gz) by forkYaw around Y inside frontSteer local space
      const rx = gx * cosY + gz * sinY;
      const rz = -gx * sinY + gz * cosY;
      gripTargets[i].set(
        cfg.frontSteerX + rx,
        cfg.frontSteerY + cfg.gripLocalY,
        cfg.frontSteerZ + rz
      );

      // Compute exact shoulder position in bike `bodyPivot` space matching torsoPivot transform
      tmpSh.copy(shoulderNodes[i]).applyEuler(tmpEuler).add(torsoPivot.position);

      // Arm IK: bend elbow naturally downward and outward slightly away from tank
      tmpPole.set(side * 0.82, -0.58, 0.28).normalize();
      solveTwoBoneIK(tmpSh, gripTargets[i], cfg.upperArmLen, cfg.foreArmLen, tmpPole, tmpJoint);

      orientLimbMesh(upperArms[i], tmpSh, tmpJoint);
      orientLimbMesh(foreArms[i], tmpJoint, gripTargets[i]);
      elbows[i].position.copy(tmpJoint);

      gloves[i].position.copy(gripTargets[i]);
      gloves[i].rotation.set(0, forkYaw, 0);

      // Leg IK: hip -> knee (flanking tank forward & outward) -> ankle centered right atop footpeg
      const peg = pegTargets[i];
      tmpPole.set(side * 0.42, 0.26, -0.92).normalize();
      solveTwoBoneIK(hipWorldPos[i], peg, cfg.thighLen, cfg.shinLen, tmpPole, tmpJoint);

      // Keep knee comfortably outside the fuel tank walls without flying awkwardly wide
      const minKneeX = side * 0.195;
      if (side < 0 ? tmpJoint.x > minKneeX : tmpJoint.x < minKneeX) {
        tmpJoint.x = minKneeX;
      }

      orientLimbMesh(thighs[i], hipWorldPos[i], tmpJoint);
      orientLimbMesh(shins[i], tmpJoint, peg);
      knees[i].position.copy(tmpJoint);

      // Boot sole resting squarely on footpeg top (pegY + ~0.014)
      boots[i].position.set(peg.x, cfg.pegY + 0.044, cfg.pegZ - 0.032);
      boots[i].rotation.set(-0.08, -side * 0.06, 0);
      bootSoles[i].position.set(peg.x, cfg.pegY + 0.016, cfg.pegZ - 0.032);
      bootSoles[i].rotation.set(-0.08, -side * 0.06, 0);
    }
  };

  // Initialize neutral riding posture immediately so showroom & static renders are pixel-aligned
  updatePose(0, 0, 0);

  return {
    root,
    updatePose,
    getFitPoints() {
      return {
        leftHand: gloves[0].position.clone(),
        rightHand: gloves[1].position.clone(),
        leftGrip: gripTargets[0].clone(),
        rightGrip: gripTargets[1].clone(),
        leftFoot: new THREE.Vector3(boots[0].position.x, bootSoles[0].position.y - 0.012, boots[0].position.z),
        rightFoot: new THREE.Vector3(boots[1].position.x, bootSoles[1].position.y - 0.012, boots[1].position.z),
        leftPeg: new THREE.Vector3(-cfg.pegX, cfg.pegY, cfg.pegZ),
        rightPeg: new THREE.Vector3(cfg.pegX, cfg.pegY, cfg.pegZ),
        hipY: hipCenterY - 0.08,
        seatTopY: cfg.seatTopY,
      };
    },
    dispose() {
      // Geometries are cached/shared via getCachedGeo; materials disposed by vehicle rig
    },
  };
}
