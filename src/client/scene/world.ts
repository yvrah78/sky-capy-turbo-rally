import * as THREE from 'three';
import { TRACK_HALF_WIDTH } from '../../shared/constants.js';
import { DEFAULT_TRACK, SkyTrack } from '../../shared/track.js';
import { WORLDS, type WorldId } from '../../shared/worlds.js';
import { applyWorldTint, buildThemeScenery, WORLD_THEMES } from './worldThemes.js';
import {
  createBalloonTexture,
  createBoostPadTexture,
  createCheckeredTexture,
  createCliffTexture,
  createCrateTexture,
  createGlowSpriteTexture,
  createGrassTexture,
  createKeelTexture,
  createPennantTexture,
  createPinataTexture,
  createTrackDeckTexture,
  createWaterfallTexture,
} from './textures.js';

export interface WorldVisuals {
  root: THREE.Group;
  trackCurve: THREE.CatmullRomCurve3;
  showroomAnchor: THREE.Vector3;
  podiumAnchor: THREE.Vector3;
  update(
    dt: number,
    time: number,
    inactiveCrates: ReadonlySet<number>,
    inactivePinatas: ReadonlySet<number>,
  ): void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Coarse/mobile device heuristic (used only to thin purely decorative density). */
const IS_MOBILE: boolean =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildMatrixFromFrame(
  track: SkyTrack,
  s: number,
  lateral = 0,
  altitude = 0,
): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  const f = track.sampleAt(s);
  const pos = new THREE.Vector3(
    f.pos.x + f.right.x * lateral + f.up.x * altitude,
    f.pos.y + f.right.y * lateral + f.up.y * altitude,
    f.pos.z + f.right.z * lateral + f.up.z * altitude,
  );
  const right = new THREE.Vector3(f.right.x, f.right.y, f.right.z);
  const up = new THREE.Vector3(f.up.x, f.up.y, f.up.z);
  const forward = new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z);
  // In Three.js local space: +X = left? Wait: right x up = forward? Let's enforce right-handed basis!
  // Let local +Z = forward (tangent), local +Y = up, local +X = up x forward (= -right or +right depending on cross order)
  const localX = new THREE.Vector3().crossVectors(up, forward).normalize();
  const mat = new THREE.Matrix4().makeBasis(localX, up, forward);
  const quat = new THREE.Quaternion().setFromRotationMatrix(mat);
  // Keep reference to right so unused lint stays happy
  void right;
  return { pos, quat };
}

