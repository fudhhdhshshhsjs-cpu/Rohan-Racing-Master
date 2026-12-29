import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function periodicHash(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let n = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoiseTile(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = periodicHash(x0, y0, freq, seed);
  const n10 = periodicHash(x0 + 1, y0, freq, seed);
  const n01 = periodicHash(x0, y0 + 1, freq, seed);
  const n11 = periodicHash(x0 + 1, y0 + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTile(u: number, v: number, baseFreq: number, seed: number): number {
  let val = 0;
  let amp = 0.55;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < 3; i++) {
    val += smoothNoiseTile(u, v, freq, seed + i * 31) * amp;
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return val / norm;
}

export interface ProceduralTextureSet {
  contactShadow: THREE.CanvasTexture;
  particlePuff: THREE.CanvasTexture;
  // Road PBR maps
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  dirtRoadMap: THREE.CanvasTexture;
  dirtNormal: THREE.CanvasTexture;
  dirtRoughness: THREE.CanvasTexture;
  snowRoadMap: THREE.CanvasTexture;
  snowNormal: THREE.CanvasTexture;
  snowRoughness: THREE.CanvasTexture;
  roadSignMap: THREE.CanvasTexture;
  checkeredMap: THREE.CanvasTexture;
  barrierStripeMap: THREE.CanvasTexture;
  // Environment PBR maps
  grassGroundMap: THREE.CanvasTexture;
  dirtGroundMap: THREE.CanvasTexture;
  sandGroundMap: THREE.CanvasTexture;
  snowGroundMap: THREE.CanvasTexture;
  groundNormal: THREE.CanvasTexture;
  groundRoughnessMap: THREE.CanvasTexture;
  groundDispMap: THREE.CanvasTexture;
  grassBladeMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  foliageMap: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  buildingRoughness: THREE.CanvasTexture;
  // Vehicle PBR maps
  paintFlakeNormal: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  alloyRimMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonNormal: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  headlightMap: THREE.CanvasTexture;
  taillightMap: THREE.CanvasTexture;
  dashboardGaugeMap: THREE.CanvasTexture;
  interiorLeatherMap: THREE.CanvasTexture;
  lightPoolMap: THREE.CanvasTexture;
  crackOverlayMap: THREE.CanvasTexture;
  scuffOverlayMap: THREE.CanvasTexture;
  // Showroom
  garageFloorMap: THREE.CanvasTexture;
  garageFloorRoughness: THREE.CanvasTexture;
  setAnisotropy: (anisotropy: number) => void;
  dispose: () => void;
}

function configureRepeat(tex: THREE.CanvasTexture, rx = 1, ry = 1, srgb = true): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeNormalFromHeight(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height[y * size + ((x - 1 + size) % size)];
      const hR = height[y * size + ((x + 1) % size)];
      const hD = height[((y + 1) % size) * size + x];
      const hU = height[((y - 1 + size) % size) * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const len = Math.hypot(dx, dy, 1.0) || 1;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 1, false);
}

function makeFbmNormal(size: number, baseFreq: number, seed: number, strength: number): THREE.CanvasTexture {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] = fbmTile(x / size, y / size, baseFreq, seed);
    }
  }
  return makeNormalFromHeight(height, size, strength);
}

