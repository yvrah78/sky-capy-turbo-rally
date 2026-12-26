import * as THREE from 'three';
import { DEFAULT_TRACK, SkyTrack } from '../../shared/track.js';
import type { HazardState, ProjectileState } from '../../shared/types.js';
import { createGlowSpriteTexture } from './textures.js';

type ParticleKind = 'spark' | 'confetti' | 'glow' | 'streak' | 'star';

interface BurstParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  kind: ParticleKind;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
  stretch: number; // >0: elongate along velocity (speed streaks)
  fade: boolean; // fade opacity with life
  hueCycle: number; // >0: rainbow hue cycling speed
  hue: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
  vertical: boolean;
}

interface ContrailPair {
  leftLine: THREE.Line;
  rightLine: THREE.Line;
  leftRibbon: THREE.Mesh;
  rightRibbon: THREE.Mesh;
  leftPts: Float32Array;
  rightPts: Float32Array;
  leftRibbonPos: Float32Array;
  rightRibbonPos: Float32Array;
  initialized: boolean;
  wasBoosting: boolean;
  prevMid: THREE.Vector3;
  prevAxis: THREE.Vector3;
  hasPrev: boolean;
  rollCooldown: number;
  boostPulse: number;
}

interface ProjectileVisual {
  group: THREE.Group;
  kind: 'bolt' | 'coconut';
  trail: THREE.Line;
  trailPts: Float32Array;
  trailInit: boolean;
  prevPos: THREE.Vector3;
  glow: THREE.Sprite | null;
}

const TRAIL_LEN = 18;
const RIBBON_VERTS = TRAIL_LEN * 2;
const PROJ_TRAIL_LEN = 9;
const MAX_PARTICLES = 420;
const MAX_SHOCKWAVES = 40;
const AIR_MOTES = 56;
const CONFETTI_COLORS = [0xff5e7e, 0xffd166, 0x06d6a0, 0x38bdf8, 0xc084fc, 0xff8a65];

// Drift tier palette: 1 = cyan-blue, 2 = fiery amber-orange, 3+ = magenta/gold rainbow
const DRIFT_T1 = [0x38d9ff, 0x5aa9ff, 0x9bf6ff];
const DRIFT_T2 = [0xff8a1f, 0xffb02e, 0xff5e1a];
const DRIFT_T3 = [0xff3df0, 0xffd23d, 0xff6ad5, 0xfff07a, 0xc04dff];

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _color = new THREE.Color();
const _zAxis = new THREE.Vector3(0, 0, 1);

export class RaceVfx {
  readonly root = new THREE.Group();
  private readonly track: SkyTrack;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly starTex: THREE.CanvasTexture;

  private readonly particles: BurstParticle[] = [];
  private readonly particlePool: Record<ParticleKind, THREE.Mesh[]> = {
    spark: [],
    confetti: [],
    glow: [],
    streak: [],
    star: [],
  };
  private readonly shockwaves: ShockwaveRing[] = [];
  private readonly shockPool: ShockwaveRing[] = [];
  private readonly projectileMeshes = new Map<string, ProjectileVisual>();
  private readonly projectilePool: Record<'bolt' | 'coconut', ProjectileVisual[]> = {
    bolt: [],
    coconut: [],
  };
  private readonly hazardMeshes = new Map<string, THREE.Group>();
  private readonly hazardPool: THREE.Group[] = [];
  private readonly contrails = new Map<string, ContrailPair>();

  private readonly sparkGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  private readonly confettiGeo = new THREE.PlaneGeometry(0.65, 0.42);
  private readonly glowGeo = new THREE.PlaneGeometry(1, 1);
  private readonly streakGeo = new THREE.BoxGeometry(0.12, 0.12, 1.0);
  private readonly starGeo: THREE.BufferGeometry;
  private readonly shockGeo = new THREE.TorusGeometry(1.0, 0.14, 8, 32);
  private readonly haloGeo = new THREE.TorusGeometry(1.0, 0.05, 6, 32);

  // Speed-lines / air-motes: one pooled LineSegments streaking past the chase camera
  private readonly moteLines: THREE.LineSegments;
  private readonly motePos: Float32Array;
  private readonly moteCol: Float32Array;
  private readonly moteState: Float32Array; // per mote: angle, radius, z, speed
  private moteIntensity = 0;
  private speedFocus: THREE.Vector3 | null = null;
  private speedFocusDir = new THREE.Vector3(0, 0, 1);
  private clock = 0;

