import * as THREE from 'three';

/**
 * Procedural canvas textures for Sky Capy: Turbo Rally (workstream A).
 * Everything is generated on a <canvas>; there are no external images or URLs.
 * All pre-existing exports keep their signatures.
 */

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/** Deterministic PRNG so textures look identical on every device and reload. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cachedAnisotropy = 4;

/** Called once by the renderer with the GPU's max anisotropy (clamped to 8). */
export function setTextureAnisotropy(maxAnisotropy: number): void {
  if (Number.isFinite(maxAnisotropy) && maxAnisotropy >= 1) {
    cachedAnisotropy = Math.max(1, Math.min(8, Math.floor(maxAnisotropy)));
  }
}

function finishColorTexture(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = cachedAnisotropy;
  return tex;
}

/** Cheap value-noise speckle, used for lane grain and stone texture. */
function speckle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  rnd: () => number,
  light: string,
  dark: string,
  maxSize = 2.2,
): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const s = 0.6 + rnd() * maxSize;
    ctx.fillStyle = rnd() > 0.5 ? light : dark;
    ctx.fillRect(x, y, s, s);
  }
}

// ---------------------------------------------------------------------------
// Track deck: sunlit warm paved sky-road, painted curb chevrons, lane grain
// ---------------------------------------------------------------------------

export function createTrackDeckTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 1024;
  const [canvas, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(20261221);

  // Warm sunlit stone deck with a soft golden center highlight
  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0.0, '#e9b98a');
  bg.addColorStop(0.12, '#f3cfa0');
  bg.addColorStop(0.5, '#f8dcb2');
  bg.addColorStop(0.88, '#f3cfa0');
  bg.addColorStop(1.0, '#e9b98a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Large sculpted paving slabs (staggered rows) with soft bevels
  const rows = 16;
  const rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = r % 2 === 0 ? 0 : 64;
    for (let x = -128 + offset; x < W; x += 128) {
      const tint = rnd();
      ctx.fillStyle =
        tint > 0.66 ? 'rgba(255, 244, 214, 0.16)' : tint > 0.33 ? 'rgba(214, 140, 90, 0.10)' : 'rgba(255, 214, 150, 0.12)';
      ctx.fillRect(x + 3, y + 3, 122, rowH - 6);
      // top-left sunlit bevel + bottom-right shade
      ctx.fillStyle = 'rgba(255, 252, 235, 0.28)';
      ctx.fillRect(x + 3, y + 3, 122, 3);
      ctx.fillRect(x + 3, y + 3, 3, rowH - 6);
      ctx.fillStyle = 'rgba(150, 86, 52, 0.16)';
      ctx.fillRect(x + 3, y + rowH - 6, 122, 3);
    }
    // slab row seam
    ctx.fillStyle = 'rgba(140, 80, 50, 0.14)';
    ctx.fillRect(0, y, W, 2);
  }

  // Fine lane grain
  speckle(ctx, W, H, 9000, rnd, 'rgba(255, 250, 230, 0.22)', 'rgba(160, 96, 58, 0.16)', 2.4);

  // Soft teal guide lanes
  ctx.fillStyle = 'rgba(0, 190, 180, 0.55)';
  ctx.fillRect(Math.round(W * 0.285), 0, 10, H);
  ctx.fillRect(Math.round(W * 0.705), 0, 10, H);
  ctx.fillStyle = 'rgba(210, 255, 248, 0.35)';
  ctx.fillRect(Math.round(W * 0.285) + 3, 0, 3, H);
  ctx.fillRect(Math.round(W * 0.705) + 3, 0, 3, H);

  // Bold warm centerline dashes with a soft glow halo
  for (let y = 28; y < H; y += 192) {
    ctx.fillStyle = 'rgba(255, 176, 60, 0.28)';
    ctx.fillRect(W / 2 - 22, y - 8, 44, 124);
    ctx.fillStyle = '#fff4c2';
    ctx.fillRect(W / 2 - 13, y, 26, 108);
    ctx.fillStyle = '#ffc247';
    ctx.fillRect(W / 2 - 13, y, 26, 10);
    ctx.fillRect(W / 2 - 13, y + 98, 26, 10);
  }

  // Painted curb bands: coral / cream checker with teal accent chevrons
  const curbW = 92;
  const left0 = 0;
  const right0 = W - curbW;
  for (const x0 of [left0, right0]) {
    for (let y = 0; y < H; y += 64) {
      const idx = y / 64;
      ctx.fillStyle = idx % 2 === 0 ? '#fff6e0' : '#ff6b4a';
      ctx.fillRect(x0, y, curbW, 64);
    }
    // teal chevrons pointing forward, painted over the checker
    ctx.strokeStyle = 'rgba(0, 196, 184, 0.92)';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let y = 32; y < H + 64; y += 128) {
      ctx.beginPath();
      ctx.moveTo(x0 + 16, y + 26);
      ctx.lineTo(x0 + curbW / 2, y - 14);
      ctx.lineTo(x0 + curbW - 16, y + 26);
      ctx.stroke();
    }
    // inner edge trim
    ctx.fillStyle = '#ffd166';
    const trimX = x0 === left0 ? curbW - 6 : x0;
    ctx.fillRect(trimX, 0, 6, H);
    // outer lip shading
    ctx.fillStyle = 'rgba(120, 60, 30, 0.22)';
    ctx.fillRect(x0 === left0 ? 0 : W - 6, 0, 6, H);
  }

  const tex = finishColorTexture(canvas, true);
  tex.repeat.set(1, 64);
  return tex;
}

