import * as THREE from 'three';
import { DEFAULT_TRACK, SkyTrack } from '../../shared/track.js';
import type { GameEvent, PilotId, RaceSnapshotPayload, SnapshotRacer } from '../../shared/types.js';
import { createHoverKart, type KartVisual } from './karts.js';
import { createSkyEnvironment, SKY_HORIZON_COLOR, SKY_SUN_DIRECTION, type SkyEnvironment } from './skyDome.js';
import { WORLD_THEMES } from './worldThemes.js';
import { DEFAULT_WORLD_ID, getWorldTrack, type WorldId } from '../../shared/worlds.js';
import { setTextureAnisotropy } from './textures.js';
import { RaceVfx } from './vfx.js';
import { createSkyWorld, type WorldVisuals } from './world.js';

export type SceneMode = 'showroom' | 'race' | 'podium';

interface InterpRacer {
  next: SnapshotRacer;
  kart: KartVisual;
  // Continuous rendered state (never snaps backward on network jitter)
  visS: number;
  visLat: number;
  visAlt: number;
  visBank: number;
  visPitch: number;
  visHeading: number;
  visSpeed: number;
  // Derived velocities from latest server interval (for gentle extrapolation between 20 Hz ticks)
  velS: number;
  velLat: number;
  velAlt: number;
  initialized: boolean;
}

export interface RivalScreenMarker {
  id: string;
  name: string;
  pilot: PilotId;
  rank: number;
  x: number;
  y: number;
  angle: number;
  offscreen: boolean;
  gapM: number;
  distM: number;
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  track: SkyTrack;

  private readonly sky: SkyEnvironment;
  private world: WorldVisuals;
  private vfx: RaceVfx;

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
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private worldId: WorldId = DEFAULT_WORLD_ID;
  private readonly maxPixelRatio: number;
  private pixelRatio: number;
  private perfAccum = 0;
  private perfFrames = 0;
  private perfCooldown = 3;
  private smoothSnapshotIntervalSec = 0.05;
  private elapsed = 0;
  private lastFrameMs = performance.now();
  private rafId: number | null = null;
  private onFrameHook: ((dt: number) => void) | null = null;

