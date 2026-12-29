import * as THREE from 'three';

interface ParticleItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  sizeStart: number;
  sizeEnd: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  groundY: number;
}

/**
 * Object-pooled particle system for tire smoke, dirt dust, snow spray, and impact sparks.
 * Uses a single Points draw call for high performance with realistic gravity & ground clamping.
 */
export class ParticlePool {
  public readonly points: THREE.Points;
  private readonly maxCount: number;
  private readonly items: ParticleItem[];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private cursor = 0;

  constructor(maxCount: number, texture: THREE.Texture) {
    this.maxCount = maxCount;
    this.items = Array.from({ length: maxCount }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1,
      sizeStart: 0.3,
      sizeEnd: 0.8,
      r: 1,
      g: 1,
      b: 1,
      gravity: 0,
      groundY: -999,
    }));

    this.positions = new Float32Array(maxCount * 3);
    this.colors = new Float32Array(maxCount * 3);
    this.sizes = new Float32Array(maxCount);
    this.alphas = new Float32Array(maxCount);
    for (let i = 0; i < maxCount; i++) {
      this.positions[i * 3 + 1] = -999;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        pointTex: { value: texture },
      },
      vertexShader: `
        attribute float size;
        attribute vec3 color;
        attribute float alpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * (240.0 / max(1.0, -mvPosition.z)), 1.0, 52.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D pointTex;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(pointTex, gl_PointCoord);
          float a = tex.a * vAlpha * 0.48;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    sizeStart: number,
    sizeEnd: number,
    colorHex: number,
    gravity = 0,
    groundY = -999
  ): void {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxCount;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.r = ((colorHex >> 16) & 255) / 255;
    p.g = ((colorHex >> 8) & 255) / 255;
    p.b = (colorHex & 255) / 255;
    p.gravity = gravity;
    p.groundY = groundY;
  }

  public update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.positions[i * 3 + 1] = -999;
        this.sizes[i] = 0;
        this.alphas[i] = 0;
        continue;
      }
      if (p.gravity > 0) {
        p.vy -= p.gravity * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.groundY > -900 && p.y < p.groundY + 0.04) {
        p.y = p.groundY + 0.04;
        if (p.vy < 0) p.vy = -p.vy * 0.14;
        p.vx *= 0.84;
        p.vz *= 0.84;
      }
      p.vy *= 0.94;
      p.vx *= 0.95;
      p.vz *= 0.95;

      const t = 1 - p.life / p.maxLife;
      const fadeIn = t < 0.14 ? t / 0.14 : 1.0;
      const fadeOut = t < 0.14 ? 1.0 : Math.pow(Math.max(0, 1 - (t - 0.14) / 0.86), 1.45);
      const fade = fadeIn * fadeOut;
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r;
      this.colors[i * 3 + 1] = p.g;
      this.colors[i * 3 + 2] = p.b;
      this.alphas[i] = fade;
      this.sizes[i] = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
    }
    if (dirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
      this.points.geometry.attributes.size.needsUpdate = true;
      this.points.geometry.attributes.alpha.needsUpdate = true;
    }
  }

  public clear(): void {
    for (let i = 0; i < this.maxCount; i++) {
      this.items[i].active = false;
      this.positions[i * 3 + 1] = -999;
      this.sizes[i] = 0;
      this.alphas[i] = 0;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.size.needsUpdate = true;
    this.points.geometry.attributes.alpha.needsUpdate = true;
  }

  public dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

/**
 * Pooled ground skid mark ribbons for braking and drifting.
 */
export class SkidMarkPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly maxMarks: number;
  private readonly ages: Float32Array;
  private readonly widths: Float32Array;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly zs: Float32Array;
  private readonly headings: Float32Array;
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly maxAge = 12.0;

  constructor(maxMarks = 180) {
    this.maxMarks = maxMarks;
    this.ages = new Float32Array(maxMarks);
    this.widths = new Float32Array(maxMarks);
    this.xs = new Float32Array(maxMarks);
    this.ys = new Float32Array(maxMarks);
    this.zs = new Float32Array(maxMarks);
    this.headings = new Float32Array(maxMarks);
    const geo = new THREE.PlaneGeometry(0.32, 1.15);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxMarks);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < maxMarks; i++) {
      this.ages[i] = -1;
      this.dummy.position.set(0, -999, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.color.setHex(0x14181e);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public setSurfaceColor(surface: 'dirt' | 'snow' | 'asphalt'): void {
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    if (surface === 'snow') {
      mat.opacity = 0.44;
    } else if (surface === 'dirt') {
      mat.opacity = 0.4;
    } else {
      mat.opacity = 0.38;
    }
  }

  public addMark(
    x: number,
    y: number,
    z: number,
    heading: number,
    widthScale = 1,
    surface: 'asphalt' | 'dirt' | 'snow' | 'grass' | 'mud' | 'sand' = 'asphalt'
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxMarks;
    this.ages[i] = 0;
    this.widths[i] = widthScale;
    this.xs[i] = x;
    this.ys[i] = y + 0.03;
    this.zs[i] = z;
    this.headings[i] = heading;

    this.dummy.position.set(x, y + 0.03, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.scale.set(widthScale, 1, 1);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);

    const hex =
      surface === 'mud'
        ? 0x26160b
        : surface === 'sand'
          ? 0x8f7149
          : surface === 'grass'
            ? 0x354020
            : surface === 'snow'
              ? 0x647e96
              : surface === 'dirt'
                ? 0x3b2416
                : 0x0b0e12;
    this.color.setHex(hex);
    this.mesh.setColorAt(i, this.color);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.maxMarks; i++) {
      if (this.ages[i] < 0) continue;
      this.ages[i] += dt;
      if (this.ages[i] >= this.maxAge) {
        this.ages[i] = -1;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0.01, 1, 0.01);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        dirty = true;
      } else if (this.ages[i] > this.maxAge * 0.65) {
        const fade = 1 - (this.ages[i] - this.maxAge * 0.65) / (this.maxAge * 0.35);
        this.dummy.position.set(this.xs[i], this.ys[i], this.zs[i]);
        this.dummy.rotation.set(0, this.headings[i], 0);
        this.dummy.scale.set(this.widths[i] * Math.max(0.12, fade), 1, Math.max(0.12, fade));
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        dirty = true;
      }
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  public clear(): void {
    for (let i = 0; i < this.maxMarks; i++) {
      this.ages[i] = -1;
      this.dummy.position.set(0, -999, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface DebrisItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  groundY: number;
  life: number;
}

/**
 * Single-draw-call pooled 3D debris shard system for collision-specific body/bumper/glass fragments.
 * Zero allocations inside update/spawn.
 */
export class DebrisPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly maxCount: number;
  private readonly items: DebrisItem[];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(maxCount = 48) {
    this.maxCount = maxCount;
    this.items = Array.from({ length: maxCount }, () => ({
      active: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      sx: 1, sy: 1, sz: 1,
      groundY: 0,
      life: 0,
    }));

    const geo = new THREE.BoxGeometry(0.18, 0.045, 0.24);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.35,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < maxCount; i++) {
      this.dummy.position.set(0, -999, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.color.setHex(0x888888);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    groundY: number,
    count: number,
    baseColorHex: number,
    speed = 5.5,
    large = false
  ): void {
    const n = Math.min(count, this.maxCount);
    for (let i = 0; i < n; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxCount;
      const d = this.items[idx];
      d.active = true;
      d.x = x + (Math.random() - 0.5) * 0.4;
      d.y = y + Math.random() * 0.35;
      d.z = z + (Math.random() - 0.5) * 0.4;
      const ang = Math.random() * Math.PI * 2;
      const sp = speed * (0.45 + Math.random() * 0.9);
      d.vx = Math.cos(ang) * sp;
      d.vy = 2.0 + Math.random() * 3.8;
      d.vz = Math.sin(ang) * sp;
      d.rx = Math.random() * Math.PI;
      d.ry = Math.random() * Math.PI;
      d.rz = Math.random() * Math.PI;
      d.vrx = (Math.random() - 0.5) * 14;
      d.vry = (Math.random() - 0.5) * 14;
      d.vrz = (Math.random() - 0.5) * 14;
      const scale = large ? 1.15 + Math.random() * 1.4 : 0.45 + Math.random() * 0.85;
      d.sx = scale * (0.7 + Math.random() * 0.8);
      d.sy = scale * (0.4 + Math.random() * 0.6);
      d.sz = scale * (0.7 + Math.random() * 0.8);
      d.groundY = groundY;
      d.life = 2.2 + Math.random() * 1.8;
      this.color.setHex(baseColorHex);
      this.mesh.setColorAt(idx, this.color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.maxCount; i++) {
      const d = this.items[i];
      if (!d.active) continue;
      dirty = true;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0.01, 0.01, 0.01);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      d.vy -= 14.5 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.groundY + 0.04) {
        d.y = d.groundY + 0.04;
        d.vy = -d.vy * 0.34;
        d.vx *= 0.68;
        d.vz *= 0.68;
        d.vrx *= 0.55;
        d.vry *= 0.55;
        d.vrz *= 0.55;
        if (Math.abs(d.vy) < 0.25) d.vy = 0;
      }
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;

      const fadeScale = d.life < 0.4 ? Math.max(0.01, d.life / 0.4) : 1;
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, d.rz);
      this.dummy.scale.set(d.sx * fadeScale, d.sy * fadeScale, d.sz * fadeScale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  public clear(): void {
    for (let i = 0; i < this.maxCount; i++) {
      this.items[i].active = false;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.set(0.01, 0.01, 0.01);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface DetachedPartSlot {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  vrx: number;
  vry: number;
  vrz: number;
  groundY: number;
  halfH: number;
  life: number;
  settled: boolean;
  baseSx: number;
  baseSy: number;
  baseSz: number;
}

/**
 * Bounded rigid-body pool for full-scale detached car parts (doors, hood, bumpers, mirrors, lights).
 * Ejects from exact world pose with collision impulse, gravity, bounce, sliding friction & tumbling.
 */
export class DetachedPartManager {
  public readonly group = new THREE.Group();
  private readonly slots: DetachedPartSlot[] = [];
  private readonly sharedGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly maxParts: number;
  private cursor = 0;

  constructor(maxParts = 18) {
    this.maxParts = maxParts;
    for (let i = 0; i < maxParts; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.38,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.slots.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        groundY: 0,
        halfH: 0.1,
        life: 0,
        settled: false,
        baseSx: 1,
        baseSy: 1,
        baseSz: 1,
      });
    }
  }

  public spawnPart(
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    size: THREE.Vector3,
    colorHex: number,
    baseVx: number,
    baseVy: number,
    baseVz: number,
    outNx: number,
    outNz: number,
    relSpeed: number,
    groundY: number,
    emissiveHex = 0x000000
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParts;
    slot.active = true;
    slot.settled = false;
    slot.life = 16.0;
    slot.groundY = groundY;
    slot.baseSx = Math.max(0.08, size.x);
    slot.baseSy = Math.max(0.04, size.y);
    slot.baseSz = Math.max(0.08, size.z);
    slot.halfH = Math.max(0.04, Math.min(slot.baseSx, slot.baseSy, slot.baseSz) * 0.65);

    slot.mat.color.setHex(colorHex);
    slot.mat.emissive.setHex(emissiveHex);
    slot.mat.emissiveIntensity = emissiveHex !== 0 ? 0.35 : 0;
    slot.mat.roughness = emissiveHex !== 0 ? 0.15 : 0.3;
    slot.mat.metalness = emissiveHex !== 0 ? 0.15 : 0.4;

    slot.mesh.position.copy(worldPos);
    slot.mesh.quaternion.copy(worldQuat);
    slot.mesh.scale.set(slot.baseSx, slot.baseSy, slot.baseSz);
    slot.mesh.visible = true;

    const eject = Math.min(11, 2.8 + relSpeed * 0.34);
    const jitterX = (Math.random() - 0.5) * 1.8;
    const jitterZ = (Math.random() - 0.5) * 1.8;
    slot.vx = baseVx * 0.55 + outNx * eject + jitterX;
    slot.vy = Math.max(1.8, baseVy * 0.4 + 2.2 + Math.min(4.2, relSpeed * 0.14));
    slot.vz = baseVz * 0.55 + outNz * eject + jitterZ;

    slot.vrx = (Math.random() - 0.5) * 9.5;
    slot.vry = (Math.random() - 0.5) * 8.5;
    slot.vrz = (Math.random() - 0.5) * 9.5;
  }

  public update(dt: number): void {
    for (let i = 0; i < this.maxParts; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }

      if (!s.settled) {
        s.vy -= 18.5 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        s.mesh.rotation.x += s.vrx * dt;
        s.mesh.rotation.y += s.vry * dt;
        s.mesh.rotation.z += s.vrz * dt;

        const floorY = s.groundY + s.halfH;
        if (s.mesh.position.y <= floorY) {
          s.mesh.position.y = floorY;
          if (Math.abs(s.vy) > 0.75) {
            s.vy = -s.vy * 0.32;
          } else {
            s.vy = 0;
          }
          const fric = Math.exp(-3.8 * dt);
          s.vx *= fric;
          s.vz *= fric;
          const spinFric = Math.exp(-5.0 * dt);
          s.vrx *= spinFric;
          s.vry *= spinFric;
          s.vrz *= spinFric;
          if (
            s.vy === 0 &&
            s.vx * s.vx + s.vz * s.vz < 0.08 &&
            Math.abs(s.vrx) + Math.abs(s.vry) + Math.abs(s.vrz) < 0.35
          ) {
            s.settled = true;
            s.vx = 0;
            s.vy = 0;
            s.vz = 0;
            s.vrx = 0;
            s.vry = 0;
            s.vrz = 0;
          }
        }
      }

      if (s.life < 1.5) {
        const f = Math.max(0.01, s.life / 1.5);
        s.mesh.scale.set(s.baseSx * f, s.baseSy * f, s.baseSz * f);
      }
    }
  }

  public clear(): void {
    for (let i = 0; i < this.maxParts; i++) {
      this.slots[i].active = false;
      this.slots[i].mesh.visible = false;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.maxParts; i++) {
      this.slots[i].mat.dispose();
    }
    this.sharedGeo.dispose();
  }
}

