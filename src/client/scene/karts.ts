import * as THREE from 'three';
import { PILOTS } from '../../shared/constants.js';
import type { PilotId } from '../../shared/types.js';

export interface KartAnimInput {
  speed: number;
  boostActive: boolean;
  pepperActive: boolean;
  rollTimer: number;
  rollDir: number;
  stunTimer: number;
  jamTimer: number;
  shields: number;
  bankAngle: number;
  pitchAngle: number;
  headingOffset: number;
}

export interface KartVisual {
  pilot: PilotId;
  root: THREE.Group;
  body: THREE.Group;
  leftWingTip: THREE.Object3D;
  rightWingTip: THREE.Object3D;
  muzzleLeft: THREE.Mesh;
  muzzleRight: THREE.Mesh;
  triggerMuzzleFlash(): void;
  update(dt: number, time: number, anim: KartAnimInput): void;
}

interface PilotAnimState {
  speed: number;
  boost: number; // 0..1 smoothed boost/pepper amount
  bank: number;
  stunned: boolean;
}

type PilotAnimator = (time: number, state: PilotAnimState) => void;

const MAX_SHIELD_COUNT = 3;
const ROLL_DURATION_VISUAL = 0.52;

// Shared scratch colors (module-level, never re-allocated per frame)
const FLAME_CYAN = new THREE.Color(0x5ff4ff);
const FLAME_GOLD = new THREE.Color(0xffc53d);
const FLAME_HOT = new THREE.Color(0xfff6e0);
const FLAME_PEPPER = new THREE.Color(0xff7a1a);
const HIT_FLASH = new THREE.Color(0xfff1f1);
const BASE_EMISSIVE = new THREE.Color(0x000000);

// ---------------------------------------------------------------------------
// Procedural canvas textures (generated locally, zero external URLs)
// ---------------------------------------------------------------------------

let softDiscTex: THREE.CanvasTexture | null = null;
function getSoftDiscTexture(): THREE.CanvasTexture {
  if (softDiscTex) return softDiscTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  softDiscTex = new THREE.CanvasTexture(canvas);
  softDiscTex.colorSpace = THREE.SRGBColorSpace;
  return softDiscTex;
}

