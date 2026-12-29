import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { MapDef } from './types';
import { ProceduralTextureSet } from './textures';
import { StaticObstacle } from './collision';
import {
  applySubsurfaceScattering,
  createAtmosphericSkyDome,
  createVolumetricBeamMaterial,
} from './rendering';

export interface TrackSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  dist: number;
  curvature: number;
}

export interface MudPatchZone {
  x: number;
  z: number;
  halfWidth: number;
  halfLength: number;
  heading: number;
  cosH: number;
  sinH: number;
}

export interface NitroPickup {
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  phase: number;
}

export interface JumpRamp {
  x: number;
  y: number;
  z: number;
  heading: number;
  cosH: number;
  sinH: number;
  halfWidth: number;
  halfLength: number;
  height: number;
}

export interface StreetLightNode {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface TunnelZone {
  startIdx: number;
  endIdx: number;
  centerX: number;
  centerZ: number;
  halfWidth: number;
  height: number;
  lightColorHex: number;
}

function buildRoadTunnel(
  samples: TrackSample[],
  startIdx: number,
  endIdx: number,
  halfW: number,
  map: MapDef,
  textures: ProceduralTextureSet,
  group: THREE.Group,
  extraTextures: THREE.Texture[]
): TunnelZone {
  const segCount = samples.length;
  const innerR = halfW + 2.35; // Strictly outside road surface and shoulders
  const outerR = innerR + 1.35;
  const wallBaseOffset = -1.6;
  const archH = Math.max(7.2, Math.min(9.6, halfW * 0.86));
  const arcSegs = 12;

  const isRock = map.propTheme === 'canyon' || map.propTheme === 'quarry' || map.propTheme === 'desert';
  const isSnow = map.surfaceType === 'snow';
  const innerColor = isRock ? 0x4b423b : isSnow ? 0x5c6672 : map.timeOfDay === 'night' ? 0x3b4658 : 0x4a525d;
  const outerColor = isRock
    ? map.propTheme === 'canyon'
      ? 0x8b4d32
      : map.propTheme === 'desert'
        ? 0xa4805e
        : 0x675f57
    : isSnow
      ? 0x9aa9b8
      : 0x3f4752;
  const portalColor = isRock ? 0x6b6058 : isSnow ? 0x7c8794 : 0x4c5563;
  const lightHex = map.timeOfDay === 'night' ? 0xffd28a : isRock ? 0xffdfad : 0xeef6ff;

  const innerPos: number[] = [];
  const innerUvs: number[] = [];
  const innerIdx: number[] = [];
  const outerPos: number[] = [];
  const outerUvs: number[] = [];
  const outerIdx: number[] = [];

  const count = endIdx - startIdx + 1;
  let cx = 0;
  let cz = 0;
  for (let k = 0; k < count; k++) {
    const s = samples[(startIdx + k) % segCount];
    cx += s.pos.x;
    cz += s.pos.z;
    const vCoord = k * 0.35;

    for (let j = 0; j <= arcSegs; j++) {
      const t = j / arcSegs;
      const ang = t * Math.PI; // 0 = right, PI = left
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      // Slight vertical side wall near base, smooth elliptic arch overhead
      const ix = s.pos.x + s.right.x * (ca * innerR);
      const iz = s.pos.z + s.right.z * (ca * innerR);
      const iy = s.pos.y + (j === 0 || j === arcSegs ? wallBaseOffset : sa * archH);
      innerPos.push(ix, iy, iz);
      innerUvs.push(t * 3.0, vCoord);

      const ox = s.pos.x + s.right.x * (ca * outerR);
      const oz = s.pos.z + s.right.z * (ca * outerR);
      const oy = s.pos.y + (j === 0 || j === arcSegs ? wallBaseOffset - 0.8 : sa * (archH + 1.45));
      outerPos.push(ox, oy, oz);
      outerUvs.push(t * 2.5, vCoord * 0.8);
    }

    if (k < count - 1) {
      const row = k * (arcSegs + 1);
      const next = (k + 1) * (arcSegs + 1);
      for (let j = 0; j < arcSegs; j++) {
        // Inward-facing arch shell
        innerIdx.push(row + j, row + j + 1, next + j, row + j + 1, next + j + 1, next + j);
        // Outward-facing shell
        outerIdx.push(row + j, next + j, row + j + 1, row + j + 1, next + j, next + j + 1);
      }
    }
  }

  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(innerPos, 3));
  innerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(innerUvs, 2));
  innerGeo.setIndex(innerIdx);
  innerGeo.computeVertexNormals();

  const innerMat = new THREE.MeshStandardMaterial({
    map: textures.rockMap,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(isRock ? 0.85 : 0.42, isRock ? 0.85 : 0.42),
    roughnessMap: textures.rockRoughness,
    color: innerColor,
    roughness: isRock ? 0.9 : 0.78,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(innerGeo, innerMat));

  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(outerPos, 3));
  outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outerUvs, 2));
  outerGeo.setIndex(outerIdx);
  outerGeo.computeVertexNormals();

  const outerMat = new THREE.MeshStandardMaterial({
    map: textures.rockMap,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.rockRoughness,
    color: outerColor,
    roughness: 0.92,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(outerGeo, outerMat));

  // Interior structural rib arches & continuous warm/cool ceiling light strips
  const ribMat = new THREE.MeshStandardMaterial({
    color: portalColor,
    roughness: 0.65,
    metalness: 0.25,
  });
  const lampMat = new THREE.MeshBasicMaterial({ color: lightHex });
  const ribTubeGeo = new THREE.TorusGeometry(innerR - 0.14, 0.24, 6, 18, Math.PI);
  const lampGeo = new THREE.BoxGeometry(0.65, 0.14, 3.6);

  // Soft interior light glow strip texture for road floor reflections inside tunnel
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 128;
  const gctx = glowCanvas.getContext('2d')!;
  const gg = gctx.createRadialGradient(32, 64, 4, 32, 64, 58);
  gg.addColorStop(0, map.timeOfDay === 'night' ? 'rgba(255,214,140,0.42)' : 'rgba(240,248,255,0.28)');
  gg.addColorStop(0.55, map.timeOfDay === 'night' ? 'rgba(255,190,105,0.14)' : 'rgba(220,235,255,0.1)');
  gg.addColorStop(1, 'rgba(255,255,255,0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 64, 128);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  extraTextures.push(glowTex);

  const floorGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const floorGlowGeo = new THREE.PlaneGeometry(innerR * 1.4, 10.5);
  floorGlowGeo.rotateX(-Math.PI / 2);

  for (let k = 0; k < count; k += 2) {
    const s = samples[(startIdx + k) % segCount];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const rib = new THREE.Mesh(ribTubeGeo, ribMat);
    rib.position.set(s.pos.x, s.pos.y, s.pos.z);
    rib.rotation.set(0, yaw, 0);
    rib.scale.set(1, archH / innerR, 1);
    group.add(rib);

    if (k > 0 && k < count - 1) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(s.pos.x, s.pos.y + archH - 0.32, s.pos.z);
      lamp.rotation.y = yaw;
      group.add(lamp);

      const pool = new THREE.Mesh(floorGlowGeo, floorGlowMat);
      pool.position.set(s.pos.x, s.pos.y + 0.165, s.pos.z);
      pool.rotation.y = yaw;
      pool.renderOrder = 1;
      group.add(pool);
    }
  }

  // Entrance & Exit architectural headwall portals
  const portalMat = new THREE.MeshStandardMaterial({
    color: portalColor,
    roughness: 0.78,
    metalness: 0.16,
  });
  const accentMat = new THREE.MeshBasicMaterial({ color: map.surfaceType === 'snow' ? 0x38bdf8 : 0xf59e0b });
  for (const edgeIdx of [startIdx, endIdx]) {
    const s = samples[edgeIdx % segCount];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const portal = new THREE.Group();
    portal.position.set(s.pos.x, s.pos.y, s.pos.z);
    portal.rotation.y = yaw;

    for (const side of [-1, 1]) {
      const buttress = new THREE.Mesh(new THREE.BoxGeometry(1.65, archH + 0.4, 2.2), portalMat);
      buttress.position.set(side * (innerR + 0.85), (archH - 1.2) * 0.5, 0);
      portal.add(buttress);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry((innerR + 1.65) * 2, 1.55, 2.4), portalMat);
    lintel.position.set(0, archH + 0.7, 0);
    portal.add(lintel);

    const chevron = new THREE.Mesh(new THREE.BoxGeometry(innerR * 1.45, 0.28, 2.52), accentMat);
    chevron.position.set(0, archH + 0.12, 0);
    portal.add(chevron);

    group.add(portal);
  }

  return {
    startIdx,
    endIdx,
    centerX: cx / count,
    centerZ: cz / count,
    halfWidth: innerR,
    height: archH,
    lightColorHex: lightHex,
  };
}

