import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createTrackDeckTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  // Warm stylized slate-indigo twilight deck with sunlit warmth
  const bg = ctx.createLinearGradient(0, 0, 512, 0);
  bg.addColorStop(0, '#ff7043');
  bg.addColorStop(0.055, '#ffca28');
  bg.addColorStop(0.085, '#2b2d5c');
  bg.addColorStop(0.5, '#353a75');
  bg.addColorStop(0.915, '#2b2d5c');
  bg.addColorStop(0.945, '#ffca28');
  bg.addColorStop(1, '#ff7043');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle horizontal grip slats
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let y = 0; y < 512; y += 32) {
    ctx.fillRect(46, y, 420, 6);
  }

  // Soft neon-teal guide lanes
  ctx.fillStyle = 'rgba(0, 229, 204, 0.35)';
  ctx.fillRect(148, 0, 8, 512);
  ctx.fillRect(356, 0, 8, 512);

  // Bold sunlit gold centerline dashes
  ctx.fillStyle = '#ffe082';
  for (let y = 16; y < 512; y += 96) {
    ctx.fillRect(249, y, 14, 54);
  }

  // Checkered coral/cream shoulder curb blocks
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#fff8e1' : '#ff6e40';
    ctx.fillRect(10, y, 22, 64);
    ctx.fillRect(480, y, 22, 64);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 72);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCheckeredTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  const size = 32;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 256; x += size) {
      const even = ((x / size) + (y / size)) % 2 === 0;
      ctx.fillStyle = even ? '#fff8e7' : '#ff5722';
      ctx.fillRect(x, y, size, size);
    }
  }
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBoostPadTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#0f2544';
  ctx.fillRect(0, 0, 256, 512);

  // Glowing side rails
  ctx.fillStyle = '#00f5d4';
  ctx.fillRect(0, 0, 18, 512);
  ctx.fillRect(238, 0, 18, 512);

  // Bright layered turbo chevrons
  for (let i = 0; i < 4; i++) {
    const baseY = i * 128 + 18;
    const grad = ctx.createLinearGradient(0, baseY, 0, baseY + 100);
    grad.addColorStop(0, '#ffe066');
    grad.addColorStop(0.5, '#00f5d4');
    grad.addColorStop(1, '#ff66b2');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(128, baseY);
    ctx.lineTo(222, baseY + 62);
    ctx.lineTo(222, baseY + 102);
    ctx.lineTo(128, baseY + 42);
    ctx.lineTo(34, baseY + 102);
    ctx.lineTo(34, baseY + 62);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCrateTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#ff6ec7');
  grad.addColorStop(0.5, '#ffd54f');
  grad.addColorStop(1, '#00e5cc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Inner glass panel
  ctx.fillStyle = 'rgba(26, 20, 66, 0.72)';
  ctx.fillRect(24, 24, 208, 208);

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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGrassTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 140);
  grad.addColorStop(0, '#7ae582');
  grad.addColorStop(0.65, '#34d399');
  grad.addColorStop(1, '#10b981');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Sunlit grass tufts & wildflowers
  const colors = ['#a7f3d0', '#fef08a', '#fda4af', '#6ee7b7'];
  for (let i = 0; i < 90; i++) {
    const x = (i * 73 + 19) % 244 + 6;
    const y = (i * 137 + 41) % 244 + 6;
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.beginPath();
    ctx.arc(x, y, i % 5 === 0 ? 4.5 : 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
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
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