let shadowTex: THREE.CanvasTexture | null = null;
function getShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(40,24,70,0.55)');
  g.addColorStop(0.6, 'rgba(40,24,70,0.25)');
  g.addColorStop(1, 'rgba(40,24,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(canvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}

/** Diagonal glossy sheen streak used on aviator goggle lenses. */
let sheenTex: THREE.CanvasTexture | null = null;
function getSheenTexture(): THREE.CanvasTexture {
  if (sheenTex) return sheenTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.ellipse(24, 22, 6, 15, 0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(38, 34, 3, 8, 0.6, 0, Math.PI * 2);
  ctx.fill();
  sheenTex = new THREE.CanvasTexture(canvas);
  sheenTex.colorSpace = THREE.SRGBColorSpace;
  return sheenTex;
}

export function createHoverKart(pilot: PilotId): KartVisual {
  const def = PILOTS[pilot];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hullMat = new THREE.MeshStandardMaterial({
    color: def.kartHex,
    roughness: 0.28,
    metalness: 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: def.trimHex,
    roughness: 0.3,
    metalness: 0.18,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xfffbf2,
    roughness: 0.35,
    metalness: 0.08,
  });
  // Deep indigo-violet cockpit upholstery (playful, never black)
  const darkSeatMat = new THREE.MeshStandardMaterial({
    color: 0x3b3470,
    roughness: 0.55,
    metalness: 0.1,
  });
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x5b54a0,
    roughness: 0.32,
    metalness: 0.35,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: def.glowHex,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.3,
    transparent: true,
    opacity: 0.85,
  });

  // Chunky playful rounded hover-kart hull (zero realistic car proportions!)
  const mainPod = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 1.85, 8, 16), hullMat);
  mainPod.rotation.x = Math.PI / 2;
  mainPod.scale.set(1.15, 1.0, 0.72);
  mainPod.position.set(0, 0.42, 0.1);
  body.add(mainPod);

  // Layered fuselage: cream belly plate + twin side accent stripes
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.82, 1.7, 6, 14), whiteMat);
  belly.rotation.x = Math.PI / 2;
  belly.scale.set(1.08, 1.0, 0.42);
  belly.position.set(0, 0.1, 0.05);
  body.add(belly);

  for (const side of [-1, 1] as const) {
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 1.9), trimMat);
    sideStripe.position.set(side * 1.08, 0.5, 0.05);
    body.add(sideStripe);
    const sideStripeThin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 1.6), whiteMat);
    sideStripeThin.position.set(side * 1.1, 0.3, 0.0);
    body.add(sideStripeThin);
  }

  // Bright nose bumper scoop
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.86, 14, 10), trimMat);
  nose.scale.set(1.25, 0.58, 1.15);
  nose.position.set(0, 0.36, 1.48);
  body.add(nose);

  // Glowing nose trim: luminous bumper ring + nose lamp
  const noseGlowMat = new THREE.MeshBasicMaterial({ color: def.glowHex });
  const noseTrim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 6, 20, Math.PI), noseGlowMat);
  noseTrim.rotation.x = Math.PI / 2;
  noseTrim.rotation.z = Math.PI;
  noseTrim.scale.set(1.55, 1.25, 1);
  noseTrim.position.set(0, 0.36, 1.62);
  body.add(noseTrim);

  const noseLamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), noseGlowMat);
  noseLamp.scale.set(1.4, 0.8, 0.7);
  noseLamp.position.set(0, 0.34, 2.36);
  body.add(noseLamp);

  // Racing stripe accent along nose
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 1.35), whiteMat);
  stripe.position.set(0, 0.79, 1.18);
  stripe.rotation.x = 0.18;
  body.add(stripe);

  // Curved clear sky-windscreen
  const windscreen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.88, 0.52, 14, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    visorMat,
  );
  windscreen.position.set(0, 0.96, 0.65);
  windscreen.rotation.x = -0.32;
  body.add(windscreen);

  // Open cockpit rim
  const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.12, 8, 18), whiteMat);
  cockpitRim.rotation.x = Math.PI / 2;
  cockpitRim.position.set(0, 0.76, -0.05);
  body.add(cockpitRim);

  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.62, 0.3, 12), darkSeatMat);
  seat.position.set(0, 0.66, -0.05);
  body.add(seat);

  // Wingtip nav lights (cheerful aviation colors: port coral-red, starboard mint-green)
  const navLeftMat = new THREE.MeshBasicMaterial({ color: 0xff5a7a });
  const navRightMat = new THREE.MeshBasicMaterial({ color: 0x5dffb0 });
  const navGlows: THREE.Sprite[] = [];

  // Swept playful delta air-wings (left & right)
  for (const side of [-1, 1] as const) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 1.25), hullMat);
    wing.position.set(side * 1.55, 0.46, -0.18);
    wing.rotation.y = side * -0.26;
    wing.rotation.z = side * 0.1;
    body.add(wing);

    const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.3), trimMat);
    wingTrim.position.set(side * 1.6, 0.48, 0.32);
    wingTrim.rotation.y = side * -0.26;
    wingTrim.rotation.z = side * 0.1;
    body.add(wingTrim);

    // Upward stylized winglet fin
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.78, 0.95), trimMat);
    fin.position.set(side * 2.52, 0.78, -0.42);
    fin.rotation.z = side * -0.24;
    body.add(fin);

    // Wingtip nav light bulb + soft additive glow sprite
    const navMat = side < 0 ? navRightMat : navLeftMat;
    const navBulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), navMat);
    navBulb.position.set(side * 2.62, 1.2, -0.42);
    body.add(navBulb);
    const navGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftDiscTexture(),
        color: side < 0 ? 0x5dffb0 : 0xff5a7a,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    navGlow.scale.set(0.95, 0.95, 1);
    navGlow.position.copy(navBulb.position);
    body.add(navGlow);
    navGlows.push(navGlow);

    // Wingtip twin plasma blaster cannon
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.15, 10), whiteMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(side * 2.22, 0.38, 0.56);
    body.add(cannon);

    const cannonTip = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.22, 10), glowMat);
    cannonTip.rotation.x = Math.PI / 2;
    cannonTip.position.set(side * 2.22, 0.38, 1.16);
    body.add(cannonTip);
  }

  // Twin vertical tail stabilizers with livery-colored tips
  for (const side of [-1, 1] as const) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.85), whiteMat);
    tail.position.set(side * 0.72, 1.0, -1.25);
    tail.rotation.z = side * -0.28;
    tail.rotation.x = -0.22;
    body.add(tail);
    const tailTip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.5), trimMat);
    tailTip.position.set(side * 0.86, 1.4, -1.36);
    tailTip.rotation.z = side * -0.28;
    tailTip.rotation.x = -0.22;
    body.add(tailTip);
  }

  // Hover repulsor rings underneath with spinning turbine fans (clearly a hover-kart!)
  const repulsorMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
  const fanMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0x67e8f9,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.2,
  });
  const fans: THREE.Group[] = [];
  const repulsorPositions: readonly [number, number, number][] = [
    [-1.05, 0.02, 0.95],
    [1.05, 0.02, 0.95],
    [-1.1, 0.02, -0.95],
    [1.1, 0.02, -0.95],
  ];
  for (const [rx, ry, rz] of repulsorPositions) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.2, 12), trimMat);
    pod.position.set(rx, ry + 0.08, rz);
    body.add(pod);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 6, 14), repulsorMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(rx, ry - 0.02, rz);
    body.add(ring);

    const fan = new THREE.Group();
    fan.position.set(rx, ry - 0.04, rz);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.12), fanMat);
      blade.rotation.y = (b * Math.PI * 2) / 3;
      blade.position.set(Math.cos((b * Math.PI * 2) / 3) * 0.0, 0, 0);
      fan.add(blade);
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), repulsorMat);
    fan.add(hub);
    body.add(fan);
    fans.push(fan);
  }

  // Dual rear turbo jet nozzles & animated thruster flames (outer sheath + hot core)
  const thrusterFlames: THREE.Mesh[] = [];
  const thrusterCores: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x5ff4ff,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nozzleRingMat = new THREE.MeshBasicMaterial({ color: def.glowHex });
  const thrusterGlows: THREE.Sprite[] = [];
  for (const side of [-1, 1] as const) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.65, 12), nozzleMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 0.52, 0.46, -1.48);
    body.add(nozzle);

    const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 6, 14), nozzleRingMat);
    nozzleRing.position.set(side * 0.52, 0.46, -1.8);
    body.add(nozzleRing);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.5, 10), flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(side * 0.52, 0.46, -2.42);
    body.add(flame);
    thrusterFlames.push(flame);

    const core = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.2, 8), flameCoreMat);
    core.rotation.x = -Math.PI / 2;
    core.position.set(side * 0.52, 0.46, -2.3);
    body.add(core);
    thrusterCores.push(core);

    const tg = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftDiscTexture(),
        color: 0x5ff4ff,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    tg.scale.set(1.3, 1.3, 1);
    tg.position.set(side * 0.52, 0.46, -1.95);
    body.add(tg);
    thrusterGlows.push(tg);
  }

  // Wingtip contrail anchors & muzzle flashes
  const leftWingTip = new THREE.Object3D();
  leftWingTip.position.set(2.55, 0.85, -0.82);
  body.add(leftWingTip);

  const rightWingTip = new THREE.Object3D();
  rightWingTip.position.set(-2.55, 0.85, -0.82);
  body.add(rightWingTip);

  const muzzleMat = new THREE.MeshBasicMaterial({
    color: 0xfff59d,
    transparent: true,
    opacity: 0,
  });
  const muzzleLeft = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), muzzleMat);
  muzzleLeft.position.set(-2.22, 0.38, 1.38);
  body.add(muzzleLeft);

  const muzzleRight = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), muzzleMat);
  muzzleRight.position.set(2.22, 0.38, 1.38);
  body.add(muzzleRight);

  // Expressive Animal Pilot in cockpit!
  const pilotAnimators: PilotAnimator[] = [];
  const pilotGroup = buildAnimalPilot(pilot, pilotAnimators);
  pilotGroup.position.set(0, 0.88, -0.05);
  body.add(pilotGroup);
  const pilotBaseY = pilotGroup.position.y;

  // Barrel-Roll deflect shield energy ring
  const barrelShieldMat = new THREE.MeshBasicMaterial({
    color: 0x64ffda,
    transparent: true,
    opacity: 0,
    wireframe: false,
    side: THREE.DoubleSide,
  });
  const barrelShield = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.16, 10, 28), barrelShieldMat);
  barrelShield.rotation.y = Math.PI / 2;
  barrelShield.position.set(0, 0.72, 0.1);
  body.add(barrelShield);

  const barrelAuraMat = new THREE.MeshBasicMaterial({
    color: 0xffe082,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const barrelAura = new THREE.Mesh(new THREE.SphereGeometry(2.55, 16, 12), barrelAuraMat);
  barrelAura.position.set(0, 0.72, 0.1);
  body.add(barrelAura);

  // Barrel-roll spiral swoosh: 3 bright arc ribbons that sweep around the kart
  const swooshGroup = new THREE.Group();
  swooshGroup.position.set(0, 0.72, 0.1);
  const swooshMats: THREE.MeshBasicMaterial[] = [];
  const swooshColors = [0xffffff, 0x7df9ff, 0xffe066];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.MeshBasicMaterial({
      color: swooshColors[i]!,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(2.95 + i * 0.22, 0.09 - i * 0.015, 6, 24, Math.PI * 0.85), m);
    // Torus lies in the XY plane = across the kart (forward is +Z), so the arc rings the roll axis
    arc.rotation.z = (i * Math.PI * 2) / 3;
    swooshGroup.add(arc);
    swooshMats.push(m);
  }
  swooshGroup.visible = false;
  body.add(swooshGroup);

  // Shield bubble (visible while the racer still holds shields) with shimmer
  const shieldBubbleMat = new THREE.MeshBasicMaterial({
    color: 0x8ff7ff,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldBubble = new THREE.Mesh(new THREE.SphereGeometry(2.75, 18, 12), shieldBubbleMat);
  shieldBubble.scale.set(1.05, 0.78, 1.2);
  shieldBubble.position.set(0, 0.7, 0.05);
  shieldBubble.visible = false;
  body.add(shieldBubble);

  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: 0xd8fbff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldRing = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.05, 6, 32), shieldRingMat);
  shieldRing.rotation.x = Math.PI / 2;
  shieldRing.position.set(0, 0.35, 0.05);
  shieldRing.visible = false;
  body.add(shieldRing);

  // Sticky Jam splat overlay (hidden unless hit by Jam Cloud)
  const jamGroup = new THREE.Group();
  const jamMat = new THREE.MeshStandardMaterial({
    color: 0xa855f7,
    emissive: 0x7e22ce,
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  for (let i = 0; i < 5; i++) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.32 + (i % 2) * 0.14, 10, 8), jamMat);
    blob.position.set(Math.sin(i * 1.4) * 0.9, 0.65 + (i % 3) * 0.28, Math.cos(i * 1.8) * 0.8);
    jamGroup.add(blob);
  }
  jamGroup.visible = false;
  body.add(jamGroup);

  // Under-kart hover glow disc + soft contact shadow (attached to root: stays level)
  const hoverGlowMat = new THREE.MeshBasicMaterial({
    map: getSoftDiscTexture(),
    color: def.glowHex,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hoverGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 6.2), hoverGlowMat);
  hoverGlow.rotation.x = -Math.PI / 2;
  hoverGlow.position.set(0, -0.32, 0);
  root.add(hoverGlow);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 6.8),
    new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -0.36, 0);
  root.add(shadow);

  // Stun stars: three little gold stars orbiting above the pilot while stunned
  const starsGroup = new THREE.Group();
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffe14d });
  const starGeo = new THREE.OctahedronGeometry(0.17, 0);
  for (let i = 0; i < 3; i++) {
    const star = new THREE.Mesh(starGeo, starMat);
    star.scale.set(1, 1, 0.45);
    starsGroup.add(star);
  }
  starsGroup.position.set(0, 2.55, -0.05);
  starsGroup.visible = false;
  body.add(starsGroup);

  // Flashable livery materials (hit flash / shield-loss flash)
  const flashMats = [hullMat, trimMat];

  let muzzleFlashTimer = 0;
  let prevStun = 0;
  let prevShields = -1;
  let hitFlash = 0;
  let boostBlend = 0;
  let bobY = 0;
  let bobVel = 0;
  let squash = 0;
  let squashVel = 0;
  let prevBoost = false;

  return {
    pilot,
    root,
    body,
    leftWingTip,
    rightWingTip,
    muzzleLeft,
    muzzleRight,
    triggerMuzzleFlash() {
      muzzleFlashTimer = 0.12;
    },
    update(dt: number, time: number, anim: KartAnimInput) {
      const boosting = anim.boostActive || anim.pepperActive;
      const speedNorm = Math.max(0.25, Math.min(2.2, anim.speed / 65));

      // Boost kick: small squash pop when boost starts
      if (boosting && !prevBoost) {
        squashVel += 3.2;
      }
      prevBoost = boosting;
      boostBlend += ((boosting ? 1 : 0) - boostBlend) * Math.min(1, dt * 9);

      // Springy hover bob (damped spring follows a sine target; punchier at speed)
      const bobTarget = Math.sin(time * 4.2) * (0.12 + speedNorm * 0.03) + boostBlend * 0.06;
      const bobAcc = (bobTarget - bobY) * 120 - bobVel * 14;
      bobVel += bobAcc * dt;
      bobY += bobVel * dt;
      body.position.y = bobY;

      // Squash & stretch spring (stretch on boost, squash on stun)
      const squashTarget = boostBlend * 0.06 - (anim.stunTimer > 0 ? 0.08 : 0);
      const sqAcc = (squashTarget - squash) * 160 - squashVel * 12;
      squashVel += sqAcc * dt;
      squash += squashVel * dt;
      body.scale.set(1 - squash * 0.6, 1 - squash * 0.6, 1 + squash);

      // Barrel Roll 360 spin + deflect shield pop + spiral swoosh
      let extraRoll = 0;
      if (anim.rollTimer > 0) {
        const progress = 1 - anim.rollTimer / ROLL_DURATION_VISUAL;
        extraRoll = anim.rollDir * progress * Math.PI * 2;
        barrelShieldMat.opacity = 0.88;
        barrelAuraMat.opacity = 0.24;
        barrelShield.rotation.z = time * 12;
        swooshGroup.visible = true;
        swooshGroup.rotation.z = anim.rollDir * progress * Math.PI * 4 + time * 2;
        const fade = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI);
        for (const m of swooshMats) m.opacity = 0.35 + fade * 0.6;
      } else {
        barrelShieldMat.opacity = 0;
        barrelAuraMat.opacity = 0;
        if (swooshGroup.visible) {
          swooshGroup.visible = false;
          for (const m of swooshMats) m.opacity = 0;
        }
      }

      // Stun hitstop-feel comedic wobble
      let stunYaw = 0;
      let stunRoll = 0;
      if (anim.stunTimer > 0) {
        stunYaw = anim.stunTimer * 14;
        stunRoll = Math.sin(time * 32) * 0.42;
      }

      // Hit flash: trigger on stun start or shield loss, then decay
      if (anim.stunTimer > prevStun + 0.001 || (prevShields >= 0 && anim.shields < prevShields)) {
        hitFlash = 1;
        squashVel -= 2.4;
      }
      prevStun = anim.stunTimer;
      prevShields = anim.shields;
      if (hitFlash > 0) {
        hitFlash = Math.max(0, hitFlash - dt * 3.2);
        const blink = hitFlash * (0.55 + 0.45 * Math.sin(time * 40));
        for (const m of flashMats) {
          m.emissive.copy(BASE_EMISSIVE).lerp(HIT_FLASH, Math.max(0, blink) * 0.85);
        }
      } else if (flashMats[0]!.emissive.r !== 0 || flashMats[0]!.emissive.g !== 0) {
        for (const m of flashMats) m.emissive.copy(BASE_EMISSIVE);
      }

      body.rotation.set(
        -anim.pitchAngle - boostBlend * 0.05,
        -anim.headingOffset + stunYaw,
        anim.bankAngle + extraRoll + stunRoll,
      );

      // Thruster flames: cyan cruising -> gold boost -> white-hot pepper overdrive
      const flicker = Math.sin(time * 38) * 0.14 + Math.sin(time * 61) * 0.06;
      const flameScale =
        (anim.pepperActive ? 2.35 : anim.boostActive ? 1.8 : speedNorm * 0.9 + 0.1) + flicker;
      if (anim.pepperActive) {
        flameMat.color.copy(FLAME_HOT).lerp(FLAME_PEPPER, 0.35 + 0.25 * Math.sin(time * 30));
      } else if (anim.boostActive) {
        flameMat.color.copy(FLAME_CYAN).lerp(FLAME_GOLD, 0.55 + boostBlend * 0.45);
      } else {
        flameMat.color.copy(FLAME_CYAN);
      }
      const flameWidth = anim.pepperActive ? 1.25 : anim.boostActive ? 1.12 : 1;
      for (let i = 0; i < thrusterFlames.length; i++) {
        const flame = thrusterFlames[i]!;
        const fs = Math.max(0.2, flameScale * (i === 0 ? 1 : 0.96));
        flame.scale.set(flameWidth, fs, flameWidth);
        flame.position.z = -1.78 - fs * 0.72;
        const core = thrusterCores[i]!;
        const cs = Math.max(0.15, fs * 0.7);
        core.scale.set(flameWidth, cs, flameWidth);
        core.position.z = -1.78 - cs * 0.6;
        const tg = thrusterGlows[i]!;
        const gs = 1.1 + fs * 0.55;
        tg.scale.set(gs, gs, 1);
        (tg.material as THREE.SpriteMaterial).color.copy(flameMat.color);
        (tg.material as THREE.SpriteMaterial).opacity = 0.4 + boostBlend * 0.45;
      }

      // Spinning hover turbine fans + pulsing repulsor glow
      const fanSpeed = 14 + speedNorm * 22 + boostBlend * 20;
      for (let i = 0; i < fans.length; i++) {
        fans[i]!.rotation.y += dt * fanSpeed * (i % 2 === 0 ? 1 : -1);
      }
      repulsorMat.color.setHex(boosting ? 0xb8fbff : 0x67e8f9);
      hoverGlowMat.opacity = 0.42 + Math.sin(time * 5.5) * 0.08 + boostBlend * 0.3;
      const hgScale = 1 + Math.sin(time * 5.5) * 0.04 + boostBlend * 0.12;
      hoverGlow.scale.set(hgScale, hgScale, 1);

      // Wingtip nav lights: gentle blink
      const blinkL = 0.55 + 0.45 * Math.max(0, Math.sin(time * 3.2));
      (navGlows[0]!.material as THREE.SpriteMaterial).opacity = 0.35 + blinkL * 0.6;
      (navGlows[1]!.material as THREE.SpriteMaterial).opacity = 0.35 + blinkL * 0.6;

      // Shield bubble shimmer while shields remain
      const hasShield = anim.shields > 0 && anim.rollTimer <= 0;
      shieldBubble.visible = hasShield;
      shieldRing.visible = hasShield;
      if (hasShield) {
        const strength = Math.min(1, anim.shields / MAX_SHIELD_COUNT);
        shieldBubbleMat.opacity = 0.05 + strength * 0.06 + Math.sin(time * 3.1) * 0.025;
        shieldRingMat.opacity = 0.25 + Math.sin(time * 4.3) * 0.15;
        shieldRing.rotation.z = time * 1.6;
        const bs = 1 + Math.sin(time * 2.7) * 0.02;
        shieldBubble.scale.set(1.05 * bs, 0.78 * bs, 1.2 * bs);
      }

      // Stun stars orbit
      starsGroup.visible = anim.stunTimer > 0;
      if (starsGroup.visible) {
        starsGroup.rotation.y = time * 7;
        for (let i = 0; i < starsGroup.children.length; i++) {
          const st = starsGroup.children[i]!;
          const a = (i * Math.PI * 2) / 3;
          st.position.set(Math.cos(a) * 0.62, Math.sin(time * 9 + i) * 0.08, Math.sin(a) * 0.62);
          st.rotation.y = time * 5;
        }
      }

      // Muzzle flash fade
      if (muzzleFlashTimer > 0) {
        muzzleFlashTimer = Math.max(0, muzzleFlashTimer - dt);
        muzzleMat.opacity = (muzzleFlashTimer / 0.12) * 0.95;
        const s = 0.8 + (muzzleFlashTimer / 0.12) * 0.7;
        muzzleLeft.scale.setScalar(s);
        muzzleRight.scale.setScalar(s);
      } else {
        muzzleMat.opacity = 0;
      }

      // Sticky jam overlay
      jamGroup.visible = anim.jamTimer > 0;
      if (jamGroup.visible) {
        jamGroup.rotation.y = Math.sin(time * 9) * 0.12;
      }

      // Pilot charm: head bob + lean into banking
      pilotGroup.position.y = pilotBaseY + Math.sin(time * 6.5) * 0.025 + boostBlend * 0.03;
      pilotGroup.rotation.z = -anim.bankAngle * 0.35;
      pilotGroup.rotation.x = boostBlend * -0.12 + (anim.stunTimer > 0 ? Math.sin(time * 20) * 0.15 : 0);

      const pState: PilotAnimState = {
        speed: speedNorm,
        boost: boostBlend,
        bank: anim.bankAngle,
        stunned: anim.stunTimer > 0,
      };
      for (const fn of pilotAnimators) {
        fn(time, pState);
      }
    },
  };
}