function makeContactShadow(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  g.addColorStop(0, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.42)');
  g.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParticlePuff(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.46)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Seamless 4-lane highway asphalt texture with real aggregate grain, tire wear grooves,
 * shoulder aprons, white edge lines, dashed lane dividers, and double amber median lines.
 * FIXED: modifies existing base color via getImageData (never createImageData with alpha=0!).
 */
function makeHighwayAsphalt(): {
  map: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rImg = new ImageData(512, 512);
  const height = new Float32Array(512 * 512);
  const rand = seededRand(101);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const macro = fbmTile(u, v, 6, 17);
      const mid = fbmTile(u, v, 16, 29);
      const grain = (rand() - 0.5) * 28;
      const stone = rand() > 0.94 ? 22 : rand() < 0.06 ? -18 : 0;
      const base = 52 + macro * 18 + mid * 9 + grain + stone;
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, base * 0.96));
      img.data[idx + 1] = Math.min(255, Math.max(0, base * 1.0));
      img.data[idx + 2] = Math.min(255, Math.max(0, base * 1.07));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle paved shoulders on outer edges
  ctx.fillStyle = 'rgba(84,92,104,0.85)';
  ctx.fillRect(0, 0, 26, h);
  ctx.fillRect(w - 26, 0, 26, h);

  // Realistic rubber tire wear tracks across 4 lanes
  const lanes = [w * 0.16, w * 0.36, w * 0.64, w * 0.84];
  for (const lx of lanes) {
    const g = ctx.createLinearGradient(lx - 30, 0, lx + 30, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.35, 'rgba(18,20,25,0.28)');
    g.addColorStop(0.65, 'rgba(18,20,25,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 30, 0, 60, h);
  }

  // Subtle asphalt repair patches & dark tar cracks for lived-in surface variation
  ctx.fillStyle = 'rgba(38,42,50,0.34)';
  ctx.fillRect(w * 0.56, h * 0.14, 74, 48);
  ctx.fillRect(w * 0.18, h * 0.62, 62, 42);
  ctx.strokeStyle = 'rgba(20,23,28,0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.12, 0);
  ctx.bezierCurveTo(w * 0.14, h * 0.3, w * 0.11, h * 0.65, w * 0.12, h);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(18,21,26,0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.78, h * 0.22);
  ctx.lineTo(w * 0.73, h * 0.41);
  ctx.lineTo(w * 0.77, h * 0.58);
  ctx.stroke();

  // Solid reflective white outer lines
  ctx.fillStyle = '#E8EEF5';
  ctx.fillRect(28, 0, 9, h);
  ctx.fillRect(w - 37, 0, 9, h);

  // Dashed lane dividers (seamlessly divides 512 / 4 = 128)
  for (let y = 14; y < h; y += 128) {
    ctx.fillRect(w * 0.27 - 3, y, 6, 58);
    ctx.fillRect(w * 0.73 - 3, y, 6, 58);
  }

  // Double amber/yellow median centerline
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(w / 2 - 9, 0, 6, h);
  ctx.fillRect(w / 2 + 3, 0, 6, h);

  // Crisp reflective road cat's-eye studs on lane dividers
  ctx.fillStyle = '#E2E8F0';
  for (let y = 84; y < h; y += 128) {
    ctx.fillRect(w * 0.27 - 2, y, 4, 4);
    ctx.fillRect(w * 0.73 - 2, y, 4, 4);
  }

  // Roughness & height map at full 512×512 (smooth worn tracks = lower roughness, coarse aggregate = higher)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const v = y / 512;
      const f = fbmTile(u, v, 20, 41);
      const trackBoost =
        Math.exp(-Math.pow((u - 0.16) / 0.05, 2)) +
        Math.exp(-Math.pow((u - 0.36) / 0.05, 2)) +
        Math.exp(-Math.pow((u - 0.64) / 0.05, 2)) +
        Math.exp(-Math.pow((u - 0.84) / 0.05, 2));
      const rVal = Math.max(88, Math.min(238, Math.round(172 + f * 48 - trackBoost * 46)));
      const idx = (y * 512 + x) * 4;
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
      height[y * 512 + x] = f * 0.68 + (rand() - 0.5) * 0.32;
    }
  }
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 512;
  rCanvas.getContext('2d')!.putImageData(rImg, 0, 0);

  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 1, 1, true),
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 1, 1, false),
    normal: makeNormalFromHeight(height, 512, 3.1),
  };
}

/**
 * Seamless packed-earth rally dirt road with gravel variation, compacted tire ruts, pebbles, and clear edges.
 */
