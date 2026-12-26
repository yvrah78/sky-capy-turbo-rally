import * as THREE from 'three';

export interface SkyEnvironment {
  skyMesh: THREE.Mesh;
  seaMesh: THREE.Mesh;
  update(time: number): void;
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
  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SKY_SUN_DIRECTION.clone() },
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
      'void main() {',
      '  vec3 dir = normalize(vWorldDir);',
      '  float h = dir.y;',
      '  vec3 sunDir = normalize(uSunDir);',
      '  float sunDot = dot(dir, sunDir);',
      '  float sunAmt = max(sunDot, 0.0);',
      '',
      '  // Multi-stop golden-hour gradient',
      '  vec3 belowHaze    = vec3(1.00, 0.80, 0.64);',
      '  vec3 horizonPeach = vec3(1.00, 0.70, 0.46);',
      '  vec3 apricot      = vec3(1.00, 0.58, 0.40);',
      '  vec3 rose         = vec3(0.97, 0.51, 0.57);',
      '  vec3 lavender     = vec3(0.74, 0.60, 0.86);',
      '  vec3 skyBlue      = vec3(0.42, 0.66, 0.92);',
      '  vec3 tealZenith   = vec3(0.20, 0.56, 0.80);',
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
      '  col = mix(col, vec3(1.00, 0.78, 0.48), horizonBand * (0.22 + 0.45 * pow(sunAmt, 3.0)));',
      '',
      '  float angle = atan(dir.z, dir.x);',
      '',
      '  // Painted cirrus streaks drifting slowly',
      '  float hh = max(h, 0.0);',
      '  vec2 cirrusUv = vec2(angle * 1.6 + uTime * 0.012, hh * 3.2);',
      '  float cirrus = fbm(vec2(cirrusUv.x * 1.4, cirrusUv.y * 2.6) + vec2(hh * 1.2, 0.0));',
      '  float streak = smoothstep(0.52, 0.78, cirrus);',
      '  float cirrusMask = smoothstep(0.05, 0.25, h) * (1.0 - smoothstep(0.55, 0.9, h));',
      '  vec3 cirrusCol = mix(vec3(1.0, 0.86, 0.80), vec3(1.0, 0.95, 0.86), pow(sunAmt, 2.0));',
      '  col = mix(col, cirrusCol, streak * cirrusMask * 0.55);',
      '',
      '  // Stylized puffy cloud band low over the horizon',
      '  if (h > -0.08 && h < 0.42) {',
      '    vec2 cuv = vec2(dir.x, dir.z) / max(h + 0.22, 0.05);',
      '    float cn = fbm(cuv * 0.55 + vec2(uTime * 0.006, 0.0));',
      '    float puff = smoothstep(0.50, 0.66, cn);',
      '    float band = smoothstep(-0.06, 0.02, h) * (1.0 - smoothstep(0.16, 0.40, h));',
      '    float shade = smoothstep(0.50, 0.80, cn);',
      '    vec3 cloudLit = mix(vec3(1.00, 0.80, 0.74), vec3(1.00, 0.96, 0.88), 0.35 + 0.65 * pow(sunAmt, 1.5));',
      '    vec3 cloudShade = vec3(0.86, 0.60, 0.70);',
      '    vec3 cloudCol = mix(cloudShade, cloudLit, shade);',
      '    col = mix(col, cloudCol, puff * band * 0.82);',
      '  }',
      '',
      '  // Soft atmospheric halo (fake bloom) + crepuscular rays',
      '  float halo = pow(sunAmt, 6.0) * 0.26 + pow(sunAmt, 28.0) * 0.30 + pow(sunAmt, 140.0) * 0.30;',
      '  col += vec3(1.00, 0.74, 0.42) * halo;',
      '',
      '  float dAz = mod(angle - atan(sunDir.z, sunDir.x) + 3.14159265, 6.28318530) - 3.14159265;',
      '  float rayAngle = atan(dir.y - sunDir.y, dAz);',
      '  float rays = 0.5 + 0.5 * sin(rayAngle * 14.0 + uTime * 0.15);',
      '  rays *= 0.5 + 0.5 * sin(rayAngle * 23.0 - uTime * 0.09);',
      '  float rayFalloff = pow(sunAmt, 5.0) * (1.0 - smoothstep(0.985, 0.999, sunAmt));',
      '  col += vec3(1.00, 0.86, 0.62) * rays * rayFalloff * 0.22;',
      '',
      '  // Sun disc with warm rim',
      '  float disc = smoothstep(0.9975, 0.9990, sunDot);',
      '  float discEdge = smoothstep(0.9950, 0.9978, sunDot) * (1.0 - disc);',
      '  col = mix(col, vec3(1.00, 0.86, 0.58), discEdge * 0.8);',
      '  col = mix(col, vec3(1.00, 0.99, 0.92), disc);',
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
      '  vec3 cloudShadow = vec3(0.80, 0.68, 0.84);',
      '  vec3 cloudMid    = vec3(0.98, 0.80, 0.76);',
      '  vec3 cloudLit    = vec3(1.00, 0.95, 0.88);',
      '  vec3 aquaGap     = vec3(0.62, 0.80, 0.88);',
      '',
      '  vec3 col = mix(aquaGap, cloudMid, smoothstep(0.30, 0.52, billow));',
      '  col = mix(col, cloudShadow, (1.0 - smoothstep(0.28, 0.46, billow)) * 0.35);',
      '  col = mix(col, cloudLit, smoothstep(0.58, 0.82, billow));',
      '  col = mix(col, vec3(1.00, 0.86, 0.62), shimmer * 0.28);',
      '',
      '  // Sun glitter path toward the sun direction',
      '  vec3 viewDir = normalize(vWorldPos - cameraPosition);',
      '  vec3 refl = reflect(viewDir, vec3(0.0, 1.0, 0.0));',
      '  float spec = pow(max(dot(refl, normalize(uSunDir)), 0.0), 60.0);',
      '  float glint = smoothstep(0.7, 0.95, noise(vWorldPos.xz * 0.35 + uTime * 0.7));',
      '  col += vec3(1.00, 0.90, 0.70) * (spec * 0.9 + spec * glint * 0.8);',
      '',
      '  // Aerial perspective: fade into the horizon haze',
      '  float dist = length(vWorldPos.xz - cameraPosition.xz);',
      '  float mist = smoothstep(260.0, 980.0, dist);',
      '  col = mix(col, vec3(1.00, 0.76, 0.58), mist * 0.9);',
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
  };
}