function makeStreetLightPoolTexture(elongated: boolean): THREE.CanvasTexture {
  const w = elongated ? 128 : 128;
  const h = elongated ? 256 : 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  if (elongated) {
    ctx.scale(0.55, 1.0);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, h * 0.48);
    g.addColorStop(0, 'rgba(255, 224, 168, 0.58)');
    g.addColorStop(0.28, 'rgba(255, 198, 120, 0.24)');
    g.addColorStop(0.62, 'rgba(220, 165, 95, 0.06)');
    g.addColorStop(1, 'rgba(220, 165, 95, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, h * 0.48, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.5);
    g.addColorStop(0, 'rgba(255, 228, 176, 0.62)');
    g.addColorStop(0.26, 'rgba(255, 204, 128, 0.34)');
    g.addColorStop(0.58, 'rgba(240, 178, 102, 0.11)');
    g.addColorStop(1, 'rgba(240, 178, 102, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAnimatedWaterMaterial(
  map: MapDef,
  isFrozenIce: boolean,
  hasPlanarRef: boolean
): THREE.ShaderMaterial {
  const sunDir = new THREE.Vector3(map.sunPos[0], map.sunPos[1], map.sunPos[2]).normalize();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(map.sunColor) },
      uSkyColor: { value: new THREE.Color(map.skyHorizon) },
      uDeepColor: { value: new THREE.Color(isFrozenIce ? 0x4d88ad : 0x063d61) },
      uShallowColor: { value: new THREE.Color(isFrozenIce ? 0x99cce6 : 0x1680ad) },
      uFogColor: { value: new THREE.Color(map.fogColor) },
      uFogDensity: { value: map.fogDensity },
      uIsIce: { value: isFrozenIce ? 1.0 : 0.0 },
      uOpacity: { value: hasPlanarRef ? (isFrozenIce ? 0.56 : 0.64) : isFrozenIce ? 0.88 : 0.92 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIsIce;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        if (uIsIce < 0.5) {
          float w = sin(wp.x * 0.055 + uTime * 1.15) * 0.14 + cos(wp.z * 0.048 - uTime * 0.92) * 0.11;
          wp.y += w;
        }
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uIsIce;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      float waveHeight(vec2 p, float t) {
        float w1 = sin(p.x * 0.22 + t * 1.45 + p.y * 0.08);
        float w2 = cos(p.y * 0.27 - t * 1.18 + p.x * 0.11);
        float w3 = sin((p.x + p.y) * 0.44 + t * 2.1);
        return (w1 * 0.42 + w2 * 0.36 + w3 * 0.22);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uIsIce > 0.5 ? uTime * 0.08 : uTime;
        float eps = 0.45;
        float hC = waveHeight(p, t);
        float hX = waveHeight(p + vec2(eps, 0.0), t);
        float hZ = waveHeight(p + vec2(0.0, eps), t);
        float amp = uIsIce > 0.5 ? 0.05 : 0.22;
        vec3 n = normalize(vec3((hC - hX) * amp, 1.0, (hC - hZ) * amp));

        vec3 v = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(n, v)), 3.2);

        // Animated underwater caustics shimmer
        vec2 cp = p * 0.16;
        float c1 = sin(cp.x * 2.1 + sin(cp.y * 1.8 + t * 0.9));
        float c2 = cos(cp.y * 2.4 - cos(cp.x * 1.6 - t * 0.75));
        float caustics = pow(max(0.0, (c1 * c2) * 0.5 + 0.5), 4.0);

        float shoreDist = clamp((vWorldPos.x - 492.0) / 85.0, 0.0, 1.0);
        float shallowMask = uIsIce > 0.5 ? 0.45 : (1.0 - shoreDist);
        vec3 baseCol = mix(uDeepColor, uShallowColor, shallowMask * 0.72 + caustics * (uIsIce > 0.5 ? 0.2 : 0.35));

        // Crisp sun specular sparkle path + Fresnel sky reflection
        vec3 halfVec = normalize(uSunDir + v);
        float spec = pow(max(0.0, dot(n, halfVec)), uIsIce > 0.5 ? 110.0 : 88.0);
        vec3 col = mix(baseCol, uSkyColor * 1.05, fresnel * (uIsIce > 0.5 ? 0.62 : 0.72));
        col += uSunColor * spec * (uIsIce > 0.5 ? 1.1 : 1.45);

        // Animated coastal shoreline white foam
        if (uIsIce < 0.5) {
          float foamBand = (1.0 - smoothstep(0.0, 0.26, shoreDist));
          float foamRipple = sin(vWorldPos.x * 0.45 - uTime * 2.2 + sin(vWorldPos.z * 0.12) * 2.4) * 0.5 + 0.5;
          float foam = foamBand * smoothstep(0.42, 0.85, foamRipple + shallowMask * 0.22);
          col = mix(col, vec3(0.92, 0.96, 1.0), foam * 0.58);
        } else {
          // Subtle glacial ice cracks/sheen
          float crack = smoothstep(0.92, 0.99, abs(sin(p.x * 0.08 + p.y * 0.05 + sin(p.y * 0.14) * 2.0)));
          col = mix(col, vec3(0.88, 0.95, 1.0), crack * 0.28);
        }

        // Exponential distance fog matching scene.fog seamlessly
        float fogFactor = 1.0 - exp(-(uFogDensity * vFogDepth) * (uFogDensity * vFogDepth));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, clamp(uOpacity + fresnel * 0.24, 0.0, 0.96));
      }
    `,
  });
}

export interface DestructibleProp {
  x: number;
  y: number;
  z: number;
  baseY: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  radius: number;
  knocked: boolean;
  settled: boolean;
  mesh: THREE.Mesh;
}

export interface TrackData {
  map: MapDef;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minimapPoints: Array<{ x: number; z: number }>;
  getSampleAtDistance: (d: number) => TrackSample;
  findClosestSample: (
    x: number,
    z: number,
    hintIndex?: number
  ) => { index: number; lateralOffset: number; sample: TrackSample; distSq: number };
}

function makeSeeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function fbm2D(x: number, z: number): number {
  const s1 = Math.sin(x * 0.0085 + 0.5) * Math.cos(z * 0.008 + 1.2);
  const s2 = Math.sin(x * 0.021 - z * 0.017) * 0.45;
  const s3 = Math.cos(x * 0.043 + z * 0.039) * 0.2;
  return s1 + s2 + s3;
}

export function buildTrackData(map: MapDef): TrackData {
  const pts = map.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  const sampleCount = 300;
  const totalLength = curve.getLength();
  const samples: TrackSample[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({
      pos,
      tangent,
      right,
      dist: t * totalLength,
      curvature: 0,
    });
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 4 + sampleCount) % sampleCount];
    const next = samples[(i + 4) % sampleCount];
    samples[i].curvature = Math.min(1, prev.tangent.distanceTo(next.tangent) * 1.4);
  }

  const minimapPoints = samples.filter((_, i) => i % 4 === 0).map((s) => ({ x: s.pos.x, z: s.pos.z }));

  return {
    map,
    curve,
    samples,
    totalLength,
    minimapPoints,
    getSampleAtDistance(d: number): TrackSample {
      const wrapped = ((d % totalLength) + totalLength) % totalLength;
      const idx = Math.floor((wrapped / totalLength) * sampleCount) % sampleCount;
      return samples[idx];
    },
    findClosestSample(x: number, z: number, hintIndex?: number) {
      let bestIdx = 0;
      let bestDistSq = Infinity;
      const searchStart = hintIndex !== undefined ? hintIndex - 16 : 0;
      const searchEnd = hintIndex !== undefined ? hintIndex + 16 : sampleCount;

      for (let k = searchStart; k < searchEnd; k++) {
        const i = ((k % sampleCount) + sampleCount) % sampleCount;
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }

      if (hintIndex !== undefined && bestDistSq > 1600) {
        return this.findClosestSample(x, z, undefined);
      }

      const sample = samples[bestIdx];
      const lateralOffset = (x - sample.pos.x) * sample.right.x + (z - sample.pos.z) * sample.right.z;
      return { index: bestIdx, lateralOffset, sample, distSq: bestDistSq };
    },
  };
}

/**
 * Generates an organic displaced peak or flat-top mesa geometry with bottom-center pivot
 * and vertex-color elevation AO + snow-cap / strata shading.
 */
function buildMountainGeometry(
  style: 'alpine' | 'mesa' | 'quarry',
  seed: number
): THREE.BufferGeometry {
  const rand = makeSeeded(seed);
  if (style === 'mesa') {
    const geo = new THREE.CylinderGeometry(42, 86, 88, 12, 5);
    geo.translate(0, 44, 0);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const hNorm = Math.max(0, Math.min(1, y / 88));
      const ang = Math.atan2(z, x);
      const warp = 1 + Math.sin(ang * 3 + seed) * 0.16 + Math.cos(ang * 5 - hNorm * 3) * 0.08;
      // Stepped sandstone strata ledges
      const terrace = Math.sin(hNorm * Math.PI * 6) * 0.045;
      if (y > 2) {
        x *= warp + terrace;
        z *= warp + terrace;
      }
      pos.setXYZ(i, x, y, z);

      // Strata coloring + base ambient occlusion darkening
      const ao = 0.55 + 0.45 * Math.min(1, hNorm * 2.2);
      const band = Math.sin(hNorm * 26) * 0.08;
      c.setRGB(
        Math.min(1, (0.85 + band) * ao),
        Math.min(1, (0.62 + band * 0.8) * ao),
        Math.min(1, (0.45 + band * 0.5) * ao)
      );
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  // Jagged alpine / forest / quarry ridge peak
  const geo = new THREE.ConeGeometry(96, 138, 12, 6);
  geo.translate(0, 69, 0);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const hNorm = Math.max(0, Math.min(1, y / 138));
    if (hNorm > 0.03 && hNorm < 0.98) {
      const ang = Math.atan2(z, x);
      const ridge = 1 + Math.sin(ang * 4 + seed) * 0.22 + (rand() - 0.5) * 0.14;
      x *= ridge;
      z *= ridge;
      y += Math.cos(ang * 3 + hNorm * 4) * 5.5;
    }
    pos.setXYZ(i, x, y, z);

    // Base AO + subtle high-altitude snow/rock transition
    const ao = 0.52 + 0.48 * Math.min(1, hNorm * 2.0);
    if (style === 'alpine' && hNorm > 0.52) {
      const blend = Math.min(1, (hNorm - 0.52) / 0.25);
      c.setRGB(
        THREE.MathUtils.lerp(0.68, 0.96, blend) * ao,
        THREE.MathUtils.lerp(0.74, 0.98, blend) * ao,
        THREE.MathUtils.lerp(0.82, 1.0, blend) * ao
      );
    } else {
      c.setRGB(0.82 * ao, 0.82 * ao, 0.84 * ao);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an organic multi-faceted boulder with subtle base darkening (AO).
 */
function buildBoulderGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(2.8, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = 0.78 + 0.36 * (Math.sin(vx * 1.4 + seed) * Math.cos(vz * 1.3 - seed * 0.7) * 0.5 + 0.5);
    const ny = vy < -0.5 ? vy * 0.58 : vy * n * 0.88;
    pos.setXYZ(i, vx * n, ny, vz * n);
    // Ground-contact AO darkening near bottom
    const ao = 0.52 + 0.48 * Math.max(0, Math.min(1, (ny + 1.8) / 3.4));
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildGarageShowroom(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): { group: THREE.Group; turntable: THREE.Group; lights: THREE.Object3D[]; dispose: () => void } {
  const group = new THREE.Group();
  const turntable = new THREE.Group();
  const lights: THREE.Object3D[] = [];

  // Real Planar Reflection on the showroom floor on GPU devices (zero cost on software WebGL!)
  if (!isSoftwareGl) {
    const mirrorGeo = new THREE.CircleGeometry(24, 48);
    const floorReflector = new Reflector(mirrorGeo, {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x3b4556,
    });
    floorReflector.rotation.x = -Math.PI / 2;
    floorReflector.position.y = -0.008;
    group.add(floorReflector);
  }

  // Neutral brushed-concrete showroom floor (semi-transparent on GPU so subtle planar reflections shine through!)
  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.garageFloorMap,
    roughnessMap: textures.garageFloorRoughness,
    roughness: 0.34,
    metalness: 0.24,
    transparent: !isSoftwareGl,
    opacity: isSoftwareGl ? 1.0 : 0.78,
    envMapIntensity: 1.15,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(42, 48), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Brushed-graphite turntable dais
  const daisMat = new THREE.MeshPhysicalMaterial({
    color: 0x262d38,
    metalness: 0.45,
    roughness: 0.24,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.25,
  });
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.08, 0.12, 48), daisMat);
  dais.position.y = 0.06;
  dais.receiveShadow = true;
  turntable.add(dais);

  // Brushed aluminum bevel lip + racing accent ring
  const trimRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.96, 0.032, 8, 64),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.26 })
  );
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = 0.065;
  turntable.add(trimRing);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.82, 0.022, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xe53935 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.12;
  turntable.add(ring);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.15, 0.014, 6, 64),
    new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.42 })
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.122;
  turntable.add(innerRing);

  group.add(turntable);

  // Smooth neutral cyclorama studio backdrop
  const studioWallMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    uniforms: {
      topColor: { value: new THREE.Color('#27303d') },
      midColor: { value: new THREE.Color('#4a5568') },
      botColor: { value: new THREE.Color('#2c3543') },
    },
    vertexShader: `
      varying float vY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vY = clamp(wp.y / 11.5, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 botColor;
      varying float vY;
      void main() {
        vec3 col = vY < 0.36 ? mix(botColor, midColor, vY / 0.36) : mix(midColor, topColor, (vY - 0.36) / 0.64);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 12.0, 36, 1, true), studioWallMat);
  shell.position.y = 5.9;
  group.add(shell);

  // Architectural pillars & vertical studio fill strips
  const colMat = new THREE.MeshStandardMaterial({ color: 0x333e4e, metalness: 0.45, roughness: 0.42 });
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 11.6, 0.42), colMat);
    col.position.set(Math.sin(a) * 23.0, 5.8, Math.cos(a) * 23.0);
    col.rotation.y = a;
    group.add(col);
    if (i % 2 === 0) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 6.4, 0.06), stripMat);
      strip.position.set(Math.sin(a) * 22.6, 4.3, Math.cos(a) * 22.6);
      strip.rotation.y = a;
      group.add(strip);
    }
  }

  // Ceiling & overhead studio softbox LED panels
  const ceiling = new THREE.Mesh(
    new THREE.CircleGeometry(24.5, 36),
    new THREE.MeshBasicMaterial({ color: 0x202733 })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 11.8;
  group.add(ceiling);

  const ledMat = new THREE.MeshBasicMaterial({ color: 0xf8fbff });
  for (const offsetZ of [-2.8, 0, 2.8]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 0.72), ledMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0, 6.8, offsetZ);
    group.add(bar);
  }

  // Dedicated 4-Light Neutral Showroom Rig
  const key = new THREE.DirectionalLight(0xfffaf2, 2.6);
  key.position.set(6.5, 9.5, 7.5);
  key.castShadow = !isSoftwareGl;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -5.5;
  key.shadow.camera.right = 5.5;
  key.shadow.camera.top = 5.5;
  key.shadow.camera.bottom = -5.5;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 26;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 2.5;
  lights.push(key);

  const fill = new THREE.DirectionalLight(0xdcebff, 1.35);
  fill.position.set(-7.5, 4.5, 5.5);
  lights.push(fill);

  const rim = new THREE.DirectionalLight(0xe0f2fe, 1.75);
  rim.position.set(-5.5, 6.0, -8.0);
  lights.push(rim);

  const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x3b4454, 1.25);
  lights.push(hemi);

  return {
    group,
    turntable,
    lights,
    dispose() {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
    },
  };
}

