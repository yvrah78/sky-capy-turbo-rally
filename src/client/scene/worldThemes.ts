import * as THREE from 'three';
import type { SkyTrack } from '../../shared/track.js';
import { getWorldHazards, type WorldId } from '../../shared/worlds.js';
import { DEFAULT_SKY_PALETTE, type SkyPalette } from './skyDome.js';

type RGB = readonly [number, number, number];

export interface WorldTheme {
  id: WorldId;
  sky: SkyPalette;
  hemiSky: number;
  hemiGround: number;
  sunColor: number;
  sunIntensity: number;
  fogDensity: number;
  /** Multiplicative tints applied to the shared archipelago geometry. */
  deckTint: number;
  islandTop: number;
  islandRock: number;
  foliage: number;
  rail: number;
  curbA: number;
  curbB: number;
  waterfall: number;
}

const hexToRgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

export const WORLD_THEMES: Record<WorldId, WorldTheme> = {
  sunset: {
    id: 'sunset',
    sky: DEFAULT_SKY_PALETTE,
    hemiSky: 0xa6e6f2,
    hemiGround: 0xffc79a,
    sunColor: 0xffe3b8,
    sunIntensity: 2.15,
    fogDensity: 0.0012,
    deckTint: 0xffffff,
    islandTop: 0xffffff,
    islandRock: 0xffffff,
    foliage: 0xffffff,
    rail: 0xffffff,
    curbA: 0xff6b4a,
    curbB: 0xfff6e0,
    waterfall: 0xffffff,
  },
  volcano: {
    id: 'volcano',
    sky: {
      stops: [
        [0.55, 0.16, 0.08],
        [0.72, 0.22, 0.08],
        [0.62, 0.2, 0.12],
        [0.42, 0.16, 0.16],
        [0.28, 0.13, 0.17],
        [0.18, 0.1, 0.15],
        [0.1, 0.06, 0.11],
      ],
      horizonGlow: [1.0, 0.42, 0.12],
      sunHalo: [1.0, 0.38, 0.12],
      sunDisc: [1.0, 0.62, 0.32],
      cloudLit: [0.62, 0.36, 0.3],
      cloudShade: [0.3, 0.18, 0.2],
      sea: [
        [0.35, 0.06, 0.02],
        [0.85, 0.24, 0.04],
        [1.0, 0.55, 0.1],
        [0.18, 0.05, 0.04],
      ],
      seaMist: [0.62, 0.2, 0.08],
      starAmount: 0,
      auroraAmount: 0,
      horizonColor: 0xb8380f,
    },
    hemiSky: 0xff8a5c,
    hemiGround: 0xff5722,
    sunColor: 0xffa06a,
    sunIntensity: 1.9,
    fogDensity: 0.0016,
    deckTint: 0x8a7a78,
    islandTop: 0x4a3a3a,
    islandRock: 0x3a2626,
    foliage: 0x5a2a1a,
    rail: 0xff7043,
    curbA: 0xff3d00,
    curbB: 0x2b1b1b,
    waterfall: 0xff6d00,
  },
  neon: {
    id: 'neon',
    sky: {
      stops: [
        [0.16, 0.08, 0.32],
        [0.2, 0.08, 0.38],
        [0.14, 0.07, 0.32],
        [0.09, 0.06, 0.26],
        [0.06, 0.05, 0.2],
        [0.03, 0.03, 0.14],
        [0.01, 0.01, 0.07],
      ],
      horizonGlow: [0.95, 0.2, 0.75],
      sunHalo: [0.3, 0.8, 1.0],
      sunDisc: [0.85, 0.95, 1.0],
      cloudLit: [0.45, 0.25, 0.7],
      cloudShade: [0.16, 0.1, 0.32],
      sea: [
        [0.05, 0.03, 0.14],
        [0.12, 0.08, 0.3],
        [0.3, 0.15, 0.55],
        [0.02, 0.02, 0.08],
      ],
      seaMist: [0.2, 0.08, 0.36],
      starAmount: 1,
      auroraAmount: 0,
      horizonColor: 0x2a1450,
    },
    hemiSky: 0x7c6bff,
    hemiGround: 0xff4fd8,
    sunColor: 0xb8c8ff,
    sunIntensity: 1.25,
    fogDensity: 0.0014,
    deckTint: 0x6a6f9a,
    islandTop: 0x2a2d55,
    islandRock: 0x1c1e3e,
    foliage: 0x30356b,
    rail: 0xff2bd6,
    curbA: 0x00e5ff,
    curbB: 0xff2bd6,
    waterfall: 0x00e5ff,
  },
  aurora: {
    id: 'aurora',
    sky: {
      stops: [
        [0.12, 0.2, 0.36],
        [0.14, 0.24, 0.42],
        [0.1, 0.2, 0.38],
        [0.07, 0.15, 0.32],
        [0.05, 0.1, 0.26],
        [0.03, 0.06, 0.18],
        [0.01, 0.03, 0.1],
      ],
      horizonGlow: [0.3, 0.9, 0.75],
      sunHalo: [0.55, 0.75, 1.0],
      sunDisc: [0.9, 0.96, 1.0],
      cloudLit: [0.55, 0.7, 0.85],
      cloudShade: [0.22, 0.32, 0.5],
      sea: [
        [0.35, 0.48, 0.66],
        [0.7, 0.82, 0.94],
        [0.92, 0.97, 1.0],
        [0.3, 0.45, 0.62],
      ],
      seaMist: [0.16, 0.26, 0.42],
      starAmount: 0.9,
      auroraAmount: 1,
      horizonColor: 0x1d3358,
    },
    hemiSky: 0x9fd8ff,
    hemiGround: 0xdff6ff,
    sunColor: 0xcfe6ff,
    sunIntensity: 1.6,
    fogDensity: 0.0013,
    deckTint: 0xd6ecff,
    islandTop: 0xf2fbff,
    islandRock: 0x8fb4d6,
    foliage: 0xdff4ea,
    rail: 0x7dffe0,
    curbA: 0x4fc3f7,
    curbB: 0xffffff,
    waterfall: 0xbfe9ff,
  },
  ruins: {
    id: 'ruins',
    sky: {
      stops: [
        [0.98, 0.86, 0.62],
        [0.98, 0.82, 0.55],
        [0.92, 0.76, 0.52],
        [0.72, 0.7, 0.62],
        [0.5, 0.66, 0.78],
        [0.32, 0.56, 0.82],
        [0.18, 0.44, 0.78],
      ],
      horizonGlow: [1.0, 0.86, 0.55],
      sunHalo: [1.0, 0.9, 0.6],
      sunDisc: [1.0, 0.98, 0.9],
      cloudLit: [1.0, 0.96, 0.86],
      cloudShade: [0.86, 0.74, 0.58],
      sea: [
        [0.72, 0.52, 0.3],
        [0.9, 0.72, 0.44],
        [1.0, 0.88, 0.62],
        [0.8, 0.62, 0.38],
      ],
      seaMist: [0.96, 0.82, 0.56],
      starAmount: 0,
      auroraAmount: 0,
      horizonColor: 0xf6cf8a,
    },
    hemiSky: 0xbfe3ff,
    hemiGround: 0xe8b878,
    sunColor: 0xfff1cf,
    sunIntensity: 2.4,
    fogDensity: 0.0011,
    deckTint: 0xf1d7a8,
    islandTop: 0xe2b878,
    islandRock: 0xb07a45,
    foliage: 0x8aa04a,
    rail: 0xffc857,
    curbA: 0xc0392b,
    curbB: 0xfff1cf,
    waterfall: 0xf3d9a4,
  },
};

