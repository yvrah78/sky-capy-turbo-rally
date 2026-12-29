import * as THREE from 'three';

export interface SkyEnvironment {
  skyMesh: THREE.Mesh;
  seaMesh: THREE.Mesh;
  update(time: number): void;
  /** v22: recolour the sky + cloud sea for a world theme. */
  applyPalette(palette: SkyPalette): void;
}

/** Gradient stops (linear-ish sRGB triplets 0..1) + feature strengths for a world sky. */
export interface SkyPalette {
  stops: readonly [number, number, number][]; // 7 stops: below haze .. zenith
  horizonGlow: readonly [number, number, number];
  sunHalo: readonly [number, number, number];
  sunDisc: readonly [number, number, number];
  cloudLit: readonly [number, number, number];
  cloudShade: readonly [number, number, number];
  sea: readonly (readonly [number, number, number])[]; // shadow, mid, lit, gap
  seaMist: readonly [number, number, number];
  starAmount: number;
  auroraAmount: number;
  horizonColor: number;
}

/**
 * Shared golden-hour sun direction (normalised). Kept in sync with the warm key
 * light in renderer.ts so the sun disc, highlights and rim all agree.
 */
export const SKY_SUN_DIRECTION = new THREE.Vector3(0.56, 0.24, -0.79).normalize();

/** Horizon haze colour; renderer fog uses the same tone for seamless aerial perspective. */
export const SKY_HORIZON_COLOR = 0xffc08f;

