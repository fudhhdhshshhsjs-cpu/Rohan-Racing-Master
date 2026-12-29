import * as THREE from 'three';

export type TrafficKind = 'sedan' | 'suv' | 'bus' | 'truck';

export interface TrafficRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  headlightBeam: THREE.Group;
  brakeMat: THREE.MeshStandardMaterial;
  length: number;
  width: number;
  height: number;
  kind: TrafficKind;
  setBraking: (on: boolean) => void;
  setNight: (on: boolean) => void;
}

const CIVILIAN_COLORS: Record<TrafficKind, string[]> = {
  sedan: ['#cbd5e1', '#1e3a5f', '#7c2d12', '#374151', '#d6d3d1', '#0f766e'],
  suv: ['#334155', '#e2e8f0', '#44403c', '#1e293b', '#3f6212'],
  bus: ['#d97706', '#0284c7', '#dc2626', '#16a34a', '#e2e8f0'],
  truck: ['#e2e8f0', '#64748b', '#1d4ed8', '#b45309', '#475569'],
};

/**
 * Lean, mobile-optimized procedural ambient traffic vehicles strictly used in Free Roam:
 * civilian sedans, SUVs, city buses, and cargo box trucks.
 */
export function buildTrafficVehicleRig(kind: TrafficKind, seed: number): TrafficRig {
  const root = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  const palette = CIVILIAN_COLORS[kind];
  const colorHex = palette[Math.abs(seed) % palette.length];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: kind === 'bus' || kind === 'truck' ? 0.52 : 0.34,
    metalness: kind === 'bus' || kind === 'truck' ? 0.16 : 0.32,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162231,
    roughness: 0.14,
    metalness: 0.65,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1f242d,
    roughness: 0.8,
    metalness: 0.1,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15181e,
    roughness: 0.9,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    roughness: 0.32,
    metalness: 0.72,
  });
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0x991b1b,
    emissiveIntensity: 0.6,
    roughness: 0.25,
  });

  const dims: Record<TrafficKind, { w: number; h: number; l: number; wr: number; wt: number }> = {
    sedan: { w: 1.82, h: 1.44, l: 4.35, wr: 0.33, wt: 0.22 },
    suv: { w: 1.98, h: 1.78, l: 4.65, wr: 0.39, wt: 0.25 },
    bus: { w: 2.48, h: 3.05, l: 10.2, wr: 0.48, wt: 0.3 },
    truck: { w: 2.38, h: 3.15, l: 7.4, wr: 0.46, wt: 0.28 },
  };
  const { w, h, l, wr, wt } = dims[kind];

  const makeWheel = (wx: number, wz: number) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wr, wz);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(wr, wr, wt, 12), tireMat);
    tire.rotation.z = Math.PI / 2;
    wg.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.6, wr * 0.6, wt + 0.015, 8), rimMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);
    root.add(wg);
    wheels.push(wg);
  };

  if (kind === 'bus') {
    // Full city passenger bus with panoramic side windows, roof AC units, bumpers & LED destination board
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.46, l), bodyMat);
    lowerBody.position.y = wr * 0.72 + h * 0.23;
    root.add(lowerBody);

    const upperShell = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h * 0.4, l - 0.06), glassMat);
    upperShell.position.y = wr * 0.72 + h * 0.64;
    root.add(upperShell);

    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 0.26, l - 0.14), roofMat);
    roof.position.y = wr * 0.72 + h * 0.87;
    root.add(roof);

    // Side window pillars for authentic transit bus look
    for (let pz = -l * 0.38; pz <= l * 0.38; pz += 1.65) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, h * 0.38, 0.16), bodyMat);
      pillar.position.set(0, wr * 0.72 + h * 0.64, pz);
      root.add(pillar);
    }

    // Dual rooftop AC pods
    for (const az of [-2.1, 1.9]) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.28, 1.65), roofMat);
      ac.position.set(0, wr * 0.72 + h * 0.99, az);
      root.add(ac);
    }

    // Front amber LED destination board
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.24, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    sign.position.set(0, wr * 0.72 + h * 0.82, -l * 0.5 - 0.01);
    root.add(sign);

    // Bumpers
    for (const side of [-1, 1]) {
      const bmp = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.32, 0.24), trimMat);
      bmp.position.set(0, 0.44, side * (l * 0.5 + 0.02));
      root.add(bmp);
    }

    makeWheel(-w * 0.47, -l * 0.3);
    makeWheel(w * 0.47, -l * 0.3);
    makeWheel(-w * 0.47, l * 0.27);
    makeWheel(w * 0.47, l * 0.27);
  } else if (kind === 'truck') {
    // Commercial cab-over cargo box truck
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.28, l - 0.2), trimMat);
    chassis.position.y = wr * 0.95;
    root.add(chassis);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 1.75, 1.95), bodyMat);
    cab.position.set(0, 1.38, -l * 0.5 + 1.05);
    root.add(cab);

    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.68, 1.35), glassMat);
    cabGlass.position.set(0, 1.76, -l * 0.5 + 0.76);
    root.add(cabGlass);

    const cargoMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.68, metalness: 0.12 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.75, l - 2.25), cargoMat);
    box.position.set(0, 0.65 + (h - 0.75) * 0.5, 1.02);
    root.add(box);

    // Subtle reflective orange side safety strip
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.12, l - 2.3), stripeMat);
    sideStripe.position.set(0, 0.92, 1.02);
    root.add(sideStripe);

    makeWheel(-w * 0.46, -l * 0.34);
    makeWheel(w * 0.46, -l * 0.34);
    makeWheel(-w * 0.46, l * 0.26);
    makeWheel(w * 0.46, l * 0.26);
  } else {
    // Sleek civilian sedan / SUV
    const isSuv = kind === 'suv';
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.42, l), bodyMat);
    base.position.y = wr * 0.65 + h * 0.21;
    root.add(base);

    const cabLen = isSuv ? l * 0.66 : l * 0.48;
    const cabZ = isSuv ? l * 0.08 : l * 0.05;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.38, cabLen), bodyMat);
    cabin.position.set(0, wr * 0.65 + h * 0.56, cabZ);
    root.add(cabin);

    const windows = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.27, cabLen * 0.88), glassMat);
    windows.position.set(0, wr * 0.65 + h * 0.56, cabZ);
    root.add(windows);

    for (const side of [-1, 1]) {
      const bmp = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.2, 0.18), trimMat);
      bmp.position.set(0, wr * 0.72, side * (l * 0.5 + 0.02));
      root.add(bmp);
    }

    makeWheel(-w * 0.46, -l * 0.32);
    makeWheel(w * 0.46, -l * 0.32);
    makeWheel(-w * 0.46, l * 0.32);
    makeWheel(w * 0.46, l * 0.32);
  }

  // Headlights & Taillights
  const hlY = kind === 'bus' ? 0.82 : kind === 'truck' ? 0.86 : wr * 0.65 + 0.38;
  const tlY = kind === 'bus' ? 0.95 : kind === 'truck' ? 0.78 : wr * 0.65 + 0.44;
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.08), hlMat);
    hl.position.set(side * (w * 0.34), hlY, -l * 0.5 - 0.02);
    root.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), brakeMat);
    tl.position.set(side * (w * 0.34), tlY, l * 0.5 + 0.02);
    root.add(tl);
  }

  // Soft night road glow pool ahead of traffic headlights
  const headlightBeam = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c8,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const poolGeo = new THREE.PlaneGeometry(w * 1.65, 11.5);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.Mesh(poolGeo, beamMat);
  pool.position.set(0, 0.06, -l * 0.5 - 5.6);
  headlightBeam.add(pool);
  headlightBeam.visible = false;
  root.add(headlightBeam);

  return {
    root,
    wheels,
    headlightBeam,
    brakeMat,
    length: l,
    width: w,
    height: h,
    kind,
    setBraking(on: boolean) {
      brakeMat.emissiveIntensity = on ? 2.4 : 0.65;
    },
    setNight(on: boolean) {
      headlightBeam.visible = on;
    },
  };
}