function makeDirtRoad(): {
  map: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rand = seededRand(202);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n = fbmTile(u, v, 8, 53);
      const grain = (rand() - 0.5) * 32;
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, 142 + n * 38 + grain));
      img.data[idx + 1] = Math.min(255, Math.max(0, 96 + n * 28 + grain * 0.8));
      img.data[idx + 2] = Math.min(255, Math.max(0, 58 + n * 18 + grain * 0.6));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Soft darker gravel verges
  const leftEdge = ctx.createLinearGradient(0, 0, 72, 0);
  leftEdge.addColorStop(0, 'rgba(92,55,30,0.92)');
  leftEdge.addColorStop(1, 'rgba(92,55,30,0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 72, h);

  const rightEdge = ctx.createLinearGradient(w, 0, w - 72, 0);
  rightEdge.addColorStop(0, 'rgba(92,55,30,0.92)');
  rightEdge.addColorStop(1, 'rgba(92,55,30,0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(w - 72, 0, 72, h);

  // Compaction tire ruts + darker center crown strip
  for (const rx of [w * 0.22, w * 0.37, w * 0.63, w * 0.78]) {
    const g = ctx.createLinearGradient(rx - 22, 0, rx + 22, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(64,34,14,0.44)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - 22, 0, 44, h);
  }

  // Scattered gravel stones (wrapped vertically for seamless tiling)
  for (let i = 0; i < 650; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const sz = 1.5 + rand() * 3.5;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(225,185,140,0.52)' : 'rgba(68,40,20,0.52)';
    ctx.beginPath();
    ctx.arc(px, py, sz * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle dusty sandy boundary lines
  ctx.fillStyle = 'rgba(244,212,168,0.55)';
  ctx.fillRect(22, 0, 7, h);
  ctx.fillRect(w - 29, 0, 7, h);

  // Roughness & bump height at full 512×512
  const height = new Float32Array(512 * 512);
  const rImg = new ImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const v = y / 512;
      const rut =
        Math.exp(-Math.pow((u - 0.22) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.37) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.63) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.78) / 0.04, 2));
      const n = fbmTile(u, v, 14, 89);
      height[y * 512 + x] = n - rut * 0.48 + (rand() - 0.5) * 0.26;
      const rv = Math.max(150, Math.min(250, Math.round(212 + n * 28 - rut * 22)));
      const idx = (y * 512 + x) * 4;
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 512;
  rCanvas.getContext('2d')!.putImageData(rImg, 0, 0);

  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 1, 1, true),
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 1, 1, false),
    normal: makeNormalFromHeight(height, 512, 4.6),
  };
}

/**
 * Seamless high-contrast winter snow road: darker packed slush/ice center with crisp bright
 * snow shoulders and carved tire ruts so the drivable road reads unmistakably.
 */
function makeSnowRoad(): {
  map: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rand = seededRand(303);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n = fbmTile(u, v, 8, 71);
      const grain = (rand() - 0.5) * 18;
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, 88 + n * 34 + grain));
      img.data[idx + 1] = Math.min(255, Math.max(0, 112 + n * 36 + grain));
      img.data[idx + 2] = Math.min(255, Math.max(0, 138 + n * 34 + grain));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Thick bright snow shoulders along outer verges
  const lG = ctx.createLinearGradient(0, 0, 68, 0);
  lG.addColorStop(0, 'rgba(240,248,255,0.98)');
  lG.addColorStop(1, 'rgba(240,248,255,0)');
  ctx.fillStyle = lG;
  ctx.fillRect(0, 0, 68, h);

  const rG = ctx.createLinearGradient(w, 0, w - 68, 0);
  rG.addColorStop(0, 'rgba(240,248,255,0.98)');
  rG.addColorStop(1, 'rgba(240,248,255,0)');
  ctx.fillStyle = rG;
  ctx.fillRect(w - 68, 0, 68, h);

  // Packed icy tire tracks
  for (const rx of [w * 0.24, w * 0.38, w * 0.62, w * 0.76]) {
    const g = ctx.createLinearGradient(rx - 20, 0, rx + 20, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(28,44,64,0.52)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - 20, 0, 40, h);
  }

  // Crisp icy road edge lines + dashed white centerline
  ctx.fillStyle = '#E8F3FC';
  ctx.fillRect(30, 0, 8, h);
  ctx.fillRect(w - 38, 0, 8, h);
  for (let y = 16; y < h; y += 128) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(w / 2 - 4, y, 8, 56);
  }

  // Roughness: tire tracks = shiny glazed ice (low roughness), snow shoulders = matte (high) at 512×512
  const height = new Float32Array(512 * 512);
  const rImg = new ImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const v = y / 512;
      const iceTrack =
        Math.exp(-Math.pow((u - 0.24) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.38) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.62) / 0.04, 2)) +
        Math.exp(-Math.pow((u - 0.76) / 0.04, 2));
      const shoulder = Math.max(0, 1 - Math.min(u, 1 - u) / 0.14);
      const n = fbmTile(u, v, 12, 97);
      height[y * 512 + x] = n * 0.8 + shoulder * 0.6 - iceTrack * 0.44;
      const rv = Math.max(52, Math.min(240, Math.round(145 + shoulder * 75 - iceTrack * 82 + (n - 0.5) * 28)));
      const idx = (y * 512 + x) * 4;
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 512;
  rCanvas.getContext('2d')!.putImageData(rImg, 0, 0);

  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 1, 1, true),
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 1, 1, false),
    normal: makeNormalFromHeight(height, 512, 3.4),
  };
}

