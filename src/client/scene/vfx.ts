import * as THREE from 'three';
import { DEFAULT_TRACK, SkyTrack } from '../../shared/track.js';
import type { HazardState, ProjectileState } from '../../shared/types.js';
import { createGlowSpriteTexture } from './textures.js';

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface ContrailPair {
  leftLine: THREE.Line;
  rightLine: THREE.Line;
  leftPts: Float32Array;
  rightPts: Float32Array;
  initialized: boolean;
}

const TRAIL_LEN = 18;
const CONFETTI_COLORS = [0xff5e7e, 0xffd166, 0x06d6a0, 0x38bdf8, 0xc084fc, 0xff8a65];

export class RaceVfx {
  readonly root = new THREE.Group();
  private readonly track: SkyTrack;
  private readonly glowTex: THREE.CanvasTexture;

  private readonly particles: BurstParticle[] = [];
  private readonly shockwaves: ShockwaveRing[] = [];
  private readonly projectileMeshes = new Map<string, THREE.Group>();
  private readonly hazardMeshes = new Map<string, THREE.Group>();
  private readonly contrails = new Map<string, ContrailPair>();

  private readonly sparkGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  private readonly confettiGeo = new THREE.PlaneGeometry(0.65, 0.42);
  private readonly shockGeo = new THREE.TorusGeometry(1.0, 0.14, 8, 32);

  constructor(track: SkyTrack = DEFAULT_TRACK) {
    this.track = track;
    this.glowTex = createGlowSpriteTexture();
  }

  spawnImpactBurst(pos: THREE.Vector3, colorHex: number, count = 16, speed = 20): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 260) break;
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI;
      const spd = speed * (0.45 + Math.random() * 0.8);
      this.root.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(theta) * Math.cos(phi) * spd,
          Math.sin(phi) * spd + 4,
          Math.sin(theta) * Math.cos(phi) * spd,
        ),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 0.48 + Math.random() * 0.25,
        maxLife: 0.72,
        gravity: 16,
      });
    }
  }

  spawnConfettiBurst(pos: THREE.Vector3, count = 28): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 300) break;
      const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.confettiGeo, mat);
      mesh.position.copy(pos);
      const angle = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 18;
      this.root.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * spd,
          6 + Math.random() * 14,
          Math.sin(angle) * spd,
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        life: 1.0 + Math.random() * 0.55,
        maxLife: 1.55,
        gravity: 9.5,
      });
    }
  }

  spawnDriftSpark(pos: THREE.Vector3, tier: number): void {
    if (this.particles.length > 260) return;
    const color = tier >= 2 ? 0xffd54f : 0x38bdf8;
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.Mesh(this.sparkGeo, mat);
    mesh.scale.setScalar(tier >= 2 ? 1.15 : 0.85);
    mesh.position.copy(pos);
    this.root.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        2.5 + Math.random() * 5,
        (Math.random() - 0.5) * 10,
      ),
      rotVel: new THREE.Vector3(6, 6, 6),
      life: 0.28,
      maxLife: 0.28,
      gravity: 14,
    });
  }

  spawnShockwave(pos: THREE.Vector3, colorHex = 0x64ffda, maxScale = 22): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.shockGeo, mat);
    mesh.position.copy(pos);
    mesh.rotation.x = Math.PI / 2;
    this.root.add(mesh);
    this.shockwaves.push({
      mesh,
      mat,
      life: 0.55,
      maxLife: 0.55,
      maxScale,
    });
  }

  updateContrail(
    racerId: string,
    leftWorld: THREE.Vector3,
    rightWorld: THREE.Vector3,
    boostActive: boolean,
  ): void {
    let pair = this.contrails.get(racerId);
    if (!pair) {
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
      this.root.add(leftLine, rightLine);
      pair = { leftLine, rightLine, leftPts, rightPts, initialized: false };
      this.contrails.set(racerId, pair);
    }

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

    (pair.leftLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pair.rightLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    const lm = pair.leftLine.material as THREE.LineBasicMaterial;
    const rm = pair.rightLine.material as THREE.LineBasicMaterial;
    const col = boostActive ? 0xffe066 : 0xbef8ff;
    lm.color.setHex(col);
    rm.color.setHex(col);
    lm.opacity = boostActive ? 0.85 : 0.45;
    rm.opacity = boostActive ? 0.85 : 0.45;
  }

  clearContrails(): void {
    for (const pair of this.contrails.values()) {
      this.root.remove(pair.leftLine, pair.rightLine);
      pair.leftLine.geometry.dispose();
      pair.rightLine.geometry.dispose();
    }
    this.contrails.clear();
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
      let g = this.projectileMeshes.get(p.id);
      if (!g) {
        g = this.createProjectileVisual(p.kind);
        this.root.add(g);
        this.projectileMeshes.set(p.id, g);
      }
      const w = this.track.splineToWorld(p.s, p.lateral, p.altitude);
      const ahead = this.track.splineToWorld(p.s + 3, p.lateral, p.altitude);
      g.position.set(w.x, w.y, w.z);
      g.lookAt(ahead.x, ahead.y, ahead.z);
      if (p.kind === 'coconut') {
        g.children[0]!.rotation.z = time * 14;
        g.children[0]!.rotation.x = time * 10;
      }
    }
    for (const [id, g] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.root.remove(g);
        this.projectileMeshes.delete(id);
      }
    }

    // Sync Sticky Jam Cloud hazards
    const activeHazIds = new Set<string>();
    for (const h of hazards) {
      activeHazIds.add(h.id);
      let g = this.hazardMeshes.get(h.id);
      if (!g) {
        g = this.createJamCloudVisual();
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
        this.hazardMeshes.delete(id);
      }
    }
  }

  private createProjectileVisual(kind: 'bolt' | 'coconut'): THREE.Group {
    const g = new THREE.Group();
    if (kind === 'bolt') {
      // Twin glowing plasma bolts
      const boltMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (const side of [-1, 1] as const) {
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
        color: 0x7c3f1d,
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

      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xff8a65,
          transparent: true,
          blending: THREE.AdditiveBlending,
        }),
      );
      sprite.scale.set(5.2, 5.2, 1);
      g.add(sprite);
    }
    return g;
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
    return g;
  }

  update(dt: number): void {
    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.root.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const ratio = Math.max(0.05, p.life / p.maxLife);
      p.mesh.scale.setScalar(ratio);
    }

    // Update expanding shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i]!;
      s.life -= dt;
      if (s.life <= 0) {
        this.root.remove(s.mesh);
        s.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      const scale = 1.5 + progress * s.maxScale;
      s.mesh.scale.set(scale, scale, 1);
      s.mat.opacity = (1 - progress) * 0.9;
    }
  }
}