// ---------------------------------------------------------------------------
// Checkered start/finish
// ---------------------------------------------------------------------------

export function createCheckeredTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  const size = 64;
  for (let y = 0; y < 256; y += size) {
    for (let x = 0; x < 512; x += size) {
      const even = (x / size + y / size) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, x, y + size);
      if (even) {
        g.addColorStop(0, '#fffdf3');
        g.addColorStop(1, '#ffe9c4');
      } else {
        g.addColorStop(0, '#ff7a52');
        g.addColorStop(1, '#e8472b');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, size, size);
    }
  }
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 242);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, 480, 224);

  return finishColorTexture(canvas, true);
}

// ---------------------------------------------------------------------------
// Boost pads: layered glowing chevrons (scrolled by world.update)
// ---------------------------------------------------------------------------

export function createBoostPadTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);

  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#123a5c');
  bg.addColorStop(0.5, '#1d4f7a');
  bg.addColorStop(1, '#123a5c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Energy grid lines
  ctx.strokeStyle = 'rgba(120, 240, 255, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < H; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Glowing side rails
  for (const x of [0, W - 20]) {
    const rail = ctx.createLinearGradient(x, 0, x + 20, 0);
    rail.addColorStop(0, '#00f5d4');
    rail.addColorStop(0.5, '#d6fff8');
    rail.addColorStop(1, '#00c8b4');
    ctx.fillStyle = rail;
    ctx.fillRect(x, 0, 20, H);
  }

  const chevron = (baseY: number, inset: number, thickness: number) => {
    ctx.beginPath();
    ctx.moveTo(W / 2, baseY + inset);
    ctx.lineTo(W - 36, baseY + 62 + inset);
    ctx.lineTo(W - 36, baseY + 62 + inset + thickness);
    ctx.lineTo(W / 2, baseY + inset + thickness + 4);
    ctx.lineTo(36, baseY + 62 + inset + thickness);
    ctx.lineTo(36, baseY + 62 + inset);
    ctx.closePath();
  };

  for (let i = 0; i < 4; i++) {
    const baseY = i * 128 + 10;

    // Outer soft glow
    ctx.save();
    ctx.shadowColor = '#5dffe8';
    ctx.shadowBlur = 26;
    ctx.fillStyle = 'rgba(0, 245, 212, 0.55)';
    chevron(baseY, 6, 44);
    ctx.fill();
    ctx.restore();

    // Main layered chevron body
    const grad = ctx.createLinearGradient(0, baseY, 0, baseY + 110);
    grad.addColorStop(0, '#fff3a8');
    grad.addColorStop(0.35, '#ffd54f');
    grad.addColorStop(0.7, '#2af0d2');
    grad.addColorStop(1, '#ff7ac0');
    ctx.fillStyle = grad;
    chevron(baseY, 6, 40);
    ctx.fill();

    // Inner bright core stripe
    ctx.fillStyle = 'rgba(255, 255, 245, 0.88)';
    chevron(baseY, 16, 10);
    ctx.fill();
  }

  return finishColorTexture(canvas, true);
}

// ---------------------------------------------------------------------------
// Item crates & piñatas (kept recognisable, slightly crisper)
// ---------------------------------------------------------------------------