function buildAnimalPilot(
  pilot: PilotId,
  animators: PilotAnimator[],
): THREE.Group {
  const g = new THREE.Group();
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1b1930, roughness: 0.2 });
  const eyeHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new THREE.MeshBasicMaterial({
    color: 0xff8fa3,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const addCuteEyes = (y: number, z: number, spacing: number, size = 0.085) => {
    for (const side of [-1, 1] as const) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), eyeMat);
      eye.position.set(side * spacing, y, z);
      g.add(eye);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(size * 0.38, 6, 6), eyeHighlightMat);
      glint.position.set(side * spacing + side * 0.02, y + 0.028, z + size * 0.75);
      g.add(glint);
    }
  };

  const addBlush = (y: number, z: number, spacing: number) => {
    for (const side of [-1, 1] as const) {
      const b = new THREE.Mesh(new THREE.CircleGeometry(0.075, 10), blushMat);
      b.position.set(side * spacing, y, z);
      b.rotation.y = side * 0.55;
      g.add(b);
    }
  };

  /** Oversized cute aviator goggles with tinted lenses + glossy sheen. */
  const addAviatorGoggles = (
    y: number,
    z: number,
    spacing: number,
    lensColor: number,
    lensEmissive: number,
    strapColor: number,
    radius = 0.2,
  ) => {
    const strapMat = new THREE.MeshStandardMaterial({ color: strapColor, roughness: 0.55 });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xc98a4b,
      roughness: 0.4,
      metalness: 0.15,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xffd98a,
      roughness: 0.25,
      metalness: 0.45,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: lensColor,
      emissive: lensEmissive,
      emissiveIntensity: 0.55,
      roughness: 0.08,
      metalness: 0.35,
    });
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.05, 6, 18), strapMat);
    strap.rotation.x = Math.PI / 2;
    strap.position.set(0, y, 0.12);
    g.add(strap);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(spacing * 0.9, 0.05, 0.05), rimMat);
    bridge.position.set(0, y + 0.02, z + 0.03);
    g.add(bridge);

    for (const side of [-1, 1] as const) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, 0.1, 14), frameMat);
      cup.rotation.x = Math.PI / 2;
      cup.position.set(side * spacing, y, z - 0.03);
      g.add(cup);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.04, 8, 16), rimMat);
      rim.position.set(side * spacing, y, z + 0.03);
      g.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.86, 16), lensMat);
      lens.position.set(side * spacing, y, z + 0.035);
      g.add(lens);
      const sheen = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 1.6, radius * 1.6),
        new THREE.MeshBasicMaterial({
          map: getSheenTexture(),
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      sheen.position.set(side * spacing, y, z + 0.045);
      g.add(sheen);
    }
  };

  /** Multi-segment fluttering scarf reacting to speed, boost and banking. */
  const addFlutterScarf = (mainColor: number, accentColor: number, y: number) => {
    const scarfMat = new THREE.MeshStandardMaterial({
      color: mainColor,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const scarfAccentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 8, 16), scarfMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, y, 0.04);
    g.add(collar);
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), scarfAccentMat);
    knot.position.set(0.12, y - 0.04, -0.38);
    g.add(knot);

    const segCount = 4;
    const segs: THREE.Mesh[] = [];
    for (let i = 0; i < segCount; i++) {
      const pivot = new THREE.Mesh(
        new THREE.BoxGeometry(0.32 - i * 0.045, 0.06, 0.38),
        i % 2 === 1 ? scarfAccentMat : scarfMat,
      );
      pivot.position.set(0.14, y + i * 0.03, -0.5 - i * 0.34);
      g.add(pivot);
      segs.push(pivot);
    }
    animators.push((time, st) => {
      const freq = 8 + st.speed * 6 + st.boost * 6;
      const amp = 0.22 + st.speed * 0.08 + st.boost * 0.18;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]!;
        const k = i / segs.length;
        s.rotation.x = Math.sin(time * freq - i * 1.05) * amp * (0.6 + k);
        s.rotation.z = Math.cos(time * freq * 0.8 - i * 0.9) * 0.18 * (0.5 + k) - st.bank * (0.4 + k);
        s.rotation.y = Math.sin(time * freq * 0.6 - i) * 0.16 - st.bank * 0.5;
        s.position.y = y + 0.02 + i * 0.035 + Math.sin(time * freq - i * 1.2) * (0.05 + k * 0.09) + st.boost * 0.08 * k;
        s.position.x = 0.14 - st.bank * (0.25 + k * 0.6);
      }
    });
  };

  if (pilot === 'capy') {
    // Capybara: chill warm-brown rounded snout, oversized aviator goggles,
    // flapping coral-gold scarf and the signature tiny yuzu fruit on top!
    const furMat = new THREE.MeshStandardMaterial({ color: 0xb67a4e, roughness: 0.65 });
    const snoutMat = new THREE.MeshStandardMaterial({ color: 0x8f5b38, roughness: 0.68 });
    const innerEarMat = new THREE.MeshStandardMaterial({ color: 0xe8a98a, roughness: 0.6 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x4a2c22, roughness: 0.35 });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 12), furMat);
    torso.scale.set(1.0, 0.9, 0.95);
    torso.position.set(0, 0.15, 0);
    g.add(torso);

    // Rounded head (soft boxy capybara silhouette via scaled sphere)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), furMat);
    head.scale.set(0.86, 0.78, 1.02);
    head.position.set(0, 0.78, 0.12);
    g.add(head);

    // Rounded chunky snout + nostrils + tiny buck teeth
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), snoutMat);
    snout.scale.set(0.95, 0.72, 0.8);
    snout.position.set(0, 0.66, 0.62);
    g.add(snout);
    for (const side of [-1, 1] as const) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), noseMat);
      nostril.scale.set(1, 1.4, 0.6);
      nostril.position.set(side * 0.1, 0.7, 0.9);
      g.add(nostril);
    }
    const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.03), eyeHighlightMat);
    teeth.position.set(0, 0.49, 0.86);
    g.add(teeth);

    // Cute rounded ears on pivots (wiggle; pin back on boost)
    const ears: THREE.Group[] = [];
    for (const side of [-1, 1] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.34, 1.02, -0.12);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), furMat);
      ear.scale.set(1, 1.05, 0.55);
      ear.position.set(0, 0.1, 0);
      pivot.add(ear);
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), innerEarMat);
      inner.scale.set(1, 1.05, 0.3);
      inner.position.set(0, 0.1, 0.06);
      pivot.add(inner);
      g.add(pivot);
      ears.push(pivot);
    }
    animators.push((time, st) => {
      const wig = Math.sin(time * (7 + st.speed * 5)) * 0.12;
      const pin = st.boost * 0.75 + Math.min(0.35, st.speed * 0.12);
      ears[0]!.rotation.x = -pin + wig;
      ears[1]!.rotation.x = -pin - wig * 0.8;
      ears[0]!.rotation.z = 0.18 + wig * 0.5 + st.boost * 0.2;
      ears[1]!.rotation.z = -0.18 - wig * 0.5 - st.boost * 0.2;
      if (st.stunned) {
        ears[0]!.rotation.z = 0.9;
        ears[1]!.rotation.z = -0.9;
      }
    });

    addAviatorGoggles(1.0, 0.5, 0.21, 0x38d9f5, 0x0ea5e9, 0x6b4226, 0.2);

    addCuteEyes(0.74, 0.6, 0.27, 0.07);
    addBlush(0.62, 0.66, 0.36);

    // Tiny orange yuzu fruit with a green leaf perched on the head
    const yuzuMat = new THREE.MeshStandardMaterial({
      color: 0xffa726,
      emissive: 0xff8f00,
      emissiveIntensity: 0.18,
      roughness: 0.45,
    });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4caf50, roughness: 0.5 });
    const yuzuGroup = new THREE.Group();
    yuzuGroup.position.set(0.02, 1.2, 0.02);
    const yuzu = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), yuzuMat);
    yuzu.scale.set(1.05, 0.9, 1.0);
    yuzuGroup.add(yuzu);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), leafMat);
    leaf.scale.set(1.6, 0.25, 0.7);
    leaf.position.set(0.1, 0.19, 0);
    leaf.rotation.z = 0.4;
    yuzuGroup.add(leaf);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.08, 5), leafMat);
    stem.position.set(0, 0.19, 0);
    yuzuGroup.add(stem);
    g.add(yuzuGroup);
    animators.push((time, st) => {
      yuzuGroup.rotation.z = Math.sin(time * (6 + st.speed * 4)) * (0.08 + st.boost * 0.12) - st.bank * 0.4;
      yuzuGroup.position.y = 1.2 + Math.abs(Math.sin(time * (6 + st.speed * 4))) * 0.03 * (1 + st.boost);
    });

    addFlutterScarf(0xff5722, 0xffd54f, 0.42);
  } else if (pilot === 'axol') {
    // Axolotl: pastel pink body + glowing neon gill fins + tinted goggles!
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffb3d9, roughness: 0.38 });
    const gillMat = new THREE.MeshStandardMaterial({
      color: 0xff3d9a,
      emissive: 0xff1e8e,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.54, 14, 12), skinMat);
    torso.position.set(0, 0.16, 0);
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.54, 16, 12), skinMat);
    head.scale.set(1.18, 0.92, 1.0);
    head.position.set(0, 0.76, 0.08);
    g.add(head);

    addCuteEyes(0.79, 0.56, 0.25, 0.09);
    addBlush(0.68, 0.58, 0.42);
    addAviatorGoggles(1.12, 0.28, 0.2, 0xffd166, 0xff9f1c, 0x7a3b6b, 0.17);

    // 6 glowing symmetrical gill fins
    const gills: THREE.Mesh[] = [];
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 3; i++) {
        const gill = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.36, 6, 8), gillMat);
        const angle = (i - 1) * 0.42;
        gill.position.set(side * 0.68, 0.78 + angle * 0.38, -0.02);
        gill.rotation.z = side * (Math.PI * 0.42 - angle * 0.6);
        g.add(gill);
        gills.push(gill);
      }
    }
    animators.push((time, st) => {
      gillMat.emissiveIntensity = 0.6 + Math.sin(time * 5.5) * 0.35 + st.boost * 0.5;
      for (let i = 0; i < gills.length; i++) {
        const gill = gills[i]!;
        const side = i < 3 ? -1 : 1;
        const idx = i % 3;
        const base = side * (Math.PI * 0.42 - (idx - 1) * 0.25);
        gill.rotation.z = base + Math.sin(time * (6 + st.speed * 4) + idx) * 0.16 - side * st.boost * 0.35;
      }
    });

    addFlutterScarf(0x00d9c0, 0xfff3c4, 0.42);
  } else if (pilot === 'tuco') {
    // Toucan: glossy deep-teal plumage, oversized tropical gold-orange beak crest,
    // racing-stripe helmet cap so the livery reads at a glance.
    const featherMat = new THREE.MeshStandardMaterial({ color: 0x1f5f6b, roughness: 0.4 });
    const chestMat = new THREE.MeshStandardMaterial({ color: 0xffeb3b, roughness: 0.4 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xff8f00, roughness: 0.28 });
    const beakTipMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.3 });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.54, 14, 12), featherMat);
    torso.position.set(0, 0.16, 0);
    g.add(torso);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), chestMat);
    chest.position.set(0, 0.24, 0.24);
    g.add(chest);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), featherMat);
    head.position.set(0, 0.78, 0.04);
    g.add(head);

    // Oversized colorful toucan beak!
    const beakGroup = new THREE.Group();
    beakGroup.position.set(0, 0.76, 0.42);
    const beakBase = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), beakMat);
    beakBase.scale.set(0.75, 0.85, 1.45);
    beakBase.position.set(0, 0, 0.26);
    beakGroup.add(beakBase);
    const beakTip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.46, 10), beakTipMat);
    beakTip.rotation.x = Math.PI / 2;
    beakTip.position.set(0, -0.02, 0.76);
    beakGroup.add(beakTip);
    g.add(beakGroup);

    // Racing-stripe helmet cap (emerald with cream stripe)
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.3 });
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.47, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42),
      helmetMat,
    );
    helmet.position.set(0, 0.82, 0.02);
    g.add(helmet);
    const helmetStripe = new THREE.Mesh(
      new THREE.SphereGeometry(0.478, 14, 8, Math.PI * 0.44, Math.PI * 0.12, 0, Math.PI * 0.42),
      eyeHighlightMat,
    );
    helmetStripe.position.copy(helmet.position);
    g.add(helmetStripe);

    // Tropical crest feathers on top of head
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 6), chestMat);
    crest.position.set(0, 1.36, -0.1);
    crest.rotation.x = -0.35;
    g.add(crest);

    addCuteEyes(0.84, 0.42, 0.24, 0.085);
    addAviatorGoggles(0.98, 0.36, 0.21, 0x7df9ff, 0x00bcd4, 0x2f6b4f, 0.15);

    animators.push((time, st) => {
      crest.rotation.x = -0.35 + Math.sin(time * (7 + st.speed * 5)) * 0.18 - st.boost * 0.5;
      beakGroup.rotation.x = Math.sin(time * 4.5) * 0.05;
    });

    addFlutterScarf(0xff6d00, 0xfff59d, 0.42);
  } else {
    // Shiba Inu: golden-tan head, cream cheeks, red rally bandana, tall bouncing ears!
    const shibaMat = new THREE.MeshStandardMaterial({ color: 0xe69f45, roughness: 0.52 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.55 });
    const bandanaMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.54, 14, 12), shibaMat);
    torso.position.set(0, 0.15, 0);
    g.add(torso);

    const bandana = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 8, 16), bandanaMat);
    bandana.rotation.x = Math.PI / 2;
    bandana.position.set(0, 0.42, 0.04);
    g.add(bandana);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), shibaMat);
    head.scale.set(1.08, 0.96, 1.0);
    head.position.set(0, 0.78, 0.06);
    g.add(head);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), creamMat);
    muzzle.scale.set(1.18, 0.8, 0.95);
    muzzle.position.set(0, 0.68, 0.44);
    g.add(muzzle);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), eyeMat);
    nose.position.set(0, 0.74, 0.72);
    g.add(nose);

    addCuteEyes(0.84, 0.49, 0.22, 0.085);
    addBlush(0.72, 0.5, 0.36);

    // Racing-stripe helmet (sky blue with white stripe) sitting between the ears
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3 });
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.36),
      helmetMat,
    );
    helmet.scale.set(1.08, 1.0, 1.0);
    helmet.position.set(0, 0.84, 0.04);
    g.add(helmet);
    const helmetStripe = new THREE.Mesh(
      new THREE.SphereGeometry(0.508, 14, 8, Math.PI * 0.44, Math.PI * 0.12, 0, Math.PI * 0.36),
      eyeHighlightMat,
    );
    helmetStripe.scale.copy(helmet.scale);
    helmetStripe.position.copy(helmet.position);
    g.add(helmetStripe);

    addAviatorGoggles(1.02, 0.36, 0.2, 0xffb74d, 0xff8f00, 0x8d5524, 0.15);

    const ears: THREE.Mesh[] = [];
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.46, 4), shibaMat);
      ear.position.set(side * 0.34, 1.24, 0.02);
      ear.rotation.z = side * -0.22;
      g.add(ear);
      ears.push(ear);
    }

    animators.push((time, st) => {
      const bounce = Math.sin(time * (8 + st.speed * 6)) * 0.14;
      const pin = st.boost * 0.6;
      ears[0]!.rotation.z = 0.22 + bounce;
      ears[1]!.rotation.z = -0.22 - bounce;
      ears[0]!.rotation.x = Math.cos(time * 7) * 0.12 - pin;
      ears[1]!.rotation.x = Math.cos(time * 7 + 0.4) * 0.12 - pin;
    });

    addFlutterScarf(0xef4444, 0xfff3c4, 0.36);
  }

  return g;
}