void hexToRgb;

/**
 * Recolour the shared archipelago geometry for a world by tinting materials.
 * Rules key off original colours so gameplay objects (rings, crates) stay readable.
 */
export function applyWorldTint(root: THREE.Object3D, theme: WorldTheme): void {
  if (theme.id === 'sunset') return;
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      const m = mat as THREE.MeshStandardMaterial & { color?: THREE.Color };
      if (!m.color) continue;
      const hex = m.color.getHex();
      // Track deck / keel use white with texture maps
      if (m.userData?.tintRole === 'deck') {
        m.color.setHex(theme.deckTint);
        continue;
      }
      // Grass tops
      if (m.userData?.tintRole === 'islandTop') {
        m.color.setHex(theme.islandTop);
        continue;
      }
      // Cliff rock
      if (m.userData?.tintRole === 'islandRock') {
        m.color.setHex(theme.islandRock);
        continue;
      }
      if (m.userData?.tintRole === 'foliage') {
        m.color.setHex(theme.foliage);
        continue;
      }
      if (hex === 0x00f5d4 || hex === 0xff8a65) {
        if ((m as THREE.Material).type === 'MeshBasicMaterial') m.color.setHex(theme.rail);
        continue;
      }
      if ((m as THREE.Material).type === 'MeshBasicMaterial' && m.map && m.transparent) {
        m.color.setHex(theme.waterfall);
      }
    }
  });
  // Instanced curbs carry per-instance colours: retint by instance index parity
  root.traverse((obj) => {
    const inst = obj as THREE.InstancedMesh;
    if (!inst.isInstancedMesh || !inst.instanceColor) return;
    const geo = inst.geometry as THREE.BoxGeometry;
    if (geo.type !== 'BoxGeometry') return;
    const c = new THREE.Color();
    for (let i = 0; i < inst.count; i++) {
      inst.getColorAt(i, c);
      const hex = c.getHex();
      if (hex === 0xff6b4a) inst.setColorAt(i, c.setHex(theme.curbA));
      else if (hex === 0xfff6e0) inst.setColorAt(i, c.setHex(theme.curbB));
    }
    inst.instanceColor.needsUpdate = true;
  });
}