  // Reusable per-frame scratch math objects (avoids GC micro-stutters on Android tablets)
  private readonly _pos = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _localX = new THREE.Vector3();
  private readonly _basis = new THREE.Matrix4();
  private readonly _leftTip = new THREE.Vector3();
  private readonly _rightTip = new THREE.Vector3();
  private readonly _sparkPos = new THREE.Vector3();
  private readonly _focusPos = new THREE.Vector3();
  private readonly _focusFwd = new THREE.Vector3();
  private readonly _focusRight = new THREE.Vector3();
  private readonly _focusUp = new THREE.Vector3();
  private readonly _desiredCam = new THREE.Vector3();
  private readonly _desiredLook = new THREE.Vector3();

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
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe3b8, 2.15);
    this.sunLight = sun;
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

  getWorldId(): WorldId {
    return this.worldId;
  }

  /** v22: swap the track, scenery, sky palette and lighting to another world. */
  setWorld(worldId: WorldId): void {
    if (worldId === this.worldId) return;
    this.worldId = worldId;
    const disposeGroup = (g: THREE.Object3D) => {
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) mat.dispose();
      });
    };
    this.scene.remove(this.world.root);
    disposeGroup(this.world.root);
    this.scene.remove(this.vfx.root);
    disposeGroup(this.vfx.root);
    for (const entry of this.racerMap.values()) {
      this.scene.remove(entry.kart.root);
    }
    this.racerMap.clear();

    this.track = getWorldTrack(worldId);
    this.world = createSkyWorld(this.track, worldId);
    this.scene.add(this.world.root);
    this.vfx = new RaceVfx(this.track);
    this.scene.add(this.vfx.root);

    const theme = WORLD_THEMES[worldId];
    this.sky.applyPalette(theme.sky);
    this.scene.fog = new THREE.FogExp2(theme.sky.horizonColor, theme.fogDensity);
    this.hemiLight.color.setHex(theme.hemiSky);
    this.hemiLight.groundColor.setHex(theme.hemiGround);
    this.sunLight.color.setHex(theme.sunColor);
    this.sunLight.intensity = theme.sunIntensity;
    this.showroomKart.root.position.copy(this.world.showroomAnchor).add(new THREE.Vector3(0, 0.9, 0));
    this.camInitialized = false;
  }

  /**
   * v22 visibility aid: screen-space positions of every rival, flagged when off-screen
   * or behind the camera, with the along-track gap in metres (+ = rival ahead).
   */
  getRivalScreenMarkers(localId: string | null): RivalScreenMarker[] {
    const out: RivalScreenMarker[] = [];
    const snap = this.latestSnapshot;
    if (!snap || this.mode !== 'race' || !localId) return out;
    const local = snap.racers.find((r) => r.id === localId);
    const localEntry = this.racerMap.get(localId);
    if (!local) return out;
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    const L = this.track.length;
    const prog = (r: SnapshotRacer) => (r.lap === 0 ? r.s - L : (r.lap - 1) * L + r.s);
    const v = new THREE.Vector3();
    for (const r of snap.racers) {
      if (r.id === localId) continue;
      const entry = this.racerMap.get(r.id);
      if (!entry) continue;
      entry.kart.root.getWorldPosition(v);
      v.y += 2.2;
      const camSpace = v.clone().applyMatrix4(this.camera.matrixWorldInverse);
      const behind = camSpace.z > -0.5;
      const ndc = v.clone().project(this.camera);
      let nx = ndc.x;
      let ny = ndc.y;
      if (behind) {
        nx = -nx;
        ny = -Math.abs(ny) - 0.2;
      }
      const onScreen = !behind && Math.abs(nx) < 0.92 && Math.abs(ny) < 0.86 && ndc.z < 1;
      // Clamp to screen edge for off-screen arrows
      const cx = Math.max(-0.9, Math.min(0.9, nx));
      const cy = Math.max(-0.78, Math.min(0.8, ny));
      const gap = prog(r) - prog(local);
      const dist = localEntry ? localEntry.kart.root.position.distanceTo(entry.kart.root.position) : Math.abs(gap);
      out.push({
        id: r.id,
        name: r.name,
        pilot: r.pilot,
        rank: r.rank,
        x: (cx * 0.5 + 0.5) * w,
        y: (-cy * 0.5 + 0.5) * h,
        angle: Math.atan2(-cy, cx),
        offscreen: !onScreen,
        gapM: gap,
        distM: dist,
      });
    }
    return out;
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
    const now = performance.now();
    if (this.snapshotReceivedAt > 0) {
      const intervalSec = (now - this.snapshotReceivedAt) / 1000;
      if (intervalSec > 0.018 && intervalSec < 0.25) {
        this.smoothSnapshotIntervalSec =
          this.smoothSnapshotIntervalSec * 0.78 + intervalSec * 0.22;
      }
    }
    this.latestSnapshot = snapshot;
    this.snapshotReceivedAt = now;

    this.inactiveCrates = new Set(snapshot.inactiveCrates);
    this.inactivePinatas = new Set(snapshot.inactivePinatas);

    const activeIds = new Set<string>();
    for (const r of snapshot.racers) {
      activeIds.add(r.id);
      const existing = this.racerMap.get(r.id);
      if (existing) {
        const prev = existing.next;
        const rawDs = this.track.signedDeltaS(prev.s, r.s);
        const dtEst = Math.max(0.03, Math.min(0.15, this.smoothSnapshotIntervalSec));
        // If rematch / large teleport, snap cleanly instead of sliding across the circuit
        if (!existing.initialized || Math.abs(rawDs) > 45) {
          existing.visS = r.s;
          existing.visLat = r.lateral;
          existing.visAlt = r.altitude;
          existing.visBank = r.bankAngle;
          existing.visPitch = r.pitchAngle;
          existing.visHeading = r.headingOffset;
          existing.visSpeed = r.speed;
          existing.velS = r.speed;
          existing.velLat = 0;
          existing.velAlt = 0;
          existing.initialized = true;
        } else {
          const measVelS = rawDs / dtEst;
          existing.velS = Math.abs(r.speed - measVelS) < 35 ? r.speed * 0.55 + measVelS * 0.45 : r.speed;
          existing.velLat = Math.max(-42, Math.min(42, (r.lateral - prev.lateral) / dtEst));
          existing.velAlt = Math.max(-20, Math.min(20, (r.altitude - prev.altitude) / dtEst));
        }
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
        this.racerMap.set(r.id, {
          next: r,
          kart,
          visS: r.s,
          visLat: r.lateral,
          visAlt: r.altitude,
          visBank: r.bankAngle,
          visPitch: r.pitchAngle,
          visHeading: r.headingOffset,
          visSpeed: r.speed,
          velS: r.speed,
          velLat: 0,
          velAlt: 0,
          initialized: true,
        });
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

    if (Math.abs(this.currentFov - 52) > 0.15) {
      this.currentFov += (52 - this.currentFov) * (1 - Math.exp(-5 * dt));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateRace(dt: number, nowMs: number): void {
    const snap = this.latestSnapshot;
    if (!snap) return;

    // Gentle bounded dead-reckoning beyond latest server arrival (never snaps back or freezes on jitter)
    const elapsedSinceSnap = Math.max(0, Math.min(0.11, (nowMs - this.snapshotReceivedAt) / 1000));
    const racing = snap.phase === 'racing';

    let hasFocus = false;
    let focusState: SnapshotRacer | null = null;
    let focusBank = 0;
    let focusSpeed = 0;

    for (const [id, entry] of this.racerMap.entries()) {
      const b = entry.next;
      const isLocal = id === this.localPlayerId;

      // Extrapolate smoothly along last server velocity while racing, then exponentially converge visual state
      const predTime = racing ? elapsedSinceSnap : 0;
      const predS = this.track.wrapS(b.s + entry.velS * predTime);
      const predLat = Math.max(-18, Math.min(18, b.lateral + entry.velLat * predTime * 0.55));
      const predAlt = Math.max(1.6, Math.min(10.2, b.altitude + entry.velAlt * predTime * 0.55));

      const kS = 1 - Math.exp(-(isLocal ? 20 : 14) * dt);
      const kLat = 1 - Math.exp(-(isLocal ? 17 : 12) * dt);
      const kAtt = 1 - Math.exp(-(isLocal ? 16 : 11) * dt);

      const errS = this.track.signedDeltaS(entry.visS, predS);
      if (Math.abs(errS) > 45) {
        entry.visS = predS;
      } else {
        entry.visS = this.track.wrapS(entry.visS + errS * kS);
      }
      entry.visLat += (predLat - entry.visLat) * kLat;
      entry.visAlt += (predAlt - entry.visAlt) * kLat;
      entry.visBank += (b.bankAngle - entry.visBank) * kAtt;
      entry.visPitch += (b.pitchAngle - entry.visPitch) * kAtt;
      entry.visHeading += (b.headingOffset - entry.visHeading) * kAtt;
      entry.visSpeed += (b.speed - entry.visSpeed) * kAtt;

      const f = this.track.sampleAt(entry.visS);
      this._pos.set(
        f.pos.x + f.right.x * entry.visLat + f.up.x * entry.visAlt,
        f.pos.y + f.right.y * entry.visLat + f.up.y * entry.visAlt,
        f.pos.z + f.right.z * entry.visLat + f.up.z * entry.visAlt,
      );
      this._forward.set(f.tangent.x, f.tangent.y, f.tangent.z);
      this._up.set(f.up.x, f.up.y, f.up.z);
      this._right.set(f.right.x, f.right.y, f.right.z);
      this._localX.crossVectors(this._up, this._forward).normalize();
      this._basis.makeBasis(this._localX, this._up, this._forward);

      entry.kart.root.position.copy(this._pos);
      entry.kart.root.quaternion.setFromRotationMatrix(this._basis);

      const boostActive = b.boostTimer > 0;
      const pepperActive = b.pepperTimer > 0;
      entry.kart.update(dt, this.elapsed, {
        speed: entry.visSpeed,
        boostActive,
        pepperActive,
        rollTimer: b.rollTimer,
        rollDir: b.rollDir,
        stunTimer: b.stunTimer,
        jamTimer: b.jamTimer,
        shields: b.shields,
        bankAngle: entry.visBank,
        pitchAngle: entry.visPitch,
        headingOffset: entry.visHeading,
      });

      // Dual wingtip contrails & drift sparks (reusing scratch vectors — zero GC churn)
      entry.kart.root.updateMatrixWorld(true);
      entry.kart.leftWingTip.getWorldPosition(this._leftTip);
      entry.kart.rightWingTip.getWorldPosition(this._rightTip);
      this.vfx.updateContrail(id, this._leftTip, this._rightTip, boostActive || pepperActive);

      if (b.driftTier > 0 && Math.random() < 0.65) {
        this._sparkPos
          .copy(this._pos)
          .addScaledVector(this._up, -0.5)
          .addScaledVector(this._forward, -1.6);
        this.vfx.spawnDriftSpark(this._sparkPos, b.driftTier);
      }

      if (isLocal || (!hasFocus && !b.isBot)) {
        hasFocus = true;
        focusState = b;
        focusBank = entry.visBank;
        focusSpeed = entry.visSpeed;
        this._focusPos.copy(this._pos);
        this._focusFwd.copy(this._forward);
        this._focusRight.copy(this._right);
        this._focusUp.copy(this._up);
      }
    }

    // Fallback focus if spectating
    if (!hasFocus && this.racerMap.size > 0) {
      const first = this.racerMap.values().next().value!;
      const f = this.track.sampleAt(first.visS);
      hasFocus = true;
      focusState = first.next;
      focusBank = first.visBank;
      focusSpeed = first.visSpeed;
      this._focusPos.copy(first.kart.root.position);
      this._focusFwd.set(f.tangent.x, f.tangent.y, f.tangent.z);
      this._focusRight.set(f.right.x, f.right.y, f.right.z);
      this._focusUp.set(f.up.x, f.up.y, f.up.z);
    }

    // Sync projectiles & Sticky Jam Cloud hazards
    this.vfx.syncProjectilesAndHazards(snap.projectiles, snap.hazards, this.elapsed);

    // Dynamic chase camera: closer heroic framing + smoothed bankAngle (zero 20 Hz wobble)
    if (hasFocus && focusState) {
      const distBack = focusState.pepperTimer > 0 ? 12.6 : focusState.boostTimer > 0 ? 11.4 : 10.2;
      const heightUp = focusState.pepperTimer > 0 ? 4.3 : 3.9;
      this._desiredCam
        .copy(this._focusPos)
        .addScaledVector(this._focusFwd, -distBack)
        .addScaledVector(this._focusUp, heightUp)
        .addScaledVector(this._focusRight, focusBank * 1.9);

      this._desiredLook
        .copy(this._focusPos)
        .addScaledVector(this._focusFwd, 22)
        .addScaledVector(this._focusUp, 1.05);

      if (!this.camInitialized) {
        this.camPos.copy(this._desiredCam);
        this.camLook.copy(this._desiredLook);
        this.camInitialized = true;
      } else {
        const camPosSmooth = 1 - Math.exp(-11 * dt);
        const camLookSmooth = 1 - Math.exp(-13.5 * dt);
        this.camPos.lerp(this._desiredCam, camPosSmooth);
        this.camLook.lerp(this._desiredLook, camLookSmooth);
      }

      // Subtle camera shake on impacts
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
      const shakeX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 0.95 : 0;
      const shakeY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 0.95 : 0;

      this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
      this.camera.lookAt(this.camLook);

      // Gentle chase-camera banking tied to the smoothed bank angle
      const targetRoll = THREE.MathUtils.clamp(-focusBank * 0.24, -0.16, 0.16);
      this.camRoll += (targetRoll - this.camRoll) * (1 - Math.exp(-6.5 * dt));
      if (Math.abs(this.camRoll) > 0.0005) {
        this.camera.rotateZ(this.camRoll);
      }

      // Frame-rate-independent FOV punch on boost / Turbo Pepper (only rebuild matrix when changed)
      const speedKick = THREE.MathUtils.clamp((focusSpeed - 66) / 56, 0, 1) * 3.5;
      const targetFov =
        (focusState.pepperTimer > 0 ? 78 : focusState.boostTimer > 0 ? 71 : 62) +
        (focusState.pepperTimer > 0 ? 0 : speedKick);
      const prevFov = this.currentFov;
      this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-7 * dt));
      if (Math.abs(this.currentFov - prevFov) > 0.02) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }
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
    if (Math.abs(this.currentFov - 54) > 0.15) {
      this.currentFov += (54 - this.currentFov) * (1 - Math.exp(-5 * dt));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