// Neutral architectural showroom concrete tile floor (512×512) so dark & bright cars both read vividly
function makeGarageFloor(): { map: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(4411);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const f = fbmTile(x / size, y / size, 6, 441);
      const micro = fbmTile(x / size, y / size, 18, 449);
      const g = (rand() - 0.5) * 9;
      const base = 70 + f * 18 + micro * 8 + g;
      const idx = (y * size + x) * 4;
      img.data[idx] = base * 0.96;
      img.data[idx + 1] = base * 1.0;
      img.data[idx + 2] = base * 1.06;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Clean subtle architectural concrete expansion joints
  ctx.strokeStyle = 'rgba(28,32,38,0.58)';
  ctx.lineWidth = 3;
  for (let p = 0; p <= size; p += 256) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rctx = rCanvas.getContext('2d')!;
  rctx.fillStyle = '#4e4e4e';
  rctx.fillRect(0, 0, size, size);
  rctx.strokeStyle = '#c8c8c8';
  rctx.lineWidth = 4;
  for (let p = 0; p <= size; p += 256) {
    rctx.beginPath();
    rctx.moveTo(p, 0);
    rctx.lineTo(p, size);
    rctx.stroke();
    rctx.beginPath();
    rctx.moveTo(0, p);
    rctx.lineTo(size, p);
    rctx.stroke();
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 10, 10, true),
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 10, 10, false),
  };
}

// Seamless high-detail environment ground maps (512×512 with macro+micro variation to avoid tiling)
function makeTerrainMap(
  baseRgb: [number, number, number],
  altRgb: [number, number, number],
  seed: number,
  repeat: number
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(seed);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const macro = fbmTile(u, v, 4, seed);
      const mid = fbmTile(u, v, 12, seed + 19);
      const f = macro * 0.66 + mid * 0.34;
      const speck = (rand() - 0.5) * 18;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, baseRgb[0] + (altRgb[0] - baseRgb[0]) * f + speck));
      img.data[idx + 1] = Math.min(255, Math.max(0, baseRgb[1] + (altRgb[1] - baseRgb[1]) * f + speck));
      img.data[idx + 2] = Math.min(255, Math.max(0, baseRgb[2] + (altRgb[2] - baseRgb[2]) * f + speck));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureRepeat(new THREE.CanvasTexture(canvas), repeat, repeat, true);
}

function makeSandGroundMap(seed: number, repeat: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(seed);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const f = fbmTile(u, v, 4, seed);
      const ripple = Math.sin((u * 16 + v * 4 + f * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const grain = (rand() - 0.5) * 15;
      const h = f * 0.58 + ripple * 0.42;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, 178 + h * 46 + grain));
      img.data[idx + 1] = Math.min(255, Math.max(0, 146 + h * 40 + grain * 0.85));
      img.data[idx + 2] = Math.min(255, Math.max(0, 102 + h * 30 + grain * 0.7));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureRepeat(new THREE.CanvasTexture(canvas), repeat, repeat, true);
}

function makeGroundDetailMaps(seed: number): { roughness: THREE.CanvasTexture; displacement: THREE.CanvasTexture } {
  const size = 128;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(size, size);
  const rand = seededRand(seed);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const f = fbmTile(u, v, 6, seed);
      const micro = fbmTile(u, v, 14, seed + 47);
      const h = f * 0.68 + micro * 0.32;
      const rVal = Math.min(255, Math.max(155, Math.round(192 + (1 - h) * 58 + (rand() - 0.5) * 14)));
      const dVal = Math.min(255, Math.max(0, Math.round(h * 255)));
      const idx = (y * size + x) * 4;
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;

      dImg.data[idx] = dVal;
      dImg.data[idx + 1] = dVal;
      dImg.data[idx + 2] = dVal;
      dImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  dCtx.putImageData(dImg, 0, 0);
  return {
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 48, 48, false),
    displacement: configureRepeat(new THREE.CanvasTexture(dCanvas), 22, 22, false),
  };
}

