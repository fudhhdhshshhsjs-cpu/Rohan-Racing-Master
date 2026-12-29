import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MapDef } from './types';

export interface ColorGradePreset {
  saturation: number;
  contrast: number;
  brightness: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  vignette: number;
}

export function getColorGradePreset(map: MapDef | null): ColorGradePreset {
  if (!map) {
    // Neutral showroom grading
    return {
      saturation: 0.98,
      contrast: 1.05,
      brightness: 1.0,
      shadowTint: [0.98, 0.99, 1.01],
      highlightTint: [1.01, 1.0, 0.99],
      vignette: 0.14,
    };
  }
  if (map.timeOfDay === 'night') {
    return {
      saturation: 0.96,
      contrast: 1.08,
      brightness: 1.04,
      shadowTint: [0.94, 0.97, 1.06],
      highlightTint: [1.06, 1.01, 0.95],
      vignette: 0.22,
    };
  }
  if (map.timeOfDay === 'golden') {
    return {
      saturation: 0.94,
      contrast: 1.06,
      brightness: 1.01,
      shadowTint: [0.97, 0.97, 1.02],
      highlightTint: [1.04, 1.01, 0.96],
      vignette: 0.15,
    };
  }
  if (map.surfaceType === 'snow') {
    return {
      saturation: 0.9,
      contrast: 1.05,
      brightness: 0.99,
      shadowTint: [0.95, 0.98, 1.04],
      highlightTint: [1.01, 1.01, 1.02],
      vignette: 0.12,
    };
  }
  return {
    saturation: 0.93,
    contrast: 1.05,
    brightness: 1.0,
    shadowTint: [0.97, 0.98, 1.01],
    highlightTint: [1.02, 1.01, 0.98],
    vignette: 0.12,
  };
}

/**
 * Combined single-pass GPU Post-Processing Shader:
 *  - Real speed-sensitive radial zoom motion blur (strictly > 60 km/h)
 *  - Per-biome colour grading (contrast, saturation, split-tone shadows/highlights)
 *  - Subtle optical vignette
 */
