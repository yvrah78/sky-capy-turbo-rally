import * as THREE from 'three';
import { DEFAULT_TRACK, SkyTrack } from '../../shared/track.js';
import type { GameEvent, PilotId, RaceSnapshotPayload, SnapshotRacer } from '../../shared/types.js';
import { createHoverKart, type KartVisual } from './karts.js';
import { createSkyEnvironment, SKY_HORIZON_COLOR, SKY_SUN_DIRECTION, type SkyEnvironment } from './skyDome.js';
import { setTextureAnisotropy } from './textures.js';
import { RaceVfx } from './vfx.js';
import { createSkyWorld, type WorldVisuals } from './world.js';

export type SceneMode = 'showroom' | 'race' | 'podium';

interface InterpRacer {
  prev: SnapshotRacer;
  next: SnapshotRacer;
  kart: KartVisual;
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly track: SkyTrack;

  private readonly sky: SkyEnvironment;
  private readonly world: WorldVisuals;
  private readonly vfx: RaceVfx;

  private mode: SceneMode = 'showroom';
  private localPlayerId: string | null = null;
  private showroomPilot: PilotId = 'capy';
  private showroomKart: KartVisual;
  private showroomSpinPop = 0;

  private podiumKarts: KartVisual[] = [];
  private podiumConfettiTimer = 0;

  private racerMap = new Map<string, InterpRacer>();
  private latestSnapshot: RaceSnapshotPayload | null = null;
  private snapshotReceivedAt = 0;
  private inactiveCrates = new Set<number>();
  private inactivePinatas = new Set<number>();

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;
  private shakeIntensity = 0;
  private currentFov = 62;
  private camRoll = 0;
  private readonly isMobile: boolean;
  private readonly maxPixelRatio: number;
  private pixelRatio: number;
  private perfAccum = 0;
  private perfFrames = 0;
  private perfCooldown = 3;
  private elapsed = 0;
  private lastFrameMs = performance.now();
  private rafId: number | null = null;
  private onFrameHook: ((dt: number) => void) | null = null;