/** Minimum 3D distance from a point to the track centre-line (sampled). */
function minDistToTrack(track: SkyTrack, x: number, y: number, z: number, step = 4): number {
  let best = Infinity;
  const frames = track.frames;
  for (let j = 0; j < frames.length; j += step) {
    const p = frames[j]!.pos;
    const d = (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y) + (z - p.z) * (z - p.z);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

function composeMatrix(
  px: number,
  py: number,
  pz: number,
  sx: number,
  sy: number,
  sz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Matrix4 {
  _p.set(px, py, pz);
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export function createSkyWorld(track: SkyTrack = DEFAULT_TRACK, worldId: WorldId = 'sunset'): WorldVisuals {
  const root = new THREE.Group();
  const L = track.length;
  const rng = makeRng(0xc0ffee);

  // Official Three.js CatmullRomCurve3 sharing the exact same control points
  const trackCurve = new THREE.CatmullRomCurve3(
    WORLDS[worldId].controlPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    true,
    'catmullrom',
    0.5,
  );

  // 1. Floating Sky-Track Ribbon Mesh (sunlit sculpted deck + keel)
  const deckTex = createTrackDeckTexture();
  const deckGeo = buildTrackRibbonGeometry(track, TRACK_HALF_WIDTH);
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.68,
    metalness: 0.02,
  });
  deckMat.userData.tintRole = 'deck';
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  root.add(deckMesh);

  // Keel underside with glowing seams
  const undersideGeo = buildTrackUndersideGeometry(track, TRACK_HALF_WIDTH);
  const keelTex = createKeelTexture();
  const undersideMat = new THREE.MeshStandardMaterial({
    map: keelTex,
    color: 0xffffff,
    emissive: 0x2a1f55,
    emissiveIntensity: 0.45,
    roughness: 0.55,
  });
  undersideMat.userData.tintRole = 'deck';
  root.add(new THREE.Mesh(undersideGeo, undersideMat));

  // Glowing energy strip running along the bottom of the keel
  {
    const keelPts: THREE.Vector3[] = [];
    for (let i = 0; i < track.frames.length; i += 2) {
      const f = track.frames[i]!;
      keelPts.push(
        new THREE.Vector3(f.pos.x - f.up.x * 3.85, f.pos.y - f.up.y * 3.85, f.pos.z - f.up.z * 3.85),
      );
    }
    const keelCurve = new THREE.CatmullRomCurve3(keelPts, true);
    const keelGlow = new THREE.Mesh(
      new THREE.TubeGeometry(keelCurve, 320, 0.32, 5, true),
      new THREE.MeshBasicMaterial({ color: 0x4dffe6 }),
    );
    root.add(keelGlow);
  }

  // Painted curb lips: chunky 3D chequered curbs just outside the deck edges (instanced).
  // They sit outside the neon rails' original line and never enter the drivable lane.
  {
    const frames = track.frames;
    const step = 3;
    const count = Math.ceil(frames.length / step) * 2;
    const curbGeo = new THREE.BoxGeometry(1.6, 0.9, 1);
    const curbMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.0 });
    const curbs = new THREE.InstancedMesh(curbGeo, curbMat, count);
    const segLen = (L / frames.length) * step * 1.06;
    const cm = new THREE.Matrix4();
    const cp = new THREE.Vector3();
    const cs = new THREE.Vector3(1, 1, segLen);
    let idx = 0;
    let k = 0;
    for (let i = 0; i < frames.length; i += step) {
      const t = buildMatrixFromFrame(track, (i / frames.length) * L, 0, 0);
      const f = frames[i]!;
      for (const side of [-1, 1] as const) {
        const off = side * (TRACK_HALF_WIDTH + 0.8);
        cp.set(
          f.pos.x + f.right.x * off + f.up.x * 0.3,
          f.pos.y + f.right.y * off + f.up.y * 0.3,
          f.pos.z + f.right.z * off + f.up.z * 0.3,
        );
        cm.compose(cp, t.quat, cs);
        curbs.setMatrixAt(idx, cm);
        curbs.setColorAt(idx, _c.setHex(k % 2 === 0 ? 0xff6b4a : 0xfff6e0));
        idx++;
      }
      k++;
    }
    curbs.count = idx;
    curbs.instanceMatrix.needsUpdate = true;
    if (curbs.instanceColor) curbs.instanceColor.needsUpdate = true;
    root.add(curbs);
  }

  // Neon Wind-Rails along both edges of the track
  const railLeftPts: THREE.Vector3[] = [];
  const railRightPts: THREE.Vector3[] = [];
  for (let i = 0; i < track.frames.length; i += 2) {
    const f = track.frames[i]!;
    railLeftPts.push(
      new THREE.Vector3(
        f.pos.x - f.right.x * (TRACK_HALF_WIDTH + 1.7) + f.up.x * 1.25,
        f.pos.y - f.right.y * (TRACK_HALF_WIDTH + 1.7) + f.up.y * 1.25,
        f.pos.z - f.right.z * (TRACK_HALF_WIDTH + 1.7) + f.up.z * 1.25,
      ),
    );
    railRightPts.push(
      new THREE.Vector3(
        f.pos.x + f.right.x * (TRACK_HALF_WIDTH + 1.7) + f.up.x * 1.25,
        f.pos.y + f.right.y * (TRACK_HALF_WIDTH + 1.7) + f.up.y * 1.25,
        f.pos.z + f.right.z * (TRACK_HALF_WIDTH + 1.7) + f.up.z * 1.25,
      ),
    );
  }
  const railLeftCurve = new THREE.CatmullRomCurve3(railLeftPts, true);
  const railRightCurve = new THREE.CatmullRomCurve3(railRightPts, true);
  const railLeftMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
  const railRightMat = new THREE.MeshBasicMaterial({ color: 0xff8a65 });
  root.add(new THREE.Mesh(new THREE.TubeGeometry(railLeftCurve, 320, 0.24, 6, true), railLeftMat));
  root.add(new THREE.Mesh(new THREE.TubeGeometry(railRightCurve, 320, 0.24, 6, true), railRightMat));

  // Spaced floating pylon beacons along track edges (instanced posts + instanced glowing caps)
  const pylonGlowMats: THREE.MeshBasicMaterial[] = [];
  {
    const placements: { m: THREE.Matrix4; cap: THREE.Matrix4; side: number }[] = [];
    for (let i = 0; i < track.frames.length; i += 16) {
      const t = buildMatrixFromFrame(track, (i / track.frames.length) * L, 0, 0);
      const f = track.frames[i]!;
      for (const side of [-1, 1] as const) {
        const off = side * (TRACK_HALF_WIDTH + 2.4);
        const bx = f.pos.x + f.right.x * off;
        const by = f.pos.y + f.right.y * off;
        const bz = f.pos.z + f.right.z * off;
        const post = new THREE.Matrix4().compose(
          new THREE.Vector3(bx + f.up.x * 1.6, by + f.up.y * 1.6, bz + f.up.z * 1.6),
          t.quat,
          new THREE.Vector3(1, 1, 1),
        );
        const cap = new THREE.Matrix4().compose(
          new THREE.Vector3(bx + f.up.x * 3.35, by + f.up.y * 3.35, bz + f.up.z * 3.35),
          t.quat,
          new THREE.Vector3(1, 1, 1),
        );
        placements.push({ m: post, cap, side });
      }
    }
    const posts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.26, 0.42, 3.0, 7),
      new THREE.MeshStandardMaterial({ color: 0xfff1d6, roughness: 0.4 }),
      placements.length,
    );
    const capsL = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x5dffe8 }),
      placements.filter((p) => p.side < 0).length,
    );
    const capsR = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb36b }),
      placements.filter((p) => p.side > 0).length,
    );
    pylonGlowMats.push(capsL.material as THREE.MeshBasicMaterial, capsR.material as THREE.MeshBasicMaterial);
    let li = 0;
    let ri = 0;
    placements.forEach((p, i) => {
      posts.setMatrixAt(i, p.m);
      if (p.side < 0) capsL.setMatrixAt(li++, p.cap);
      else capsR.setMatrixAt(ri++, p.cap);
    });
    root.add(posts, capsL, capsR);
  }

  // 2. Grand Checkered Start/Finish Gantry at s = 0 with animated beacon lights
  const checkTex = createCheckeredTexture();
  const startGroup = new THREE.Group();
  const startTransform = buildMatrixFromFrame(track, 0, 0, 0);
  startGroup.position.copy(startTransform.pos);
  startGroup.quaternion.copy(startTransform.quat);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xfff4dc,
    roughness: 0.35,
    metalness: 0.1,
  });
  const pillarBandMat = new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 });
  const beaconMats: THREE.MeshBasicMaterial[] = [];
  const beaconGlows: THREE.Sprite[] = [];
  const glowTex = createGlowSpriteTexture();

  for (const side of [-1, 1] as const) {
    const px = side * (TRACK_HALF_WIDTH + 2.6);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 19, 12), pillarMat);
    pillar.position.set(px, 9.5, 0);
    startGroup.add(pillar);
    for (let b = 0; b < 4; b++) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.32 - b * 0.04, 1.36 - b * 0.04, 1.3, 12), pillarBandMat);
      band.position.set(px, 2.4 + b * 4.2, 0);
      startGroup.add(band);
    }
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.5, 1.2, 12),
      new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.4 }),
    );
    base.position.set(px, 0.6, 0);
    startGroup.add(base);

    // Beacon lamp on top of each pillar
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfff1a8 });
    beaconMats.push(beaconMat);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), beaconMat);
    beacon.position.set(px, 19.9, 0);
    startGroup.add(beacon);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffd27a,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.8,
      }),
    );
    glow.scale.set(7, 7, 1);
    glow.position.set(px, 19.9, 0);
    startGroup.add(glow);
    beaconGlows.push(glow);

    // Festive floating rally balloons tethered to each start pillar
    const balloonColors = [0xff5e7e, 0x00e5cc, 0xffd54f];
    for (let b = 0; b < 3; b++) {
      const bal = new THREE.Mesh(
        new THREE.SphereGeometry(1.45, 12, 10),
        new THREE.MeshStandardMaterial({
          color: balloonColors[b]!,
          roughness: 0.22,
          emissive: balloonColors[b]!,
          emissiveIntensity: 0.18,
        }),
      );
      bal.position.set(side * (TRACK_HALF_WIDTH + 4.0 + b * 1.2), 21.5 + b * 2.2, (b - 1) * 1.8);
      startGroup.add(bal);
    }
  }

  // Overhead gantry beam: checkered banner framed by gold trim
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry((TRACK_HALF_WIDTH + 3.4) * 2, 3.8, 1.2),
    new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.35 }),
  );
  banner.position.set(0, 17.6, 0);
  startGroup.add(banner);
  const bannerTrimMat = new THREE.MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xffa000,
    emissiveIntensity: 0.25,
    roughness: 0.3,
    metalness: 0.3,
  });
  for (const dy of [-2.15, 2.15]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry((TRACK_HALF_WIDTH + 3.6) * 2, 0.5, 1.5), bannerTrimMat);
    trim.position.set(0, 17.6 + dy, 0);
    startGroup.add(trim);
  }
  // Row of chasing gantry lights under the banner
  const gantryLightMats: THREE.MeshBasicMaterial[] = [];
  {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
      gantryLightMats.push(mat);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), mat);
      const x = -TRACK_HALF_WIDTH + (i / (n - 1)) * TRACK_HALF_WIDTH * 2;
      lamp.position.set(x, 15.1, 0.75);
      startGroup.add(lamp);
    }
  }

  // Checkered finish strip flush on the track deck
  const finishLine = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 1.92, 4.4),
    new THREE.MeshBasicMaterial({ map: checkTex }),
  );
  finishLine.rotation.x = -Math.PI / 2;
  finishLine.position.set(0, 0.14, 0);
  startGroup.add(finishLine);
  root.add(startGroup);

  // 3. Checkered Deck Boost Pads (with scrolling glowing chevrons!)
  const boostPadTex = createBoostPadTexture();
  const boostPadMat = new THREE.MeshBasicMaterial({
    map: boostPadTex,
    side: THREE.DoubleSide,
  });
  const padGlowMat = new THREE.MeshBasicMaterial({
    color: 0x5dffe8,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (const pad of track.boostPads) {
    const t = buildMatrixFromFrame(track, pad.s, pad.lateral, 0.18);
    const padMesh = new THREE.Mesh(new THREE.PlaneGeometry(pad.width, pad.length), boostPadMat);
    const holder = new THREE.Group();
    holder.position.copy(t.pos);
    holder.quaternion.copy(t.quat);
    padMesh.rotation.x = -Math.PI / 2;
    holder.add(padMesh);
    // soft additive halo so pads read as glowing from a distance
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(pad.width * 1.45, pad.length * 1.25), padGlowMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.03;
    holder.add(halo);
    root.add(holder);
  }

  // 4. Giant Spinning Golden Boost Rings
  const ringMeshes: THREE.Group[] = [];
  const goldRingMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    emissive: 0xffa000,
    emissiveIntensity: 0.52,
    roughness: 0.2,
    metalness: 0.65,
  });
  const ringInnerMat = new THREE.MeshBasicMaterial({
    color: 0x00f5d4,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  for (const ring of track.rings) {
    const t = buildMatrixFromFrame(track, ring.s, ring.lateral, ring.altitude);
    const g = new THREE.Group();
    g.position.copy(t.pos);
    g.quaternion.copy(t.quat);

    const spinner = new THREE.Group();
    const torus = new THREE.Mesh(new THREE.TorusGeometry(ring.radius, 0.45, 10, 28), goldRingMat);
    spinner.add(torus);

    // Inner energy shimmer disc
    const shimmer = new THREE.Mesh(new THREE.CircleGeometry(ring.radius - 0.4, 24), ringInnerMat);
    spinner.add(shimmer);

    // 4 spinning decorative golden fins around the ring
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 4), goldRingMat);
      fin.position.set(Math.cos(a) * (ring.radius + 0.85), Math.sin(a) * (ring.radius + 0.85), 0);
      fin.rotation.z = a - Math.PI / 2;
      spinner.add(fin);
    }

    g.add(spinner);
    root.add(g);
    ringMeshes.push(spinner);
  }

  // 5. Floating Mystery Item Crates
  const crateTex = createCrateTexture();
  const crateMat = new THREE.MeshStandardMaterial({
    map: crateTex,
    emissive: 0xff8f00,
    emissiveIntensity: 0.22,
    roughness: 0.2,
  });
  const crateMeshes: THREE.Mesh[] = [];
  for (const crate of track.crates) {
    const t = buildMatrixFromFrame(track, crate.s, crate.lateral, crate.altitude);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.55, 2.55), crateMat);
    mesh.position.copy(t.pos);
    mesh.userData = { baseY: t.pos.y, id: crate.id };
    root.add(mesh);
    crateMeshes.push(mesh);
  }

  // 6. Floating Piñata / Sky-Buoy Targets
  const pinataTexes = [0, 1, 2, 3].map((idx) => createPinataTexture(idx));
  const pinataMeshes: THREE.Group[] = [];
  for (const pin of track.pinatas) {
    const t = buildMatrixFromFrame(track, pin.s, pin.lateral, pin.altitude);
    const g = new THREE.Group();
    g.position.copy(t.pos);
    g.userData = { baseY: t.pos.y, id: pin.id };

    const mat = new THREE.MeshStandardMaterial({
      map: pinataTexes[pin.colorIndex % 4]!,
      roughness: 0.32,
      emissive: 0xff6ec7,
      emissiveIntensity: 0.16,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.05, 0), mat);
    g.add(core);

    // 4 festive paper-tassel cones radiating from the piñata star
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.35 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.35, 5), coneMat);
      spike.position.set(Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0);
      spike.rotation.z = a - Math.PI / 2;
      g.add(spike);
    }

    root.add(g);
    pinataMeshes.push(g);
  }

  // 7. Landmark arches: each of the 8 neon wind arches becomes a distinct landmark
  //    (striped legs, pennant garlands, hanging lanterns) so players feel lap progress.
  const pennantMeshes: { mesh: THREE.Mesh; baseRot: number; phase: number; amp: number }[] = [];
  const pennantTexes = [
    createPennantTexture('#ff6b4a', '#fff6e0'),
    createPennantTexture('#00c8b4', '#fff6e0'),
    createPennantTexture('#ffd166', '#ff7ab8'),
  ];
  const pennantGeo = new THREE.PlaneGeometry(1.6, 2.4);
  pennantGeo.translate(0, -1.2, 0);
  {
    const legGeo = new THREE.CylinderGeometry(0.9, 1.25, 7.5, 10);
    track.arches.forEach((arch, ai) => {
      const t = buildMatrixFromFrame(track, arch.s, 0, 0);
      const g = new THREE.Group();
      g.position.copy(t.pos);
      g.quaternion.copy(t.quat);

      const archColor = new THREE.Color().setHSL(arch.hue / 360, 0.85, 0.6);
      const archMat = new THREE.MeshStandardMaterial({
        color: archColor,
        emissive: archColor,
        emissiveIntensity: 0.45,
        roughness: 0.3,
      });
      const R = TRACK_HALF_WIDTH + 3.2;
      const torus = new THREE.Mesh(new THREE.TorusGeometry(R, 0.8, 8, 32, Math.PI), archMat);
      torus.position.y = 3.2;
      g.add(torus);
      // cream inner trim ring
      const trim = new THREE.Mesh(
        new THREE.TorusGeometry(R - 0.95, 0.22, 6, 32, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0xfff6e0, roughness: 0.4 }),
      );
      trim.position.y = 3.2;
      g.add(trim);

      const legMat = new THREE.MeshStandardMaterial({
        color: ai % 2 === 0 ? 0xfff4dc : 0xffe0b2,
        roughness: 0.45,
      });
      for (const side of [-1, 1] as const) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(side * R, 0.6, 0);
        g.add(leg);
        const foot = new THREE.Mesh(
          new THREE.CylinderGeometry(1.7, 1.9, 1.0, 10),
          new THREE.MeshStandardMaterial({ color: archColor, roughness: 0.4 }),
        );
        foot.position.set(side * R, -3.0, 0);
        g.add(foot);
        // stripe bands on legs
        for (let b = 0; b < 2; b++) {
          const band = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.18, 0.9, 10), archMat);
          band.position.set(side * R, -0.8 + b * 2.8, 0);
          g.add(band);
        }
      }

      // Pennant garland strung under the arch: lowest point stays well above the flyable lane
      const pennantCount = 9;
      const garlandDrop = 2.2;
      for (let k = 0; k < pennantCount; k++) {
        const u = (k + 0.5) / pennantCount;
        const a = Math.PI * u;
        const sag = Math.sin(Math.PI * u) * garlandDrop;
        const x = Math.cos(a) * (R - 1.1);
        const y = 3.2 + Math.sin(a) * (R - 1.1) - sag;
        const pm = new THREE.Mesh(
          pennantGeo,
          new THREE.MeshStandardMaterial({
            map: pennantTexes[(k + ai) % pennantTexes.length]!,
            side: THREE.DoubleSide,
            roughness: 0.6,
          }),
        );
        pm.position.set(x, y, 0);
        g.add(pm);
        pennantMeshes.push({ mesh: pm, baseRot: 0, phase: ai * 1.3 + k * 0.7, amp: 0.35 });
      }

      // Landmark topper: varies per arch (star, ring, or double lantern)
      const topY = 3.2 + R + 1.6;
      const topMat = new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xffb300,
        emissiveIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.3,
      });
      if (ai % 3 === 0) {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(1.7, 0), topMat);
        star.scale.set(1, 1.25, 0.5);
        star.position.set(0, topY, 0);
        g.add(star);
      } else if (ai % 3 === 1) {
        const ringTop = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.35, 8, 20), topMat);
        ringTop.position.set(0, topY, 0);
        g.add(ringTop);
      } else {
        for (const dx of [-1.4, 1.4]) {
          const ball = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 8), topMat);
          ball.position.set(dx, topY, 0);
          g.add(ball);
        }
      }

      root.add(g);
    });
  }

  // 8. Floating Grassy Islands with painted cliff strata, trees, windmills & monoliths
  const grassTex = createGrassTexture();
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.78 });
  grassMat.userData.tintRole = 'islandTop';
  const cliffTex = createCliffTexture();
  cliffTex.repeat.set(3, 1);
  const cliffMat = new THREE.MeshStandardMaterial({
    map: cliffTex,
    roughness: 0.9,
    flatShading: true,
  });
  cliffMat.userData.tintRole = 'islandRock';
  const rimMat = new THREE.MeshStandardMaterial({ map: cliffTex, roughness: 0.9, side: THREE.DoubleSide });
  rimMat.userData.tintRole = 'islandRock';
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x9a6232, roughness: 0.85 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x2fcf7a, roughness: 0.7, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x6fe08a, roughness: 0.7, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0xffa8c5, roughness: 0.7, flatShading: true }),
  ];
  for (const lm of leafMats) lm.userData.tintRole = 'foliage';
  const monolithMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.2,
  });
  const windmillBlades: THREE.Group[] = [];
  const monolithMeshes: THREE.Mesh[] = [];

  // Collect tree transforms for instancing (trunks + 3 canopy colour buckets)
  const trunkMats: THREE.Matrix4[] = [];
  const canopyBuckets: { m: THREE.Matrix4; tint: number }[][] = [[], [], []];
  const bushMats: THREE.Matrix4[] = [];

  const waterfallTex = createWaterfallTexture();
  const waterfallMat = new THREE.MeshBasicMaterial({
    map: waterfallTex,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });

  let islandIdx = 0;
  for (const isl of track.islands) {
    const g = new THREE.Group();
    g.position.set(isl.x, isl.y, isl.z);

    // Grassy top cap with a slightly domed crown
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(isl.radius, isl.radius * 0.92, 3.2, 14),
      grassMat,
    );
    cap.position.y = 0;
    g.add(cap);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(isl.radius * 0.98, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), grassMat);
    crown.scale.y = 0.12;
    crown.position.y = 1.55;
    g.add(crown);

    // Rim of exposed earth between grass and cliff
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(isl.radius * 0.93, isl.radius * 0.95, 1.4, 14, 1, true),
      rimMat,
    );
    rim.position.y = -2.2;
    g.add(rim);

    // Tapered faceted rocky cliff underside with painted strata
    const cliff = new THREE.Mesh(
      new THREE.ConeGeometry(isl.radius * 0.95, isl.height * 1.45, 9),
      cliffMat,
    );
    cliff.rotation.x = Math.PI;
    cliff.position.y = -1.6 - isl.height * 0.72;
    g.add(cliff);
    // secondary rock shard for a more sculpted silhouette
    const shard = new THREE.Mesh(
      new THREE.ConeGeometry(isl.radius * 0.42, isl.height * 0.9, 6),
      cliffMat,
    );
    shard.rotation.x = Math.PI;
    shard.position.set(isl.radius * 0.35, -2.0 - isl.height * 0.6, -isl.radius * 0.25);
    g.add(shard);

    // Stylized trees (instanced later)
    for (let t = 0; t < isl.treeCount; t++) {
      const a = (t / isl.treeCount) * Math.PI * 2 + isl.seed;
      const dist = isl.radius * (0.35 + ((t * 17) % 30) / 100);
      const tx = isl.x + Math.cos(a) * dist;
      const tz = isl.z + Math.sin(a) * dist;
      trunkMats.push(composeMatrix(tx, isl.y + 4.0, tz, 1, 1, 1));
      const bucket = (t + islandIdx) % 7 === 0 ? 2 : (t + islandIdx) % 2;
      const cs = 0.9 + ((t * 13 + islandIdx) % 5) * 0.06;
      canopyBuckets[bucket]!.push({ m: composeMatrix(tx, isl.y + 7.6, tz, cs, cs * 0.95, cs, 0, a, 0), tint: bucket });
      if (bucket !== 2) {
        canopyBuckets[bucket]!.push({
          m: composeMatrix(tx + 0.6, isl.y + 9.8, tz - 0.4, cs * 0.62, cs * 0.6, cs * 0.62, 0.3, a, 0.2),
          tint: bucket,
        });
      }
    }

    // Bushes around the island rim
    const bushCount = 3 + (islandIdx % 3);
    for (let b = 0; b < bushCount; b++) {
      const a = (b / bushCount) * Math.PI * 2 + isl.seed * 0.37;
      const d = isl.radius * 0.82;
      bushMats.push(
        composeMatrix(isl.x + Math.cos(a) * d, isl.y + 2.2, isl.z + Math.sin(a) * d, 1.4, 0.9, 1.4, 0, a, 0),
      );
    }

    // Spinning sky windmill
    if (isl.hasWindmill) {
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(1.6, 2.7, 13, 10),
        new THREE.MeshStandardMaterial({ color: 0xfff3e0, roughness: 0.6 }),
      );
      tower.position.set(0, 8.0, 0);
      g.add(tower);
      const towerBand = new THREE.Mesh(
        new THREE.CylinderGeometry(2.25, 2.45, 1.2, 10),
        new THREE.MeshStandardMaterial({ color: 0xff8a65, roughness: 0.5 }),
      );
      towerBand.position.set(0, 5.0, 0);
      g.add(towerBand);

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(2.3, 3.2, 10),
        new THREE.MeshStandardMaterial({ color: 0xff7043, roughness: 0.4 }),
      );
      roof.position.set(0, 16.0, 0);
      g.add(roof);

      const hub = new THREE.Group();
      hub.position.set(0, 13.0, 2.1);
      const sailMat = new THREE.MeshStandardMaterial({
        color: 0xfff1c9,
        roughness: 0.6,
        side: THREE.DoubleSide,
      });
      const sailFrameMat = new THREE.MeshStandardMaterial({
        color: 0xd08a4a,
        roughness: 0.6,
      });
      for (let b = 0; b < 4; b++) {
        const angle = (b / 4) * Math.PI * 2;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 8.4, 0.32), sailFrameMat);
        arm.position.set(Math.cos(angle) * 4.2, Math.sin(angle) * 4.2, 0);
        arm.rotation.z = angle + Math.PI / 2;
        hub.add(arm);
        // lattice sail cloth offset to one side of the arm
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.7, 6.4, 0.1), sailMat);
        const off = 1.0;
        blade.position.set(
          Math.cos(angle) * 4.6 + Math.cos(angle + Math.PI / 2) * off,
          Math.sin(angle) * 4.6 + Math.sin(angle + Math.PI / 2) * off,
          0.12,
        );
        blade.rotation.z = angle + Math.PI / 2;
        hub.add(blade);
      }
      const hubCap = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), sailFrameMat);
      hub.add(hubCap);
      g.add(hub);
      windmillBlades.push(hub);
    }

    // Floating glowing crystal monolith
    if (isl.hasMonolith) {
      const mono = new THREE.Mesh(new THREE.OctahedronGeometry(3.6, 0), monolithMat);
      mono.scale.set(0.65, 2.3, 0.65);
      mono.position.set(0, 14, 0);
      mono.userData = { baseY: 14, seed: isl.seed };
      g.add(mono);
      monolithMeshes.push(mono);
    }

    // Waterfall ribbon pouring off the island edge that faces AWAY from the track
    if (islandIdx % 2 === 0) {
      // find direction away from nearest track point
      let bestD = Infinity;
      let nx = 1;
      let nz = 0;
      for (let j = 0; j < track.frames.length; j += 4) {
        const p = track.frames[j]!.pos;
        const d = (isl.x - p.x) * (isl.x - p.x) + (isl.z - p.z) * (isl.z - p.z);
        if (d < bestD) {
          bestD = d;
          nx = isl.x - p.x;
          nz = isl.z - p.z;
        }
      }
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      const fallLen = isl.height * 1.45 + 14;
      // Put the fall on the island flank (partly toward the track) and face it back at the
      // track, plus a second ribbon turned 90 degrees, so racers see a broad falling sheet
      // rather than an edge-on sliver.
      const tx = -nz;
      const tz = nx;
      const flip = islandIdx % 4 === 0 ? 1 : -1;
      let dx = nx * 0.25 + tx * flip * 0.97;
      let dz = nz * 0.25 + tz * flip * 0.97;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const fall = new THREE.Group();
      const fallGeo = new THREE.PlaneGeometry(isl.radius * 0.95, fallLen, 1, 6);
      const fallA = new THREE.Mesh(fallGeo, waterfallMat);
      // face the nearest track point
      fallA.rotation.y = Math.atan2(-nx, -nz);
      const fallB = new THREE.Mesh(fallGeo, waterfallMat);
      fallB.rotation.y = Math.atan2(-nx, -nz) + Math.PI / 2;
      fallB.scale.x = 0.55;
      fall.add(fallA, fallB);
      const ex = isl.x + dx * isl.radius * 0.98;
      const ez = isl.z + dz * isl.radius * 0.98;
      fall.position.set(ex, isl.y - 1.2 - fallLen / 2, ez);
      root.add(fall);

      // mist puff at the bottom of the waterfall
      const mist = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: 0xe8fbff,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        }),
      );
      mist.scale.set(isl.radius * 0.9, isl.radius * 0.45, 1);
      mist.position.set(ex + nx * 1.5, isl.y - 1.0 - fallLen, ez + nz * 1.5);
      root.add(mist);
    }

    root.add(g);
    islandIdx++;
  }

  // Instanced trees, canopies and bushes
  if (trunkMats.length > 0) {
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.45, 0.7, 5.2, 6),
      trunkMat,
      trunkMats.length,
    );
    trunkMats.forEach((m, i) => trunks.setMatrixAt(i, m));
    root.add(trunks);
  }
  canopyBuckets.forEach((bucket, bi) => {
    if (bucket.length === 0) return;
    const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(3.2, 1), leafMats[bi]!, bucket.length);
    bucket.forEach((b, i) => canopy.setMatrixAt(i, b.m));
    root.add(canopy);
  });
  if (bushMats.length > 0) {
    const bushes = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.6, 0),
      leafMats[0]!,
      bushMats.length,
    );
    bushMats.forEach((m, i) => bushes.setMatrixAt(i, m));
    root.add(bushes);
  }

  // 9. Puffy multi-sphere sunset clouds drifting gently (instanced puffs, warm undersides)
  interface CloudAnim {
    baseX: number;
    speed: number;
    puffs: { ox: number; oy: number; oz: number; sx: number; sy: number; sz: number; shade: boolean }[];
    x: number;
  }
  const clouds: CloudAnim[] = [];
  for (let i = 0; i < 56; i++) {
    const angle = (i / 56) * Math.PI * 2;
    const dist = 140 + ((i * 71) % 440);
    const cx = Math.cos(angle) * dist;
    const cz = -160 + Math.sin(angle) * dist;
    const cy = 8 + ((i * 37) % 105);

    // Keep clouds comfortably outside the race flight corridor so they never clip the chase camera
    if (minDistToTrack(track, cx, cy, cz, 10) < 60) continue;

    const puffs: CloudAnim['puffs'] = [];
    const n = 4 + (i % 3);
    for (let p = 0; p < n; p++) {
      const r = 7 + ((i + p * 3) % 7);
      puffs.push({
        ox: (p - (n - 1) * 0.5) * 8.5,
        oy: (p % 2) * 2.8 + 2.0,
        oz: ((p * 5) % 4) - 2,
        sx: r * 1.25,
        sy: r * 0.72,
        sz: r,
        shade: false,
      });
    }
    // flattened warm underside base
    puffs.push({ ox: 0, oy: -1.2, oz: 0, sx: n * 6.2, sy: 2.6, sz: 7.5, shade: true });
    clouds.push({ baseX: cx, speed: 1.4 + (i % 5) * 0.45, puffs, x: cx, y: cy, z: cz } as CloudAnim & {
      y: number;
      z: number;
    });
  }
  const litPuffs: { cloud: number; puff: number }[] = [];
  const shadePuffs: { cloud: number; puff: number }[] = [];
  clouds.forEach((c, ci) =>
    c.puffs.forEach((p, pi) => (p.shade ? shadePuffs : litPuffs).push({ cloud: ci, puff: pi })),
  );
  const puffGeo = new THREE.SphereGeometry(1, IS_MOBILE ? 8 : 10, IS_MOBILE ? 6 : 8);
  const cloudLitMesh = new THREE.InstancedMesh(
    puffGeo,
    new THREE.MeshStandardMaterial({
      color: 0xfff6ee,
      emissive: 0xffb59a,
      emissiveIntensity: 0.22,
      roughness: 0.95,
    }),
    Math.max(1, litPuffs.length),
  );
  const cloudShadeMesh = new THREE.InstancedMesh(
    puffGeo,
    new THREE.MeshStandardMaterial({
      color: 0xf3b9b4,
      emissive: 0xd98aa0,
      emissiveIntensity: 0.18,
      roughness: 0.95,
    }),
    Math.max(1, shadePuffs.length),
  );
  root.add(cloudLitMesh, cloudShadeMesh);

  const writeCloudInstances = () => {
    litPuffs.forEach((ref, i) => {
      const c = clouds[ref.cloud]! as CloudAnim & { y: number; z: number };
      const p = c.puffs[ref.puff]!;
      cloudLitMesh.setMatrixAt(i, composeMatrix(c.x + p.ox, c.y + p.oy, c.z + p.oz, p.sx, p.sy, p.sz));
    });
    shadePuffs.forEach((ref, i) => {
      const c = clouds[ref.cloud]! as CloudAnim & { y: number; z: number };
      const p = c.puffs[ref.puff]!;
      cloudShadeMesh.setMatrixAt(i, composeMatrix(c.x + p.ox, c.y + p.oy, c.z + p.oz, p.sx, p.sy, p.sz));
    });
    cloudLitMesh.instanceMatrix.needsUpdate = true;
    cloudShadeMesh.instanceMatrix.needsUpdate = true;
  };
  writeCloudInstances();

  // 9c. Distant colourful hot-air balloons gently bobbing around the archipelago
  interface BalloonAnim {
    group: THREE.Group;
    baseY: number;
    phase: number;
    driftPhase: number;
  }
  const balloons: BalloonAnim[] = [];
  {
    const palettes: [string, string, string][] = [
      ['#ff6b4a', '#fff3d6', '#00c8b4'],
      ['#00c8b4', '#fff3d6', '#ff6b4a'],
      ['#ffd166', '#ff7ab8', '#ffffff'],
      ['#7c6cf0', '#ffe08a', '#ff6b4a'],
      ['#ff7ab8', '#fff3d6', '#ffd166'],
      ['#4fb3f0', '#fff3d6', '#ffd166'],
    ];
    const envelopeGeo = new THREE.SphereGeometry(1, 14, 12);
    const basketGeo = new THREE.BoxGeometry(1.6, 1.3, 1.6);
    const basketMat = new THREE.MeshStandardMaterial({ color: 0xb5783f, roughness: 0.8 });
    const ropeMat = new THREE.MeshBasicMaterial({ color: 0x6b4a2e });
    const ropeGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 3);
    const target = IS_MOBILE ? 9 : 12;
    let placed = 0;
    for (let i = 0; i < 80 && placed < target; i++) {
      const a = (i / 23) * Math.PI * 2 + 0.4;
      const d = 230 + ((i * 97) % 330);
      const x = Math.cos(a) * d;
      const z = -160 + Math.sin(a) * d;
      const y = 55 + ((i * 43) % 90);
      if (minDistToTrack(track, x, y, z, 6) < 120) continue;
      if (balloons.some((b) => b.group.position.distanceTo(new THREE.Vector3(x, y, z)) < 90)) continue;

      const pal = palettes[placed % palettes.length]!;
      const grp = new THREE.Group();
      const scale = 9 + (placed % 3) * 2.5;
      const env = new THREE.Mesh(
        envelopeGeo,
        new THREE.MeshStandardMaterial({
          map: createBalloonTexture(pal[0], pal[1], pal[2]),
          roughness: 0.55,
          emissive: new THREE.Color(pal[0]),
          emissiveIntensity: 0.08,
        }),
      );
      env.scale.set(scale, scale * 1.18, scale);
      grp.add(env);
      const basket = new THREE.Mesh(basketGeo, basketMat);
      basket.scale.setScalar(scale * 0.22);
      basket.position.y = -scale * 1.75;
      grp.add(basket);
      for (const [rx, rz] of [
        [-0.7, -0.7],
        [0.7, -0.7],
        [-0.7, 0.7],
        [0.7, 0.7],
      ] as const) {
        const rope = new THREE.Mesh(ropeGeo, ropeMat);
        rope.scale.setScalar(scale * 0.2);
        rope.position.set(rx * scale * 0.2, -scale * 1.42, rz * scale * 0.2);
        grp.add(rope);
      }
      grp.position.set(x, y, z);
      root.add(grp);
      balloons.push({ group: grp, baseY: y, phase: placed * 1.7, driftPhase: placed * 0.9 });
      placed++;
    }
  }

  // 9d. Sparkling golden light motes drifting around the islands
  const moteCount = IS_MOBILE ? 140 : 240;
  const moteGeo = new THREE.BufferGeometry();
  const moteBase = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  {
    let placed = 0;
    let guard = 0;
    const islands = track.islands;
    while (placed < moteCount && guard < moteCount * 20 && islands.length > 0) {
      guard++;
      const isl = islands[Math.floor(rng() * islands.length)]!;
      const a = rng() * Math.PI * 2;
      const d = isl.radius * (0.6 + rng() * 1.3);
      const x = isl.x + Math.cos(a) * d;
      const z = isl.z + Math.sin(a) * d;
      const y = isl.y - 6 + rng() * 26;
      if (minDistToTrack(track, x, y, z, 6) < TRACK_HALF_WIDTH + 10) continue;
      moteBase[placed * 3] = x;
      moteBase[placed * 3 + 1] = y;
      moteBase[placed * 3 + 2] = z;
      motePhase[placed] = rng() * Math.PI * 2;
      placed++;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(moteBase.slice(0, placed * 3), 3));
    moteGeo.setDrawRange(0, placed);
  }
  const moteMat = new THREE.PointsMaterial({
    map: glowTex,
    color: 0xffe6a3,
    size: 2.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  root.add(motes);

  // 10. Dedicated Showroom Floating Sky-Pedestal (elevated sunlit overlook above drifting clouds!)
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfff3ea,
    emissive: 0xffab91,
    emissiveIntensity: 0.18,
    roughness: 0.9,
  });
  const showroomAnchor = new THREE.Vector3(0, 148, 0);
  const showroomGroup = new THREE.Group();
  showroomGroup.position.copy(showroomAnchor);

  const pedBase = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 4.4, 1.1, 24),
    new THREE.MeshStandardMaterial({
      color: 0x312e6b,
      roughness: 0.25,
      metalness: 0.35,
    }),
  );
  pedBase.position.y = -1.1;
  showroomGroup.add(pedBase);

  const pedGlowRing = new THREE.Mesh(
    new THREE.TorusGeometry(5.55, 0.22, 10, 36),
    new THREE.MeshBasicMaterial({ color: 0x00f5d4 }),
  );
  pedGlowRing.rotation.x = Math.PI / 2;
  pedGlowRing.position.y = -0.55;
  showroomGroup.add(pedGlowRing);

  const pedInnerRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.8, 0.14, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xffd54f }),
  );
  pedInnerRing.rotation.x = Math.PI / 2;
  pedInnerRing.position.y = -0.52;
  showroomGroup.add(pedInnerRing);

  // Surrounding dreamy clouds right beneath the showroom overlook
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const dist = 16 + (i % 3) * 9;
    const c = new THREE.Group();
    c.position.set(Math.cos(a) * dist, -5.5 - (i % 3) * 2.5, Math.sin(a) * dist);
    for (let p = 0; p < 3; p++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(3.8 + p * 0.9, 10, 8), cloudMat);
      s.position.set((p - 1) * 3.4, (p % 2) * 1.1, 0);
      s.scale.set(1.3, 0.72, 1.0);
      c.add(s);
    }
    showroomGroup.add(c);
  }
  root.add(showroomGroup);

  // 11. Dedicated Victory Podium Sky-Stage
  const podiumAnchor = new THREE.Vector3(240, 152, 240);
  const podiumGroup = new THREE.Group();
  podiumGroup.position.copy(podiumAnchor);
  const tierSpecs: readonly [number, number, number, number][] = [
    [0, 0.6, 0, 0xffd54f], // 1st center gold
    [-6.6, -0.6, 1.2, 0xe2e8f0], // 2nd left silver
    [6.6, -1.2, 1.2, 0xff8a65], // 3rd right coral-bronze
  ];
  for (const [tx, ty, tz, hex] of tierSpecs) {
    const tier = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.8, 2.2, 20),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.25, metalness: 0.35 }),
    );
    tier.position.set(tx, ty - 1.5, tz);
    podiumGroup.add(tier);
  }
  root.add(podiumGroup);

  // v22: world theme tint + landmark scenery + hazard markers
  const themeScenery = buildThemeScenery(track, worldId);
  root.add(themeScenery.group);
  applyWorldTint(root, WORLD_THEMES[worldId]);

  const beaconColors = [0xfff1a8, 0x7dffe9, 0xff9f7a];

  return {
    root,
    trackCurve,
    showroomAnchor,
    podiumAnchor,
    update(dt, time, inactiveCrates, inactivePinatas) {
      // Scroll boost pad chevrons forward
      boostPadTex.offset.y = -(time * 1.8) % 1;
      padGlowMat.opacity = 0.22 + 0.1 * (0.5 + 0.5 * Math.sin(time * 4.0));

      // Waterfalls flow downward
      waterfallTex.offset.y = (time * 0.9) % 1;
      themeScenery.update(time);

      // Start gantry beacons pulse alternately; chasing lights run along the banner
      beaconMats.forEach((m, i) => {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5 + i * Math.PI);
        m.color.setHex(beaconColors[i % beaconColors.length]!).multiplyScalar(0.55 + 0.45 * pulse);
        const glow = beaconGlows[i];
        if (glow) glow.scale.setScalar(5.5 + pulse * 3.0);
      });
      gantryLightMats.forEach((m, i) => {
        const on = (Math.floor(time * 6) + i) % gantryLightMats.length < 3;
        m.color.setHex(on ? 0xffffff : 0xffb35c).multiplyScalar(on ? 1 : 0.6);
      });

      // Pylon caps twinkle gently
      pylonGlowMats.forEach((m, i) => {
        m.color.setHex(i === 0 ? 0x5dffe8 : 0xffb36b).multiplyScalar(0.8 + 0.2 * Math.sin(time * 3 + i * 1.7));
      });

      // Pennants flutter in the sky wind
      for (const p of pennantMeshes) {
        p.mesh.rotation.x = Math.sin(time * 5.2 + p.phase) * p.amp;
        p.mesh.rotation.z = Math.sin(time * 3.1 + p.phase * 1.3) * 0.12;
      }

      // Spin golden rings
      for (let i = 0; i < ringMeshes.length; i++) {
        ringMeshes[i]!.rotation.z = time * (1.2 + (i % 3) * 0.25);
      }

      // Bob & spin Mystery Item Crates, hide while respawning
      for (const mesh of crateMeshes) {
        const id = mesh.userData.id as number;
        const active = !inactiveCrates.has(id);
        mesh.visible = active;
        if (active) {
          mesh.rotation.y = time * 1.9 + id;
          mesh.rotation.x = Math.sin(time * 2.2 + id) * 0.35;
          mesh.position.y = (mesh.userData.baseY as number) + Math.sin(time * 3.1 + id) * 0.45;
        }
      }

      // Bob & spin Floating Piñata Targets
      for (const g of pinataMeshes) {
        const id = g.userData.id as number;
        const active = !inactivePinatas.has(id);
        g.visible = active;
        if (active) {
          g.rotation.y = time * 1.6 + id * 0.8;
          g.position.y = (g.userData.baseY as number) + Math.sin(time * 2.6 + id) * 0.6;
        }
      }

      // Spin island windmills & float monoliths
      for (const hub of windmillBlades) {
        hub.rotation.z -= dt * 1.15;
      }
      for (const mono of monolithMeshes) {
        const seed = mono.userData.seed as number;
        mono.rotation.y = time * 0.75 + seed;
        mono.position.y = (mono.userData.baseY as number) + Math.sin(time * 1.6 + seed) * 1.5;
      }

      // Gently drift puffy clouds
      for (const c of clouds) {
        c.x = c.baseX + Math.sin(time * 0.06 * c.speed) * 18;
      }
      if (clouds.length > 0) writeCloudInstances();

      // Hot-air balloons bob and sway
      for (const b of balloons) {
        b.group.position.y = b.baseY + Math.sin(time * 0.45 + b.phase) * 4.5;
        b.group.rotation.y = time * 0.05 + b.driftPhase;
        b.group.rotation.z = Math.sin(time * 0.6 + b.phase) * 0.04;
      }

      // Sparkling motes twinkle and rise slowly
      const mpos = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = mpos.array as Float32Array;
      const n = mpos.count;
      for (let i = 0; i < n; i++) {
        const ph = motePhase[i]!;
        arr[i * 3] = moteBase[i * 3]! + Math.sin(time * 0.7 + ph) * 1.2;
        arr[i * 3 + 1] = moteBase[i * 3 + 1]! + Math.sin(time * 0.5 + ph * 1.7) * 1.8;
        arr[i * 3 + 2] = moteBase[i * 3 + 2]! + Math.cos(time * 0.6 + ph) * 1.2;
      }
      mpos.needsUpdate = true;
      moteMat.opacity = 0.6 + 0.3 * (0.5 + 0.5 * Math.sin(time * 2.3));

      // Subtle shimmer rotation on showroom pedestal ring
      pedGlowRing.rotation.z = time * 0.4;
      pedInnerRing.rotation.z = -time * 0.6;
    },
  };
}

