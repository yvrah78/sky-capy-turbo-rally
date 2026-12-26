import type {
  TrackArch,
  TrackBoostPad,
  TrackCrate,
  TrackFrame,
  TrackIsland,
  TrackPinata,
  TrackRing,
  Vec3,
} from './types.js';

/**
 * 16 sculpted 3D control points forming a closed, undulating sky-archipelago circuit.
 * Smooth horizontal sweeps + gentle sunset rises & canyon dives, zero self-intersection.
 */
export const TRACK_CONTROL_POINTS: readonly Vec3[] = [
  { x: 0, y: 26, z: 0 },
  { x: 140, y: 30, z: -18 },
  { x: 270, y: 44, z: -78 },
  { x: 350, y: 52, z: -195 },
  { x: 315, y: 38, z: -335 },
  { x: 205, y: 22, z: -425 },
  { x: 75, y: 18, z: -410 },
  { x: -35, y: 32, z: -330 },
  { x: -165, y: 48, z: -345 },
  { x: -295, y: 58, z: -275 },
  { x: -345, y: 42, z: -145 },
  { x: -295, y: 24, z: -20 },
  { x: -225, y: 16, z: 95 },
  { x: -135, y: 28, z: 130 },
  { x: -70, y: 32, z: 75 },
  { x: -42, y: 27, z: 22 },
];

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function normalize(v: Vec3): Vec3 {
  const len = length(v);
  if (len < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Exact uniform Catmull-Rom polynomial (tension = 0.5), matching Three.js CatmullRomCurve3 default.
 */
function evalCatmullRomSegment(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const v0x = (p2.x - p0.x) * 0.5;
  const v0y = (p2.y - p0.y) * 0.5;
  const v0z = (p2.z - p0.z) * 0.5;
  const v1x = (p3.x - p1.x) * 0.5;
  const v1y = (p3.y - p1.y) * 0.5;
  const v1z = (p3.z - p1.z) * 0.5;

  return {
    x: (2 * p1.x - 2 * p2.x + v0x + v1x) * t3 + (-3 * p1.x + 3 * p2.x - 2 * v0x - v1x) * t2 + v0x * t + p1.x,
    y: (2 * p1.y - 2 * p2.y + v0y + v1y) * t3 + (-3 * p1.y + 3 * p2.y - 2 * v0y - v1y) * t2 + v0y * t + p1.y,
    z: (2 * p1.z - 2 * p2.z + v0z + v1z) * t3 + (-3 * p1.z + 3 * p2.z - 2 * v0z - v1z) * t2 + v0z * t + p1.z,
  };
}

export function evalClosedCatmullRom(points: readonly Vec3[], u: number): Vec3 {
  const n = points.length;
  const wrapped = ((u % 1) + 1) % 1;
  const scaled = wrapped * n;
  const idx = Math.floor(scaled) % n;
  const localT = scaled - Math.floor(scaled);
  const p0 = points[(idx - 1 + n) % n]!;
  const p1 = points[idx]!;
  const p2 = points[(idx + 1) % n]!;
  const p3 = points[(idx + 2) % n]!;
  return evalCatmullRomSegment(p0, p1, p2, p3, localT);
}

export class SkyTrack {
  readonly length: number;
  readonly frames: readonly TrackFrame[];
  readonly rings: readonly TrackRing[];
  readonly boostPads: readonly TrackBoostPad[];
  readonly crates: readonly TrackCrate[];
  readonly pinatas: readonly TrackPinata[];
  readonly arches: readonly TrackArch[];
  readonly islands: readonly TrackIsland[];
  readonly minimapPoints: readonly { x: number; z: number }[];
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  constructor(controlPoints: readonly Vec3[] = TRACK_CONTROL_POINTS, sampleCount = 640) {
    // 1. Dense oversampling to compute exact arc-length parameterization
    const denseCount = sampleCount * 4;
    const densePts: Vec3[] = [];
    const cumLen: number[] = [0];

    for (let i = 0; i <= denseCount; i++) {
      const p = evalClosedCatmullRom(controlPoints, i / denseCount);
      densePts.push(p);
      if (i > 0) {
        cumLen.push(cumLen[i - 1]! + length(sub(p, densePts[i - 1]!)));
      }
    }

    this.length = cumLen[denseCount]!;

    // 2. Resample uniformly by arc length
    const rawPos: Vec3[] = [];
    let cursor = 0;
    for (let i = 0; i < sampleCount; i++) {
      const targetS = (i / sampleCount) * this.length;
      while (cursor < denseCount - 1 && cumLen[cursor + 1]! < targetS) {
        cursor++;
      }
      const segStart = cumLen[cursor]!;
      const segEnd = cumLen[cursor + 1]!;
      const frac = segEnd > segStart ? (targetS - segStart) / (segEnd - segStart) : 0;
      rawPos.push(lerpVec3(densePts[cursor]!, densePts[cursor + 1]!, frac));
    }

    // 3. Build stabilized banked frames
    const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
    const tangents: Vec3[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const prev = rawPos[(i - 1 + sampleCount) % sampleCount]!;
      const next = rawPos[(i + 1) % sampleCount]!;
      tangents.push(normalize(sub(next, prev)));
    }

    // Signed horizontal curvature for natural banked track feel
    const curvatures: number[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const tPrev = tangents[(i - 3 + sampleCount) % sampleCount]!;
      const tNext = tangents[(i + 3) % sampleCount]!;
      const dt = sub(tNext, tPrev);
      const flatRight = normalize(cross(tangents[i]!, worldUp));
      curvatures.push(dot(dt, flatRight));
    }

    const frames: TrackFrame[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < sampleCount; i++) {
      const pos = rawPos[i]!;
      const tangent = tangents[i]!;
      const flatRight = normalize(cross(tangent, worldUp));
      const flatUp = normalize(cross(flatRight, tangent));

      // Smooth subtle banking up to ~11 degrees in tight curves
      const bank = Math.max(-0.2, Math.min(0.2, -curvatures[i]! * 1.15));
      const cosB = Math.cos(bank);
      const sinB = Math.sin(bank);
      const right = normalize(add(scale(flatRight, cosB), scale(flatUp, sinB)));
      const up = normalize(cross(right, tangent));

      frames.push({
        s: (i / sampleCount) * this.length,
        pos,
        tangent,
        right,
        up,
        curvature: curvatures[i]!,
      });

      if (pos.x < minX) minX = pos.x;
      if (pos.x > maxX) maxX = pos.x;
      if (pos.z < minZ) minZ = pos.z;
      if (pos.z > maxZ) maxZ = pos.z;
    }

    this.frames = frames;
    this.bounds = { minX, maxX, minZ, maxZ };

    // Minimap polyline (every 5th sample)
    const minimap: { x: number; z: number }[] = [];
    for (let i = 0; i < sampleCount; i += 4) {
      minimap.push({ x: frames[i]!.pos.x, z: frames[i]!.pos.z });
    }
    this.minimapPoints = minimap;

    // 4. Deterministic gameplay features placed around the circuit
    const L = this.length;

    // Spinning Golden Boost Rings (combo arcs & aerial slaloms).
    // High-road chains (altitude >= 6.2) weave left/right as skill lines;
    // low turbo-pad lines sit on the opposite side beneath them.
    const ringSpecs: Array<[number, number, number]> = [
      [0.045, 0, 4.4],
      [0.072, -5.5, 5.4],
      [0.102, 5.5, 6.4],
      [0.165, -7.0, 5.6],
      [0.186, -2.0, 7.0],
      [0.205, 0, 7.2],
      [0.255, 7.5, 4.8],
      [0.325, -4.0, 5.8],
      [0.36, 4.0, 6.5],
      [0.425, 0, 4.5],
      [0.49, -8.0, 5.6],
      [0.535, 0, 6.6],
      [0.585, 8.0, 5.2],
      [0.655, -5.0, 4.9],
      [0.683, 1.5, 6.6],
      [0.71, 6.0, 6.8],
      [0.77, 0, 5.5],
      [0.835, -6.5, 5.8],
      [0.895, 5.5, 5.6],
      [0.945, 0, 4.2],
    ];
    this.rings = ringSpecs.map(([frac, lateral, altitude], id) => ({
      id,
      s: frac * L,
      lateral,
      altitude,
      radius: 4.5,
    }));

    // Checkered Deck Boost Pads (low-road turbo lines, altitude <= 4.0 to collect)
    const padSpecs: Array<[number, number]> = [
      [0.03, 0],
      [0.135, 6.5],
      [0.23, -6.5],
      [0.31, 0],
      [0.405, 7.0],
      [0.515, -6.0],
      [0.625, 0],
      [0.684, -6.5],
      [0.74, -7.0],
      [0.86, 6.5],
      [0.965, 0],
    ];
    this.boostPads = padSpecs.map(([frac, lateral], id) => ({
      id,
      s: frac * L,
      lateral,
      width: 6.4,
      length: 14,
    }));

    // 6 Mystery Crate Gates (3 crates across each gate = 18 crates)
    const crateGateFracs = [0.09, 0.275, 0.455, 0.61, 0.785, 0.915];
    const crates: TrackCrate[] = [];
    let crateId = 0;
    for (const frac of crateGateFracs) {
      for (const lat of [-8.5, 0, 8.5]) {
        crates.push({
          id: crateId++,
          s: frac * L,
          lateral: lat,
          altitude: 3.1,
        });
      }
    }
    this.crates = crates;

    // 12 Floating Piñata / Sky-Buoy Targets (shootable for confetti + speed burst!)
    const pinataSpecs: Array<[number, number, number]> = [
      [0.06, 9.5, 4.6],
      [0.15, -9.0, 5.2],
      [0.22, 8.5, 4.8],
      [0.3, -8.5, 5.5],
      [0.385, 9.0, 4.4],
      [0.47, -9.5, 5.8],
      [0.56, 9.0, 4.8],
      [0.64, -8.5, 5.0],
      [0.725, 8.0, 5.4],
      [0.81, -9.0, 4.6],
      [0.88, 9.5, 5.2],
      [0.935, -8.0, 4.5],
    ];
    this.pinatas = pinataSpecs.map(([frac, lateral, altitude], id) => ({
      id,
      s: frac * L,
      lateral,
      altitude,
      colorIndex: id % 4,
    }));

    // 8 Neon Wind Arches along scenic straights/curves
    const archFracs = [0.12, 0.24, 0.37, 0.5, 0.63, 0.75, 0.87, 0.975];
    this.arches = archFracs.map((frac, id) => ({
      id,
      s: frac * L,
      hue: (id * 45 + 175) % 360,
    }));

    // 22 Floating Grassy Archipelago Islands safely outside the flyable track corridor
    const islands: TrackIsland[] = [];
    for (let i = 0; i < 22; i++) {
      const frac = (i + 0.35) / 22;
      const f = this.sampleAt(frac * L);
      const side = i % 2 === 0 ? 1 : -1;
      const offsetDist = 52 + ((i * 29) % 44);
      const yOffset = -14 + ((i * 19) % 30);
      const candPos: Vec3 = {
        x: f.pos.x + f.right.x * side * offsetDist,
        y: Math.max(8, f.pos.y + yOffset),
        z: f.pos.z + f.right.z * side * offsetDist,
      };
      // Ensure island never intrudes on another section of the spline
      let tooClose = false;
      for (let j = 0; j < frames.length; j += 8) {
        const d = length(sub(candPos, frames[j]!.pos));
        if (d < 36) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        islands.push({
          id: islands.length,
          x: candPos.x,
          y: candPos.y,
          z: candPos.z,
          radius: 13 + ((i * 7) % 14),
          height: 12 + ((i * 5) % 11),
          hasWindmill: i % 4 === 0,
          hasMonolith: i % 4 === 2,
          treeCount: 2 + (i % 4),
          seed: i * 131 + 17,
        });
      }
    }
    this.islands = islands;
  }

  wrapS(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /**
   * Signed shortest arc-length delta from `fromS` to `toS` on the closed loop.
   */
  signedDeltaS(fromS: number, toS: number): number {
    const L = this.length;
    let d = this.wrapS(toS) - this.wrapS(fromS);
    if (d > L * 0.5) d -= L;
    if (d < -L * 0.5) d += L;
    return d;
  }

  sampleAt(s: number): TrackFrame {
    const n = this.frames.length;
    const wrapped = this.wrapS(s);
    const exact = (wrapped / this.length) * n;
    const i0 = Math.floor(exact) % n;
    const i1 = (i0 + 1) % n;
    const t = exact - Math.floor(exact);
    const a = this.frames[i0]!;
    const b = this.frames[i1]!;
    return {
      s: wrapped,
      pos: lerpVec3(a.pos, b.pos, t),
      tangent: normalize(lerpVec3(a.tangent, b.tangent, t)),
      right: normalize(lerpVec3(a.right, b.right, t)),
      up: normalize(lerpVec3(a.up, b.up, t)),
      curvature: a.curvature + (b.curvature - a.curvature) * t,
    };
  }

  splineToWorld(s: number, lateral: number, altitude: number): Vec3 {
    const f = this.sampleAt(s);
    return {
      x: f.pos.x + f.right.x * lateral + f.up.x * altitude,
      y: f.pos.y + f.right.y * lateral + f.up.y * altitude,
      z: f.pos.z + f.right.z * lateral + f.up.z * altitude,
    };
  }
}

export const DEFAULT_TRACK = new SkyTrack();