export interface ThemeScenery {
  group: THREE.Group;
  update(time: number): void;
}

function placeBeside(
  track: SkyTrack,
  frac: number,
  side: number,
  dist: number,
  yOff: number,
): THREE.Vector3 {
  const f = track.sampleAt(frac * track.length);
  return new THREE.Vector3(
    f.pos.x + f.right.x * side * dist,
    f.pos.y + yOff,
    f.pos.z + f.right.z * side * dist,
  );
}

function farFromTrack(track: SkyTrack, p: THREE.Vector3, minDist: number): boolean {
  for (let j = 0; j < track.frames.length; j += 6) {
    const q = track.frames[j]!.pos;
    if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < minDist) return false;
  }
  return true;
}

/** Distinct landmark scenery + animated hazard markers for each new world. */
export function buildThemeScenery(track: SkyTrack, worldId: WorldId): ThemeScenery {
  const group = new THREE.Group();
  const animated: Array<(t: number) => void> = [];
  const mobile =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const density = mobile ? 0.7 : 1;

  if (worldId === 'volcano') {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2e1f1f, roughness: 0.95, flatShading: true });
    const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff6a00 });
    const count = Math.round(9 * density);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.5) / count, side, 120 + (i % 3) * 45, -26);
      if (!farFromTrack(track, p, 70)) continue;
      const h = 70 + (i % 4) * 22;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(46 + (i % 3) * 12, h, 7, 1, true), rockMat);
      cone.position.copy(p).setY(p.y + h / 2 - 20);
      group.add(cone);
      const crater = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, 3, 10), lavaMat);
      crater.position.copy(cone.position).setY(cone.position.y + h / 2 - 1);
      group.add(crater);
      const glow = new THREE.PointLight(0xff5a1f, 0, 0); // placeholder, lights are costly; emissive used instead
      void glow;
    }
    // Basalt columns near the track
    const colGeo = new THREE.CylinderGeometry(2.2, 2.6, 1, 6);
    const cols = new THREE.InstancedMesh(colGeo, rockMat, Math.round(60 * density));
    const m = new THREE.Matrix4();
    let ci = 0;
    for (let i = 0; i < cols.count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.3) / cols.count, side, 30 + (i % 4) * 6, -8);
      if (!farFromTrack(track, p, 26)) continue;
      const h = 10 + (i % 5) * 5;
      m.compose(p.clone().setY(p.y + h / 2), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
      cols.setMatrixAt(ci++, m);
    }
    cols.count = ci;
    group.add(cols);
  } else if (worldId === 'neon') {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x14163a,
      roughness: 0.4,
      metalness: 0.5,
      emissive: 0x0a0a24,
    });
    const winColors = [0x00e5ff, 0xff2bd6, 0xfff176, 0x7c4dff];
    const count = Math.round(70 * density);
    const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let ti = 0;
    const strips: { p: THREE.Vector3; h: number; w: number; c: number }[] = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const ring = Math.floor(i / 2) % 3;
      const p = placeBeside(track, (i + 0.5) / count, side, 55 + ring * 55 + (i % 5) * 7, 0);
      if (!farFromTrack(track, p, 42)) continue;
      const h = 40 + ((i * 37) % 110);
      const w = 12 + ((i * 13) % 12);
      p.y = -30 + h / 2;
      m.compose(p, q, new THREE.Vector3(w, h, w));
      towers.setMatrixAt(ti++, m);
      strips.push({ p: p.clone(), h, w, c: winColors[i % winColors.length]! });
    }
    towers.count = ti;
    group.add(towers);
    // Glowing neon edge strips (instanced, emissive basic material)
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const stripMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stripMat, Math.max(1, strips.length * 2));
    let si = 0;
    const col = new THREE.Color();
    for (const s of strips) {
      for (const off of [-1, 1]) {
        m.compose(
          new THREE.Vector3(s.p.x + off * (s.w / 2 + 0.2), s.p.y, s.p.z + s.w / 2 + 0.2),
          q,
          new THREE.Vector3(0.7, s.h * 0.92, 0.7),
        );
        stripMesh.setMatrixAt(si, m);
        stripMesh.setColorAt(si, col.setHex(s.c));
        si++;
      }
    }
    stripMesh.count = si;
    group.add(stripMesh);
    // Giant holographic ring billboard high above the city
    const holo = new THREE.Mesh(
      new THREE.TorusGeometry(60, 2.2, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xff2bd6, transparent: true, opacity: 0.75 }),
    );
    holo.position.set(0, 190, -120);
    group.add(holo);
    animated.push((t) => {
      holo.rotation.y = t * 0.2;
      holo.rotation.x = Math.sin(t * 0.3) * 0.2;
    });
  } else if (worldId === 'aurora') {
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4fbff, roughness: 0.8, flatShading: true });
    const iceMat = new THREE.MeshStandardMaterial({
      color: 0x9fe3ff,
      roughness: 0.15,
      metalness: 0.1,
      emissive: 0x2a6f9a,
      emissiveIntensity: 0.35,
      flatShading: true,
      transparent: true,
      opacity: 0.88,
    });
    const count = Math.round(12 * density);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.4) / count, side, 130 + (i % 3) * 50, -30);
      if (!farFromTrack(track, p, 80)) continue;
      const h = 90 + (i % 4) * 30;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(55 + (i % 3) * 15, h, 6), snowMat);
      peak.position.copy(p).setY(p.y + h / 2 - 25);
      group.add(peak);
    }
    const crystalCount = Math.round(48 * density);
    const crystals = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), iceMat, crystalCount);
    const m = new THREE.Matrix4();
    const qq = new THREE.Quaternion();
    const e = new THREE.Euler();
    let xi = 0;
    for (let i = 0; i < crystalCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.2) / crystalCount, side, 28 + (i % 3) * 7, -2);
      if (!farFromTrack(track, p, 25)) continue;
      const h = 8 + (i % 5) * 4;
      e.set(0, i * 0.7, ((i % 3) - 1) * 0.15);
      qq.setFromEuler(e);
      m.compose(p.clone().setY(p.y + h * 0.4), qq, new THREE.Vector3(2.2, h, 2.2));
      crystals.setMatrixAt(xi++, m);
    }
    crystals.count = xi;
    group.add(crystals);
  } else if (worldId === 'ruins') {
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd9a35f, roughness: 0.9, flatShading: true });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xc89b62, roughness: 0.85, flatShading: true });
    const count = Math.round(8 * density);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.5) / count, side, 110 + (i % 3) * 40, -22);
      if (!farFromTrack(track, p, 70)) continue;
      const size = 34 + (i % 3) * 12;
      const pyr = new THREE.Mesh(new THREE.ConeGeometry(size, size * 0.9, 4), sandMat);
      pyr.rotation.y = Math.PI / 4;
      pyr.position.copy(p).setY(p.y + size * 0.45 - 10);
      group.add(pyr);
    }
    // Temple columns and broken arches beside the track
    const colCount = Math.round(40 * density);
    for (let i = 0; i < colCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const p = placeBeside(track, (i + 0.25) / colCount, side, 30 + (i % 3) * 8, 0);
      if (!farFromTrack(track, p, 26)) continue;
      const h = 12 + (i % 4) * 4;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.1, h, 8), stoneMat);
      col.position.copy(p).setY(p.y + h / 2 - 6);
      if (i % 5 === 0) col.rotation.z = 0.35;
      group.add(col);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.4, 5.2), stoneMat);
      cap.position.copy(col.position).setY(col.position.y + h / 2 + 0.7);
      if (i % 5 !== 0) group.add(cap);
    }
    // Floating obelisks
    const obMat = new THREE.MeshStandardMaterial({ color: 0xb98950, roughness: 0.7, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const p = placeBeside(track, (i + 0.7) / 6, side, 48, 14 + (i % 3) * 5);
      if (!farFromTrack(track, p, 30)) continue;
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.4, 22, 4), obMat);
      ob.position.copy(p);
      group.add(ob);
      const base = ob.position.y;
      animated.push((t) => {
        ob.position.y = base + Math.sin(t * 0.8 + i) * 1.5;
        ob.rotation.y = t * 0.3;
      });
    }
  }

  // Hazard markers on the deck (world-specific look, animated)
  const hazards = getWorldHazards(worldId);
  for (const hz of hazards) {
    const f = track.sampleAt(hz.s);
    const pos = new THREE.Vector3(
      f.pos.x + f.right.x * hz.lateral + f.up.x * 0.25,
      f.pos.y + f.right.y * hz.lateral + f.up.y * 0.25,
      f.pos.z + f.right.z * hz.lateral + f.up.z * 0.25,
    );
    const right = new THREE.Vector3(f.right.x, f.right.y, f.right.z);
    const up = new THREE.Vector3(f.up.x, f.up.y, f.up.z);
    const fwd = new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z);
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, fwd).normalize(), up, fwd);
    const quat = new THREE.Quaternion().setFromRotationMatrix(basis);
    void right;
    const marker = new THREE.Group();
    marker.position.copy(pos);
    marker.quaternion.copy(quat);
    if (hz.kind === 'lava_vent') {
      const pool = new THREE.Mesh(
        new THREE.CircleGeometry(hz.halfWid, 18),
        new THREE.MeshBasicMaterial({ color: 0xff6d00, transparent: true, opacity: 0.9 }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.scale.y = hz.halfLen / hz.halfWid;
      marker.add(pool);
      const plume = new THREE.Mesh(
        new THREE.ConeGeometry(hz.halfWid * 0.55, 7, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffab40, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      plume.position.y = 3.5;
      marker.add(plume);
      animated.push((t) => {
        const k = 0.8 + 0.35 * Math.max(0, Math.sin(t * 2.2 + hz.id * 1.7));
        plume.scale.set(k, k, k);
      });
    } else if (hz.kind === 'energy_barrier') {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(hz.halfWid * 2, 5.5, 0.6),
        new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      wall.position.y = 2.8;
      marker.add(wall);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(hz.halfWid * 2 + 0.8, 0.5, 0.9),
        new THREE.MeshBasicMaterial({ color: 0xff2bd6 }),
      );
      frame.position.y = 5.6;
      marker.add(frame);
      animated.push((t) => {
        (wall.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.25 * Math.sin(t * 5 + hz.id);
      });
    } else if (hz.kind === 'ice_patch') {
      const ice = new THREE.Mesh(
        new THREE.CircleGeometry(hz.halfWid, 20),
        new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.7 }),
      );
      ice.rotation.x = -Math.PI / 2;
      ice.scale.y = hz.halfLen / hz.halfWid;
      marker.add(ice);
    } else {
      const sand = new THREE.Mesh(
        new THREE.SphereGeometry(hz.halfWid, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xe0b070, roughness: 1, flatShading: true }),
      );
      sand.scale.set(1, 0.35, hz.halfLen / hz.halfWid);
      marker.add(sand);
    }
    group.add(marker);
  }

  return {
    group,
    update(time: number) {
      for (const fn of animated) fn(time);
    },
  };
}
