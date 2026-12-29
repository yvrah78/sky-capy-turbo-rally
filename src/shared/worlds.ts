import type { Vec3 } from './types.js';
import { SkyTrack, TRACK_CONTROL_POINTS } from './track.js';

/**
 * World registry (v22). Each world owns a distinct closed circuit layout plus a
 * visual theme id consumed by the client (sky, palette, scenery, hazards).
 * Shared by server (authoritative simulation track) and client (rendering, minimap).
 */
export type WorldId = 'sunset' | 'volcano' | 'neon' | 'aurora' | 'ruins';

export type HazardKind = 'lava_vent' | 'energy_barrier' | 'ice_patch' | 'sand_drift';

export interface WorldHazard {
  id: number;
  kind: HazardKind;
  /** Track arc-length position of the hazard centre. */
  s: number;
  lateral: number;
  /** Half-extent along the track (m). */
  halfLen: number;
  /** Half-extent across the track (m). */
  halfWid: number;
}

export interface WorldDefinition {
  id: WorldId;
  nameEn: string;
  nameEs: string;
  tagEn: string;
  tagEs: string;
  controlPoints: readonly Vec3[];
  hazardKind: HazardKind | null;
  /** Swatch colours for the lobby picker (CSS). */
  swatch: readonly [string, string, string];
}

interface LoopSpec {
  count: number;
  radiusX: number;
  radiusZ: number;
  /** Superellipse exponent: 2 = ellipse, higher = squarer corners. */
  squareness: number;
  /** Radial modulation harmonics [amplitude fraction, frequency, phase]. */
  harmonics: ReadonlyArray<readonly [number, number, number]>;
  baseY: number;
  elevation: ReadonlyArray<readonly [number, number, number]>;
  rotate?: number;
}

function buildLoop(spec: LoopSpec): Vec3[] {
  const pts: Vec3[] = [];
  const rot = spec.rotate ?? 0;
  for (let i = 0; i < spec.count; i++) {
    const t = (i / spec.count) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const p = spec.squareness;
    // Superellipse radius in direction t
    const se = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(s), p), -1 / p);
    let mod = 1;
    for (const [amp, freq, phase] of spec.harmonics) mod += amp * Math.sin(freq * t + phase);
    const lx = spec.radiusX * se * mod * c;
    const lz = spec.radiusZ * se * mod * s;
    let y = spec.baseY;
    for (const [amp, freq, phase] of spec.elevation) y += amp * Math.sin(freq * t + phase);
    pts.push({
      x: Math.round((lx * Math.cos(rot) - lz * Math.sin(rot)) * 10) / 10,
      y: Math.round(y * 10) / 10,
      z: Math.round((lx * Math.sin(rot) + lz * Math.cos(rot)) * 10) / 10,
    });
  }
  return pts;
}

const VOLCANO_POINTS = buildLoop({
  count: 18,
  radiusX: 330,
  radiusZ: 230,
  squareness: 2,
  harmonics: [
    [0.1, 3, 0.6],
    [0.05, 5, 2.1],
  ],
  baseY: 30,
  elevation: [
    [16, 2, 0.4],
    [7, 5, 1.3],
  ],
});

const NEON_POINTS = buildLoop({
  count: 20,
  radiusX: 340,
  radiusZ: 250,
  squareness: 3.2,
  harmonics: [
    [0.06, 4, 0.3],
    [0.03, 2, 1.0],
  ],
  baseY: 34,
  elevation: [
    [6, 3, 0.0],
    [3, 7, 2.0],
  ],
  rotate: 0.35,
});

const AURORA_POINTS = buildLoop({
  count: 18,
  radiusX: 300,
  radiusZ: 270,
  squareness: 2.2,
  harmonics: [
    [0.12, 2, 1.2],
    [0.06, 6, 0.2],
  ],
  baseY: 40,
  elevation: [
    [22, 3, 0.9],
    [6, 6, 0.0],
  ],
});

const RUINS_POINTS = buildLoop({
  count: 20,
  radiusX: 360,
  radiusZ: 210,
  squareness: 2,
  harmonics: [
    [0.14, 4, 0.0],
    [0.05, 3, 1.7],
  ],
  baseY: 24,
  elevation: [
    [5, 4, 0.5],
    [3, 2, 0.0],
  ],
  rotate: -0.2,
});

export const DEFAULT_WORLD_ID: WorldId = 'sunset';