  constructor(track: SkyTrack = DEFAULT_TRACK) {
    this.track = track;
    this.glowTex = createGlowSpriteTexture();
    this.starTex = createStarTexture();
    this.starGeo = createStarGeometry();

    // Air motes
    this.motePos = new Float32Array(AIR_MOTES * 2 * 3);
    this.moteCol = new Float32Array(AIR_MOTES * 2 * 3);
    this.moteState = new Float32Array(AIR_MOTES * 4);
    for (let i = 0; i < AIR_MOTES; i++) this.resetMote(i, Math.random());
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(this.motePos, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(this.moteCol, 3));
    this.moteLines = new THREE.LineSegments(
      moteGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.moteLines.frustumCulled = false;
    this.moteLines.visible = false;
    this.root.add(this.moteLines);
  }

  // -------------------------------------------------------------------------
  // Pooling helpers
  // -------------------------------------------------------------------------

  private acquireParticle(kind: ParticleKind): BurstParticle | null {
    if (this.particles.length >= MAX_PARTICLES) return null;
    let mesh = this.particlePool[kind].pop();
    if (!mesh) {
      const geo =
        kind === 'spark'
          ? this.sparkGeo
          : kind === 'confetti'
            ? this.confettiGeo
            : kind === 'streak'
              ? this.streakGeo
              : kind === 'star'
                ? this.starGeo
                : this.glowGeo;
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: kind === 'glow',
        blending: kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: kind !== 'glow',
      });
      if (kind === 'glow') {
        mat.map = this.glowTex;
      }
      mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
    }
    mesh.visible = true;
    mesh.rotation.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    this.root.add(mesh);
    const p: BurstParticle = {
      mesh,
      mat: mesh.material as THREE.MeshBasicMaterial,
      kind,
      vel: new THREE.Vector3(),
      rotVel: new THREE.Vector3(),
      life: 0.5,
      maxLife: 0.5,
      gravity: 0,
      baseScale: 1,
      stretch: 0,
      fade: kind === 'glow',
      hueCycle: 0,
      hue: 0,
    };
    p.mat.opacity = 1;
    this.particles.push(p);
    return p;
  }

  private releaseParticle(index: number): void {
    const p = this.particles[index]!;
    this.root.remove(p.mesh);
    p.mesh.visible = false;
    this.particlePool[p.kind].push(p.mesh);
    const last = this.particles.length - 1;
    if (index !== last) this.particles[index] = this.particles[last]!;
    this.particles.pop();
  }

  private acquireShock(vertical: boolean): ShockwaveRing | null {
    if (this.shockwaves.length >= MAX_SHOCKWAVES) return null;
    let s = this.shockPool.pop();
    if (!s) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.shockGeo, mat);
      mesh.frustumCulled = false;
      s = { mesh, mat, life: 0, maxLife: 1, maxScale: 1, vertical: false };
    }
    s.mesh.geometry = vertical ? this.haloGeo : this.shockGeo;
    s.vertical = vertical;
    s.mesh.visible = true;
    this.root.add(s.mesh);
    this.shockwaves.push(s);
    return s;
  }

  // -------------------------------------------------------------------------
  // Public spawn API (signatures unchanged)
  // -------------------------------------------------------------------------

  spawnImpactBurst(pos: THREE.Vector3, colorHex: number, count = 16, speed = 20): void {
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle('spark');
      if (!p) break;
      p.mesh.position.copy(pos);
      p.mat.color.setHex(colorHex);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI;
      const spd = speed * (0.45 + Math.random() * 0.8);
      p.vel.set(
        Math.cos(theta) * Math.cos(phi) * spd,
        Math.sin(phi) * spd + 4,
        Math.sin(theta) * Math.cos(phi) * spd,
      );
      p.rotVel.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);
      p.life = 0.48 + Math.random() * 0.25;
      p.maxLife = 0.72;
      p.gravity = 16;
      p.baseScale = 1;
      p.stretch = 0;
      p.fade = false;
      p.hueCycle = 0;
    }

    // Juicy starburst: central flash + a few spinning stars + an expanding ring
    const flash = this.acquireParticle('glow');
    if (flash) {
      flash.mesh.position.copy(pos);
      flash.mat.color.setHex(0xffffff);
      flash.vel.set(0, 0, 0);
      flash.rotVel.set(0, 0, 0);
      flash.life = 0.22;
      flash.maxLife = 0.22;
      flash.gravity = 0;
      flash.baseScale = 4.5 + count * 0.08;
      flash.stretch = 0;
      flash.fade = true;
      flash.hueCycle = 0;
    }
    const starCount = Math.min(8, 3 + Math.floor(count / 6));
    for (let i = 0; i < starCount; i++) {
      const p = this.acquireParticle('star');
      if (!p) break;
      p.mesh.position.copy(pos);
      p.mat.color.setHex(i % 2 === 0 ? 0xfff3a0 : colorHex);
      const a = (i / starCount) * Math.PI * 2 + Math.random() * 0.5;
      const spd = speed * 0.55;
      p.vel.set(Math.cos(a) * spd, 3 + Math.random() * 5, Math.sin(a) * spd);
      p.rotVel.set(0, 0, (Math.random() - 0.5) * 16);
      p.life = 0.55;
      p.maxLife = 0.55;
      p.gravity = 8;
      p.baseScale = 1.3;
      p.stretch = 0;
      p.fade = false;
      p.hueCycle = 0;
    }
    this.spawnShockwave(pos, colorHex, 4.5 + count * 0.08);
  }

  spawnConfettiBurst(pos: THREE.Vector3, count = 28): void {
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle('confetti');
      if (!p) break;
      const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
      p.mat.color.setHex(color);
      p.mesh.position.copy(pos);
      const angle = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 18;
      p.vel.set(Math.cos(angle) * spd, 6 + Math.random() * 14, Math.sin(angle) * spd);
      p.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
      p.life = 1.0 + Math.random() * 0.55;
      p.maxLife = 1.55;
      p.gravity = 9.5;
      p.baseScale = 1;
      p.stretch = 0;
      p.fade = false;
      p.hueCycle = 0;
    }
    // Confetti ring: flat colorful stars flying outward in a ring
    const ringStars = Math.min(14, Math.floor(count / 2));
    for (let i = 0; i < ringStars; i++) {
      const p = this.acquireParticle('star');
      if (!p) break;
      p.mat.color.setHex(CONFETTI_COLORS[(i + 2) % CONFETTI_COLORS.length]!);
      p.mesh.position.copy(pos);
      const a = (i / ringStars) * Math.PI * 2;
      p.vel.set(Math.cos(a) * 16, 2 + Math.random() * 3, Math.sin(a) * 16);
      p.rotVel.set(0, 0, 10);
      p.life = 0.8;
      p.maxLife = 0.8;
      p.gravity = 5;
      p.baseScale = 1.1;
      p.stretch = 0;
      p.fade = false;
      p.hueCycle = 0;
    }
    this.spawnShockwave(pos, 0xfff1a8, 7);
  }

  spawnDriftSpark(pos: THREE.Vector3, tier: number): void {
    const t = Math.max(1, Math.floor(tier));
    const palette = t >= 3 ? DRIFT_T3 : t === 2 ? DRIFT_T2 : DRIFT_T1;
    const emit = t >= 3 ? 3 : t === 2 ? 2 : 1;
    for (let n = 0; n < emit; n++) {
      const p = this.acquireParticle(n === 0 && t >= 2 ? 'star' : 'spark');
      if (!p) return;
      const hex = palette[Math.floor(Math.random() * palette.length)]!;
      p.mat.color.setHex(hex);
      p.baseScale = (t >= 3 ? 1.35 : t === 2 ? 1.15 : 0.85) * (0.8 + Math.random() * 0.4);
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.8,
        pos.y + (Math.random() - 0.5) * 0.4,
        pos.z + (Math.random() - 0.5) * 0.8,
      );
      p.vel.set(
        (Math.random() - 0.5) * (8 + t * 3),
        2.5 + Math.random() * (4 + t * 1.5),
        (Math.random() - 0.5) * (8 + t * 3),
      );
      p.rotVel.set(6 + t * 2, 6 + t * 2, 6 + t * 2);
      p.life = 0.26 + t * 0.05;
      p.maxLife = p.life;
      p.gravity = 14;
      p.stretch = 0;
      p.fade = false;
      p.hueCycle = t >= 3 ? 1.6 : 0;
      p.hue = Math.random();
    }
    // Tier 2+: trailing glow ember; tier 3+: dazzling rainbow pulse glow
    if (t >= 2) {
      const g = this.acquireParticle('glow');
      if (g) {
        g.mesh.position.copy(pos);
        g.mat.color.setHex(t >= 3 ? DRIFT_T3[Math.floor(this.clock * 9) % DRIFT_T3.length]! : 0xffb347);
        g.vel.set(0, 1.5, 0);
        g.rotVel.set(0, 0, 0);
        g.life = 0.3;
        g.maxLife = 0.3;
        g.gravity = 0;
        g.baseScale = t >= 3 ? 3.2 : 2.0;
        g.stretch = 0;
        g.fade = true;
        g.hueCycle = t >= 3 ? 1.2 : 0;
        g.hue = (this.clock * 0.7) % 1;
      }
    }
  }

  spawnShockwave(pos: THREE.Vector3, colorHex = 0x64ffda, maxScale = 22): void {
    const s = this.acquireShock(false);
    if (!s) return;
    s.mat.color.setHex(colorHex);
    s.mat.opacity = 0.9;
    s.mesh.position.copy(pos);
    s.mesh.rotation.set(Math.PI / 2, 0, 0);
    s.mesh.scale.set(1, 1, 1);
    s.life = 0.55;
    s.maxLife = 0.55;
    s.maxScale = maxScale;
  }

  /** Boost halo: a vertical luminous ring that expands behind the kart. */
  private spawnBoostHalo(pos: THREE.Vector3, dir: THREE.Vector3, colorHex: number, maxScale: number): void {
    const s = this.acquireShock(true);
    if (!s) return;
    s.mat.color.setHex(colorHex);
    s.mat.opacity = 0.95;
    s.mesh.position.copy(pos);
    s.mesh.quaternion.setFromUnitVectors(_zAxis, dir);
    s.mesh.scale.set(1.2, 1.2, 1);
    s.life = 0.42;
    s.maxLife = 0.42;
    s.maxScale = maxScale;
  }

  updateContrail(
    racerId: string,
    leftWorld: THREE.Vector3,
    rightWorld: THREE.Vector3,
    boostActive: boolean,
  ): void {
    let pair = this.contrails.get(racerId);
    if (!pair) {
      pair = this.createContrailPair();
      this.contrails.set(racerId, pair);
    }

    // Midpoint + wing axis (used for boost halos, roll detection, speed focus)
    _v1.copy(leftWorld).add(rightWorld).multiplyScalar(0.5);
    _v2.copy(rightWorld).sub(leftWorld);
    const axisLen = _v2.length() || 1;
    _v2.divideScalar(axisLen);

    if (!pair.initialized) {
      for (let i = 0; i < TRAIL_LEN; i++) {
        pair.leftPts[i * 3] = leftWorld.x;
        pair.leftPts[i * 3 + 1] = leftWorld.y;
        pair.leftPts[i * 3 + 2] = leftWorld.z;
        pair.rightPts[i * 3] = rightWorld.x;
        pair.rightPts[i * 3 + 1] = rightWorld.y;
        pair.rightPts[i * 3 + 2] = rightWorld.z;
      }
      pair.initialized = true;
      pair.hasPrev = false;
      pair.prevMid.copy(_v1);
      pair.prevAxis.copy(_v2);
    } else {
      // If jumped far (race reset/teleport), snap smoothly
      const dx = leftWorld.x - pair.leftPts[0]!;
      const dy = leftWorld.y - pair.leftPts[1]!;
      const dz = leftWorld.z - pair.leftPts[2]!;
      if (dx * dx + dy * dy + dz * dz > 1600) {
        pair.initialized = false;
        return;
      }
      pair.leftPts.copyWithin(3, 0, (TRAIL_LEN - 1) * 3);
      pair.rightPts.copyWithin(3, 0, (TRAIL_LEN - 1) * 3);
      pair.leftPts[0] = leftWorld.x;
      pair.leftPts[1] = leftWorld.y;
      pair.leftPts[2] = leftWorld.z;
      pair.rightPts[0] = rightWorld.x;
      pair.rightPts[1] = rightWorld.y;
      pair.rightPts[2] = rightWorld.z;
    }

    // Travel direction from trail history (point 0 = now, older points behind)
    _v3.set(
      pair.leftPts[0]! - pair.leftPts[(TRAIL_LEN - 1) * 3]!,
      pair.leftPts[1]! - pair.leftPts[(TRAIL_LEN - 1) * 3 + 1]!,
      pair.leftPts[2]! - pair.leftPts[(TRAIL_LEN - 1) * 3 + 2]!,
    );
    if (_v3.lengthSq() < 1e-4) _v3.set(0, 0, 1);
    _v3.normalize();

    // --- Boost activation: expanding halo rings + shockwave ---
    if (boostActive && !pair.wasBoosting) {
      this.spawnBoostHalo(_v1, _v3, 0xfff1a8, 7);
      this.spawnBoostHalo(_v1, _v3, 0x7df9ff, 5);
      this.spawnShockwave(_v1, 0xffe066, 10);
      pair.boostPulse = 0.5;
    }
    pair.wasBoosting = boostActive;
    if (pair.boostPulse > 0) pair.boostPulse = Math.max(0, pair.boostPulse - 1 / 60);

    // --- Barrel-roll detection: wing axis flips quickly while rolling ---
    if (pair.hasPrev) {
      const d = pair.prevAxis.dot(_v2);
      if (d < 0.86 && pair.rollCooldown <= 0) {
        this.spawnRollSwoosh(_v1, pair.prevAxis, _v2, _v3);
        pair.rollCooldown = 0.1;
      }
    }
    pair.rollCooldown = Math.max(0, pair.rollCooldown - 1 / 60);
    pair.prevAxis.copy(_v2);
    pair.prevMid.copy(_v1);
    pair.hasPrev = true;

    // --- Speed focus: pick the contrail whose midpoint is nearest the camera ---
    // (the chase camera follows the local player's kart from ~13 units behind)
    const cam = cameraHint;
    if (cam) {
      const distSq = cam.position.distanceToSquared(_v1);
      if (distSq < nearestFocusDistSq) {
        nearestFocusDistSq = distSq;
        if (!this.speedFocus) this.speedFocus = new THREE.Vector3();
        this.speedFocus.copy(_v1);
        this.speedFocusDir.copy(_v3);
        focusBoost = focusBoost || boostActive;
      }
    }

    // Rebuild ribbon geometry (camera-independent: ribbon width along wing axis)
    this.writeRibbon(pair.leftRibbonPos, pair.leftPts, _v2, boostActive ? 0.20 : 0.10);
    this.writeRibbon(pair.rightRibbonPos, pair.rightPts, _v2, boostActive ? 0.20 : 0.10);

    (pair.leftLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pair.rightLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pair.leftRibbon.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pair.rightRibbon.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const lm = pair.leftLine.material as THREE.LineBasicMaterial;
    const rm = pair.rightLine.material as THREE.LineBasicMaterial;
    const col = boostActive ? 0xffe066 : 0xbef8ff;
    lm.color.setHex(col);
    rm.color.setHex(col);
    lm.opacity = boostActive ? 0.62 : 0.30;
    rm.opacity = boostActive ? 0.62 : 0.30;

    const lrb = pair.leftRibbon.material as THREE.MeshBasicMaterial;
    const rrb = pair.rightRibbon.material as THREE.MeshBasicMaterial;
    const rcol = boostActive ? 0xffc247 : 0x9ff3ff;
    lrb.color.setHex(rcol);
    rrb.color.setHex(rcol);
    const rop = boostActive ? 0.22 : 0.10;
    lrb.opacity = rop;
    rrb.opacity = rop;

    if (boostActive) {
      this.moteIntensity = Math.min(1, this.moteIntensity + 0.08);
    }
  }

  /** Spiral arc burst around the kart during a barrel roll. */
  private spawnRollSwoosh(
    mid: THREE.Vector3,
    prevAxis: THREE.Vector3,
    axis: THREE.Vector3,
    dir: THREE.Vector3,
  ): void {
    const count = 10;
    // rotation sense from cross product of previous and current wing axis
    const sense = _tmpCross.copy(prevAxis).cross(axis).dot(dir) >= 0 ? 1 : -1;
    const startAngle = Math.atan2(axis.y, axis.x);
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle(i % 3 === 0 ? 'star' : 'glow');
      if (!p) return;
      const a = startAngle + sense * (i / count) * Math.PI * 1.6;
      const r = 2.9;
      // Build a point on the roll circle using wing axis and its perpendicular
      _tmpPerp.copy(dir).cross(axis).normalize();
      const ca = Math.cos(a - startAngle);
      const sa = Math.sin(a - startAngle);
      p.mesh.position
        .copy(mid)
        .addScaledVector(axis, ca * r)
        .addScaledVector(_tmpPerp, sa * r)
        .addScaledVector(dir, -i * 0.25);
      p.mat.color.setHex(i % 2 === 0 ? 0xffffff : 0x7df9ff);
      // tangential velocity
      p.vel
        .copy(axis)
        .multiplyScalar(-sa * sense * 9)
        .addScaledVector(_tmpPerp, ca * sense * 9)
        .addScaledVector(dir, -6);
      p.rotVel.set(0, 0, 12 * sense);
      p.life = 0.34;
      p.maxLife = 0.34;
      p.gravity = 0;
      p.baseScale = p.kind === 'star' ? 0.9 : 1.8;
      p.stretch = 0;
      p.fade = p.kind === 'glow';
      p.hueCycle = 0;
    }
    this.spawnBoostHalo(mid, dir, 0xb8fff4, 4.5);
  }

  private createContrailPair(): ContrailPair {
    const leftPts = new Float32Array(TRAIL_LEN * 3);
    const rightPts = new Float32Array(TRAIL_LEN * 3);
    const leftGeo = new THREE.BufferGeometry();
    const rightGeo = new THREE.BufferGeometry();
    leftGeo.setAttribute('position', new THREE.BufferAttribute(leftPts, 3));
    rightGeo.setAttribute('position', new THREE.BufferAttribute(rightPts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
    });
    const leftLine = new THREE.Line(leftGeo, mat);
    const rightLine = new THREE.Line(rightGeo, mat.clone());
    leftLine.frustumCulled = false;
    rightLine.frustumCulled = false;

    const makeRibbon = () => {
      const pos = new Float32Array(RIBBON_VERTS * 3);
      const col = new Float32Array(RIBBON_VERTS * 4);
      const idx: number[] = [];
      for (let i = 0; i < TRAIL_LEN - 1; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      // fade alpha along the trail (newest = opaque)
      for (let i = 0; i < TRAIL_LEN; i++) {
        const alpha = 1 - i / (TRAIL_LEN - 1);
        for (let k = 0; k < 2; k++) {
          const o = (i * 2 + k) * 4;
          col[o] = 1;
          col[o + 1] = 1;
          col[o + 2] = 1;
          col[o + 3] = alpha * alpha;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0x9ff3ff,
          vertexColors: true,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      mesh.frustumCulled = false;
      return { mesh, pos };
    };
    const lr = makeRibbon();
    const rr = makeRibbon();
    this.root.add(leftLine, rightLine, lr.mesh, rr.mesh);
    return {
      leftLine,
      rightLine,
      leftRibbon: lr.mesh,
      rightRibbon: rr.mesh,
      leftPts,
      rightPts,
      leftRibbonPos: lr.pos,
      rightRibbonPos: rr.pos,
      initialized: false,
      wasBoosting: false,
      prevMid: new THREE.Vector3(),
      prevAxis: new THREE.Vector3(1, 0, 0),
      hasPrev: false,
      rollCooldown: 0,
      boostPulse: 0,
    };
  }

  private writeRibbon(out: Float32Array, pts: Float32Array, axis: THREE.Vector3, width: number): void {
    for (let i = 0; i < TRAIL_LEN; i++) {
      const taper = width * (1 - (i / (TRAIL_LEN - 1)) * 0.85);
      const x = pts[i * 3]!;
      const y = pts[i * 3 + 1]!;
      const z = pts[i * 3 + 2]!;
      const o = i * 6;
      out[o] = x - axis.x * taper;
      out[o + 1] = y - axis.y * taper;
      out[o + 2] = z - axis.z * taper;
      out[o + 3] = x + axis.x * taper;
      out[o + 4] = y + axis.y * taper;
      out[o + 5] = z + axis.z * taper;
    }
  }

  clearContrails(): void {
    for (const pair of this.contrails.values()) {
      this.root.remove(pair.leftLine, pair.rightLine, pair.leftRibbon, pair.rightRibbon);
      pair.leftLine.geometry.dispose();
      pair.rightLine.geometry.dispose();
      (pair.leftLine.material as THREE.Material).dispose();
      (pair.rightLine.material as THREE.Material).dispose();
      pair.leftRibbon.geometry.dispose();
      pair.rightRibbon.geometry.dispose();
      (pair.leftRibbon.material as THREE.Material).dispose();
      (pair.rightRibbon.material as THREE.Material).dispose();
    }
    this.contrails.clear();
    this.speedFocus = null;
    this.moteIntensity = 0;
  }

  syncProjectilesAndHazards(
    projectiles: readonly ProjectileState[],
    hazards: readonly HazardState[],
    time: number,
  ): void {
    // Sync projectiles
    const activeProjIds = new Set<string>();
    for (const p of projectiles) {
      activeProjIds.add(p.id);
      let v = this.projectileMeshes.get(p.id);
      if (!v) {
        v = this.projectilePool[p.kind].pop() ?? this.createProjectileVisual(p.kind);
        v.trailInit = false;
        v.group.visible = true;
        v.trail.visible = true;
        this.root.add(v.group, v.trail);
        this.projectileMeshes.set(p.id, v);
      }
      const g = v.group;
      const w = this.track.splineToWorld(p.s, p.lateral, p.altitude);
      const ahead = this.track.splineToWorld(p.s + 3, p.lateral, p.altitude);
      g.position.set(w.x, w.y, w.z);
      g.lookAt(ahead.x, ahead.y, ahead.z);
      if (p.kind === 'coconut') {
        g.children[0]!.rotation.z = time * 14;
        g.children[0]!.rotation.x = time * 10;
        g.children[1]!.rotation.x = time * 3;
        g.children[1]!.rotation.y = time * 5;
        const pulse = 5.2 + Math.sin(time * 18) * 0.6;
        if (v.glow) v.glow.scale.set(pulse, pulse, 1);
      } else {
        // plasma bolts shimmer
        const s = 1 + Math.sin(time * 30) * 0.08;
        g.scale.set(s, s, 1);
      }
      if (p.deflected) {
        g.rotation.z += time * 6;
      }

      // Projectile trail (history of world positions)
      const tp = v.trailPts;
      if (!v.trailInit || v.prevPos.distanceToSquared(g.position) > 900) {
        for (let i = 0; i < PROJ_TRAIL_LEN; i++) {
          tp[i * 3] = g.position.x;
          tp[i * 3 + 1] = g.position.y;
          tp[i * 3 + 2] = g.position.z;
        }
        v.trailInit = true;
      } else {
        tp.copyWithin(3, 0, (PROJ_TRAIL_LEN - 1) * 3);
        tp[0] = g.position.x;
        tp[1] = g.position.y;
        tp[2] = g.position.z;
      }
      v.prevPos.copy(g.position);
      (v.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    for (const [id, v] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.root.remove(v.group, v.trail);
        // small pop where the projectile vanished (hit / expired)
        this.spawnPop(v.prevPos, v.kind === 'bolt' ? 0x7dfff0 : 0xffb347);
        v.group.visible = false;
        v.trail.visible = false;
        this.projectilePool[v.kind].push(v);
        this.projectileMeshes.delete(id);
      }
    }

    // Sync Sticky Jam Cloud hazards
    const activeHazIds = new Set<string>();
    for (const h of hazards) {
      activeHazIds.add(h.id);
      let g = this.hazardMeshes.get(h.id);
      if (!g) {
        g = this.hazardPool.pop() ?? this.createJamCloudVisual();
        this.root.add(g);
        this.hazardMeshes.set(h.id, g);
      }
      const w = this.track.splineToWorld(h.s, h.lateral, h.altitude);
      g.position.set(w.x, w.y + Math.sin(time * 4.5) * 0.35, w.z);
      g.rotation.y = time * 1.4;
      const pulse = 1 + Math.sin(time * 6) * 0.08;
      g.scale.setScalar(pulse);
    }
    for (const [id, g] of this.hazardMeshes.entries()) {
      if (!activeHazIds.has(id)) {
        this.root.remove(g);
        this.hazardPool.push(g);
        this.hazardMeshes.delete(id);
      }
    }
  }

  /** Lightweight sparkle pop (no shockwave) for projectile despawn / small events. */
  private spawnPop(pos: THREE.Vector3, colorHex: number): void {
    for (let i = 0; i < 6; i++) {
      const p = this.acquireParticle(i % 2 === 0 ? 'star' : 'glow');
      if (!p) return;
      p.mesh.position.copy(pos);
      p.mat.color.setHex(i % 2 === 0 ? 0xffffff : colorHex);
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 8;
      p.vel.set(Math.cos(a) * spd, (Math.random() - 0.3) * spd, Math.sin(a) * spd);
      p.rotVel.set(0, 0, 10);
      p.life = 0.35;
      p.maxLife = 0.35;
      p.gravity = 4;
      p.baseScale = p.kind === 'star' ? 0.9 : 1.6;
      p.stretch = 0;
      p.fade = p.kind === 'glow';
      p.hueCycle = 0;
    }
  }

  private createProjectileVisual(kind: 'bolt' | 'coconut'): ProjectileVisual {
    const g = new THREE.Group();
    let glow: THREE.Sprite | null = null;
    if (kind === 'bolt') {
      // Twin glowing plasma bolts: outer halo + body + white-hot core
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const boltMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (const side of [-1, 1] as const) {
        const halo = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 2.4, 4, 8), haloMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.set(side * 1.35, 0, 0);
        g.add(halo);
        const bolt = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 2.2, 6, 8), boltMat);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(side * 1.35, 0, 0);
        g.add(bolt);
        const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 2.0, 4, 6), coreMat);
        core.rotation.x = Math.PI / 2;
        core.position.set(side * 1.35, 0, 0);
        g.add(core);
      }
    } else {
      // Spinning blazing Comet Coconut!
      const cocoMat = new THREE.MeshStandardMaterial({
        color: 0x8a4a22,
        emissive: 0xff6d00,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      });
      const coco = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 1), cocoMat);
      g.add(coco);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.9, 0.16, 8, 22),
        new THREE.MeshBasicMaterial({ color: 0xffca28 }),
      );
      g.add(halo);

      const halo2 = new THREE.Mesh(
        new THREE.TorusGeometry(2.25, 0.08, 6, 22),
        new THREE.MeshBasicMaterial({
          color: 0xff7a3d,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo2.rotation.x = Math.PI / 2.6;
      g.add(halo2);

      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.7, 10, 8),
        new THREE.MeshBasicMaterial({
          color: 0xffe9a8,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      g.add(core);

      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xff8a65,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      sprite.scale.set(5.2, 5.2, 1);
      g.add(sprite);
      glow = sprite;
    }

    // Trail line behind the projectile with fading vertex colors
    const trailPts = new Float32Array(PROJ_TRAIL_LEN * 3);
    const trailCol = new Float32Array(PROJ_TRAIL_LEN * 3);
    const base = new THREE.Color(kind === 'bolt' ? 0x4dffe6 : 0xffa53d);
    for (let i = 0; i < PROJ_TRAIL_LEN; i++) {
      const f = 1 - i / (PROJ_TRAIL_LEN - 1);
      trailCol[i * 3] = base.r * f;
      trailCol[i * 3 + 1] = base.g * f;
      trailCol[i * 3 + 2] = base.b * f;
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(trailPts, 3));
    tGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
    const trail = new THREE.Line(
      tGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    trail.frustumCulled = false;

    return { group: g, kind, trail, trailPts, trailInit: false, prevPos: new THREE.Vector3(), glow };
  }

  private createJamCloudVisual(): THREE.Group {
    const g = new THREE.Group();
    const jamMat = new THREE.MeshStandardMaterial({
      color: 0xb94df8,
      emissive: 0x7e22ce,
      emissiveIntensity: 0.5,
      roughness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    const offsets: readonly [number, number, number, number][] = [
      [0, 0, 0, 2.3],
      [1.8, 0.6, 0.8, 1.5],
      [-1.7, 0.4, -0.7, 1.6],
      [0.4, 1.4, -1.2, 1.3],
      [-0.6, -0.7, 1.4, 1.4],
    ];
    for (const [x, y, z, r] of offsets) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), jamMat);
      puff.position.set(x, y, z);
      g.add(puff);
    }
    // cute sparkle glints orbiting the cloud
    for (let i = 0; i < 3; i++) {
      const glint = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.starTex,
          color: 0xffd6ff,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const a = (i / 3) * Math.PI * 2;
      glint.position.set(Math.cos(a) * 2.6, 1.2 + i * 0.4, Math.sin(a) * 2.6);
      glint.scale.set(1.4, 1.4, 1);
      g.add(glint);
    }
    return g;
  }

  // -------------------------------------------------------------------------
  // Air motes / speed lines
  // -------------------------------------------------------------------------

  private resetMote(i: number, zFrac: number): void {
    const o = i * 4;
    this.moteState[o] = Math.random() * Math.PI * 2;
    this.moteState[o + 1] = 4.5 + Math.random() * 9;
    this.moteState[o + 2] = -10 + zFrac * 70;
    this.moteState[o + 3] = 55 + Math.random() * 45;
  }

  private updateMotes(dt: number): void {
    // Camera hint: the renderer owns the camera, but it is reachable through the scene graph
    // only if added; instead we anchor motes on the nearest-to-camera contrail focus.
    const mat = this.moteLines.material as THREE.LineBasicMaterial;
    const target = this.speedFocus && focusBoost ? 1 : 0;
    this.moteIntensity += (target - this.moteIntensity) * Math.min(1, dt * (target > 0 ? 6 : 3));
    if (this.moteIntensity < 0.02 || !this.speedFocus) {
      this.moteLines.visible = false;
      mat.opacity = 0;
      return;
    }
    this.moteLines.visible = true;
    mat.opacity = this.moteIntensity * 0.85;

    const f = this.speedFocusDir;
    // right/up basis around travel direction
    _v1.set(0, 1, 0);
    if (Math.abs(f.y) > 0.95) _v1.set(1, 0, 0);
    _v2.crossVectors(_v1, f).normalize(); // right
    _v3.crossVectors(f, _v2).normalize(); // up

    for (let i = 0; i < AIR_MOTES; i++) {
      const o = i * 4;
      let z = this.moteState[o + 2]! - this.moteState[o + 3]! * dt * (0.8 + this.moteIntensity * 0.8);
      if (z < -14) {
        this.resetMote(i, 1);
        z = this.moteState[o + 2]!;
      }
      this.moteState[o + 2] = z;
      const a = this.moteState[o]!;
      const r = this.moteState[o + 1]!;
      const cx = Math.cos(a) * r;
      const cy = Math.sin(a) * r * 0.7;
      const len = 2.5 + this.moteIntensity * 5;
      const px = this.speedFocus.x + f.x * z + _v2.x * cx + _v3.x * cy;
      const py = this.speedFocus.y + f.y * z + _v2.y * cx + _v3.y * cy + 1.0;
      const pz = this.speedFocus.z + f.z * z + _v2.z * cx + _v3.z * cy;
      const b = i * 6;
      this.motePos[b] = px;
      this.motePos[b + 1] = py;
      this.motePos[b + 2] = pz;
      this.motePos[b + 3] = px - f.x * len;
      this.motePos[b + 4] = py - f.y * len;
      this.motePos[b + 5] = pz - f.z * len;
      const head = 1;
      const tail = 0.05;
      this.moteCol[b] = head;
      this.moteCol[b + 1] = head * 0.97;
      this.moteCol[b + 2] = head * 0.85;
      this.moteCol[b + 3] = tail;
      this.moteCol[b + 4] = tail;
      this.moteCol[b + 5] = tail * 1.2;
    }
    (this.moteLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.moteLines.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number): void {
    this.clock += dt;
    // Capture camera from the scene (three.js keeps cameras out of the graph unless added),
    // so fall back to locating it via the render hook below.
    this.ensureCameraHook();

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.releaseParticle(i);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const ratio = Math.max(0.05, p.life / p.maxLife);
      if (p.stretch > 0) {
        p.mesh.scale.set(p.baseScale * ratio, p.baseScale * ratio, p.baseScale * p.stretch);
      } else if (p.kind === 'glow') {
        const grow = 0.6 + (1 - ratio) * 0.8;
        p.mesh.scale.setScalar(p.baseScale * grow);
      } else {
        p.mesh.scale.setScalar(p.baseScale * ratio);
      }
      if (p.kind === 'glow' && cameraHint) {
        p.mesh.quaternion.copy(cameraHint.quaternion);
      }
      if (p.fade) p.mat.opacity = ratio;
      if (p.hueCycle > 0) {
        p.hue = (p.hue + dt * p.hueCycle) % 1;
        _color.setHSL(p.hue, 0.95, 0.62);
        p.mat.color.copy(_color);
      }
    }

    // Update expanding shockwaves / halos
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i]!;
      s.life -= dt;
      if (s.life <= 0) {
        this.root.remove(s.mesh);
        s.mesh.visible = false;
        this.shockPool.push(s);
        const last = this.shockwaves.length - 1;
        if (i !== last) this.shockwaves[i] = this.shockwaves[last]!;
        this.shockwaves.pop();
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      const eased = 1 - (1 - progress) * (1 - progress);
      const scale = (s.vertical ? 1.2 : 1.5) + eased * s.maxScale;
      s.mesh.scale.set(scale, scale, 1);
      s.mat.opacity = (1 - progress) * 0.9;
    }

    this.updateMotes(dt);
    nearestFocusDistSq = Infinity;
    focusBoost = false;
  }

  /**
   * The chase camera is not part of the scene graph, but every rendered object is.
   * We hook Object3D.onBeforeRender on our own root once: three.js calls it with the
   * active camera, which gives billboarding + nearest-kart speed-line anchoring
   * without touching renderer.ts.
   */
  private cameraHooked = false;
  private ensureCameraHook(): void {
    if (this.cameraHooked) return;
    this.cameraHooked = true;
    // three.js only calls onBeforeRender on renderable objects (not Groups), so use a
    // 1-triangle probe with a colorWrite-disabled material: it draws nothing but
    // hands us the active camera every frame (no renderer.ts changes needed).
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const probe = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }),
    );
    probe.frustumCulled = false;
    probe.renderOrder = -1000;
    probe.onBeforeRender = (_renderer, _scene, camera) => {
      cameraHint = camera;
    };
    this.root.add(probe);
  }
}

// Module-level camera hint shared by the vfx instance(s)
let cameraHint: THREE.Camera | null = null;
let nearestFocusDistSq = Infinity;
let focusBoost = false;
const _tmpCross = new THREE.Vector3();
const _tmpPerp = new THREE.Vector3();

function createStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const spikes = 5;
  const outer = 0.5;
  const inner = 0.22;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (spikes * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function createStarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,240,255,0.7)');
  g.addColorStop(1, 'rgba(255,220,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.moveTo(32, 2);
  ctx.quadraticCurveTo(35, 29, 62, 32);
  ctx.quadraticCurveTo(35, 35, 32, 62);
  ctx.quadraticCurveTo(29, 35, 2, 32);
  ctx.quadraticCurveTo(29, 29, 32, 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