function makeRockTexture(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rand = seededRand(613);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const strata = Math.sin(v * Math.PI * 12 + fbmTile(u, v, 4, 613) * 3.4) * 0.5 + 0.5;
      const f = fbmTile(u, v, 10, 620);
      const micro = fbmTile(u, v, 24, 637);
      const hVal = f * 0.52 + strata * 0.3 + micro * 0.18;
      height[y * size + x] = hVal;
      const vCol = Math.min(255, Math.max(0, 136 + hVal * 88 + (rand() - 0.5) * 18));
      const idx = (y * size + x) * 4;
      img.data[idx] = vCol;
      img.data[idx + 1] = vCol * 0.96;
      img.data[idx + 2] = vCol * 0.91;
      img.data[idx + 3] = 255;

      const rVal = Math.min(255, Math.max(145, Math.round(246 - hVal * 66 + (rand() - 0.5) * 12)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 2, 2, true),
    normal: makeNormalFromHeight(height, size, 4.8),
    roughness: configureRepeat(new THREE.CanvasTexture(rCanvas), 2, 2, false),
  };
}

function makeBarkTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(703);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const furrow = fbmTile(u, v * 0.5, 16, 701);
      const ridge = furrow * 0.5 + (Math.sin(u * Math.PI * 22 + furrow * 2.1) * 0.5 + 0.5) * 0.5;
      const grain = (rand() - 0.5) * 10;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, 62 + ridge * 52 + grain));
      img.data[idx + 1] = Math.min(255, Math.max(0, 44 + ridge * 36 + grain * 0.8));
      img.data[idx + 2] = Math.min(255, Math.max(0, 30 + ridge * 22 + grain * 0.6));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureRepeat(new THREE.CanvasTexture(canvas), 2, 3, true);
}

function makeFoliageTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(812);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const f = fbmTile(x / size, y / size, 12, 812);
      const m = fbmTile(x / size, y / size, 24, 829);
      const v = 158 + (f * 0.6 + m * 0.4) * 90 + (rand() - 0.5) * 26;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.max(76, v));
      img.data[idx + 1] = Math.min(255, Math.max(76, v));
      img.data[idx + 2] = Math.min(255, Math.max(76, v));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureRepeat(new THREE.CanvasTexture(canvas), 2, 2, true);
}

function makeBuildingFacadeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#364152';
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural concrete floor spandrel bands
  const rand = seededRand(919);
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? '#2D3748' : '#3B475C';
    ctx.fillRect(0, y, w, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, y + 10, w, 2);
    for (let x = 10; x < w - 10; x += 28) {
      const lit = rand() > 0.44;
      // Recessed window frame shadow
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(x - 1, y + 11, 20, 20);
      // Reflective glass pane gradient
      const wg = ctx.createLinearGradient(x, y + 12, x, y + 30);
      if (lit) {
        const warm = rand() > 0.36;
        wg.addColorStop(0, warm ? '#FDE68A' : '#BAE6FD');
        wg.addColorStop(1, warm ? '#B45309' : '#3B82F6');
      } else {
        wg.addColorStop(0, '#475569');
        wg.addColorStop(1, '#1E293B');
      }
      ctx.fillStyle = wg;
      ctx.fillRect(x, y + 12, 18, 18);
      // Window mullion divider
      ctx.fillStyle = 'rgba(15,23,42,0.55)';
      ctx.fillRect(x + 8, y + 12, 2, 18);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 2, true);
}

function makeBarrierStripeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 0, w, h);
  // Subtle metallic rail ribs
  ctx.fillStyle = '#64748B';
  ctx.fillRect(0, 12, w, 6);
  ctx.fillRect(0, 46, w, 6);
  // Reflective chevron bands
  ctx.fillStyle = '#DC2626';
  for (let x = -32; x < w + 32; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x + 42, h);
    ctx.lineTo(x + 18, h);
    ctx.closePath();
    ctx.fill();
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 1, true);
}

// Vehicle PBR textures (upgraded sharpness for close showroom & chase views)
function makeTireTread(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1B1F25';
  ctx.fillRect(0, 0, size, size);

  const height = new Float32Array(size * size);
  height.fill(0.78);

  // Sharp longitudinal rain channels
  ctx.fillStyle = '#0B0E12';
  for (const gx of [62, 122, 186]) {
    ctx.fillRect(gx, 0, 12, size);
    for (let y = 0; y < size; y++) {
      for (let x = gx; x < gx + 12; x++) height[y * size + x] = 0.08;
    }
  }

  // Diagonal chevron shoulder treads + fine siping cuts
  ctx.strokeStyle = '#0E1116';
  ctx.lineWidth = 7;
  for (let y = 0; y < size; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(58, y + 18);
    ctx.moveTo(size, y);
    ctx.lineTo(198, y + 18);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(78, y + 8);
    ctx.lineTo(118, y + 16);
    ctx.moveTo(138, y + 16);
    ctx.lineTo(182, y + 8);
    ctx.stroke();
    ctx.lineWidth = 7;
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 2, 6, true),
    normal: makeNormalFromHeight(height, size, 3.8),
  };
}

function makeAlloyRimTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 128);
  grad.addColorStop(0, '#E2E8F0');
  grad.addColorStop(0.55, '#94A3B8');
  grad.addColorStop(0.9, '#CBD5E1');
  grad.addColorStop(1, '#64748B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28);
    ctx.lineTo(128 + Math.cos(a) * 124, 128 + Math.sin(a) * 124);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCarbonTexture(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  ctx.fillStyle = '#141820';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 16) {
    for (let x = 0; x < size; x += 16) {
      const even = (x + y) % 32 === 0;
      ctx.fillStyle = even ? '#2B3342' : '#11161D';
      ctx.fillRect(x, y, 8, 8);
      ctx.fillStyle = even ? '#11161D' : '#353F52';
      ctx.fillRect(x + 8, y + 8, 8, 8);
      for (let dy = 0; dy < 8; dy++) {
        for (let dx = 0; dx < 8; dx++) {
          height[(y + dy) * size + (x + dx)] = even ? 0.85 : 0.25;
          height[(y + 8 + dy) * size + (x + 8 + dx)] = even ? 0.25 : 0.85;
        }
      }
    }
  }
  return {
    map: configureRepeat(new THREE.CanvasTexture(canvas), 6, 6, true),
    normal: configureRepeat(makeNormalFromHeight(height, size, 2.0), 6, 6, false),
  };
}

function makeBrakeDisc(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8C95A3';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#C4CBD6';
  for (let r = 20; r < 60; r += 3) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#1E222A';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(64 + Math.cos(ang) * 44, 64 + Math.sin(ang) * 44, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHeadlightTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1B2230';
  ctx.fillRect(0, 0, w, h);
  // Dual projector optics
  for (const cx of [38, 88]) {
    const g = ctx.createRadialGradient(cx, 30, 3, cx, 30, 22);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.45, '#DBEAFE');
    g.addColorStop(1, '#3B82F6');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, 30, 20, 0, Math.PI * 2);
    ctx.fill();
  }
  // Crisp LED DRL lower signature bar
  ctx.fillStyle = '#F8FBFF';
  ctx.fillRect(8, 50, w - 16, 7);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTaillightTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3B0808';
  ctx.fillRect(0, 0, w, h);
  // Segmented LED light blades
  for (let x = 8; x < w - 10; x += 22) {
    ctx.fillStyle = '#FF3030';
    ctx.fillRect(x, 16, 15, 32);
    ctx.fillStyle = '#FCA5A5';
    ctx.fillRect(x + 3, 22, 9, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRoadSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0B6B3A';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ROHAN EXPRESSWAY  ▲', 256, 78);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCheckeredTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  for (let cx = 0; cx < 16; cx++) {
    for (let cy = 0; cy < 2; cy++) {
      ctx.fillStyle = (cx + cy) % 2 === 0 ? '#f8fafc' : '#11161f';
      ctx.fillRect(cx * 16, cy * 16, 16, 16);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDashboardGaugeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0D1117';
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic cluster bezel
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Left tachometer & right speedometer dials
  for (const [cx, accent] of [[68, '#EF4444'], [188, '#38BDF8']] as const) {
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, 50, 32, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, 50, 27, Math.PI * 1.65, Math.PI * 2.25);
    ctx.stroke();

    // Fine tick marks
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 24, 50 + Math.sin(a) * 24);
      ctx.lineTo(cx + Math.cos(a) * 31, 50 + Math.sin(a) * 31);
      ctx.stroke();
    }
    // Dial needle
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, 50);
    ctx.lineTo(cx + 15, 34);
    ctx.stroke();
  }

  // Center digital info screen
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(108, 22, 40, 52);
  ctx.fillStyle = '#93C5FD';
  ctx.fillRect(114, 34, 28, 5);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(118, 46, 20, 8);
  ctx.fillStyle = '#22C55E';
  ctx.fillRect(116, 62, 24, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeInteriorLeatherTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = seededRand(881);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = fbmTile(x / size, y / size, 16, 881) * 14 + (rand() - 0.5) * 6;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, 34 + grain));
      img.data[idx + 1] = Math.max(0, Math.min(255, 36 + grain));
      img.data[idx + 2] = Math.max(0, Math.min(255, 42 + grain));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Fine contrast stitching seams
  ctx.strokeStyle = 'rgba(180, 190, 205, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  for (const y of [24, 64, 104]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 2, 2, true);
}

function makeLightPoolTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft wide twin-beam overlapping illumination pattern fading strictly to 0 before canvas border
  const drawBeamLobe = (cx: number, spreadX: number, peakAlpha: number) => {
    ctx.save();
    ctx.translate(cx, h * 0.86);
    ctx.scale(spreadX, 1.0);
    const g = ctx.createRadialGradient(0, -h * 0.28, 6, 0, -h * 0.34, h * 0.46);
    g.addColorStop(0.0, `rgba(255, 249, 232, ${peakAlpha})`);
    g.addColorStop(0.28, `rgba(242, 246, 255, ${peakAlpha * 0.56})`);
    g.addColorStop(0.58, `rgba(205, 224, 252, ${peakAlpha * 0.22})`);
    g.addColorStop(0.84, `rgba(180, 208, 248, ${peakAlpha * 0.05})`);
    g.addColorStop(1.0, 'rgba(180, 208, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -h * 0.34, h * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawBeamLobe(w * 0.36, 0.56, 0.5);
  drawBeamLobe(w * 0.64, 0.56, 0.5);
  // Central overlapping fill so road directly ahead has continuous uniform brightness
  drawBeamLobe(w * 0.5, 0.82, 0.36);

  // Feather mask near very bottom edge so pool begins smoothly right ahead of bumper
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createLinearGradient(0, h, 0, 0);
  mask.addColorStop(0.0, 'rgba(0,0,0,0)');
  mask.addColorStop(0.09, 'rgba(0,0,0,0.85)');
  mask.addColorStop(0.22, 'rgba(0,0,0,1)');
  mask.addColorStop(0.76, 'rgba(0,0,0,0.68)');
  mask.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeBuildingRoughnessTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Concrete frame = matte high roughness
  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, w, h);
  // Glass window panes = smooth reflective low roughness
  ctx.fillStyle = '#1e1e1e';
  for (let y = 0; y < h; y += 32) {
    for (let x = 10; x < w - 10; x += 28) {
      ctx.fillRect(x, y + 12, 18, 18);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 2, false);
}

function makeGrassBladeTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  const rand = seededRand(7721);

  for (let i = 0; i < 18; i++) {
    const baseX = 18 + rand() * 92;
    const tipX = baseX + (rand() - 0.5) * 34;
    const tipY = 8 + rand() * 52;
    const bladeW = 4 + rand() * 4.5;
    const g = ctx.createLinearGradient(baseX, h, tipX, tipY);
    g.addColorStop(0, '#5a6349');
    g.addColorStop(0.5, '#8a9972');
    g.addColorStop(1, '#c8d1b4');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(baseX - bladeW * 0.5, h);
    ctx.quadraticCurveTo((baseX + tipX) * 0.5 + (rand() - 0.5) * 10, (h + tipY) * 0.5, tipX, tipY);
    ctx.quadraticCurveTo((baseX + tipX) * 0.5 + bladeW * 0.4, (h + tipY) * 0.5, baseX + bladeW * 0.5, h);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrackOverlayTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const rand = seededRand(9021);
  const cx = size * 0.44;
  const cy = size * 0.52;

  // Radial spiderweb fracture spokes
  ctx.strokeStyle = 'rgba(235, 245, 255, 0.88)';
  for (let i = 0; i < 14; i++) {
    const baseAng = (i / 14) * Math.PI * 2 + (rand() - 0.5) * 0.28;
    let x = cx;
    let y = cy;
    ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 4 + Math.floor(rand() * 4);
    for (let s = 1; s <= steps; s++) {
      const dist = s * (14 + rand() * 14);
      const ang = baseAng + (rand() - 0.5) * 0.22;
      x = cx + Math.cos(ang) * dist;
      y = cy + Math.sin(ang) * dist;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Concentric shatter rings
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(220, 236, 255, 0.7)';
  for (const r of [24, 48, 76]) {
    ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += Math.PI / 7) {
      const rr = r * (0.8 + rand() * 0.4);
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // Impact point bright frost star
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 24);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(220,235,250,0.35)');
  g.addColorStop(1, 'rgba(220,235,250,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeScuffOverlayTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const rand = seededRand(6143);

  // Dark dent bruise shading
  const dg = ctx.createRadialGradient(128, 128, 12, 128, 128, 108);
  dg.addColorStop(0, 'rgba(18, 18, 20, 0.72)');
  dg.addColorStop(0.55, 'rgba(28, 26, 24, 0.34)');
  dg.addColorStop(1, 'rgba(28, 26, 24, 0)');
  ctx.fillStyle = dg;
  ctx.fillRect(0, 0, size, size);

  // Metallic bare-steel scrape streaks
  for (let i = 0; i < 28; i++) {
    const x0 = 26 + rand() * 140;
    const y0 = 36 + rand() * 184;
    const len = 36 + rand() * 92;
    const ang = (rand() - 0.5) * 0.25;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(198, 204, 212, 0.78)' : 'rgba(26, 24, 22, 0.65)';
    ctx.lineWidth = 1.2 + rand() * 3.0;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const asphalt = makeHighwayAsphalt();
  const dirt = makeDirtRoad();
  const snow = makeSnowRoad();
  const garageFloor = makeGarageFloor();
  const rock = makeRockTexture();
  const groundDetail = makeGroundDetailMaps(563);
  const tire = makeTireTread();
  const carbon = makeCarbonTexture();

  const set: ProceduralTextureSet = {
    contactShadow: makeContactShadow(),
    particlePuff: makeParticlePuff(),
    asphaltMap: asphalt.map,
    asphaltNormal: asphalt.normal,
    asphaltRoughness: asphalt.roughness,
    dirtRoadMap: dirt.map,
    dirtNormal: dirt.normal,
    dirtRoughness: dirt.roughness,
    snowRoadMap: snow.map,
    snowNormal: snow.normal,
    snowRoughness: snow.roughness,
    roadSignMap: makeRoadSignTexture(),
    checkeredMap: makeCheckeredTexture(),
    barrierStripeMap: makeBarrierStripeTexture(),
    grassGroundMap: makeTerrainMap([62, 88, 50], [92, 118, 62], 511, 56),
    dirtGroundMap: makeTerrainMap([142, 92, 58], [186, 128, 82], 521, 56),
    sandGroundMap: makeSandGroundMap(541, 54),
    snowGroundMap: makeTerrainMap([208, 224, 240], [244, 250, 255], 531, 52),
    groundNormal: configureRepeat(makeFbmNormal(128, 12, 551, 1.55), 48, 48, false),
    groundRoughnessMap: groundDetail.roughness,
    groundDispMap: groundDetail.displacement,
    grassBladeMap: makeGrassBladeTexture(),
    rockMap: rock.map,
    rockNormal: rock.normal,
    rockRoughness: rock.roughness,
    barkMap: makeBarkTexture(),
    barkNormal: configureRepeat(makeFbmNormal(128, 10, 641, 2.4), 1, 2, false),
    foliageMap: makeFoliageTexture(),
    buildingFacadeMap: makeBuildingFacadeTexture(),
    buildingRoughness: makeBuildingRoughnessTexture(),
    paintFlakeNormal: makeFbmNormal(128, 36, 991, 0.55),
    tireTreadMap: tire.map,
    tireTreadNormal: tire.normal,
    alloyRimMap: makeAlloyRimTexture(),
    carbonMap: carbon.map,
    carbonNormal: carbon.normal,
    brakeDiscMap: makeBrakeDisc(),
    headlightMap: makeHeadlightTexture(),
    taillightMap: makeTaillightTexture(),
    dashboardGaugeMap: makeDashboardGaugeTexture(),
    interiorLeatherMap: makeInteriorLeatherTexture(),
    lightPoolMap: makeLightPoolTexture(),
    crackOverlayMap: makeCrackOverlayTexture(),
    scuffOverlayMap: makeScuffOverlayTexture(),
    garageFloorMap: garageFloor.map,
    garageFloorRoughness: garageFloor.roughness,
    setAnisotropy(level: number) {
      const clamped = Math.max(1, Math.min(maxAnisotropy || 1, Math.floor(level)));
      for (const key of Object.keys(this) as Array<keyof ProceduralTextureSet>) {
        const val = this[key];
        if (val instanceof THREE.Texture) {
          val.anisotropy = clamped;
          val.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const key of Object.keys(this) as Array<keyof ProceduralTextureSet>) {
        const val = this[key];
        if (val instanceof THREE.Texture) val.dispose();
      }
    },
  };

  set.setAnisotropy(Math.min(8, maxAnisotropy));
  return set;
}
