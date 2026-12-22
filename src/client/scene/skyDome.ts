import * as THREE from 'three';

export interface SkyEnvironment {
  skyMesh: THREE.Mesh;
  seaMesh: THREE.Mesh;
  update(time: number): void;
}

export function createSkyEnvironment(): SkyEnvironment {
  // 1. Swirling golden-hour / neon-twilight sky dome shader
  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.58, 0.26, -0.77).normalize() },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.35, 1.0);

        // Rich golden-hour -> coral-magenta twilight -> deep violet-indigo zenith
        vec3 lowerMist = vec3(1.00, 0.78, 0.56);
        vec3 horizonGold = vec3(1.00, 0.56, 0.36);
        vec3 duskPink = vec3(0.84, 0.32, 0.58);
        vec3 twilightIndigo = vec3(0.18, 0.14, 0.44);
        vec3 zenithDeep = vec3(0.08, 0.09, 0.27);

        vec3 col = mix(lowerMist, horizonGold, smoothstep(-0.22, 0.06, h));
        col = mix(col, duskPink, smoothstep(0.04, 0.27, h));
        col = mix(col, twilightIndigo, smoothstep(0.24, 0.56, h));
        col = mix(col, zenithDeep, smoothstep(0.52, 0.92, h));

        // Swirling painted twilight sky bands
        float angle = atan(dir.z, dir.x);
        vec2 swirlUv = vec2(angle * 2.2 + uTime * 0.025 + h * 1.6, h * 4.5);
        float wisps = noise(swirlUv * 2.0) * 0.6 + noise(swirlUv * 4.3 - uTime * 0.04) * 0.4;
        float wispMask = smoothstep(0.02, 0.38, h) * (1.0 - smoothstep(0.55, 0.95, h));
        col += vec3(1.0, 0.68, 0.55) * smoothstep(0.54, 0.85, wisps) * wispMask * 0.26;

        // Radiant oversized sunset sun disc + halo
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 10.0) * 0.58 + pow(sunDot, 48.0) * 0.65;
        float sunDisc = smoothstep(0.992, 0.996, sunDot);
        col += vec3(1.0, 0.78, 0.42) * sunHalo;
        col = mix(col, vec3(1.0, 0.97, 0.84), sunDisc);

        // Subtle sparkling twilight stars near zenith
        vec2 starGrid = floor(vec2(angle * 28.0, h * 44.0));
        float starRnd = hash(starGrid);
        float starTwinkle = 0.55 + 0.45 * sin(uTime * 2.8 + starRnd * 50.0);
        float starMask = smoothstep(0.45, 0.85, h) * step(0.986, starRnd);
        col += vec3(0.95, 0.96, 1.0) * starMask * starTwinkle * 0.85;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1150, 32, 24), skyMat);

  // 2. Glowing sunset water & mist canyon floor below the archipelago
  const seaUniforms = {
    uTime: { value: 0 },
  };
  const seaMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: seaUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz * 0.018;
        float wave1 = sin(p.x * 2.3 + uTime * 1.1) * cos(p.y * 1.9 - uTime * 0.8);
        float wave2 = sin((p.x + p.y) * 3.8 - uTime * 1.6);
        float ripple = (wave1 + wave2) * 0.5;

        vec3 deepTeal = vec3(0.06, 0.34, 0.52);
        vec3 brightAqua = vec3(0.14, 0.72, 0.78);
        vec3 sunReflect = vec3(1.00, 0.68, 0.44);

        vec3 col = mix(deepTeal, brightAqua, smoothstep(-0.6, 0.7, ripple));
        float sparkle = smoothstep(0.68, 0.96, ripple);
        col = mix(col, sunReflect, sparkle * 0.55);

        float dist = length(vWorldPos.xz);
        float mist = smoothstep(220.0, 920.0, dist);
        col = mix(col, vec3(1.0, 0.72, 0.52), mist * 0.85);
        float alpha = 1.0 - smoothstep(760.0, 1080.0, dist);

        gl_FragColor = vec4(col, alpha * 0.92);
      }
    `,
  });

  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), seaMat);
  seaMesh.rotation.x = -Math.PI / 2;
  seaMesh.position.y = -32;

  return {
    skyMesh,
    seaMesh,
    update(time: number) {
      skyUniforms.uTime.value = time;
      seaUniforms.uTime.value = time;
    },
  };
}