export const WORLD_IDS: readonly WorldId[] = ['sunset', 'volcano', 'neon', 'aurora', 'ruins'] as const;

export const WORLDS: Record<WorldId, WorldDefinition> = {
  sunset: {
    id: 'sunset',
    nameEn: 'Sunset Archipelago',
    nameEs: 'Archipiélago del Atardecer',
    tagEn: 'Classic golden-hour sky islands',
    tagEs: 'Islas clásicas al atardecer',
    controlPoints: TRACK_CONTROL_POINTS,
    hazardKind: null,
    swatch: ['#ffc08f', '#ff8a65', '#38bdf8'],
  },
  volcano: {
    id: 'volcano',
    nameEn: 'Volcanic Canyon',
    nameEs: 'Cañón Volcánico',
    tagEn: 'Lava rivers, ash sky, erupting vents',
    tagEs: 'Ríos de lava, cielo de ceniza, fumarolas',
    controlPoints: VOLCANO_POINTS,
    hazardKind: 'lava_vent',
    swatch: ['#3b0a0a', '#ff5722', '#ffb300'],
  },
  neon: {
    id: 'neon',
    nameEn: 'Neon Night City',
    nameEs: 'Ciudad Neón Nocturna',
    tagEn: 'Midnight skyline and glowing barriers',
    tagEs: 'Rascacielos de medianoche y barreras',
    controlPoints: NEON_POINTS,
    hazardKind: 'energy_barrier',
    swatch: ['#0b0b2a', '#ff2bd6', '#00e5ff'],
  },
  aurora: {
    id: 'aurora',
    nameEn: 'Frozen Aurora Peaks',
    nameEs: 'Picos Helados de Aurora',
    tagEn: 'Snowy peaks under the northern lights',
    tagEs: 'Picos nevados bajo la aurora boreal',
    controlPoints: AURORA_POINTS,
    hazardKind: 'ice_patch',
    swatch: ['#04122e', '#4dffb8', '#b388ff'],
  },
  ruins: {
    id: 'ruins',
    nameEn: 'Desert Ruins',
    nameEs: 'Ruinas del Desierto',
    tagEn: 'Sun-baked temples and sand drifts',
    tagEs: 'Templos bajo el sol y dunas de arena',
    controlPoints: RUINS_POINTS,
    hazardKind: 'sand_drift',
    swatch: ['#ffe0a3', '#d98c4a', '#8d5a2b'],
  },
};

export function isWorldId(raw: unknown): raw is WorldId {
  return typeof raw === 'string' && (WORLD_IDS as readonly string[]).includes(raw);
}

export function validateWorldId(raw: unknown): WorldId | null {
  return isWorldId(raw) ? raw : null;
}

const trackCache = new Map<WorldId, SkyTrack>();

export function getWorldTrack(id: WorldId): SkyTrack {
  let t = trackCache.get(id);
  if (!t) {
    t = new SkyTrack(WORLDS[id].controlPoints);
    trackCache.set(id, t);
  }
  return t;
}

/** Hazard placement fractions per world (kept off the start straight). */
const HAZARD_LAYOUT: Record<HazardKind, ReadonlyArray<readonly [number, number]>> = {
  lava_vent: [
    [0.14, -6],
    [0.3, 6.5],
    [0.47, 0],
    [0.62, -6.5],
    [0.8, 6],
  ],
  energy_barrier: [
    [0.18, 7],
    [0.36, -7],
    [0.55, 7],
    [0.72, -7],
    [0.9, 0],
  ],
  ice_patch: [
    [0.12, 0],
    [0.33, -5],
    [0.5, 5],
    [0.68, 0],
    [0.86, -5],
  ],
  sand_drift: [
    [0.16, 6],
    [0.34, -6],
    [0.52, 6],
    [0.7, -6],
    [0.88, 6],
  ],
};

export function getWorldHazards(id: WorldId): WorldHazard[] {
  const kind = WORLDS[id].hazardKind;
  if (!kind) return [];
  const track = getWorldTrack(id);
  return HAZARD_LAYOUT[kind].map(([frac, lateral], idx) => ({
    id: idx,
    kind,
    s: frac * track.length,
    lateral,
    halfLen: kind === 'ice_patch' ? 9 : 4.5,
    halfWid: kind === 'ice_patch' ? 6 : kind === 'energy_barrier' ? 4.2 : 4.6,
  }));
}