export function createCrateTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#ff6ec7');
  grad.addColorStop(0.5, '#ffd54f');
  grad.addColorStop(1, '#00e5cc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Inner glass panel with a diagonal shine
  ctx.fillStyle = 'rgba(26, 20, 66, 0.72)';
  ctx.fillRect(24, 24, 208, 208);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  ctx.moveTo(24, 150);
  ctx.lineTo(150, 24);
  ctx.lineTo(200, 24);
  ctx.lineTo(24, 200);
  ctx.closePath();
  ctx.fill();

  // Golden border frame
  ctx.strokeStyle = '#fff3b0';
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 220, 220);

  // Bold question mark
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 156px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ffca28';
  ctx.shadowBlur = 18;
  ctx.fillText('?', 128, 138);

  return finishColorTexture(canvas);
}

export function createGrassTexture(): THREE.CanvasTexture {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(777);

  const grad = ctx.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.62);
  grad.addColorStop(0, '#9bee7a');
  grad.addColorStop(0.55, '#4fd67a');
  grad.addColorStop(1, '#1fb56a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Painted grass patches (soft blobs)
  for (let i = 0; i < 70; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 18 + rnd() * 46;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(190, 255, 150, 0.16)' : 'rgba(10, 130, 80, 0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.7, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grass blades
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const len = 5 + rnd() * 9;
    const lean = (rnd() - 0.5) * 6;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(214, 255, 160, 0.55)' : 'rgba(18, 140, 82, 0.45)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.5, y - len * 0.6, x + lean, y - len);
    ctx.stroke();
  }

  // Wildflowers
  const petals = ['#fff4a8', '#ff9fbc', '#ffffff', '#ffd166', '#c4b5fd'];
  for (let i = 0; i < 120; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const c = petals[i % petals.length]!;
    ctx.fillStyle = c;
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 3.2, y + Math.sin(a) * 3.2, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finishColorTexture(canvas, true);
  tex.repeat.set(2, 2);
  return tex;
}

export function createPinataTexture(paletteIndex: number): THREE.CanvasTexture {
  const palettes: readonly [string, string, string, string][] = [
    ['#ff5e7e', '#ffd166', '#06d6a0', '#38bdf8'],
    ['#ff8fab', '#ffca3a', '#8ac926', '#1982c4'],
    ['#f72585', '#4cc9f0', '#fee440', '#7209b7'],
    ['#fb8500', '#ffb703', '#219ebc', '#ff4d6d'],
  ];
  const cols = palettes[paletteIndex % palettes.length]!;
  const [canvas, ctx] = makeCanvas(128, 128);
  const stripeH = 16;
  for (let y = 0; y < 128; y += stripeH) {
    ctx.fillStyle = cols[(y / stripeH) % cols.length]!;
    ctx.fillRect(0, y, 128, stripeH);
    // Zigzag paper-fringe edge
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let x = 0; x < 128; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, y + stripeH);
      ctx.lineTo(x + 8, y + stripeH - 5);
      ctx.lineTo(x + 16, y + stripeH);
      ctx.fill();
    }
  }
  return finishColorTexture(canvas);
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(255, 245, 210, 0.85)');
  grad.addColorStop(0.7, 'rgba(255, 180, 120, 0.22)');
  grad.addColorStop(1, 'rgba(255, 140, 80, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// New workstream-A textures
// ---------------------------------------------------------------------------

/** Painted cliff strata for floating-island undersides (warm terracotta bands). */
export function createCliffTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(4242);

  ctx.fillStyle = '#c9744f';
  ctx.fillRect(0, 0, W, H);

  const bands = ['#e79a6a', '#c46a49', '#f0b27f', '#b35c40', '#d98a5e', '#a8533b', '#e8a877'];
  let y = 0;
  let b = 0;
  while (y < H) {
    const h = 26 + rnd() * 48;
    ctx.fillStyle = bands[b % bands.length]!;
    // wavy band boundary
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= W; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.02 + b * 1.7) * 6 + (rnd() - 0.5) * 4);
    }
    ctx.lineTo(W, y + h + 20);
    ctx.lineTo(0, y + h + 20);
    ctx.closePath();
    ctx.fill();
    // sunlit top lip of each stratum
    ctx.strokeStyle = 'rgba(255, 226, 180, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 32) {
      const yy = y + Math.sin(x * 0.02 + b * 1.7) * 6;
      if (x === 0) ctx.moveTo(x, yy + 2);
      else ctx.lineTo(x, yy + 2);
    }
    ctx.stroke();
    y += h;
    b++;
  }

  // Vertical cracks / facets
  ctx.strokeStyle = 'rgba(110, 50, 34, 0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 26; i++) {
    let x = rnd() * W;
    let yy = rnd() * H;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    const steps = 3 + Math.floor(rnd() * 4);
    for (let s = 0; s < steps; s++) {
      x += (rnd() - 0.5) * 26;
      yy += 18 + rnd() * 40;
      ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  speckle(ctx, W, H, 5000, rnd, 'rgba(255, 220, 180, 0.18)', 'rgba(100, 46, 30, 0.16)', 2.6);

  // Grass overhang fringe at the very top (v = 1 is the top of the cone side... keep subtle)
  return finishColorTexture(canvas, true);
}