export function buildRacingWorld(
  track: TrackData,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  quality: 'low' | 'medium' | 'high' | 'ultra' = 'high'
): {
  group: THREE.Group;
  lights: THREE.Object3D[];
  weatherPoints: THREE.Points | null;
  obstacles: StaticObstacle[];
  mudPatches: MudPatchZone[];
  nitroPickups: NitroPickup[];
  ramps: JumpRamp[];
  destructibles: DestructibleProp[];
  streetLights: StreetLightNode[];
  tunnels: TunnelZone[];
  updateEnvironment: (time: number) => void;
  dispose: () => void;
} {
  const { map, samples, totalLength } = track;
  const group = new THREE.Group();
  const lights: THREE.Object3D[] = [];
  const obstacles: StaticObstacle[] = [];
  const mudPatches: MudPatchZone[] = [];
  const nitroPickups: NitroPickup[] = [];
  const ramps: JumpRamp[] = [];
  const destructibles: DestructibleProp[] = [];
  const streetLights: StreetLightNode[] = [];
  const tunnels: TunnelZone[] = [];
  const extraTextures: THREE.Texture[] = [];
  const rand = makeSeeded(map.id.length * 197 + 42);
  const dummy = new THREE.Object3D();

  // 1. Procedural Atmospheric HDRI Sky Dome (Rayleigh/Mie scattering, sun disc, clouds, night stars)
  const sky = createAtmosphericSkyDome(map);
  group.add(sky.mesh);

  const halfW = map.roadWidth * 0.5;
  const segCount = samples.length;

  // Precompute track bounds for fast exact-stride clearance checks
  let trackMinX = Infinity;
  let trackMaxX = -Infinity;
  let trackMinZ = Infinity;
  let trackMaxZ = -Infinity;
  let trackMaxRadius = 0;
  for (let i = 0; i < segCount; i++) {
    const p = samples[i].pos;
    if (p.x < trackMinX) trackMinX = p.x;
    if (p.x > trackMaxX) trackMaxX = p.x;
    if (p.z < trackMinZ) trackMinZ = p.z;
    if (p.z > trackMaxZ) trackMaxZ = p.z;
    const rad = Math.hypot(p.x, p.z);
    if (rad > trackMaxRadius) trackMaxRadius = rad;
  }

  // Exact stride-1 query for nearest road centerline distance & elevation (guarantees zero clipping on curves/hills!)
  const nearestRoadInfo = (px: number, pz: number): { dist: number; roadY: number } => {
    let minSq = Infinity;
    let roadY = 0;
    for (let i = 0; i < segCount; i++) {
      const p = samples[i].pos;
      const dx = px - p.x;
      const dz = pz - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) {
        minSq = dSq;
        roadY = p.y;
      }
    }
    return { dist: Math.sqrt(minSq), roadY };
  };

  const distToRoad = (px: number, pz: number): number => nearestRoadInfo(px, pz).dist;

  // Terrain height function: strictly below road surface inside a wide flat road corridor, smoothly rising outside!
  const terrainHeightAt = (px: number, pz: number): number => {
    const info = nearestRoadInfo(px, pz);
    const keepFlat = halfW + 24;
    if (info.dist <= keepFlat) return info.roadY - 0.68;
    const blend = Math.min(1, (info.dist - keepFlat) / 96);
    const smooth = blend * blend * (3 - 2 * blend);
    const amp =
      map.propTheme === 'coast' || map.propTheme === 'ringway'
        ? 8
        : map.surfaceType === 'snow' || map.propTheme === 'quarry'
          ? 20
          : 15;
    const h = Math.max(0, (fbm2D(px, pz) * 0.5 + 0.52) * amp);
    return (info.roadY - 0.68) * (1 - smooth) + (-0.35 + h) * smooth;
  };

  // 2. Sculpted Multi-Layered Rolling Terrain Mesh with Vertex AO, PBR Roughness & Safe Displacement
  const groundTex =
    map.surfaceType === 'snow'
      ? textures.snowGroundMap
      : map.propTheme === 'desert'
        ? textures.sandGroundMap
        : map.propTheme === 'canyon' || map.propTheme === 'quarry'
          ? textures.dirtGroundMap
          : textures.grassGroundMap;

  const terrainSegs =
    quality === 'ultra' ? 128 : quality === 'high' ? 104 : quality === 'medium' ? 84 : 64;
  const terrainGeo = new THREE.PlaneGeometry(2600, 2600, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  const tCol = new Float32Array(tPos.count * 3);
  const baseTerrainColor = new THREE.Color(map.terrainColor).lerp(new THREE.Color(0xffffff), 0.45);
  const ridgeTint =
    map.surfaceType === 'snow'
      ? new THREE.Color(0xf0f7ff)
      : map.propTheme === 'canyon'
        ? new THREE.Color(0xc26e3f)
        : map.propTheme === 'desert'
          ? new THREE.Color(0xdcb47e)
          : new THREE.Color(0x5d6e50);
  const strataTint =
    map.propTheme === 'canyon'
      ? new THREE.Color(0x8a482d)
      : map.surfaceType === 'snow'
        ? new THREE.Color(0x8d9dae)
        : map.propTheme === 'coast'
          ? new THREE.Color(0xc7b187)
          : new THREE.Color(0x63584b);
  const tmpT = new THREE.Color();

  const shoulderVergeTint =
    map.surfaceType === 'snow'
      ? new THREE.Color(0xc8d4e0)
      : map.surfaceType === 'dirt'
        ? new THREE.Color(0x9a7554)
        : map.propTheme === 'desert'
          ? new THREE.Color(0xb8966b)
          : new THREE.Color(0x6e6a60);

  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    // Do not raise hills over the coastal sea side
    const vy = map.propTheme === 'coast' && vx > 495 ? -0.65 : terrainHeightAt(vx, vz);
    tPos.setY(i, vy);

    const dR = distToRoad(vx, vz);
    const vergeBlend = Math.max(0, 1 - Math.max(0, dR - halfW) / 26);
    const hRatio = Math.max(0, Math.min(1, (vy + 0.35) / 18));
    // Subtle AO darkening in low troughs near road shoulders, brighter sunlit crests + natural biome strata blending
    const ao = 0.76 + 0.24 * Math.min(1, hRatio * 1.45 + 0.18);
    tmpT
      .copy(baseTerrainColor)
      .lerp(ridgeTint, hRatio * 0.48)
      .lerp(shoulderVergeTint, vergeBlend * 0.56);
    if (map.propTheme === 'canyon') {
      const band = Math.sin(vy * 0.95) * 0.5 + 0.5;
      tmpT.lerp(strataTint, band * hRatio * 0.32);
    } else if (map.surfaceType === 'snow') {
      // Expose dark alpine rock scree on steep upper slopes
      tmpT.lerp(strataTint, Math.max(0, hRatio - 0.55) * 0.55);
    } else if (map.propTheme === 'coast' && vx > 445) {
      const wetSand = Math.max(0, Math.min(1, (vx - 445) / 55));
      tmpT.lerp(strataTint, wetSand * 0.78);
    }
    tmpT.multiplyScalar(ao);
    tCol[i * 3] = tmpT.r;
    tCol[i * 3 + 1] = tmpT.g;
    tCol[i * 3 + 2] = tmpT.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
  terrainGeo.setAttribute('uv2', terrainGeo.attributes.uv);
  terrainGeo.computeVertexNormals();

  const useDisp = !isSoftwareGl && quality !== 'low';
  const terrainMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    normalMap: textures.groundNormal,
    normalScale: new THREE.Vector2(
      map.surfaceType === 'snow' ? 0.38 : map.propTheme === 'desert' ? 0.85 : 0.72,
      map.surfaceType === 'snow' ? 0.38 : map.propTheme === 'desert' ? 0.85 : 0.72
    ),
    roughnessMap: textures.groundRoughnessMap,
    displacementMap: useDisp ? textures.groundDispMap : null,
    displacementScale: useDisp ? (map.surfaceType === 'snow' ? 0.34 : 0.42) : 0,
    displacementBias: useDisp ? -0.52 : 0,
    color: 0xffffff,
    vertexColors: true,
    roughness: map.surfaceType === 'snow' ? 0.72 : 0.94,
    metalness: map.surfaceType === 'snow' ? 0.08 : 0.02,
  });
  if (map.surfaceType === 'snow') {
    applySubsurfaceScattering(terrainMat, map.sunPos, 0x99d6ff, 0.24);
  }
  const ground = new THREE.Mesh(terrainGeo, terrainMat);
  ground.receiveShadow = true;
  group.add(ground);

  // Planar-reflective Animated Water / Frozen Lake on Coastal Expressway & Frozen Fjord Run!
  // Combines quality-scaled Reflector with real animated wave ripples, underwater caustics, Fresnel & shoreline foam.
  const usePlanarRef = !isSoftwareGl && (quality === 'high' || quality === 'ultra');
  const refSize = quality === 'ultra' ? 512 : 256;
  let animatedWaterMat: THREE.ShaderMaterial | null = null;
  if (map.propTheme === 'coast') {
    if (usePlanarRef) {
      const seaRef = new Reflector(new THREE.PlaneGeometry(1400, 1600), {
        clipBias: 0.005,
        textureWidth: refSize,
        textureHeight: refSize,
        color: 0x1678ad,
      });
      seaRef.rotation.x = -Math.PI / 2;
      seaRef.position.set(1195, -0.32, -100);
      group.add(seaRef);
    }
    animatedWaterMat = createAnimatedWaterMaterial(map, false, usePlanarRef);
    const seaGeo = new THREE.PlaneGeometry(1400, 1600, quality === 'low' ? 16 : 42, quality === 'low' ? 16 : 42);
    const sea = new THREE.Mesh(seaGeo, animatedWaterMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(1195, -0.22, -100);
    group.add(sea);
  } else if (map.propTheme === 'fjord') {
    if (usePlanarRef) {
      const iceRef = new Reflector(new THREE.CircleGeometry(190, 28), {
        clipBias: 0.005,
        textureWidth: refSize,
        textureHeight: refSize,
        color: 0x90c4e2,
      });
      iceRef.rotation.x = -Math.PI / 2;
      iceRef.position.set(145, -0.28, -120);
      group.add(iceRef);
    }
    animatedWaterMat = createAnimatedWaterMaterial(map, true, usePlanarRef);
    const iceLake = new THREE.Mesh(new THREE.CircleGeometry(190, 32), animatedWaterMat);
    iceLake.rotation.x = -Math.PI / 2;
    iceLake.position.set(145, -0.2, -120);
    group.add(iceLake);
  }

  // 3. CONTINUOUS ROAD RIBBON (PRESERVED 100% INTACT — exact geometry, UVs, markings & roadMat!)
  const shoulderW = 2.0;
  const roadPos: number[] = [];
  const roadUvs: number[] = [];
  const roadIdx: number[] = [];

  const bankPos: number[] = [];
  const bankColors: number[] = [];
  const bankIdx: number[] = [];

  const cRoadEdge =
    map.surfaceType === 'snow'
      ? new THREE.Color(0xeef6ff)
      : map.surfaceType === 'dirt'
        ? new THREE.Color(0x6e472c)
        : new THREE.Color(0x47505c);
  const cBankBot = new THREE.Color(map.terrainColor).multiplyScalar(0.88);
  const curbAccent = new THREE.Color(
    map.surfaceType === 'snow' ? 0x2563eb : map.surfaceType === 'dirt' ? 0xd97706 : 0xe53935
  );
  const curbLight = new THREE.Color(0xf1f5f9);

  for (let i = 0; i <= segCount; i++) {
    const s = samples[i % segCount];
    const vCoord = (i / segCount) * (totalLength / 18);
    const ry = s.pos.y + 0.14; // cleanly raised above terrain so zero Z-fighting!
    const lx = s.pos.x - s.right.x * halfW;
    const lz = s.pos.z - s.right.z * halfW;
    const rx = s.pos.x + s.right.x * halfW;
    const rz = s.pos.z + s.right.z * halfW;

    roadPos.push(lx, ry, lz, rx, ry, rz);
    roadUvs.push(0, vCoord, 1, vCoord);

    if (i < segCount) {
      const b = i * 2;
      roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }

    const bankOut = halfW + shoulderW + 2.4;
    const bankEdgeH = map.surfaceType === 'snow' ? ry + 0.55 : ry + 0.04;
    const lmx = s.pos.x - s.right.x * (halfW + 0.9);
    const lmz = s.pos.z - s.right.z * (halfW + 0.9);
    const lox = s.pos.x - s.right.x * bankOut;
    const loz = s.pos.z - s.right.z * bankOut;

    const rmx = s.pos.x + s.right.x * (halfW + 0.9);
    const rmz = s.pos.z + s.right.z * (halfW + 0.9);
    const rox = s.pos.x + s.right.x * bankOut;
    const roz = s.pos.z + s.right.z * bankOut;

    const colInner =
      map.surfaceType === 'dirt' && i % 4 < 2
        ? curbAccent
        : map.surfaceType === 'asphalt' && s.curvature > 0.2
          ? i % 2 === 0
            ? curbAccent
            : curbLight
          : cRoadEdge;

    const lEdgeY = Math.min(ry - 0.14, terrainHeightAt(lox, loz));
    const rEdgeY = Math.min(ry - 0.14, terrainHeightAt(rox, roz));
    bankPos.push(lx, ry, lz, lmx, bankEdgeH, lmz, lox, lEdgeY, loz);
    bankColors.push(
      colInner.r, colInner.g, colInner.b,
      cRoadEdge.r, cRoadEdge.g, cRoadEdge.b,
      cBankBot.r, cBankBot.g, cBankBot.b
    );
    bankPos.push(rx, ry, rz, rmx, bankEdgeH, rmz, rox, rEdgeY, roz);
    bankColors.push(
      colInner.r, colInner.g, colInner.b,
      cRoadEdge.r, cRoadEdge.g, cRoadEdge.b,
      cBankBot.r, cBankBot.g, cBankBot.b
    );

    if (i < segCount) {
      const k = i * 6;
      const n = (i + 1) * 6;
      bankIdx.push(k, n, k + 1, k + 1, n, n + 1);
      bankIdx.push(k + 1, n + 1, k + 2, k + 2, n + 1, n + 2);
      bankIdx.push(k + 3, k + 4, n + 3, k + 4, n + 4, n + 3);
      bankIdx.push(k + 4, k + 5, n + 4, k + 5, n + 5, n + 4);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const roadTex =
    map.surfaceType === 'dirt'
      ? textures.dirtRoadMap
      : map.surfaceType === 'snow'
        ? textures.snowRoadMap
        : textures.asphaltMap;
  const roadNorm =
    map.surfaceType === 'dirt'
      ? textures.dirtNormal
      : map.surfaceType === 'snow'
        ? textures.snowNormal
        : textures.asphaltNormal;
  const roadRough =
    map.surfaceType === 'dirt'
      ? textures.dirtRoughness
      : map.surfaceType === 'snow'
        ? textures.snowRoughness
        : textures.asphaltRoughness;

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    normalMap: roadNorm,
    normalScale: new THREE.Vector2(
      map.surfaceType === 'dirt' ? 0.88 : map.surfaceType === 'snow' ? 0.52 : 0.48,
      map.surfaceType === 'dirt' ? 0.88 : map.surfaceType === 'snow' ? 0.52 : 0.48
    ),
    roughnessMap: roadRough,
    roughness: map.surfaceType === 'snow' ? 0.8 : map.surfaceType === 'dirt' ? 0.95 : 0.86,
    metalness: map.surfaceType === 'snow' ? 0.16 : 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const bankGeo = new THREE.BufferGeometry();
  bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPos, 3));
  bankGeo.setAttribute('color', new THREE.Float32BufferAttribute(bankColors, 3));
  bankGeo.setIndex(bankIdx);
  bankGeo.computeVertexNormals();
  const bankMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(bankGeo, bankMat));

  // 4. Start / Finish Gantry Arch + Checkered Strip
  const s0 = samples[0];
  const archGroup = new THREE.Group();
  archGroup.position.set(s0.pos.x, s0.pos.y + 0.14, s0.pos.z);
  archGroup.rotation.y = Math.atan2(-s0.tangent.x, -s0.tangent.z);

  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e2532, metalness: 0.65, roughness: 0.35 });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: map.mode === 'dirt' ? 0xd97706 : map.mode === 'snow' ? 0x0284c7 : 0xe53935,
    roughness: 0.38,
    metalness: 0.18,
  });
  const span = map.roadWidth + 2.8;
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.95, 7.6, 0.95), pillarMat);
    p.position.set(side * (span / 2), 3.8, 0);
    p.castShadow = true;
    archGroup.add(p);
    // Grounded concrete footing plinth
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 1.5), pillarMat);
    foot.position.set(side * (span / 2), 0.25, 0);
    archGroup.add(foot);
    obstacles.push({
      x: s0.pos.x + s0.right.x * side * (span / 2),
      z: s0.pos.z + s0.right.z * side * (span / 2),
      radius: 0.68,
    });
  }
  const crossbar = new THREE.Mesh(new THREE.BoxGeometry(span + 1.2, 1.45, 0.9), bannerMat);
  crossbar.position.set(0, 7.1, 0);
  crossbar.castShadow = true;
  archGroup.add(crossbar);

  // Starting light pods along the gantry crossbar
  const podMat = new THREE.MeshBasicMaterial({ color: 0xff4433 });
  for (let li = -2; li <= 2; li++) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.16), podMat);
    lamp.position.set(li * 1.4, 6.22, 0.45);
    archGroup.add(lamp);
  }

  const checkLine = new THREE.Mesh(
    new THREE.PlaneGeometry(map.roadWidth - 0.6, 2.0),
    new THREE.MeshBasicMaterial({
      map: textures.checkeredMap,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  checkLine.rotation.x = -Math.PI / 2;
  checkLine.position.y = 0.04;
  archGroup.add(checkLine);
  group.add(archGroup);

  // 5. Highway Guardrails, Truss Gantries, Bridges & Tunnels
  if (map.mode === 'highway') {
    const railStep = 3;
    const railCount = Math.floor(segCount / railStep) * 2;
    const railGeo = new THREE.BoxGeometry(0.26, 0.6, 8.4);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.barrierStripeMap,
      metalness: 0.56,
      roughness: 0.36,
    });
    const railMesh = new THREE.InstancedMesh(railGeo, railMat, railCount);
    let rIdx = 0;
    for (let i = 0; i < segCount; i += railStep) {
      const s = samples[i];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        const out = halfW + 1.35;
        dummy.position.set(s.pos.x + s.right.x * side * out, s.pos.y + 0.65, s.pos.z + s.right.z * side * out);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (rIdx < railCount) railMesh.setMatrixAt(rIdx++, dummy.matrix);
      }
    }
    railMesh.count = rIdx;
    railMesh.computeBoundingSphere();
    group.add(railMesh);

    const signMat = new THREE.MeshBasicMaterial({ map: textures.roadSignMap });
    for (const idxRatio of [0.28, 0.68]) {
      const ss = samples[Math.floor(segCount * idxRatio)];
      const gantry = new THREE.Group();
      gantry.position.set(ss.pos.x, ss.pos.y + 0.14, ss.pos.z);
      gantry.rotation.y = Math.atan2(-ss.tangent.x, -ss.tangent.z);
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.55, 7.6, 0.55), pillarMat);
        pole.position.set(side * (halfW + 1.8), 3.8, 0);
        gantry.add(pole);
      }
      const trussTop = new THREE.Mesh(new THREE.BoxGeometry(map.roadWidth + 4.4, 0.35, 0.55), pillarMat);
      trussTop.position.set(0, 7.35, 0);
      gantry.add(trussTop);
      const board = new THREE.Mesh(new THREE.BoxGeometry(map.roadWidth * 0.72, 2.25, 0.32), signMat);
      board.position.set(0, 6.2, 0.25);
      gantry.add(board);
      group.add(gantry);
    }

    if (map.propTheme === 'desert') {
      const pylonMat = new THREE.MeshStandardMaterial({ color: 0xa69c8e, roughness: 0.9, metalness: 0.05 });
      for (let bi = 60; bi <= 115; bi += 10) {
        const bs = samples[bi];
        for (const side of [-1, 1]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(1.5, 9, 1.5), pylonMat);
          pier.position.set(
            bs.pos.x + bs.right.x * side * (halfW + 2.4),
            bs.pos.y - 4.7,
            bs.pos.z + bs.right.z * side * (halfW + 2.4)
          );
          group.add(pier);
        }
      }
    }
  } else {
    // Dirt & Snow trackside marker posts / rally chevron stakes
    const postStep = 5;
    const postCount = Math.floor(segCount / postStep) * 2;
    const postGeo = new THREE.BoxGeometry(0.32, 1.25, 0.32);
    const postMat = new THREE.MeshStandardMaterial({
      color: map.surfaceType === 'snow' ? 0x1d4ed8 : 0xf59e0b,
      roughness: 0.55,
      metalness: 0.1,
    });
    const postMesh = new THREE.InstancedMesh(postGeo, postMat, postCount);
    let pIdx = 0;
    for (let i = 0; i < segCount; i += postStep) {
      const s = samples[i];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        const out = halfW + 2.2;
        dummy.position.set(s.pos.x + s.right.x * side * out, s.pos.y + 0.62, s.pos.z + s.right.z * side * out);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (pIdx < postCount) postMesh.setMatrixAt(pIdx++, dummy.matrix);
      }
    }
    postMesh.count = pIdx;
    postMesh.computeBoundingSphere();
    group.add(postMesh);

    // Corner rally tire-stack barriers (dirt) or orange wind-sock safety flags (snow)
    const stackGeo = new THREE.CylinderGeometry(0.62, 0.68, 1.2, 10);
    const stackMat = new THREE.MeshStandardMaterial({
      color: map.surfaceType === 'snow' ? 0xea580c : 0x20242c,
      roughness: 0.88,
    });
    const cornerCount = 28;
    const stacks = new THREE.InstancedMesh(stackGeo, stackMat, cornerCount);
    let stIdx = 0;
    for (let i = 0; i < segCount && stIdx < cornerCount; i += 4) {
      const s = samples[i];
      if (s.curvature < 0.28) continue;
      const out = halfW + 2.6;
      const side = i % 8 === 0 ? 1 : -1;
      const sx = s.pos.x + s.right.x * side * out;
      const sz = s.pos.z + s.right.z * side * out;
      dummy.position.set(sx, s.pos.y + 0.58, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stacks.setMatrixAt(stIdx++, dummy.matrix);
    }
    stacks.count = stIdx;
    stacks.computeBoundingSphere();
    group.add(stacks);
  }

  // 5b. Continuous Biome-Matched Road Tunnels (aligned cleanly along track tangent with portals & interior lighting)
  const isInTunnelSpan = (idx: number, pad = 0): boolean => {
    for (let t = 0; t < tunnels.length; t++) {
      if (idx >= tunnels[t].startIdx - pad && idx <= tunnels[t].endIdx + pad) return true;
    }
    return false;
  };
  const tunnelSpecs: Record<string, [number, number][]> = {
    dirt_red_canyon: [[0.34, 0.42]],
    dirt_quarry_ridge: [[0.46, 0.54]],
    snow_alpine_glacier: [[0.36, 0.44]],
    snow_frostbite_switchbacks: [[0.56, 0.63]],
    hwy_coastal_expressway: [[0.42, 0.50]],
    hwy_desert_horizon: [[0.44, 0.51]],
    hwy_midnight_ringway: [[0.34, 0.43]],
  };
  const mapTunnelRanges = tunnelSpecs[map.id];
  if (mapTunnelRanges) {
    for (const [fStart, fEnd] of mapTunnelRanges) {
      const startIdx = Math.max(12, Math.floor(segCount * fStart));
      const endIdx = Math.min(segCount - 14, Math.floor(segCount * fEnd));
      if (endIdx > startIdx + 6) {
        tunnels.push(buildRoadTunnel(samples, startIdx, endIdx, halfW, map, textures, group, extraTextures));
      }
    }
  }

  // Exact stride-1 road clearance helper so NO mountain, rock, tree, tent, or building can ever sit on the road!
  const isClearOfRoad = (px: number, pz: number, pad: number): boolean => {
    if (
      px < trackMinX - pad ||
      px > trackMaxX + pad ||
      pz < trackMinZ - pad ||
      pz > trackMaxZ + pad
    ) {
      return true;
    }
    const padSq = pad * pad;
    for (let i = 0; i < segCount; i++) {
      const p = samples[i].pos;
      const dx = px - p.x;
      const dz = pz - p.z;
      if (dx * dx + dz * dz < padSq) return false;
    }
    return true;
  };

  // 6. Sculpted Multi-Layered Mountain / Mesa Horizon Ring (STRICTLY outside the entire road!)
  const mountainCount = 26;
  const mStyle: 'alpine' | 'mesa' | 'quarry' =
    map.propTheme === 'canyon' || map.propTheme === 'desert'
      ? 'mesa'
      : map.surfaceType === 'snow'
        ? 'alpine'
        : 'quarry';
  const mountainGeo = buildMountainGeometry(mStyle, map.id.length * 13 + 7);
  const mountainMat = new THREE.MeshStandardMaterial({
    map: textures.rockMap,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.rockRoughness,
    vertexColors: true,
    roughness: map.surfaceType === 'snow' ? 0.74 : 0.95,
    metalness: 0.04,
    color:
      map.surfaceType === 'snow'
        ? 0xdce4ec
        : map.propTheme === 'canyon'
          ? 0xa46647
          : map.propTheme === 'desert'
            ? 0xb58963
            : map.propTheme === 'quarry'
              ? 0x7b736a
              : map.timeOfDay === 'night'
                ? 0x2c3b54
                : 0x5c6b5e,
    flatShading: false,
  });
  const mountainMesh = new THREE.InstancedMesh(mountainGeo, mountainMat, mountainCount);
  const tCenterX = (trackMinX + trackMaxX) * 0.5;
  const tCenterZ = (trackMinZ + trackMaxZ) * 0.5;
  let mPlaced = 0;
  for (let i = 0; i < mountainCount; i++) {
    const a = (i / mountainCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const sx = 0.85 + rand() * 1.15;
    const sy = 0.7 + rand() * 1.25;
    const sz = sx * (0.8 + rand() * 0.3);
    const footprint = 96 * Math.max(sx, sz) * 1.24;
    let dist = Math.max(trackMaxRadius + 150, 580) + rand() * 240;
    let mx = tCenterX + Math.cos(a) * dist;
    let mz = tCenterZ + Math.sin(a) * dist;
    // Push radially outward until mountain footprint is strictly clear of ALL road points!
    let guard = 0;
    while (!isClearOfRoad(mx, mz, footprint + halfW + 46) && guard < 12) {
      dist += 75;
      mx = tCenterX + Math.cos(a) * dist;
      mz = tCenterZ + Math.sin(a) * dist;
      guard++;
    }
    if (!isClearOfRoad(mx, mz, footprint + halfW + 30)) continue;
    dummy.position.set(mx, -12, mz);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.updateMatrix();
    mountainMesh.setMatrixAt(mPlaced++, dummy.matrix);
  }
  mountainMesh.count = mPlaced;
  mountainMesh.computeBoundingSphere();
  group.add(mountainMesh);

  // 7. Varied Layered Trees, Shrubs, Grass Tufts & Grounded Structures

  if (
    map.propTheme === 'forest' ||
    map.propTheme === 'alpine' ||
    map.propTheme === 'fjord' ||
    map.propTheme === 'switchback' ||
    map.propTheme === 'coast'
  ) {
    const treeCount = 115;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 5.2, 6);
    trunkGeo.translate(0, 2.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: textures.barkMap,
      normalMap: textures.barkNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.94,
      metalness: 0.02,
      color: 0xffffff,
    });

    // 3-tier asymmetric layered pine/spruce canopy (or broadleaf crown on coast!)
    const isPine = map.propTheme !== 'coast';
    const tier1Geo = isPine
      ? new THREE.ConeGeometry(2.9, 4.6, 7)
      : new THREE.DodecahedronGeometry(2.5, 1);
    const tier2Geo = isPine
      ? new THREE.ConeGeometry(2.3, 4.2, 7)
      : new THREE.DodecahedronGeometry(1.9, 1);
    const tier3Geo = isPine
      ? new THREE.ConeGeometry(1.5, 3.6, 6)
      : new THREE.DodecahedronGeometry(1.3, 1);

    const folMat = new THREE.MeshStandardMaterial({
      map: textures.foliageMap,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
      flatShading: isPine,
    });
    // Subsurface Scattering (backlit sun glow through foliage!)
    applySubsurfaceScattering(
      folMat,
      map.sunPos,
      map.surfaceType === 'snow' ? 0x6ea8c4 : 0x82b84a,
      map.surfaceType === 'snow' ? 0.16 : 0.28
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const tier1 = new THREE.InstancedMesh(tier1Geo, folMat, treeCount);
    const tier2 = new THREE.InstancedMesh(tier2Geo, folMat, treeCount);
    const tier3 = new THREE.InstancedMesh(tier3Geo, folMat, treeCount);
    const tmpColor = new THREE.Color();

    let placed = 0;
    let tries = 0;
    while (placed < treeCount && tries < 650) {
      tries++;
      const s = samples[Math.floor(rand() * segCount)];
      const side = rand() > 0.5 ? 1 : -1;
      const off = halfW + 10 + rand() * 78;
      const px = s.pos.x + s.right.x * side * off;
      const pz = s.pos.z + s.right.z * side * off;
      if (map.propTheme === 'coast' && px > 485) continue;
      if (!isClearOfRoad(px, pz, halfW + 8.5)) continue;

      const baseY = terrainHeightAt(px, pz) - 0.15;
      const sc = 0.78 + rand() * 1.05;
      const leanX = (rand() - 0.5) * 0.08;
      const leanZ = (rand() - 0.5) * 0.08;
      const rotY = rand() * Math.PI * 2;

      dummy.position.set(px, baseY, pz);
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.set(leanX, rotY, leanZ);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      if (off < halfW + 20) {
        obstacles.push({ x: px, z: pz, radius: Math.max(0.45, 0.52 * sc) });
      }

      dummy.position.set(px, baseY + (isPine ? 4.4 : 5.1) * sc, pz);
      dummy.scale.set(sc * (0.95 + rand() * 0.14), sc, sc * (0.95 + rand() * 0.14));
      dummy.updateMatrix();
      tier1.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(px + (rand() - 0.5) * 0.4 * sc, baseY + (isPine ? 6.6 : 6.3) * sc, pz + (rand() - 0.5) * 0.4 * sc);
      dummy.rotation.set(leanX, rotY + 0.9, leanZ);
      dummy.updateMatrix();
      tier2.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(px + (rand() - 0.5) * 0.3 * sc, baseY + (isPine ? 8.6 : 7.3) * sc, pz + (rand() - 0.5) * 0.3 * sc);
      dummy.rotation.set(leanX, rotY + 1.8, leanZ);
      dummy.updateMatrix();
      tier3.setMatrixAt(placed, dummy.matrix);

      if (map.surfaceType === 'snow') {
        tmpColor.setHSL(0.53 + rand() * 0.05, 0.14, 0.3 + rand() * 0.14);
      } else {
        tmpColor.setHSL(0.24 + rand() * 0.07, 0.24, 0.22 + rand() * 0.12);
      }
      tier1.setColorAt(placed, tmpColor);
      tier2.setColorAt(placed, tmpColor.clone().multiplyScalar(1.08));
      tier3.setColorAt(placed, map.surfaceType === 'snow' ? new THREE.Color(0xcfd9e3) : tmpColor.clone().multiplyScalar(1.16));
      placed++;
    }
    trunks.count = placed;
    tier1.count = placed;
    tier2.count = placed;
    tier3.count = placed;
    trunks.computeBoundingSphere();
    tier1.computeBoundingSphere();
    tier2.computeBoundingSphere();
    tier3.computeBoundingSphere();
    group.add(trunks, tier1, tier2, tier3);
  }

  // Grounded Roadside Bushes & Grass Tuft Clusters (natural scale & tint variation)
  if (map.mode !== 'highway' || map.propTheme === 'coast') {
    const bushCount = 110;
    const bushGeo = new THREE.IcosahedronGeometry(1.15, 0);
    const bushMat = new THREE.MeshStandardMaterial({
      map: textures.foliageMap,
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
    });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    const tmpC = new THREE.Color();
    let placed = 0;
    let tries = 0;
    while (placed < bushCount && tries < 500) {
      tries++;
      const s = samples[Math.floor(rand() * segCount)];
      const side = rand() > 0.5 ? 1 : -1;
      const off = halfW + 5.5 + rand() * 34;
      const px = s.pos.x + s.right.x * side * off;
      const pz = s.pos.z + s.right.z * side * off;
      if (map.propTheme === 'coast' && px > 485) continue;
      if (!isClearOfRoad(px, pz, halfW + 4.8)) continue;
      const by = terrainHeightAt(px, pz);
      const sc = 0.6 + rand() * 1.1;
      dummy.position.set(px, by + sc * 0.42, pz);
      dummy.scale.set(sc * (1 + rand() * 0.5), sc * (0.55 + rand() * 0.4), sc);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      bushes.setMatrixAt(placed, dummy.matrix);

      if (map.surfaceType === 'snow') tmpC.setHSL(0.56, 0.09, 0.65 + rand() * 0.14);
      else if (map.propTheme === 'canyon' || map.propTheme === 'quarry') tmpC.setHSL(0.1 + rand() * 0.05, 0.22, 0.3 + rand() * 0.1);
      else tmpC.setHSL(0.23 + rand() * 0.07, 0.24, 0.24 + rand() * 0.11);
      bushes.setColorAt(placed, tmpC);
      placed++;
    }
    bushes.count = placed;
    bushes.computeBoundingSphere();
    group.add(bushes);
  }

  // Instanced Multi-Height Grass & Vegetation Tufts (alpha-cutout cross planes — single draw call per plane axis!)
  if (map.propTheme !== 'ringway') {
    const tuftCount = map.surfaceType === 'snow' ? 90 : map.mode === 'highway' ? 140 : 220;
    const tuftGeo = new THREE.PlaneGeometry(1.75, 1.45);
    tuftGeo.translate(0, 0.72, 0);
    const tuftMat = new THREE.MeshStandardMaterial({
      map: textures.grassBladeMap,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
    });
    const tuftA = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const tuftB = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const tmpG = new THREE.Color();
    let placed = 0;
    let tries = 0;
    while (placed < tuftCount && tries < 750) {
      tries++;
      const s = samples[Math.floor(rand() * segCount)];
      const side = rand() > 0.5 ? 1 : -1;
      const off = halfW + 4.4 + rand() * 34;
      const px = s.pos.x + s.right.x * side * off;
      const pz = s.pos.z + s.right.z * side * off;
      if (map.propTheme === 'coast' && px > 485) continue;
      if (!isClearOfRoad(px, pz, halfW + 3.9)) continue;

      const by = terrainHeightAt(px, pz) - 0.08;
      const scW = 0.65 + rand() * 1.15;
      const scH = 0.5 + rand() * 1.35; // varied natural grass heights!
      const ry = rand() * Math.PI * 2;
      const tilt = (rand() - 0.5) * 0.14;

      dummy.position.set(px, by, pz);
      dummy.scale.set(scW, scH, scW);
      dummy.rotation.set(tilt, ry, tilt * 0.6);
      dummy.updateMatrix();
      tuftA.setMatrixAt(placed, dummy.matrix);

      dummy.rotation.set(-tilt * 0.6, ry + Math.PI / 2, tilt);
      dummy.updateMatrix();
      tuftB.setMatrixAt(placed, dummy.matrix);

      if (map.surfaceType === 'snow') {
        tmpG.setHSL(0.12 + rand() * 0.06, 0.12, 0.62 + rand() * 0.16);
      } else if (map.propTheme === 'canyon' || map.propTheme === 'desert' || map.propTheme === 'quarry') {
        tmpG.setHSL(0.11 + rand() * 0.05, 0.28, 0.42 + rand() * 0.14);
      } else {
        tmpG.setHSL(0.22 + rand() * 0.07, 0.28, 0.34 + rand() * 0.16);
      }
      tuftA.setColorAt(placed, tmpG);
      tuftB.setColorAt(placed, tmpG);
      placed++;
    }
    tuftA.count = placed;
    tuftB.count = placed;
    tuftA.computeBoundingSphere();
    tuftB.computeBoundingSphere();
    group.add(tuftA, tuftB);
  }

  // Scattered Roadside Pebbles & Natural Ground Debris (single instanced draw call)
  if (map.mode !== 'highway' || map.propTheme === 'desert') {
    const pebCount = 130;
    const pebGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const pebMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    const pebbles = new THREE.InstancedMesh(pebGeo, pebMat, pebCount);
    const tmpP = new THREE.Color();
    let placed = 0;
    let tries = 0;
    while (placed < pebCount && tries < 480) {
      tries++;
      const s = samples[Math.floor(rand() * segCount)];
      const side = rand() > 0.5 ? 1 : -1;
      const off = halfW + 3.8 + rand() * 14;
      const px = s.pos.x + s.right.x * side * off;
      const pz = s.pos.z + s.right.z * side * off;
      if (!isClearOfRoad(px, pz, halfW + 3.3)) continue;
      const by = terrainHeightAt(px, pz);
      const sc = 0.5 + rand() * 1.45;
      dummy.position.set(px, by + 0.06 * sc, pz);
      dummy.scale.set(sc * (0.9 + rand() * 0.5), sc * 0.48, sc * (0.8 + rand() * 0.5));
      dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
      dummy.updateMatrix();
      pebbles.setMatrixAt(placed, dummy.matrix);
      if (map.surfaceType === 'snow') tmpP.setHSL(0.58, 0.08, 0.56 + rand() * 0.2);
      else if (map.propTheme === 'quarry') tmpP.setHSL(0.08, 0.06, 0.42 + rand() * 0.16);
      else tmpP.setHSL(0.06 + rand() * 0.03, 0.25, 0.36 + rand() * 0.16);
      pebbles.setColorAt(placed, tmpP);
      placed++;
    }
    pebbles.count = placed;
    pebbles.computeBoundingSphere();
    group.add(pebbles);
  }

  // Organic Clustered Rocks & Boulders (with vertex-color base AO!)
  if (map.mode === 'dirt' || map.mode === 'snow' || map.propTheme === 'desert') {
    const rockCount = 82;
    const rockGeo = buildBoulderGeometry(map.id.length * 19 + 3);
    const rockMat = new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      normalMap: textures.rockNormal,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: textures.rockRoughness,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.04,
      color: 0xffffff,
      flatShading: false,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const tmpColor = new THREE.Color();
    let placed = 0;
    let tries = 0;
    while (placed < rockCount && tries < 500) {
      tries++;
      const s = samples[Math.floor(rand() * segCount)];
      const side = rand() > 0.5 ? 1 : -1;
      const off = halfW + 10 + rand() * 78;
      const px = s.pos.x + s.right.x * side * off;
      const pz = s.pos.z + s.right.z * side * off;
      if (!isClearOfRoad(px, pz, halfW + 8)) continue;

      const by = terrainHeightAt(px, pz);
      const sc = 0.65 + rand() * 1.95;
      dummy.position.set(px, by + 0.28 * sc, pz);
      dummy.scale.set(sc * (0.85 + rand() * 0.55), sc * (0.62 + rand() * 0.72), sc);
      dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      dummy.updateMatrix();
      rocks.setMatrixAt(placed, dummy.matrix);

      if (off < halfW + 20) {
        obstacles.push({ x: px, z: pz, radius: Math.max(1.2, 2.3 * sc) });
      }

      if (map.surfaceType === 'snow') tmpColor.setHSL(0.58, 0.12, 0.56 + rand() * 0.22);
      else if (map.propTheme === 'quarry') tmpColor.setHSL(0.08, 0.08, 0.4 + rand() * 0.18);
      else tmpColor.setHSL(0.05 + rand() * 0.03, 0.42, 0.36 + rand() * 0.16);
      rocks.setColorAt(placed, tmpColor);
      placed++;
    }
    rocks.count = placed;
    rocks.computeBoundingSphere();
    group.add(rocks);
  }

  // Unique Map-Specific Structures (Alpine Chalets, Rally Spectator Tents, Quarry Silos)
  if (map.propTheme === 'alpine' || map.propTheme === 'switchback') {
    const cabinWallMat = new THREE.MeshStandardMaterial({ color: 0x6b472d, roughness: 0.9 });
    const snowRoofMat = new THREE.MeshStandardMaterial({ color: 0xecf4fc, roughness: 0.78 });
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffd180 });
    for (let ci = 0; ci < 8; ci++) {
      const s = samples[Math.floor((ci / 8) * segCount + 12) % segCount];
      const side = ci % 2 === 0 ? 1 : -1;
      const off = halfW + 18 + (ci % 3) * 10;
      const cx = s.pos.x + s.right.x * side * off;
      const cz = s.pos.z + s.right.z * side * off;
      if (!isClearOfRoad(cx, cz, halfW + 14)) continue;
      const cy = terrainHeightAt(cx, cz);
      const cabin = new THREE.Group();
      cabin.position.set(cx, cy, cz);
      cabin.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z) + (rand() - 0.5) * 0.35;
      const base = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 5.8), cabinWallMat);
      base.position.y = 2.1;
      base.castShadow = true;
      cabin.add(base);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 3.2, 4), snowRoofMat);
      roof.position.y = 5.6;
      roof.rotation.y = Math.PI / 4;
      cabin.add(roof);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 0.2), winMat);
      win.position.set(-1.6, 2.2, 2.95);
      cabin.add(win);
      const win2 = win.clone();
      win2.position.x = 1.6;
      cabin.add(win2);
      group.add(cabin);
    }
  } else if (map.mode === 'dirt') {
    // Rally spectator canopy tents near start straight & quarry silos
    const tentMat = new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.72 });
    const tentLegMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 });
    for (const idx of [8, 22, 285]) {
      const s = samples[idx % segCount];
      const side = idx % 2 === 0 ? 1 : -1;
      const tx = s.pos.x + s.right.x * side * (halfW + 12.5);
      const tz = s.pos.z + s.right.z * side * (halfW + 12.5);
      if (!isClearOfRoad(tx, tz, halfW + 9)) continue;
      const ty = terrainHeightAt(tx, tz);
      const tent = new THREE.Group();
      tent.position.set(tx, ty, tz);
      tent.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      const top = new THREE.Mesh(new THREE.ConeGeometry(4.4, 1.8, 4), tentMat);
      top.position.y = 3.6;
      top.rotation.y = Math.PI / 4;
      tent.add(top);
      for (const lx of [-2.6, 2.6]) {
        for (const lz of [-2.6, 2.6]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 6), tentLegMat);
          leg.position.set(lx, 1.45, lz);
          tent.add(leg);
        }
      }
      group.add(tent);
    }

    if (map.propTheme === 'quarry') {
      // Industrial quarry concrete silos & conveyor supports
      const siloMat = new THREE.MeshStandardMaterial({ color: 0x8b867d, roughness: 0.86, metalness: 0.15 });
      const siloCapMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.6, metalness: 0.5 });
      for (const idx of [46, 52, 165, 172]) {
        const s = samples[idx % segCount];
        const sx = s.pos.x + s.right.x * (halfW + 24);
        const sz = s.pos.z + s.right.z * (halfW + 24);
        if (!isClearOfRoad(sx, sz, halfW + 18)) continue;
        const sy = terrainHeightAt(sx, sz);
        const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.0, 14, 12), siloMat);
        silo.position.set(sx, sy + 7, sz);
        silo.castShadow = true;
        group.add(silo);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.2, 12), siloCapMat);
        cap.position.set(sx, sy + 15.1, sz);
        group.add(cap);
      }
    } else if (map.propTheme === 'forest') {
      // Timber log piles stacked beside rally forest trail
      const logMat = new THREE.MeshStandardMaterial({ map: textures.barkMap, roughness: 0.94 });
      const logGeo = new THREE.CylinderGeometry(0.45, 0.48, 6.2, 7);
      logGeo.rotateZ(Math.PI / 2);
      for (const idx of [34, 96, 152, 224]) {
        const s = samples[idx % segCount];
        const side = idx % 2 === 0 ? -1 : 1;
        const lx = s.pos.x + s.right.x * side * (halfW + 12.5);
        const lz = s.pos.z + s.right.z * side * (halfW + 12.5);
        if (!isClearOfRoad(lx, lz, halfW + 9)) continue;
        const ly = terrainHeightAt(lx, lz);
        const pile = new THREE.Group();
        pile.position.set(lx, ly + 0.4, lz);
        pile.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
        for (const [oy, oz] of [[0, -0.5], [0, 0.5], [0.72, 0]] as const) {
          const log = new THREE.Mesh(logGeo, logMat);
          log.position.set(0, oy, oz);
          pile.add(log);
        }
        group.add(pile);
      }
    }
  }

  // Highway Streetlights (with soft volumetric light cones at night!) & Multi-Tier Skyline Towers
  if (map.mode === 'highway') {
    const lampStep = 10;
    const lampCount = Math.floor(segCount / lampStep) * 2;
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 7.6, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4557, metalness: 0.6, roughness: 0.45 });
    const bulbGeo = new THREE.BoxGeometry(1.15, 0.18, 0.48);
    const bulbMat = new THREE.MeshBasicMaterial({
      color: map.timeOfDay === 'night' ? 0xffe4a8 : 0xe2efff,
    });
    const isNightHwy = map.timeOfDay === 'night';
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampCount);
    const coneMat = isNightHwy ? createVolumetricBeamMaterial(0xffd89e, 0.16) : null;
    const coneGeo = coneMat ? new THREE.ConeGeometry(5.0, 7.2, 8, 1, true) : null;
    const cones = coneMat && coneGeo ? new THREE.InstancedMesh(coneGeo, coneMat, lampCount) : null;

    // Single-draw-call road light pools & elongated wet-asphalt reflections directly under each night streetlight
    let roadPools: THREE.InstancedMesh | null = null;
    let roadSheens: THREE.InstancedMesh | null = null;
    if (isNightHwy) {
      const poolTex = makeStreetLightPoolTexture(false);
      const sheenTex = makeStreetLightPoolTexture(true);
      extraTextures.push(poolTex, sheenTex);

      const poolGeo = new THREE.PlaneGeometry(16.5, 19.0);
      poolGeo.rotateX(-Math.PI / 2);
      const poolMat = new THREE.MeshBasicMaterial({
        map: poolTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      roadPools = new THREE.InstancedMesh(poolGeo, poolMat, lampCount);
      roadPools.renderOrder = 1;

      const sheenGeo = new THREE.PlaneGeometry(7.8, 22.0);
      sheenGeo.rotateX(-Math.PI / 2);
      const sheenMat = new THREE.MeshBasicMaterial({
        map: sheenTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      roadSheens = new THREE.InstancedMesh(sheenGeo, sheenMat, lampCount);
      roadSheens.renderOrder = 2;
    }

    let idx = 0;
    for (let i = 0; i < segCount; i += lampStep) {
      if (isInTunnelSpan(i, 2)) continue;
      const s = samples[i];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        const d = halfW + 2.8;
        const bx = s.pos.x + s.right.x * side * d;
        const bz = s.pos.z + s.right.z * side * d;
        dummy.position.set(bx, s.pos.y + 3.6, bz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (idx < lampCount) {
          poles.setMatrixAt(idx, dummy.matrix);
          const lx = bx - s.right.x * side * 0.9;
          const lz = bz - s.right.z * side * 0.9;
          dummy.position.set(lx, s.pos.y + 7.25, lz);
          dummy.updateMatrix();
          bulbs.setMatrixAt(idx, dummy.matrix);
          if (isNightHwy) {
            streetLights.push({ x: lx, y: s.pos.y + 6.9, z: lz, yaw });
          }
          if (cones) {
            dummy.position.set(lx, s.pos.y + 3.6, lz);
            dummy.updateMatrix();
            cones.setMatrixAt(idx, dummy.matrix);
          }
          if (roadPools && roadSheens) {
            const px = s.pos.x + s.right.x * side * (halfW * 0.62);
            const pz = s.pos.z + s.right.z * side * (halfW * 0.62);
            dummy.position.set(px, s.pos.y + 0.165, pz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            roadPools.setMatrixAt(idx, dummy.matrix);

            const sx = s.pos.x + s.right.x * side * (halfW * 0.45);
            const sz = s.pos.z + s.right.z * side * (halfW * 0.45);
            dummy.position.set(sx, s.pos.y + 0.175, sz);
            dummy.updateMatrix();
            roadSheens.setMatrixAt(idx, dummy.matrix);
          }
          idx++;
        }
      }
    }
    poles.count = idx;
    bulbs.count = idx;
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    group.add(poles, bulbs);
    if (cones) {
      cones.count = idx;
      cones.computeBoundingSphere();
      group.add(cones);
    }
    if (roadPools) {
      roadPools.count = idx;
      roadPools.computeBoundingSphere();
      group.add(roadPools);
    }
    if (roadSheens) {
      roadSheens.count = idx;
      roadSheens.computeBoundingSphere();
      group.add(roadSheens);
    }

    if (map.propTheme === 'ringway' || map.propTheme === 'coast') {
      // Multi-tier architectural skyline buildings with rooftop setback crowns
      const towerCount = 34;
      const towerGeo = new THREE.BoxGeometry(19, 1, 19);
      const crownGeo = new THREE.BoxGeometry(12, 5.5, 12);
      const towerMat = new THREE.MeshStandardMaterial({
        map: textures.buildingFacadeMap,
        roughnessMap: textures.buildingRoughness,
        color: map.timeOfDay === 'night' ? 0x6b7c93 : 0xdde6f0,
        roughness: 0.72,
        metalness: 0.3,
        emissive: map.timeOfDay === 'night' ? 0x22385c : 0x000000,
        emissiveMap: map.timeOfDay === 'night' ? textures.buildingFacadeMap : undefined,
        emissiveIntensity: map.timeOfDay === 'night' ? 0.9 : 0,
      });
      const crownMat = new THREE.MeshStandardMaterial({
        color: map.timeOfDay === 'night' ? 0x1e293b : 0x94a3b8,
        roughness: 0.52,
        metalness: 0.4,
      });
      const antennaGeo = new THREE.CylinderGeometry(0.18, 0.28, 12, 5);
      const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, towerCount);
      const antennas = new THREE.InstancedMesh(antennaGeo, crownMat, towerCount);
      let placed = 0;
      let tries = 0;
      while (placed < towerCount && tries < 300) {
        tries++;
        const s = samples[Math.floor(rand() * segCount)];
        const side = rand() > 0.5 ? 1 : -1;
        const off = halfW + 52 + rand() * 145;
        const px = s.pos.x + s.right.x * side * off;
        const pz = s.pos.z + s.right.z * side * off;
        if (map.propTheme === 'coast' && px > 480) continue;
        if (!isClearOfRoad(px, pz, halfW + 38)) continue;
        const by = terrainHeightAt(px, pz);
        const h = 28 + rand() * 88;
        const sx = 0.85 + rand() * 1.3;
        const sz = 0.85 + rand() * 1.3;
        const ry = rand() * 0.25;
        dummy.position.set(px, by + h * 0.5 - 1, pz);
        dummy.scale.set(sx, h, sz);
        dummy.rotation.set(0, ry, 0);
        dummy.updateMatrix();
        towers.setMatrixAt(placed, dummy.matrix);

        dummy.position.set(px, by + h + 1.6, pz);
        dummy.scale.set(sx * 0.85, 1, sz * 0.85);
        dummy.updateMatrix();
        crowns.setMatrixAt(placed, dummy.matrix);

        dummy.position.set(px + (rand() - 0.5) * 4, by + h + 10.2, pz + (rand() - 0.5) * 4);
        dummy.scale.set(1, 0.7 + rand() * 0.85, 1);
        dummy.updateMatrix();
        antennas.setMatrixAt(placed, dummy.matrix);
        placed++;
      }
      towers.count = placed;
      crowns.count = placed;
      antennas.count = placed;
      towers.computeBoundingSphere();
      crowns.computeBoundingSphere();
      antennas.computeBoundingSphere();
      group.add(towers, crowns, antennas);
    }
  }

  // 8. Distant Golden-Hour Sun Shafts (floating horizontal mist planes removed to eliminate camera-cutting fog sheets!)
  if (map.timeOfDay === 'golden' || map.propTheme === 'forest' || map.propTheme === 'alpine') {
    const shaftMat = createVolumetricBeamMaterial(
      map.timeOfDay === 'golden' ? 0xffe4b5 : 0xeef6ff,
      map.timeOfDay === 'golden' ? 0.055 : 0.035
    );
    const shaftGeo = new THREE.ConeGeometry(42, 210, 10, 1, true);
    const sunDir = new THREE.Vector3(map.sunPos[0], map.sunPos[1], map.sunPos[2]).normalize();
    for (let si = 0; si < 3; si++) {
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      shaft.position.set(
        sunDir.x * (240 + si * 90) + (si - 1) * 160,
        85,
        sunDir.z * (240 + si * 90) - si * 90
      );
      shaft.rotation.z = -sunDir.x * 0.45;
      shaft.rotation.x = sunDir.z * 0.45;
      group.add(shaft);
    }
  }

  // 9. Ambient Snow Flakes (dust wall box removed so no haze box follows the player!)
  let weatherPoints: THREE.Points | null = null;
  if (map.weatherParticles === 'snow') {
    const count = 220;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 160;
      pos[i * 3 + 1] = rand() * 48;
      pos[i * 3 + 2] = (rand() - 0.5) * 160;
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const wMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 0.52,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    weatherPoints = new THREE.Points(wGeo, wMat);
    weatherPoints.frustumCulled = false;
    group.add(weatherPoints);
  }

  // 10. Soft Outdoor Lighting Rig
  const sun = new THREE.DirectionalLight(new THREE.Color(map.sunColor), map.sunIntensity);
  sun.position.set(map.sunPos[0], map.sunPos[1], map.sunPos[2]);
  sun.castShadow = !isSoftwareGl;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -42;
  sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42;
  sun.shadow.camera.bottom = -42;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 280;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2.5;
  lights.push(sun);

  const hemi = new THREE.HemisphereLight(
    new THREE.Color(map.hemiSky),
    new THREE.Color(map.hemiGround),
    map.hemiIntensity
  );
  lights.push(hemi);

  // 11. Interactive Gameplay Features: Mud Patches (dirt edges only), Nitro Pickups, Jump Ramps & Destructibles
  if (map.mode === 'dirt') {
    // Mud patches placed STRICTLY on selected road edges so a passable dry lane is always open
    const mudMat = new THREE.MeshStandardMaterial({
      color: 0x3b2615,
      roughness: 0.28,
      metalness: 0.08,
      transparent: true,
      opacity: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      depthWrite: false,
    });
    const mudCount = 7;
    const mudStep = Math.floor(segCount / (mudCount + 1));
    for (let mi = 1; mi <= mudCount; mi++) {
      const s = samples[(mi * mudStep + 14) % segCount];
      const side = mi % 2 === 0 ? 1 : -1;
      const patchW = Math.min(4.6, map.roadWidth * 0.36); // leaves >60% of road width dry!
      const patchL = 13 + rand() * 8;
      const latOffset = side * (halfW - patchW * 0.52);
      const px = s.pos.x + s.right.x * latOffset;
      const pz = s.pos.z + s.right.z * latOffset;
      const heading = Math.atan2(-s.tangent.x, -s.tangent.z);

      const mudGeo = new THREE.CircleGeometry(1, 14);
      mudGeo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(mudGeo, mudMat);
      mesh.position.set(px, s.pos.y + 0.17, pz);
      mesh.rotation.y = heading;
      mesh.scale.set(patchW * 0.54, 1, patchL * 0.52);
      group.add(mesh);

      mudPatches.push({
        x: px,
        z: pz,
        halfWidth: patchW * 0.52,
        halfLength: patchL * 0.5,
        heading,
        cosH: Math.cos(heading),
        sinH: Math.sin(heading),
      });
    }
  }

  // Nitro Canister Pickups (random-seeded clear road placements; never auto-activated)
  const nitroBodyGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.95, 10);
  const nitroCapGeo = new THREE.CylinderGeometry(0.2, 0.24, 0.22, 10);
  const nitroRingGeo = new THREE.TorusGeometry(0.56, 0.045, 6, 16);
  nitroRingGeo.rotateX(Math.PI / 2);
  const nitroBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 1.4,
    metalness: 0.72,
    roughness: 0.2,
  });
  const nitroRingMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.75,
  });
  const nitroCount = 7;
  for (let ni = 0; ni < nitroCount; ni++) {
    const idx = Math.floor(((ni + 0.6) / nitroCount) * segCount) % segCount;
    const s = samples[idx];
    const lat = (rand() - 0.5) * (map.roadWidth * 0.55);
    const px = s.pos.x + s.right.x * lat;
    const pz = s.pos.z + s.right.z * lat;
    const py = s.pos.y + 0.95;

    const holder = new THREE.Group();
    holder.position.set(px, py, pz);
    const body = new THREE.Mesh(nitroBodyGeo, nitroBodyMat);
    body.rotation.z = 0.28;
    const cap = new THREE.Mesh(nitroCapGeo, nitroRingMat);
    cap.position.set(-0.14, 0.48, 0);
    cap.rotation.z = 0.28;
    const ring = new THREE.Mesh(nitroRingGeo, nitroRingMat);
    ring.position.set(0, -0.58, 0);
    holder.add(body, cap, ring);
    group.add(holder);

    nitroPickups.push({
      x: px,
      y: py,
      z: pz,
      active: true,
      respawnTimer: 0,
      mesh: holder,
      phase: rand() * Math.PI * 2,
    });
  }

  // Realistic low-angle Jump Ramps on straight/gentle sections (2-3 per map)
  const rampMat = new THREE.MeshStandardMaterial({
    color: map.mode === 'dirt' ? 0x8b6240 : map.mode === 'snow' ? 0x94a3b8 : 0x334155,
    roughness: 0.8,
    metalness: map.mode === 'highway' ? 0.35 : 0.08,
  });
  const rampStripeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const rampCandidates: number[] = [];
  for (let i = 24; i < segCount - 24; i += 28) {
    if (samples[i].curvature < 0.24 && !isInTunnelSpan(i, 6)) rampCandidates.push(i);
  }
  const desiredRamps = Math.min(map.mode === 'highway' ? 2 : 3, rampCandidates.length);
  for (let ri = 0; ri < desiredRamps; ri++) {
    const cIdx = rampCandidates[Math.floor((ri / Math.max(1, desiredRamps)) * rampCandidates.length)];
    const s = samples[cIdx];
    const rW = Math.min(5.0, map.roadWidth * 0.42);
    const rL = 8.4;
    const rH = map.mode === 'dirt' ? 1.15 : 0.92;
    const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
    // Offset slightly to one side so players can choose to hit or bypass the ramp
    const lat = (ri % 2 === 0 ? -1 : 1) * Math.min(1.8, map.roadWidth * 0.14);
    const rx = s.pos.x + s.right.x * lat;
    const rz = s.pos.z + s.right.z * lat;

    // Extruded wedge side profile extruded along X (faces -Z upward slope)
    const wedge = new THREE.Shape();
    wedge.moveTo(0, 0);
    wedge.lineTo(rL, 0);
    wedge.lineTo(0, rH);
    wedge.closePath();
    const wGeo = new THREE.ExtrudeGeometry(wedge, { depth: rW, bevelEnabled: false });
    // Center along X and Z, rotate so ramp rises cleanly toward forward (-Z)
    wGeo.translate(-rL * 0.5, 0, -rW * 0.5);
    wGeo.rotateY(-Math.PI / 2);

    const rMesh = new THREE.Mesh(wGeo, rampMat);
    rMesh.position.set(rx, s.pos.y + 0.14, rz);
    rMesh.rotation.y = heading;
    group.add(rMesh);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(rW * 0.92, 0.06, 0.45), rampStripeMat);
    strip.position.set(rx - Math.sin(heading) * (-rL * 0.42), s.pos.y + 0.24, rz - Math.cos(heading) * (-rL * 0.42));
    strip.rotation.y = heading;
    group.add(strip);

    ramps.push({
      x: rx,
      y: s.pos.y + 0.14,
      z: rz,
      heading,
      cosH: Math.cos(heading),
      sinH: Math.sin(heading),
      halfWidth: rW * 0.5,
      halfLength: rL * 0.5,
      height: rH,
    });
  }

  // Biome-specific Destructible Roadside Props (cones / wooden barrels / snow poles)
  const coneGeo = new THREE.ConeGeometry(0.28, 0.78, 8);
  const barrelGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.92, 8);
  const destMat = new THREE.MeshStandardMaterial({
    color: map.mode === 'dirt' ? 0x9a5b2d : map.mode === 'snow' ? 0xe11d48 : 0xf97316,
    roughness: 0.65,
    metalness: 0.08,
  });
  for (let di = 12; di < segCount - 12; di += 16) {
    if (isInTunnelSpan(di, 3)) continue;
    const s = samples[di];
    const side = di % 32 === 12 ? 1 : -1;
    const off = halfW + 1.05;
    const dx = s.pos.x + s.right.x * side * off;
    const dz = s.pos.z + s.right.z * side * off;
    const geo = map.mode === 'dirt' ? barrelGeo : coneGeo;
    const hHalf = map.mode === 'dirt' ? 0.46 : 0.39;
    const dm = new THREE.Mesh(geo, destMat);
    dm.position.set(dx, s.pos.y + 0.14 + hHalf, dz);
    group.add(dm);
    destructibles.push({
      x: dx,
      y: s.pos.y + 0.14 + hHalf,
      z: dz,
      baseY: s.pos.y + 0.14 + hHalf,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      radius: 0.42,
      knocked: false,
      settled: false,
      mesh: dm,
    });
  }

  return {
    group,
    lights,
    weatherPoints,
    obstacles,
    mudPatches,
    nitroPickups,
    ramps,
    destructibles,
    streetLights,
    tunnels,
    updateEnvironment(time: number) {
      sky.update(time);
      if (animatedWaterMat) {
        animatedWaterMat.uniforms.uTime.value = time;
      }
      for (let i = 0; i < nitroPickups.length; i++) {
        const np = nitroPickups[i];
        if (!np.active) continue;
        np.mesh.rotation.y = time * 2.1 + np.phase;
        np.mesh.position.y = np.y + Math.sin(time * 3.2 + np.phase) * 0.18;
      }
    },
    dispose() {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
      for (let i = 0; i < extraTextures.length; i++) {
        extraTextures[i].dispose();
      }
    },
  };
}