export function createSkyEnvironment(): SkyEnvironment {
  // 1. Golden-hour Nintendo-style sky dome: peach/apricot horizon, soft rose mid-sky,
  //    fresh teal-blue zenith, oversized soft sun with additive halo + crepuscular rays.
  const v3 = (c: readonly [number, number, number]) => new THREE.Vector3(c[0], c[1], c[2]);
  const d = DEFAULT_SKY_PALETTE;
  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SKY_SUN_DIRECTION.clone() },
    uS0: { value: v3(d.stops[0]!) },
    uS1: { value: v3(d.stops[1]!) },
    uS2: { value: v3(d.stops[2]!) },
    uS3: { value: v3(d.stops[3]!) },
    uS4: { value: v3(d.stops[4]!) },
    uS5: { value: v3(d.stops[5]!) },
    uS6: { value: v3(d.stops[6]!) },
    uHorizonGlow: { value: v3(d.horizonGlow) },
    uSunHalo: { value: v3(d.sunHalo) },
    uSunDisc: { value: v3(d.sunDisc) },
    uCloudLit: { value: v3(d.cloudLit) },
    uCloudShade: { value: v3(d.cloudShade) },
    uStars: { value: d.starAmount },
    uAurora: { value: d.auroraAmount },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */ [
      'varying vec3 vWorldDir;',
      'void main() {',
      '  vec4 worldPos = modelMatrix * vec4(position, 1.0);',
      '  vWorldDir = normalize(position);',
      '  gl_Position = projectionMatrix * viewMatrix * worldPos;',
      '}',
    ].join('\n'),
    fragmentShader: /* glsl */ [
      'uniform float uTime;',
      'uniform vec3 uSunDir;',
      'varying vec3 vWorldDir;',
      '',
      'float hash(vec2 p) {',
      '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);',
      '}',
      '',
      'float noise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  f = f * f * (3.0 - 2.0 * f);',
      '  float a = hash(i);',
      '  float b = hash(i + vec2(1.0, 0.0));',
      '  float c = hash(i + vec2(0.0, 1.0));',
      '  float d = hash(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
      '}',
      '',
      'float fbm(vec2 p) {',
      '  float v = 0.0;',
      '  float amp = 0.5;',
      '  for (int i = 0; i < 4; i++) {',
      '    v += amp * noise(p);',
      '    p = p * 2.03 + vec2(17.3, 9.1);',
      '    amp *= 0.5;',
      '  }',
      '  return v;',
      '}',
      '',
      'uniform vec3 uS0; uniform vec3 uS1; uniform vec3 uS2; uniform vec3 uS3;',
      'uniform vec3 uS4; uniform vec3 uS5; uniform vec3 uS6;',
      'uniform vec3 uHorizonGlow; uniform vec3 uSunHalo; uniform vec3 uSunDisc;',
      'uniform vec3 uCloudLit; uniform vec3 uCloudShade;',
      'uniform float uStars; uniform float uAurora;',
      'void main() {',
      '  vec3 dir = normalize(vWorldDir);',
      '  float h = dir.y;',
      '  vec3 sunDir = normalize(uSunDir);',
      '  float sunDot = dot(dir, sunDir);',
      '  float sunAmt = max(sunDot, 0.0);',
      '',
      '  // Multi-stop golden-hour gradient',
      '  vec3 belowHaze    = uS0;',
      '  vec3 horizonPeach = uS1;',
      '  vec3 apricot      = uS2;',
      '  vec3 rose         = uS3;',
      '  vec3 lavender     = uS4;',
      '  vec3 skyBlue      = uS5;',
      '  vec3 tealZenith   = uS6;',
      '',
      '  vec3 col = mix(belowHaze, horizonPeach, smoothstep(-0.30, -0.02, h));',
      '  col = mix(col, apricot, smoothstep(-0.02, 0.10, h));',
      '  col = mix(col, rose, smoothstep(0.08, 0.24, h));',
      '  col = mix(col, lavender, smoothstep(0.22, 0.40, h));',
      '  col = mix(col, skyBlue, smoothstep(0.36, 0.62, h));',
      '  col = mix(col, tealZenith, smoothstep(0.60, 1.00, h));',
      '',
      '  // Warm glow spreading along the horizon toward the sun',
      '  float horizonBand = exp(-abs(h) * 7.0);',
      '  col = mix(col, uHorizonGlow, horizonBand * (0.22 + 0.45 * pow(sunAmt, 3.0)));',
      '',
      '  float angle = atan(dir.z, dir.x);',
      '',
      '  // Painted cirrus streaks drifting slowly',
      '  float hh = max(h, 0.0);',
      '  vec2 cirrusUv = vec2(angle * 1.6 + uTime * 0.012, hh * 3.2);',
      '  float cirrus = fbm(vec2(cirrusUv.x * 1.4, cirrusUv.y * 2.6) + vec2(hh * 1.2, 0.0));',
      '  float streak = smoothstep(0.52, 0.78, cirrus);',
      '  float cirrusMask = smoothstep(0.05, 0.25, h) * (1.0 - smoothstep(0.55, 0.9, h));',
      '  vec3 cirrusCol = mix(uCloudShade, uCloudLit, pow(sunAmt, 2.0));',
      '  col = mix(col, cirrusCol, streak * cirrusMask * 0.55);',
      '',
      '  // Stylized puffy cloud band low over the horizon',
      '  if (h > -0.08 && h < 0.42) {',
      '    vec2 cuv = vec2(dir.x, dir.z) / max(h + 0.22, 0.05);',
      '    float cn = fbm(cuv * 0.55 + vec2(uTime * 0.006, 0.0));',
      '    float puff = smoothstep(0.50, 0.66, cn);',
      '    float band = smoothstep(-0.06, 0.02, h) * (1.0 - smoothstep(0.16, 0.40, h));',
      '    float shade = smoothstep(0.50, 0.80, cn);',
      '    vec3 cloudLit = mix(uCloudShade, uCloudLit, 0.35 + 0.65 * pow(sunAmt, 1.5));',
      '    vec3 cloudShade = uCloudShade;',
      '    vec3 cloudCol = mix(cloudShade, cloudLit, shade);',
      '    col = mix(col, cloudCol, puff * band * 0.82);',
      '  }',
      '',
      '  // Soft atmospheric halo (fake bloom) + crepuscular rays',
      '  float halo = pow(sunAmt, 6.0) * 0.26 + pow(sunAmt, 28.0) * 0.30 + pow(sunAmt, 140.0) * 0.30;',
      '  col += uSunHalo * halo;',
      '',
      '  float dAz = mod(angle - atan(sunDir.z, sunDir.x) + 3.14159265, 6.28318530) - 3.14159265;',
      '  float rayAngle = atan(dir.y - sunDir.y, dAz);',
      '  float rays = 0.5 + 0.5 * sin(rayAngle * 14.0 + uTime * 0.15);',
      '  rays *= 0.5 + 0.5 * sin(rayAngle * 23.0 - uTime * 0.09);',
      '  float rayFalloff = pow(sunAmt, 5.0) * (1.0 - smoothstep(0.985, 0.999, sunAmt));',
      '  col += uSunHalo * rays * rayFalloff * 0.22;',
      '',
      '  // Sun disc with warm rim',
      '  float disc = smoothstep(0.9975, 0.9990, sunDot);',
      '  float discEdge = smoothstep(0.9950, 0.9978, sunDot) * (1.0 - disc);',
      '  col = mix(col, uSunDisc, discEdge * 0.8);',
      '  col = mix(col, uSunDisc, disc);',
      '',
      '  // Night worlds: twinkling stars',
      '  if (uStars > 0.001 && h > -0.02) {',
      '    vec2 suv = vec2(angle * 38.0, h * 60.0);',
      '    vec2 cell = floor(suv);',
      '    vec2 fp = fract(suv) - 0.5;',
      '    float sh = hash(cell);',
      '    float star = smoothstep(0.972, 0.998, sh) * smoothstep(0.32, 0.05, length(fp));',
      '    float tw = 0.65 + 0.35 * sin(uTime * 2.2 + sh * 40.0);',
      '    col += vec3(0.9, 0.95, 1.0) * star * tw * uStars * smoothstep(-0.02, 0.18, h);',
      '  }',
      '',
      '  // Aurora worlds: waving curtains of green/violet light',
      '  if (uAurora > 0.001 && h > 0.02) {',
      '    float band = sin(angle * 3.0 + uTime * 0.25 + sin(angle * 7.0 - uTime * 0.4) * 0.8);',
      '    float curtain = smoothstep(0.15, 0.95, band * 0.5 + 0.5);',
      '    float vert = smoothstep(0.05, 0.35, h) * (1.0 - smoothstep(0.55, 0.95, h));',
      '    float rays2 = 0.6 + 0.4 * sin(angle * 60.0 + h * 8.0 + uTime * 0.8);',
      '    vec3 aur = mix(vec3(0.15, 1.0, 0.62), vec3(0.62, 0.38, 1.0), smoothstep(0.25, 0.7, h));',
      '    col += aur * curtain * vert * rays2 * uAurora * 0.55;',
      '  }',
      '',
      '  // Below-horizon haze fading into the cloud sea mist',
      '  col = mix(col, belowHaze, smoothstep(-0.05, -0.35, h) * 0.6);',
      '',
      '  gl_FragColor = vec4(col, 1.0);',
      '}',
    ].join('\n'),
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1150, 32, 24), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;

  // 2. Sunlit cloud-sea below the archipelago with shimmering banding and sun glitter path
  const seaUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SKY_SUN_DIRECTION.clone() },
    uSea0: { value: v3(d.sea[0]!) },
    uSea1: { value: v3(d.sea[1]!) },
    uSea2: { value: v3(d.sea[2]!) },
    uSea3: { value: v3(d.sea[3]!) },
    uSeaMist: { value: v3(d.seaMist) },
    uGlint: { value: v3(d.horizonGlow) },
  };
  const seaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: seaUniforms,
    vertexShader: /* glsl */ [
      'varying vec3 vWorldPos;',
      'void main() {',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  vWorldPos = wp.xyz;',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}',
    ].join('\n'),
    fragmentShader: /* glsl */ [
      'uniform float uTime;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uSea0; uniform vec3 uSea1; uniform vec3 uSea2; uniform vec3 uSea3;',
      'uniform vec3 uSeaMist; uniform vec3 uGlint;',
      'varying vec3 vWorldPos;',
      '',
      'float hash(vec2 p) {',
      '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);',
      '}',
      'float noise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  f = f * f * (3.0 - 2.0 * f);',
      '  float a = hash(i);',
      '  float b = hash(i + vec2(1.0, 0.0));',
      '  float c = hash(i + vec2(0.0, 1.0));',
      '  float d = hash(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
      '}',
      'float fbm(vec2 p) {',
      '  float v = 0.0;',
      '  float amp = 0.5;',
      '  for (int i = 0; i < 4; i++) {',
      '    v += amp * noise(p);',
      '    p = p * 2.07 + vec2(3.1, 7.7);',
      '    amp *= 0.5;',
      '  }',
      '  return v;',
      '}',
      '',
      'void main() {',
      '  vec2 p = vWorldPos.xz * 0.006;',
      '',
      '  // Rolling cloud-sea billows (domain warped)',
      '  vec2 warp = vec2(fbm(p * 1.3 + uTime * 0.01), fbm(p * 1.3 - uTime * 0.008 + 5.2));',
      '  float billow = fbm(p * 2.2 + warp * 1.4);',
      '',
      '  // Shimmering banding: diagonal wave fronts catching the sun',
      '  float band = sin((p.x * 0.9 + p.y * 0.6) * 9.0 + billow * 6.0 - uTime * 0.6);',
      '  float band2 = sin((p.x * -0.4 + p.y * 1.1) * 14.0 + uTime * 0.45);',
      '  float shimmer = smoothstep(0.55, 1.0, band * 0.6 + band2 * 0.4);',
      '',
      '  vec3 cloudShadow = uSea0;',
      '  vec3 cloudMid    = uSea1;',
      '  vec3 cloudLit    = uSea2;',
      '  vec3 aquaGap     = uSea3;',
      '',
      '  vec3 col = mix(aquaGap, cloudMid, smoothstep(0.30, 0.52, billow));',
      '  col = mix(col, cloudShadow, (1.0 - smoothstep(0.28, 0.46, billow)) * 0.35);',
      '  col = mix(col, cloudLit, smoothstep(0.58, 0.82, billow));',
      '  col = mix(col, uGlint, shimmer * 0.28);',
      '',
      '  // Sun glitter path toward the sun direction',
      '  vec3 viewDir = normalize(vWorldPos - cameraPosition);',
      '  vec3 refl = reflect(viewDir, vec3(0.0, 1.0, 0.0));',
      '  float spec = pow(max(dot(refl, normalize(uSunDir)), 0.0), 60.0);',
      '  float glint = smoothstep(0.7, 0.95, noise(vWorldPos.xz * 0.35 + uTime * 0.7));',
      '  col += uGlint * (spec * 0.9 + spec * glint * 0.8);',
      '',
      '  // Aerial perspective: fade into the horizon haze',
      '  float dist = length(vWorldPos.xz - cameraPosition.xz);',
      '  float mist = smoothstep(260.0, 980.0, dist);',
      '  col = mix(col, uSeaMist, mist * 0.9);',
      '  float alpha = 1.0 - smoothstep(820.0, 1120.0, dist);',
      '',
      '  gl_FragColor = vec4(col, alpha * 0.96);',
      '}',
    ].join('\n'),
  });

  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), seaMat);
  seaMesh.rotation.x = -Math.PI / 2;
  seaMesh.position.y = -32;
  seaMesh.renderOrder = -5;

  return {
    skyMesh,
    seaMesh,
    update(time: number) {
      skyUniforms.uTime.value = time;
      seaUniforms.uTime.value = time;
    },
    applyPalette(p: SkyPalette) {
      const set = (u: { value: THREE.Vector3 }, c: readonly [number, number, number]) =>
        u.value.set(c[0], c[1], c[2]);
      for (let i = 0; i < 7; i++) {
        set((skyUniforms as unknown as Record<string, { value: THREE.Vector3 }>)[`uS${i}`]!, p.stops[i]!);
      }
      set(skyUniforms.uHorizonGlow, p.horizonGlow);
      set(skyUniforms.uSunHalo, p.sunHalo);
      set(skyUniforms.uSunDisc, p.sunDisc);
      set(skyUniforms.uCloudLit, p.cloudLit);
      set(skyUniforms.uCloudShade, p.cloudShade);
      skyUniforms.uStars.value = p.starAmount;
      skyUniforms.uAurora.value = p.auroraAmount;
      set(seaUniforms.uSea0, p.sea[0]!);
      set(seaUniforms.uSea1, p.sea[1]!);
      set(seaUniforms.uSea2, p.sea[2]!);
      set(seaUniforms.uSea3, p.sea[3]!);
      set(seaUniforms.uSeaMist, p.seaMist);
      set(seaUniforms.uGlint, p.horizonGlow);
    },
  };
}

/** Classic golden-hour palette (identical to the original v21 sky). */
export const DEFAULT_SKY_PALETTE: SkyPalette = {
  stops: [
    [1.0, 0.8, 0.64],
    [1.0, 0.7, 0.46],
    [1.0, 0.58, 0.4],
    [0.97, 0.51, 0.57],
    [0.74, 0.6, 0.86],
    [0.42, 0.66, 0.92],
    [0.2, 0.56, 0.8],
  ],
  horizonGlow: [1.0, 0.78, 0.48],
  sunHalo: [1.0, 0.74, 0.42],
  sunDisc: [1.0, 0.99, 0.92],
  cloudLit: [1.0, 0.96, 0.88],
  cloudShade: [0.86, 0.6, 0.7],
  sea: [
    [0.8, 0.68, 0.84],
    [0.98, 0.8, 0.76],
    [1.0, 0.95, 0.88],
    [0.62, 0.8, 0.88],
  ],
  seaMist: [1.0, 0.76, 0.58],
  starAmount: 0,
  auroraAmount: 0,
  horizonColor: SKY_HORIZON_COLOR,
};