/** Track keel / underside: warm plum panels with glowing teal seams. */
export function createKeelTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#5a3f7a');
  g.addColorStop(0.5, '#6d4c8e');
  g.addColorStop(1, '#5a3f7a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255, 200, 150, 0.10)';
  for (let y = 0; y < H; y += 64) ctx.fillRect(0, y, W, 28);

  ctx.fillStyle = 'rgba(0, 245, 212, 0.75)';
  ctx.fillRect(W / 2 - 5, 0, 10, H);
  ctx.fillStyle = 'rgba(255, 170, 110, 0.55)';
  ctx.fillRect(18, 0, 6, H);
  ctx.fillRect(W - 24, 0, 6, H);

  const tex = finishColorTexture(canvas, true);
  tex.repeat.set(1, 48);
  return tex;
}

/** Waterfall ribbon: vertical flowing streaks, scrollable via offset.y. */
export function createWaterfallTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(99);

  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
  g.addColorStop(0.18, 'rgba(120, 205, 240, 0.92)');
  g.addColorStop(0.5, 'rgba(225, 248, 255, 1.0)');
  g.addColorStop(0.82, 'rgba(120, 205, 240, 0.92)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 46; i++) {
    const x = 10 + rnd() * (W - 20);
    const y = rnd() * H;
    const len = 40 + rnd() * 150;
    const w = 1.5 + rnd() * 4;
    ctx.fillStyle = rnd() > 0.4 ? 'rgba(255, 255, 255, 0.95)' : 'rgba(70, 170, 225, 0.8)';
    ctx.fillRect(x, y, w, len);
    // wrap vertically for seamless scrolling
    if (y + len > H) ctx.fillRect(x, y - H, w, len);
  }

  // fade toward the bottom into mist
  const fade = ctx.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.7, 'rgba(255,255,255,0.85)');
  fade.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';

  return finishColorTexture(canvas, true);
}

/** Hot-air balloon envelope: vertical gores with a contrasting band. */
export function createBalloonTexture(primary: string, secondary: string, accent: string): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const [canvas, ctx] = makeCanvas(W, H);
  const gores = 12;
  const gw = W / gores;
  for (let i = 0; i < gores; i++) {
    ctx.fillStyle = i % 2 === 0 ? primary : secondary;
    ctx.fillRect(i * gw, 0, gw + 1, H);
    // shading on gore edges for a rounded fabric look
    const sh = ctx.createLinearGradient(i * gw, 0, i * gw + gw, 0);
    sh.addColorStop(0, 'rgba(80, 30, 40, 0.22)');
    sh.addColorStop(0.5, 'rgba(255, 255, 255, 0.18)');
    sh.addColorStop(1, 'rgba(80, 30, 40, 0.22)');
    ctx.fillStyle = sh;
    ctx.fillRect(i * gw, 0, gw + 1, H);
  }
  // decorative horizontal band with dots
  ctx.fillStyle = accent;
  ctx.fillRect(0, H * 0.42, W, H * 0.16);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (let x = gw / 2; x < W; x += gw) {
    ctx.beginPath();
    ctx.arc(x, H * 0.5, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return finishColorTexture(canvas);
}

/** Striped pennant / bunting flag. */
export function createPennantTexture(a: string, b: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 64);
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = b;
  for (let x = 0; x < 128; x += 32) ctx.fillRect(x, 0, 16, 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(0, 0, 128, 6);
  return finishColorTexture(canvas);
}
