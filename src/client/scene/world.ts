import * as THREE from 'three';
import { TRACK_HALF_WIDTH } from '../../shared/constants.js';
import { DEFAULT_TRACK, SkyTrack, TRACK_CONTROL_POINTS } from '../../shared/track.js';
import {
  createBoostPadTexture,
  createCheckeredTexture,
  createCrateTexture,
  createGrassTexture,
  createPinataTexture,
  createTrackDeckTexture,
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

export function createSkyWorld(track: SkyTrack = DEFAULT_TRACK): WorldVisuals {
  const root = new THREE.Group();

  // Official Three.js CatmullRomCurve3 sharing the exact same control points
  const trackCurve = new THREE.CatmullRomCurve3(
    TRACK_CONTROL_POINTS.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    true,
    'catmullrom',
    0.5,
  );

  // 1. Floating Sky-Track Ribbon Mesh (deck + sculpted underside keel)
  const deckTex = createTrackDeckTexture();
  const deckGeo = buildTrackRibbonGeometry(track, TRACK_HALF_WIDTH);
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.82,
    metalness: 0.04,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  root.add(deckMesh);

  // Glowing underside floating energy strip along the keel
  const undersideGeo = buildTrackUndersideGeometry(track, TRACK_HALF_WIDTH);
  const undersideMat = new THREE.MeshStandardMaterial({
    color: 0x3b2f63,
    emissive: 0x1d1a4a,
    emissiveIntensity: 0.35,
    roughness: 0.55,
  });
  root.add(new THREE.Mesh(undersideGeo, undersideMat));

  // Neon Wind-Rails along both edges of the track
  const railLeftPts: THREE.Vector3[] = [];
  const railRightPts: THREE.Vector3[] = [];
  for (let i = 0; i < track.frames.length; i += 2) {
    const f = track.frames[i]!;
    railLeftPts.push(
      new THREE.Vector3(
        f.pos.x - f.right.x * (TRACK_HALF_WIDTH + 0.5) + f.up.x * 1.15,
        f.pos.y - f.right.y * (TRACK_HALF_WIDTH + 0.5) + f.up.y * 1.15,
        f.pos.z - f.right.z * (TRACK_HALF_WIDTH + 0.5) + f.up.z * 1.15,
      ),
    );
    railRightPts.push(
      new THREE.Vector3(
        f.pos.x + f.right.x * (TRACK_HALF_WIDTH + 0.5) + f.up.x * 1.15,
        f.pos.y + f.right.y * (TRACK_HALF_WIDTH + 0.5) + f.up.y * 1.15,
        f.pos.z + f.right.z * (TRACK_HALF_WIDTH + 0.5) + f.up.z * 1.15,
      ),
    );
  }
  const railLeftCurve = new THREE.CatmullRomCurve3(railLeftPts, true);
  const railRightCurve = new THREE.CatmullRomCurve3(railRightPts, true);
  const railLeftMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 });
  const railRightMat = new THREE.MeshBasicMaterial({ color: 0xff8a65 });
  root.add(new THREE.Mesh(new THREE.TubeGeometry(railLeftCurve, 320, 0.24, 6, true), railLeftMat));
  root.add(new THREE.Mesh(new THREE.TubeGeometry(railRightCurve, 320, 0.24, 6, true), railRightMat));

  // Spaced floating pylon beacons along track edges for vivid speed cues
  const pylonGeo = new THREE.CylinderGeometry(0.28, 0.44, 2.8, 6);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    emissive: 0xffa000,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });
  for (let i = 0; i < track.frames.length; i += 16) {
    const f = track.frames[i]!;
    for (const side of [-1, 1] as const) {
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.set(
        f.pos.x + f.right.x * side * (TRACK_HALF_WIDTH + 1.0) + f.up.x * 1.2,
        f.pos.y + f.right.y * side * (TRACK_HALF_WIDTH + 1.0) + f.up.y * 1.2,
        f.pos.z + f.right.z * side * (TRACK_HALF_WIDTH + 1.0) + f.up.z * 1.2,
      );
      root.add(pylon);
    }
  }

  // 2. Grand Checkered Start/Finish Arch at s = 0
  const checkTex = createCheckeredTexture();
  const startGroup = new THREE.Group();
  const startTransform = buildMatrixFromFrame(track, 0, 0, 0);
  startGroup.position.copy(startTransform.pos);
  startGroup.quaternion.copy(startTransform.quat);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xffca28,
    roughness: 0.25,
    metalness: 0.25,
  });
  for (const side of [-1, 1] as const) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 19, 10), pillarMat);
    pillar.position.set(side * (TRACK_HALF_WIDTH + 1.2), 9.5, 0);
    startGroup.add(pillar);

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
      bal.position.set(side * (TRACK_HALF_WIDTH + 2.5 + b * 1.2), 20 + b * 2.2, (b - 1) * 1.8);
      startGroup.add(bal);
    }
  }

  const banner = new THREE.Mesh(
    new THREE.BoxGeometry((TRACK_HALF_WIDTH + 1.8) * 2, 3.6, 1.1),
    new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.3 }),
  );
  banner.position.set(0, 17.5, 0);
  startGroup.add(banner);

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
  for (const pad of track.boostPads) {
    const t = buildMatrixFromFrame(track, pad.s, pad.lateral, 0.18);
    const padMesh = new THREE.Mesh(new THREE.PlaneGeometry(pad.width, pad.length), boostPadMat);
    const holder = new THREE.Group();
    holder.position.copy(t.pos);
    holder.quaternion.copy(t.quat);
    padMesh.rotation.x = -Math.PI / 2;
    holder.add(padMesh);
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

  // 7. Neon Wind Arches soaring over the track
  for (const arch of track.arches) {
    const t = buildMatrixFromFrame(track, arch.s, 0, 0);
    const g = new THREE.Group();
    g.position.copy(t.pos);
    g.quaternion.copy(t.quat);

    const archColor = new THREE.Color().setHSL(arch.hue / 360, 0.92, 0.62);
    const archMat = new THREE.MeshStandardMaterial({
      color: archColor,
      emissive: archColor,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(TRACK_HALF_WIDTH + 1.4, 0.65, 8, 28, Math.PI),
      archMat,
    );
    g.add(torus);
    root.add(g);
  }

  // 8. Floating Grassy Islands with rocky cliff undersides, trees, spinning windmills & crystal monoliths
  const grassTex = createGrassTexture();
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.72 });
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xb56b52,
    roughness: 0.85,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.8 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.65 });
  const monolithMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.2,
  });
  const windmillBlades: THREE.Group[] = [];
  const monolithMeshes: THREE.Mesh[] = [];

  for (const isl of track.islands) {
    const g = new THREE.Group();
    g.position.set(isl.x, isl.y, isl.z);

    // Grassy top cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(isl.radius, isl.radius * 0.92, 3.2, 9),
      grassMat,
    );
    cap.position.y = 0;
    g.add(cap);

    // Tapered faceted rocky cliff underside
    const cliff = new THREE.Mesh(
      new THREE.ConeGeometry(isl.radius * 0.95, isl.height * 1.45, 8),
      cliffMat,
    );
    cliff.rotation.x = Math.PI;
    cliff.position.y = -1.6 - isl.height * 0.72;
    g.add(cliff);

    // Stylized stylized trees
    for (let t = 0; t < isl.treeCount; t++) {
      const a = (t / isl.treeCount) * Math.PI * 2 + isl.seed;
      const dist = isl.radius * (0.35 + ((t * 17) % 30) / 100);
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 5.2, 6), trunkMat);
      trunk.position.set(tx, 4.0, tz);
      g.add(trunk);

      const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 0), leafMat);
      canopy.position.set(tx, 7.6, tz);
      g.add(canopy);
    }

    // Spinning sky windmill
    if (isl.hasWindmill) {
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(1.6, 2.7, 13, 8),
        new THREE.MeshStandardMaterial({ color: 0xfff3e0, roughness: 0.6 }),
      );
      tower.position.set(0, 8.0, 0);
      g.add(tower);

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(2.3, 3.2, 8),
        new THREE.MeshStandardMaterial({ color: 0xff7043, roughness: 0.4 }),
      );
      roof.position.set(0, 16.0, 0);
      g.add(roof);

      const hub = new THREE.Group();
      hub.position.set(0, 13.0, 2.1);
      const sailMat = new THREE.MeshStandardMaterial({
        color: 0xffd54f,
        emissive: 0xffb300,
        emissiveIntensity: 0.2,
      });
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.3, 7.8, 0.22), sailMat);
        const angle = (b / 4) * Math.PI * 2;
        blade.position.set(Math.cos(angle) * 4.2, Math.sin(angle) * 4.2, 0);
        blade.rotation.z = angle + Math.PI / 2;
        hub.add(blade);
      }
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

    root.add(g);
  }

  // 9. Puffy Multi-Sphere Sunset Clouds drifting gently around the sky-archipelago
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfff3ea,
    emissive: 0xffab91,
    emissiveIntensity: 0.18,
    roughness: 0.9,
  });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2;
    const dist = 140 + ((i * 71) % 440);
    const cx = Math.cos(angle) * dist;
    const cz = -160 + Math.sin(angle) * dist;
    const cy = 8 + ((i * 37) % 105);

    // Keep clouds comfortably outside the race flight corridor so they never clip the chase camera
    let tooCloseToTrack = false;
    for (let j = 0; j < track.frames.length; j += 10) {
      const fp = track.frames[j]!.pos;
      const d = Math.hypot(cx - fp.x, cy - fp.y, cz - fp.z);
      if (d < 56) {
        tooCloseToTrack = true;
        break;
      }
    }
    if (tooCloseToTrack) continue;

    const cloud = new THREE.Group();
    cloud.position.set(cx, cy, cz);
    cloud.userData = { speed: 1.4 + (i % 5) * 0.45, baseX: cx };

    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 7 + ((i + p * 3) % 7);
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), cloudMat);
      sphere.position.set((p - (puffs - 1) * 0.5) * 8.5, (p % 2) * 2.8, ((p * 5) % 4) - 2);
      sphere.scale.set(1.25, 0.72, 1.0);
      cloud.add(sphere);
    }
    root.add(cloud);
    clouds.push(cloud);
  }

  // 10. Dedicated Showroom Floating Sky-Pedestal (elevated sunlit overlook above drifting clouds!)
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

  return {
    root,
    trackCurve,
    showroomAnchor,
    podiumAnchor,
    update(dt, time, inactiveCrates, inactivePinatas) {
      // Scroll boost pad chevrons forward
      boostPadTex.offset.y = -(time * 1.8) % 1;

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
        const spd = c.userData.speed as number;
        c.position.x = (c.userData.baseX as number) + Math.sin(time * 0.06 * spd) * 18;
      }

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
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const f = frames[i % n]!;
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
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