  constructor(container: HTMLElement, track: SkyTrack = DEFAULT_TRACK) {
    this.track = track;
    this.scene = new THREE.Scene();
    // Warm peach haze matched to the sky horizon for soft aerial perspective
    this.scene.fog = new THREE.FogExp2(SKY_HORIZON_COLOR, 0.0012);

    this.isMobile =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

    this.camera = new THREE.PerspectiveCamera(
      62,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      1600,
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    // Cap pixel ratio at 2; touch devices start at 1.75 and may adapt down to 1.0 if frames run long.
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.75 : 2);
    this.pixelRatio = this.maxPixelRatio;
    this.renderer.setPixelRatio(this.pixelRatio);
    setTextureAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.91;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Golden-hour lighting rig: cool teal sky fill + warm ground bounce, warm sun key
    // aligned with the sky sun disc, and a soft cool rim from behind for cheerful separation.
    const hemi = new THREE.HemisphereLight(0xa6e6f2, 0xffc79a, 1.25);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe3b8, 2.15);
    sun.position.copy(SKY_SUN_DIRECTION).multiplyScalar(320);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.62);
    rim.position.copy(SKY_SUN_DIRECTION).multiplyScalar(-260).setY(90);
    this.scene.add(rim);

    const fill = new THREE.AmbientLight(0xffe8d2, 0.22);
    this.scene.add(fill);

    // Build Sky Dome, Canyon Sea, Sky-Archipelago Track & VFX
    this.sky = createSkyEnvironment();
    this.scene.add(this.sky.skyMesh, this.sky.seaMesh);

    this.world = createSkyWorld(track);
    this.scene.add(this.world.root);

    this.vfx = new RaceVfx(track);
    this.scene.add(this.vfx.root);

    // Build initial Showroom hover-kart
    this.showroomKart = createHoverKart(this.showroomPilot);
    this.showroomKart.root.position.copy(this.world.showroomAnchor).add(new THREE.Vector3(0, 0.9, 0));
    this.scene.add(this.showroomKart.root);

    window.addEventListener('resize', this.handleResize);
  }

  setFrameHook(fn: (dt: number) => void): void {
    this.onFrameHook = fn;
  }

  setLocalPlayerId(id: string | null): void {
    this.localPlayerId = id;
  }

  setShowroomPilot(pilot: PilotId): void {
    if (this.showroomPilot === pilot) return;
    this.showroomPilot = pilot;
    this.scene.remove(this.showroomKart.root);
    this.showroomKart = createHoverKart(pilot);
    this.showroomKart.root.position.copy(this.world.showroomAnchor).add(new THREE.Vector3(0, 0.9, 0));
    this.showroomKart.root.visible = this.mode === 'showroom';
    this.scene.add(this.showroomKart.root);
    this.showroomSpinPop = 1.0;
  }

  setMode(mode: SceneMode, podiumTopRacers?: SnapshotRacer[]): void {
    this.mode = mode;
    this.showroomKart.root.visible = mode === 'showroom';

    if (mode !== 'race') {
      this.camInitialized = false;
      this.vfx.clearContrails();
      for (const entry of this.racerMap.values()) {
        entry.kart.root.visible = false;
      }
    } else {
      for (const entry of this.racerMap.values()) {
        entry.kart.root.visible = true;
      }
    }

    // Clear old podium karts
    for (const pk of this.podiumKarts) {
      this.scene.remove(pk.root);
    }
    this.podiumKarts = [];

    if (mode === 'podium' && podiumTopRacers && podiumTopRacers.length > 0) {
      const sorted = [...podiumTopRacers].sort((a, b) => a.rank - b.rank).slice(0, 3);
      const slots: readonly [number, number, number][] = [
        [0, 1.35, 0],
        [-6.6, 0.15, 1.2],
        [6.6, -0.45, 1.2],
      ];
      sorted.forEach((r, idx) => {
        const k = createHoverKart(r.pilot);
        const [ox, oy, oz] = slots[idx]!;
        k.root.position.set(
          this.world.podiumAnchor.x + ox,
          this.world.podiumAnchor.y + oy,
          this.world.podiumAnchor.z + oz,
        );
        this.scene.add(k.root);
        this.podiumKarts.push(k);
      });
      this.vfx.spawnConfettiBurst(
        this.world.podiumAnchor.clone().add(new THREE.Vector3(0, 5, 0)),
        48,
      );
    }
  }

  applySnapshot(snapshot: RaceSnapshotPayload): void {
    this.latestSnapshot = snapshot;
    this.snapshotReceivedAt = performance.now();

    this.inactiveCrates = new Set(snapshot.inactiveCrates);
    this.inactivePinatas = new Set(snapshot.inactivePinatas);

    const activeIds = new Set<string>();
    for (const r of snapshot.racers) {
      activeIds.add(r.id);
      const existing = this.racerMap.get(r.id);
      if (existing) {
        existing.prev = existing.next;
        existing.next = r;
        if (existing.kart.pilot !== r.pilot) {
          this.scene.remove(existing.kart.root);
          existing.kart = createHoverKart(r.pilot);
          this.scene.add(existing.kart.root);
        }
        existing.kart.root.visible = this.mode === 'race';
      } else {
        const kart = createHoverKart(r.pilot);
        kart.root.visible = this.mode === 'race';
        this.scene.add(kart.root);
        this.racerMap.set(r.id, { prev: r, next: r, kart });
      }
    }

    for (const [id, entry] of this.racerMap.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.kart.root);
        this.racerMap.delete(id);
      }
    }

    // Trigger immediate VFX bursts for server events
    for (const ev of snapshot.events) {
      this.handleGameEventVfx(ev);
    }
  }

  private handleGameEventVfx(ev: GameEvent): void {
    if (ev.kind === 'fire' && ev.racerId) {
      this.racerMap.get(ev.racerId)?.kart.triggerMuzzleFlash();
      return;
    }

    const hasPos =
      typeof ev.s === 'number' && typeof ev.lateral === 'number' && typeof ev.altitude === 'number';
    const worldPos = hasPos
      ? (() => {
          const w = this.track.splineToWorld(ev.s!, ev.lateral!, ev.altitude!);
          return new THREE.Vector3(w.x, w.y, w.z);
        })()
      : null;

    const isLocal = ev.racerId === this.localPlayerId || ev.targetId === this.localPlayerId;

    switch (ev.kind) {
      case 'pinata':
        if (worldPos) this.vfx.spawnConfettiBurst(worldPos, 32);
        if (isLocal) this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
        break;
      case 'hit':
        if (worldPos) this.vfx.spawnImpactBurst(worldPos, 0xff5722, 22, 24);
        if (ev.targetId === this.localPlayerId) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 1.05);
        }
        break;
      case 'deflect':
        if (worldPos) {
          this.vfx.spawnImpactBurst(worldPos, 0x64ffda, 20, 26);
          this.vfx.spawnShockwave(worldPos, 0xffe082, 8);
        }
        if (isLocal) this.shakeIntensity = Math.max(this.shakeIntensity, 0.45);
        break;
      case 'shield_wave':
        if (worldPos) this.vfx.spawnShockwave(worldPos, 0x00f5d4, 24);
        if (isLocal) this.shakeIntensity = Math.max(this.shakeIntensity, 0.65);
        break;
      case 'ring':
        if (worldPos) this.vfx.spawnImpactBurst(worldPos, 0xffd54f, 12, 16);
        break;
      case 'crate':
        if (worldPos) this.vfx.spawnImpactBurst(worldPos, 0xff6ec7, 14, 18);
        break;
      case 'jam_hit':
        if (worldPos) this.vfx.spawnImpactBurst(worldPos, 0xb94df8, 16, 15);
        if (ev.targetId === this.localPlayerId) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.6);
        }
        break;
      default:
        break;
    }
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      this.elapsed += dt;

      if (this.onFrameHook) {
        this.onFrameHook(dt);
      }

      this.updateScene(dt, now);
      this.renderer.render(this.scene, this.camera);
      this.adaptResolution(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  private handleResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.camera.aspect = Math.max(0.2, w / Math.max(1, h));
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  /**
   * Gentle adaptive resolution on touch devices: if the average frame time stays above
   * ~24 ms for 2 s, step pixel ratio down by 0.25 (min 1.0); if it stays under ~14 ms
   * for 6 s, step back up. Never exceeds the initial cap. Desktop stays fixed.
   */
  private adaptResolution(dt: number): void {
    if (!this.isMobile) return;
    this.perfCooldown -= dt;
    this.perfAccum += dt;
    this.perfFrames++;
    if (this.perfAccum < 2) return;
    const avg = this.perfAccum / Math.max(1, this.perfFrames);
    this.perfAccum = 0;
    this.perfFrames = 0;
    if (this.perfCooldown > 0) return;

    let next = this.pixelRatio;
    if (avg > 0.024 && this.pixelRatio > 1.0) {
      next = Math.max(1.0, this.pixelRatio - 0.25);
    } else if (avg < 0.014 && this.pixelRatio < this.maxPixelRatio) {
      next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.25);
    }
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.handleResize();
      this.perfCooldown = next < this.maxPixelRatio ? 6 : 3;
    }
  }

  private updateScene(dt: number, nowMs: number): void {
    this.sky.update(this.elapsed);
    this.world.update(dt, this.elapsed, this.inactiveCrates, this.inactivePinatas);
    this.vfx.update(dt);

    if (this.mode === 'showroom') {
      this.updateShowroom(dt);
    } else if (this.mode === 'race') {
      this.updateRace(dt, nowMs);
    } else {
      this.updatePodium(dt);
    }
  }

  private updateShowroom(dt: number): void {
    const anchor = this.world.showroomAnchor;
    if (this.showroomSpinPop > 0) {
      this.showroomSpinPop = Math.max(0, this.showroomSpinPop - dt * 2.5);
    }
    // Keep the animal pilot heroically facing the viewer in a lively front-3/4 sweep
    // (with a joyful 360 spin-in when swapping pilots!)
    const rotY = -0.38 + Math.sin(this.elapsed * 0.65) * 0.58 + this.showroomSpinPop * Math.PI * 2;
    this.showroomKart.root.position.set(anchor.x, anchor.y + 0.85, anchor.z);
    this.showroomKart.root.rotation.set(0, rotY, 0);
    this.showroomKart.update(dt, this.elapsed, {
      speed: 45,
      boostActive: this.showroomSpinPop > 0.2,
      pepperActive: false,
      rollTimer: 0,
      rollDir: 1,
      stunTimer: 0,
      jamTimer: 0,
      shields: 3,
      bankAngle: Math.sin(this.elapsed * 1.4) * 0.08,
      pitchAngle: 0.04,
      headingOffset: 0,
    });

    // Frame the kart responsively: right of center on desktop so left lobby card never covers it;
    // upper center on mobile portrait with full wingspan clear above the bottom sheet!
    const isNarrow = this.camera.aspect < 0.9;
    if (isNarrow) {
      this.camera.position.set(anchor.x + 0.5, anchor.y + 4.1, anchor.z + 13.6);
      this.camera.lookAt(anchor.x, anchor.y - 1.5, anchor.z);
    } else {
      this.camera.position.set(anchor.x - 1.9, anchor.y + 3.8, anchor.z + 11.4);
      this.camera.lookAt(anchor.x - 2.65, anchor.y + 0.65, anchor.z);
    }

    if (Math.abs(this.currentFov - 52) > 0.2) {
      this.currentFov += (52 - this.currentFov) * Math.min(1, dt * 5);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateRace(dt: number, nowMs: number): void {
    const snap = this.latestSnapshot;
    if (!snap) return;

    // 20 Hz server tick = 50ms interval; interpolate cleanly with slight cap
    const alpha = Math.max(0, Math.min(1.15, (nowMs - this.snapshotReceivedAt) / 50));

    let focusRacer: {
      pos: THREE.Vector3;
      tangent: THREE.Vector3;
      right: THREE.Vector3;
      up: THREE.Vector3;
      state: SnapshotRacer;
    } | null = null;

    const leftTip = new THREE.Vector3();
    const rightTip = new THREE.Vector3();

    for (const [id, entry] of this.racerMap.entries()) {
      const a = entry.prev;
      const b = entry.next;

      // Wrap-safe arc-length interpolation across start/finish line
      const ds = this.track.signedDeltaS(a.s, b.s);
      const interpS = this.track.wrapS(a.s + ds * alpha);
      const interpLat = a.lateral + (b.lateral - a.lateral) * alpha;
      const interpAlt = a.altitude + (b.altitude - a.altitude) * alpha;

      const f = this.track.sampleAt(interpS);
      const pos = new THREE.Vector3(
        f.pos.x + f.right.x * interpLat + f.up.x * interpAlt,
        f.pos.y + f.right.y * interpLat + f.up.y * interpAlt,
        f.pos.z + f.right.z * interpLat + f.up.z * interpAlt,
      );
      const forward = new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z);
      const up = new THREE.Vector3(f.up.x, f.up.y, f.up.z);
      const right = new THREE.Vector3(f.right.x, f.right.y, f.right.z);
      const localX = new THREE.Vector3().crossVectors(up, forward).normalize();
      const basis = new THREE.Matrix4().makeBasis(localX, up, forward);

      entry.kart.root.position.copy(pos);
      entry.kart.root.quaternion.setFromRotationMatrix(basis);

      const boostActive = b.boostTimer > 0;
      const pepperActive = b.pepperTimer > 0;
      entry.kart.update(dt, this.elapsed, {
        speed: b.speed,
        boostActive,
        pepperActive,
        rollTimer: b.rollTimer,
        rollDir: b.rollDir,
        stunTimer: b.stunTimer,
        jamTimer: b.jamTimer,
        shields: b.shields,
        bankAngle: a.bankAngle + (b.bankAngle - a.bankAngle) * Math.min(1, alpha),
        pitchAngle: a.pitchAngle + (b.pitchAngle - a.pitchAngle) * Math.min(1, alpha),
        headingOffset: a.headingOffset + (b.headingOffset - a.headingOffset) * Math.min(1, alpha),
      });

      // Dual wingtip contrails & drift sparks!
      entry.kart.root.updateMatrixWorld(true);
      entry.kart.leftWingTip.getWorldPosition(leftTip);
      entry.kart.rightWingTip.getWorldPosition(rightTip);
      this.vfx.updateContrail(id, leftTip, rightTip, boostActive || pepperActive);

      if (b.driftTier > 0 && Math.random() < 0.7) {
        const sparkPos = pos.clone().addScaledVector(up, -0.5).addScaledVector(forward, -1.6);
        this.vfx.spawnDriftSpark(sparkPos, b.driftTier);
      }

      if (id === this.localPlayerId || (!focusRacer && !b.isBot)) {
        focusRacer = { pos, tangent: forward, right, up, state: b };
      }
    }

    // Fallback focus if spectating
    if (!focusRacer && this.racerMap.size > 0) {
      const first = this.racerMap.values().next().value!;
      const f = this.track.sampleAt(first.next.s);
      focusRacer = {
        pos: first.kart.root.position.clone(),
        tangent: new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z),
        right: new THREE.Vector3(f.right.x, f.right.y, f.right.z),
        up: new THREE.Vector3(f.up.x, f.up.y, f.up.z),
        state: first.next,
      };
    }

    // Sync projectiles & Sticky Jam Cloud hazards
    this.vfx.syncProjectilesAndHazards(snap.projectiles, snap.hazards, this.elapsed);

    // Update dynamic Star-Fox + Mario-Kart chase camera!
    if (focusRacer) {
      const st = focusRacer.state;
      const distBack = st.pepperTimer > 0 ? 15.2 : st.boostTimer > 0 ? 14.0 : 12.6;
      const heightUp = 4.6;
      const desiredCam = focusRacer.pos
        .clone()
        .addScaledVector(focusRacer.tangent, -distBack)
        .addScaledVector(focusRacer.up, heightUp)
        .addScaledVector(focusRacer.right, -st.bankAngle * 2.2);

      const desiredLook = focusRacer.pos
        .clone()
        .addScaledVector(focusRacer.tangent, 24)
        .addScaledVector(focusRacer.up, 1.3);

      if (!this.camInitialized) {
        this.camPos.copy(desiredCam);
        this.camLook.copy(desiredLook);
        this.camInitialized = true;
      } else {
        const smooth = 1 - Math.exp(-dt * 9.5);
        this.camPos.lerp(desiredCam, smooth);
        this.camLook.lerp(desiredLook, 1 - Math.exp(-dt * 12));
      }

      // Subtle camera shake on impacts
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
      const shakeX = (Math.random() - 0.5) * this.shakeIntensity * 1.1;
      const shakeY = (Math.random() - 0.5) * this.shakeIntensity * 1.1;

      this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
      this.camera.lookAt(this.camLook);

      // Smooth chase-camera banking: roll gently with the kart's bank angle for a joyful lean
      const targetRoll = THREE.MathUtils.clamp(st.bankAngle * 0.32, -0.22, 0.22);
      this.camRoll += (targetRoll - this.camRoll) * (1 - Math.exp(-dt * 5));
      if (Math.abs(this.camRoll) > 0.0005) {
        this.camera.rotateZ(this.camRoll);
      }

      // Dynamic FOV punch on boost / Turbo Pepper, plus a subtle speed-based widening
      const speedKick = THREE.MathUtils.clamp((st.speed - 66) / 56, 0, 1) * 4;
      const targetFov =
        (st.pepperTimer > 0 ? 84 : st.boostTimer > 0 ? 75 : 64) + (st.pepperTimer > 0 ? 0 : speedKick);
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 7);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updatePodium(dt: number): void {
    const anchor = this.world.podiumAnchor;
    for (let i = 0; i < this.podiumKarts.length; i++) {
      const k = this.podiumKarts[i]!;
      k.root.rotation.y = Math.sin(this.elapsed * 0.9 + i) * 0.35;
      k.update(dt, this.elapsed, {
        speed: 48,
        boostActive: i === 0,
        pepperActive: false,
        rollTimer: 0,
        rollDir: 1,
        stunTimer: 0,
        jamTimer: 0,
        shields: 3,
        bankAngle: Math.sin(this.elapsed * 2 + i) * 0.1,
        pitchAngle: 0.05,
        headingOffset: 0,
      });
    }

    this.podiumConfettiTimer -= dt;
    if (this.podiumConfettiTimer <= 0) {
      this.podiumConfettiTimer = 1.6;
      this.vfx.spawnConfettiBurst(
        anchor.clone().add(new THREE.Vector3((Math.random() - 0.5) * 10, 6.5, 0)),
        18,
      );
    }

    const orbitAngle = Math.sin(this.elapsed * 0.35) * 0.42;
    this.camera.position.set(
      anchor.x + Math.sin(orbitAngle) * 18,
      anchor.y + 5.8,
      anchor.z + Math.cos(orbitAngle) * 18,
    );
    this.camera.lookAt(anchor.x, anchor.y + 1.2, anchor.z);
    if (Math.abs(this.currentFov - 54) > 0.2) {
      this.currentFov += (54 - this.currentFov) * Math.min(1, dt * 5);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