export const SpeedGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uBlurAmount: { value: 0.0 },
    uBlurCenter: { value: new THREE.Vector2(0.5, 0.42) },
    uSaturation: { value: 1.06 },
    uContrast: { value: 1.05 },
    uBrightness: { value: 1.0 },
    uShadowTint: { value: new THREE.Vector3(0.96, 0.98, 1.02) },
    uHighlightTint: { value: new THREE.Vector3(1.03, 1.01, 0.97) },
    uVignette: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurAmount;
    uniform vec2 uBlurCenter;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uBrightness;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      // Optional speed-sensitive radial edge streaks (strictly OFF by default; center vehicle stays 100% razor sharp)
      if (uBlurAmount > 0.01) {
        vec2 dir = vUv - uBlurCenter;
        float dist = length(dir);
        float edgeMask = smoothstep(0.28, 0.72, dist);
        float strength = uBlurAmount * edgeMask * 0.018;
        if (strength > 0.0005) {
          vec3 accum = col * 0.36;
          accum += texture2D(tDiffuse, vUv - dir * strength * 0.5).rgb * 0.24;
          accum += texture2D(tDiffuse, vUv - dir * strength * 1.0).rgb * 0.20;
          accum += texture2D(tDiffuse, vUv - dir * strength * 1.55).rgb * 0.12;
          accum += texture2D(tDiffuse, vUv - dir * strength * 2.1).rgb * 0.08;
          col = accum;
        }
      }

      // Colour grading: brightness & filmic S-curve contrast around mid-grey
      col = max(vec3(0.0), col * uBrightness);
      vec3 sc = (col - 0.5) * uContrast + 0.5;
      col = mix(sc, sc * sc * (3.0 - 2.0 * clamp(sc, 0.0, 1.0)), 0.14);

      // Split-tone tint (shadows vs highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.16, 0.84, luma));
      col *= tint;

      // Saturation adjustment
      float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum2), col, uSaturation);

      // Subtle vignette
      vec2 vPos = vUv - 0.5;
      float vig = 1.0 - dot(vPos, vPos) * (uVignette * 2.1);
      col *= clamp(vig, 0.56, 1.0);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
    }
  `,
};

export interface PostPipeline {
  composer: EffectComposer;
  gradePass: ShaderPass;
  resize: (width: number, height: number, pixelRatio: number) => void;
  setGrade: (preset: ColorGradePreset) => void;
  setMotionBlur: (intensity: number) => void;
  dispose: () => void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number
): PostPipeline {
  const rt = new THREE.WebGLRenderTarget(
    Math.max(2, Math.floor(width)),
    Math.max(2, Math.floor(height)),
    {
      type: THREE.HalfFloatType,
      samples: 0,
    }
  );
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const gradePass = new ShaderPass(SpeedGradeShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    composer,
    gradePass,
    resize(w: number, h: number, pr: number) {
      composer.setPixelRatio(pr);
      composer.setSize(Math.max(2, w), Math.max(2, h));
    },
    setGrade(preset: ColorGradePreset) {
      gradePass.uniforms.uSaturation.value = preset.saturation;
      gradePass.uniforms.uContrast.value = preset.contrast;
      gradePass.uniforms.uBrightness.value = preset.brightness;
      gradePass.uniforms.uShadowTint.value.set(
        preset.shadowTint[0],
        preset.shadowTint[1],
        preset.shadowTint[2]
      );
      gradePass.uniforms.uHighlightTint.value.set(
        preset.highlightTint[0],
        preset.highlightTint[1],
        preset.highlightTint[2]
      );
      gradePass.uniforms.uVignette.value = preset.vignette;
    },
    setMotionBlur(intensity: number) {
      gradePass.uniforms.uBlurAmount.value = Math.max(0, Math.min(1, intensity));
    },
    dispose() {
      rt.dispose();
      composer.dispose();
    },
  };
}

/**
 * Procedural atmospheric HDRI sky dome shader with Rayleigh/Mie horizon scattering,
 * sun disc + atmospheric corona, soft drifting multi-octave clouds, and night starfield.
 */
export function createAtmosphericSkyDome(map: MapDef): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (time: number) => void;
} {
  const sunDir = new THREE.Vector3(map.sunPos[0], map.sunPos[1], map.sunPos[2]).normalize();
  const isNight = map.timeOfDay === 'night';
  const isOvercast = map.timeOfDay === 'overcast';
  const isGolden = map.timeOfDay === 'golden';
  const auroraStrength =
    map.propTheme === 'fjord'
      ? 0.52
      : map.propTheme === 'switchback'
        ? 0.28
        : isNight
          ? 0.36
          : 0.0;

  const geo = new THREE.SphereGeometry(1420, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(map.skyTop) },
      uHorizonColor: { value: new THREE.Color(map.skyHorizon) },
      uSunColor: { value: new THREE.Color(map.sunColor) },
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
      uIsNight: { value: isNight ? 1.0 : 0.0 },
      uCloudCover: { value: isOvercast ? 0.72 : isGolden ? 0.44 : isNight ? 0.26 : 0.38 },
      uHazeStrength: { value: isGolden ? 0.84 : isOvercast ? 0.65 : isNight ? 0.22 : 0.45 },
      uAurora: { value: auroraStrength },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uIsNight;
      uniform float uCloudCover;
      uniform float uHazeStrength;
      uniform float uAurora;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rayleigh sky dome gradient with warm Mie horizon band
        vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.52));

        // Subtle atmospheric horizon scattering glow
        float horizonBand = exp(-abs(dir.y) * 5.2);
        sky = mix(sky, uHorizonColor * 1.12, horizonBand * uHazeStrength);

        // Solar / lunar disc + Mie forward-scattering halo
        float sunAmt = max(0.0, dot(dir, uSunDir));
        float mie = pow(sunAmt, 7.0) * (uIsNight > 0.5 ? 0.14 : 0.42);
        float corona = pow(sunAmt, 64.0) * (uIsNight > 0.5 ? 0.45 : 0.95);
        float disc = smoothstep(0.9985, 0.9994, sunAmt) * (uIsNight > 0.5 ? 1.1 : 2.2);
        sky += uSunColor * (mie + corona + disc);

        // Drifting layered cumulus + high wispy cirrus clouds projected onto sky hemisphere
        if (dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
          float c1 = fbm(cloudUv);
          float c2 = fbm(cloudUv * 2.1 + vec2(4.3, -1.7));
          float density = smoothstep(1.0 - uCloudCover - 0.16, 1.0 - uCloudCover + 0.24, c1 * 0.7 + c2 * 0.3);
          density *= smoothstep(0.03, 0.22, dir.y);
          vec3 cloudShadow = mix(uHorizonColor * 0.72, uTopColor * 0.75, 0.35);
          vec3 cloudBase = mix(cloudShadow, vec3(0.97, 0.97, 0.99), uIsNight > 0.5 ? 0.22 : 0.76);
          float silverLining = pow(sunAmt, 5.0) * (1.0 - density * 0.45);
          vec3 cloudLit = cloudBase + uSunColor * (silverLining * (uIsNight > 0.5 ? 0.1 : 0.48));
          sky = mix(sky, cloudLit, density * (uIsNight > 0.5 ? 0.34 : 0.64));

          // Delicate high-altitude cirrus wisps
          vec2 cirrusUv = dir.xz / (dir.y + 0.34) * vec2(2.6, 0.9) + vec2(uTime * 0.0035, -uTime * 0.0018);
          float cir = smoothstep(0.56, 0.86, fbm(cirrusUv)) * smoothstep(0.08, 0.42, dir.y);
          vec3 cirCol = mix(uHorizonColor, vec3(1.0, 0.98, 0.94), uIsNight > 0.5 ? 0.2 : 0.62) + uSunColor * pow(sunAmt, 4.0) * 0.22;
          sky = mix(sky, cirCol, cir * (uIsNight > 0.5 ? 0.1 : 0.24));
        }

        // Animated Northern Lights (Aurora Borealis) curtains on polar fjord, ridge & midnight ringway skies
        if (uAurora > 0.01 && dir.y > 0.08) {
          float az = atan(dir.z, dir.x);
          float ribbon1 = sin(az * 3.2 + dir.y * 5.0 + uTime * 0.22 + fbm(vec2(az * 1.8, uTime * 0.08)) * 3.1);
          float ribbon2 = sin(az * 5.1 - dir.y * 3.4 - uTime * 0.17);
          float bandMask = smoothstep(0.32, 0.96, ribbon1 * 0.65 + ribbon2 * 0.35);
          float altFade = smoothstep(0.08, 0.28, dir.y) * smoothstep(0.84, 0.26, dir.y);
          float streak = 0.55 + 0.45 * sin(dir.x * 16.0 + dir.z * 11.0 + uTime * 0.7);
          vec3 auroraCol = mix(vec3(0.14, 0.88, 0.58), vec3(0.28, 0.58, 0.98), clamp(dir.y * 1.4 - 0.15, 0.0, 1.0));
          auroraCol = mix(auroraCol, vec3(0.58, 0.32, 0.88), smoothstep(0.45, 0.75, dir.y) * 0.55);
          sky += auroraCol * bandMask * altFade * streak * uAurora;
        }

        // Crisp twinkling night starfield
        if (uIsNight > 0.5 && dir.y > 0.06) {
          vec2 sUv = floor(dir.xz / (dir.y + 0.01) * 110.0);
          float sRand = hash21(sUv);
          if (sRand > 0.9945) {
            float twinkle = 0.6 + 0.4 * sin(uTime * 2.5 + sRand * 120.0);
            sky += vec3(0.85, 0.92, 1.0) * smoothstep(0.06, 0.35, dir.y) * twinkle * 1.45;
          }
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    material: mat,
    update(time: number) {
      mat.uniforms.uTime.value = time;
    },
  };
}

/**
 * Generates a map-matched procedural HDR-style PMREM environment map from the map's sky, sun,
 * and ground colors so clearcoat vehicle paint & chrome reflect the real biome atmosphere.
 */
export function buildMapEnvironmentMap(renderer: THREE.WebGLRenderer, map: MapDef): THREE.Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, map.skyTop);
  grad.addColorStop(0.46, map.skyHorizon);
  grad.addColorStop(0.52, map.fogColor);
  grad.addColorStop(1.0, map.terrainColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft solar highlight lobe for crisp automotive clearcoat streaks
  const sx = ((Math.atan2(map.sunPos[0], map.sunPos[2]) / (Math.PI * 2)) + 0.5) * w;
  const sy = h * (map.timeOfDay === 'golden' ? 0.4 : 0.24);
  const sunGlow = ctx.createRadialGradient(sx, sy, 3, sx, sy, 48);
  sunGlow.addColorStop(0, map.timeOfDay === 'night' ? 'rgba(180,210,255,0.72)' : 'rgba(255,248,225,0.98)');
  sunGlow.addColorStop(0.38, map.sunColor + '5f');
  sunGlow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Crisp cloud & horizon reflection streaks so clearcoat paint & glass reflect the real sky
  if (map.timeOfDay === 'night') {
    ctx.fillStyle = 'rgba(255, 205, 130, 0.42)';
    for (let x = 14; x < w; x += 38) {
      ctx.fillRect(x, h * 0.49, 14, 3);
    }
    ctx.fillStyle = 'rgba(46, 224, 152, 0.16)';
    ctx.fillRect(0, h * 0.16, w, 9);
  } else {
    ctx.fillStyle = map.timeOfDay === 'golden' ? 'rgba(255, 232, 198, 0.28)' : 'rgba(240, 248, 255, 0.26)';
    for (let i = 0; i < 7; i++) {
      const cx = (i * 39 + 14) % w;
      const cy = h * (0.12 + (i % 3) * 0.085);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const eqTex = new THREE.CanvasTexture(canvas);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(eqTex).texture;
  eqTex.dispose();
  pmrem.dispose();
  return envTex;
}

/**
 * Lightweight backlit Subsurface Scattering (SSS) wrap shader extension for foliage canopies
 * and snowbanks using Three.js onBeforeCompile (keeps full PBR lights & shadows intact!).
 */
export function applySubsurfaceScattering(
  material: THREE.MeshStandardMaterial,
  sunPos: [number, number, number],
  scatterColorHex: number,
  strength: number
): void {
  const sunDir = new THREE.Vector3(sunPos[0], sunPos[1], sunPos[2]).normalize();
  const scatterColor = new THREE.Color(scatterColorHex);
  material.customProgramCacheKey = () => `rr_sss_${scatterColorHex}_${strength.toFixed(2)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSssDir = { value: sunDir };
    shader.uniforms.uSssColor = { value: scatterColor };
    shader.uniforms.uSssStrength = { value: strength };
    shader.fragmentShader =
      `uniform vec3 uSssDir;\nuniform vec3 uSssColor;\nuniform float uSssStrength;\n` +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        vec3 _sssView = normalize(vViewPosition);
        vec3 _sssSunV = normalize((viewMatrix * vec4(uSssDir, 0.0)).xyz);
        float _sssBack = pow(clamp(dot(_sssView, -_sssSunV), 0.0, 1.0), 3.0);
        float _sssRim = pow(clamp(1.0 - abs(dot(normalize(normal), _sssView)), 0.0, 1.0), 2.2);
        gl_FragColor.rgb += uSssColor * (_sssBack * 0.65 + _sssRim * 0.35) * uSssStrength;
        #include <dithering_fragment>
      `
    );
  };
}

/**
 * Depth-faded additive volumetric light beam / sun shaft material.
 */
export function createVolumetricBeamMaterial(colorHex: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormalV = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        // Smooth fade-in from headlight lens and long soft exponential fade-out down the road
        float nearFade = smoothstep(0.0, 0.28, vUv.y);
        float farFade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.75);
        float lengthFade = nearFade * farFade;
        // Soft radial angular falloff eliminates hard cone edges & seams
        float viewDot = clamp(abs(dot(normalize(vNormalV), normalize(vViewPos))), 0.0, 1.0);
        float edgeSoft = pow(viewDot, 2.35);
        float alpha = lengthFade * edgeSoft * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