function buildTrackRibbonGeometry(track: SkyTrack, halfWidth: number): THREE.BufferGeometry {
  const frames = track.frames;
  const n = frames.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const f = frames[i % n]!;
    const v = i / n;
    const lx = f.pos.x - f.right.x * halfWidth;
    const ly = f.pos.y - f.right.y * halfWidth;
    const lz = f.pos.z - f.right.z * halfWidth;
    const rx = f.pos.x + f.right.x * halfWidth;
    const ry = f.pos.y + f.right.y * halfWidth;
    const rz = f.pos.z + f.right.z * halfWidth;

    positions.push(lx, ly, lz, rx, ry, rz);
    normals.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
    uvs.push(0, v, 1, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildTrackUndersideGeometry(track: SkyTrack, halfWidth: number): THREE.BufferGeometry {
  const frames = track.frames;
  const n = frames.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const f = frames[i % n]!;
    const v = i / n;
    const lx = f.pos.x - f.right.x * halfWidth;
    const ly = f.pos.y - f.right.y * halfWidth;
    const lz = f.pos.z - f.right.z * halfWidth;
    const rx = f.pos.x + f.right.x * halfWidth;
    const ry = f.pos.y + f.right.y * halfWidth;
    const rz = f.pos.z + f.right.z * halfWidth;
    const bx = f.pos.x - f.up.x * 3.8;
    const by = f.pos.y - f.up.y * 3.8;
    const bz = f.pos.z - f.up.z * 3.8;

    positions.push(lx, ly, lz, bx, by, bz, rx, ry, rz);
    uvs.push(0, v, 0.5, v, 1, v);

    if (i < n) {
      const a = i * 3;
      const b = (i + 1) * 3;
      // Left bevel face & right bevel face
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
