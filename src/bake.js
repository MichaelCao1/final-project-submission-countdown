import * as THREE from 'three';

/**
 * Startup Procedural Pre-Baking for Apple Cupertino Liquid Glass 3D Stage.
 * Yields requestAnimationFrame across 4 smooth stages (0.4–0.9s total).
 * ZERO external image/HDRI/model assets, ZERO flatShading, ZERO NaN vertices.
 */

function yieldFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function clamp01(t) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

function safePow(base, exp) {
  return Math.pow(clamp01(base), exp);
}

/* ============================================================================
   STAGE 1: Studio HDR PMREM Environment Map (Obsidian Dark Pro Studio Only)
============================================================================ */

function createSoftboxTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Feathered studio diffuser panel (bright center, smooth rolloff toward edges)
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2 - 1;
    const ay = Math.abs(ny);
    const vy = 1 - smoothstep(0.52, 1.0, ay);
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ax = Math.abs(nx);
      const vx = 1 - smoothstep(0.52, 1.0, ax);
      const v = clamp01(vx * vy);
      const lum = Math.round(safePow(v, 0.72) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = lum;
      data[idx + 1] = lum;
      data[idx + 2] = lum;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function buildGradientDome(bottomRGB, horizonRGB, zenithRGB) {
  const geo = new THREE.SphereGeometry(28, 32, 20);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 28; // -1..1
    let r, g, b;
    if (y >= 0) {
      const t = safePow(y, 0.65);
      r = horizonRGB[0] + (zenithRGB[0] - horizonRGB[0]) * t;
      g = horizonRGB[1] + (zenithRGB[1] - horizonRGB[1]) * t;
      b = horizonRGB[2] + (zenithRGB[2] - horizonRGB[2]) * t;
    } else {
      const t = safePow(-y, 0.75);
      r = horizonRGB[0] + (bottomRGB[0] - horizonRGB[0]) * t;
      g = horizonRGB[1] + (bottomRGB[1] - horizonRGB[1]) * t;
      b = horizonRGB[2] + (bottomRGB[2] - horizonRGB[2]) * t;
    }
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    toneMapped: false,
  });
  return { mesh: new THREE.Mesh(geo, mat), geo, mat };
}

function addSoftbox(scene, disposables, softboxTex, opts) {
  const {
    w,
    h,
    pos,
    lookAt = [0, 0, 0],
    color,
    useDiffuser = true,
  } = opts;
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(color[0], color[1], color[2]),
    map: useDiffuser ? softboxTex : null,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  scene.add(mesh);
  disposables.push(geo, mat);
  return mesh;
}

function bakeStudioEnvironments(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const softboxTex = createSoftboxTexture();

  // --- 1A. Obsidian Pro Studio (Dark) ---
  const darkScene = new THREE.Scene();
  const darkDisposables = [];

  const darkDome = buildGradientDome(
    [0.025, 0.032, 0.055], // floor bounce
    [0.055, 0.085, 0.145], // cool graphite-sapphire horizon
    [0.020, 0.032, 0.068]  // deep midnight zenith
  );
  darkScene.add(darkDome.mesh);
  darkDisposables.push(darkDome.geo, darkDome.mat);

  // Signature angled overhead Apple key softbox strip (clean specular curve across glass)
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 15.0,
    h: 3.6,
    pos: [-2.8, 9.5, 5.2],
    color: [5.6, 6.0, 6.9],
  });
  // Secondary upper-right sculpted rim softbox
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 10.5,
    h: 3.2,
    pos: [8.8, 6.2, 4.0],
    color: [3.8, 4.3, 5.4],
  });
  // Sapphire optical rim tube (upper-back-left)
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 14.0,
    h: 2.2,
    pos: [-9.2, 4.2, -7.2],
    color: [1.35, 3.8, 7.6],
  });
  // Warm holiday champagne-gold jewel rim (back-right) for star, bow, fairy lights & ruby apples
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 9.2,
    h: 2.8,
    pos: [9.5, 2.6, -5.8],
    color: [4.1, 3.05, 1.85],
  });
  // Subtle warm holiday gold upper-right crown softbox highlight
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 7.4,
    h: 2.4,
    pos: [6.2, 7.6, 4.4],
    color: [2.85, 2.28, 1.42],
  });
  // Sleek front-low horizon highlight strip (gives crisp lower bevel edge on digits & bar)
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 18.0,
    h: 1.5,
    pos: [0.0, -3.8, 9.5],
    color: [1.22, 1.62, 2.42],
  });
  // Subtle overhead fill strip directly behind top
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 16.0,
    h: 2.4,
    pos: [0.5, 10.5, -4.5],
    color: [2.2, 2.75, 3.8],
  });

  const envDarkRT = pmrem.fromScene(darkScene, 0.022, 0.1, 60);
  for (let i = 0; i < darkDisposables.length; i++) darkDisposables[i].dispose();

  softboxTex.dispose();
  pmrem.dispose();

  return {
    envDarkRT,
    envDark: envDarkRT.texture,
  };
}

/* ============================================================================
   STAGE 2: Seamless Periodic Noise, Brushed Titanium PBR, Apple Flesh & Glint
============================================================================ */

function hash2Periodic(ix, iy, period, seed) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967296;
}

function periodicValueNoise(u, v, period, seed) {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const n00 = hash2Periodic(ix, iy, period, seed);
  const n10 = hash2Periodic(ix + 1, iy, period, seed);
  const n01 = hash2Periodic(ix, iy + 1, period, seed);
  const n11 = hash2Periodic(ix + 1, iy + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function bakePeriodicNoiseTexture(size = 512) {
  const data = new Uint8Array(size * size * 4);

  // Pre-build 10x10 Worley feature points for fast periodic cellular channel
  const wPeriod = 10;
  const wPtsX = new Float32Array(wPeriod * wPeriod);
  const wPtsY = new Float32Array(wPeriod * wPeriod);
  for (let cy = 0; cy < wPeriod; cy++) {
    for (let cx = 0; cx < wPeriod; cx++) {
      const idx = cy * wPeriod + cx;
      wPtsX[idx] = hash2Periodic(cx, cy, wPeriod, 71);
      wPtsY[idx] = hash2Periodic(cx, cy, wPeriod, 137);
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const wy = v * wPeriod;
    const wiy = Math.floor(wy);

    for (let x = 0; x < size; x++) {
      const u = x / size;

      // R: 3-octave periodic FBM
      const n1 = periodicValueNoise(u, v, 8, 11);
      const n2 = periodicValueNoise(u, v, 16, 23);
      const n3 = periodicValueNoise(u, v, 32, 37);
      const fbm = n1 * 0.56 + n2 * 0.29 + n3 * 0.15;

      // G: 3-octave periodic ridged multifractal
      const r1 = 1 - Math.abs(n1 * 2 - 1);
      const r2 = 1 - Math.abs(n2 * 2 - 1);
      const r3 = 1 - Math.abs(n3 * 2 - 1);
      const ridged = r1 * r1 * 0.58 + r2 * r2 * 0.28 + r3 * r3 * 0.14;

      // B: Periodic Worley cellular distance
      const wx = u * wPeriod;
      const wix = Math.floor(wx);
      let minD2 = 10.0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = ((wiy + oy) % wPeriod + wPeriod) % wPeriod;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = ((wix + ox) % wPeriod + wPeriod) % wPeriod;
          const ci = ny * wPeriod + nx;
          const dx = wix + ox + wPtsX[ci] - wx;
          const dy = wiy + oy + wPtsY[ci] - wy;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2) minD2 = d2;
        }
      }
      const worley = clamp01(Math.sqrt(minD2) * 1.15);

      // A: Fine high-frequency periodic detail
      const detail = periodicValueNoise(u, v, 64, 59);

      const p = (y * size + x) * 4;
      data[p] = Math.round(clamp01(fbm) * 255);
      data[p + 1] = Math.round(clamp01(ridged) * 255);
      data[p + 2] = Math.round(worley * 255);
      data[p + 3] = Math.round(clamp01(detail) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function bakeTitaniumTextures(size = 512) {
  // Seamless horizontal micro-brushed anodized titanium grain
  const height = new Float32Array(size * size);
  const rowBase = new Float32Array(size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const fine = hash2Periodic(0, y, size, 311);
    const band = periodicValueNoise(0.25, v, 48, 409);
    const micro = periodicValueNoise(0.5, v, 128, 521);
    rowBase[y] = fine * 0.32 + band * 0.36 + micro * 0.32;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rb = rowBase[y];
    const rowOffset = y * size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Anisotropic horizontal brush streak (low X freq, high Y freq)
      const streakA = periodicValueNoise(u * 0.125, v, 32, 601);
      const streakB = periodicValueNoise(u * 0.25, v, 96, 709);
      const satin = periodicValueNoise(u, v, 16, 811);
      height[rowOffset + x] = rb * 0.44 + streakA * 0.28 + streakB * 0.20 + satin * 0.08;
    }
  }

  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const bumpStrength = 1.65;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) & (size - 1);
    const yp = (y + 1) & (size - 1);
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) & (size - 1);
      const xp = (x + 1) & (size - 1);

      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hD = height[ym * size + x];
      const hU = height[yp * size + x];

      const dx = (hL - hR) * bumpStrength;
      const dy = (hD - hU) * bumpStrength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      // Subtle roughness modulation in [0.18, 0.34] (encoded 0..255)
      const h = height[y * size + x];
      const roughVal = Math.round(clamp01(0.18 + h * 0.16) * 255);
      roughData[idx] = roughVal;
      roughData[idx + 1] = roughVal;
      roughData[idx + 2] = roughVal;
      roughData[idx + 3] = 255;
    }
  }

  const titaniumNormalTex = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  titaniumNormalTex.colorSpace = THREE.NoColorSpace;
  titaniumNormalTex.wrapS = THREE.RepeatWrapping;
  titaniumNormalTex.wrapT = THREE.RepeatWrapping;
  titaniumNormalTex.magFilter = THREE.LinearFilter;
  titaniumNormalTex.minFilter = THREE.LinearMipmapLinearFilter;
  titaniumNormalTex.generateMipmaps = true;
  titaniumNormalTex.needsUpdate = true;

  const titaniumRoughTex = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  titaniumRoughTex.colorSpace = THREE.NoColorSpace;
  titaniumRoughTex.wrapS = THREE.RepeatWrapping;
  titaniumRoughTex.wrapT = THREE.RepeatWrapping;
  titaniumRoughTex.magFilter = THREE.LinearFilter;
  titaniumRoughTex.minFilter = THREE.LinearMipmapLinearFilter;
  titaniumRoughTex.generateMipmaps = true;
  titaniumRoughTex.needsUpdate = true;

  return { titaniumNormalTex, titaniumRoughTex };
}

function bakeFleshTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const R = size * 0.49;

  // Base rosy peel perimeter so outer border transitions organically into apple skin
  ctx.fillStyle = '#e03558';
  ctx.fillRect(0, 0, size, size);

  // Main creamy radial apple pulp gradient
  const pulpGrad = ctx.createRadialGradient(cx, cy * 0.96, R * 0.04, cx, cy, R);
  pulpGrad.addColorStop(0.0, '#fffef7');
  pulpGrad.addColorStop(0.32, '#fff9e6');
  pulpGrad.addColorStop(0.72, '#ffefc9');
  pulpGrad.addColorStop(0.89, '#ffe2ad');
  pulpGrad.addColorStop(0.955, '#f7b2a6');
  pulpGrad.addColorStop(1.0, '#d92f53');
  ctx.fillStyle = pulpGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle translucent juicy radial pulp fibers
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const len = R * (0.45 + 0.42 * hash2Periodic(i, 3, 96, 19));
    const inner = R * (0.16 + 0.08 * hash2Periodic(i, 7, 96, 31));
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(226, 188, 120, 0.14)';
    ctx.lineWidth = 1.6 + (i % 3) * 0.7;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();

  // Soft golden core almond/star halo
  ctx.save();
  ctx.translate(cx, cy + size * 0.01);
  ctx.fillStyle = 'rgba(218, 178, 112, 0.22)';
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const starMod = 1.0 + 0.14 * Math.cos(a * 5);
    const rx = R * 0.24 * starMod;
    const ry = R * 0.30 * starMod;
    const px = Math.cos(a) * rx;
    const py = Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Delicate center vascular core seam line
  ctx.strokeStyle = 'rgba(186, 146, 86, 0.28)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.56);
  ctx.quadraticCurveTo(3, 0, 0, R * 0.54);
  ctx.stroke();

  // Cute symmetrical plump dark-amber apple seed pips
  const drawSeed = (sx, sy, rot, scaleX, scaleY) => {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    // Subtle recessed seed pocket shadow
    ctx.fillStyle = 'rgba(165, 118, 56, 0.26)';
    ctx.beginPath();
    ctx.ellipse(0, 1.5, 13, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    // Teardrop seed silhouette
    const seedGrad = ctx.createRadialGradient(-3, -6, 2, 0, 0, 20);
    seedGrad.addColorStop(0.0, '#9c582a');
    seedGrad.addColorStop(0.45, '#592910');
    seedGrad.addColorStop(1.0, '#2e1206');
    ctx.fillStyle = seedGrad;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.bezierCurveTo(11, -9, 12, 10, 0, 17);
    ctx.bezierCurveTo(-12, 10, -11, -9, 0, -18);
    ctx.closePath();
    ctx.fill();

    // Glossy moisture glint on seed
    ctx.fillStyle = 'rgba(255, 245, 228, 0.72)';
    ctx.beginPath();
    ctx.ellipse(-3.5, -5.5, 2.3, 5.2, -0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  drawSeed(-size * 0.052, -size * 0.008, -0.34, 1.0, 1.05);
  drawSeed(size * 0.052, -size * 0.008, 0.34, 1.0, 1.05);
  drawSeed(-size * 0.036, size * 0.055, -0.52, 0.72, 0.72);
  drawSeed(size * 0.036, size * 0.055, 0.52, 0.72, 0.72);

  // Subtle moist specular sheen across upper cut surface
  const sheen = ctx.createRadialGradient(-R * 0.22, -R * 0.25, 8, -R * 0.16, -R * 0.18, R * 0.58);
  sheen.addColorStop(0.0, 'rgba(255, 255, 255, 0.32)');
  sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.92, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function bakeParticleTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Soft luminous radial core
  const rad = ctx.createRadialGradient(c, c, 0, c, c, c);
  rad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  rad.addColorStop(0.18, 'rgba(240, 250, 255, 0.92)');
  rad.addColorStop(0.45, 'rgba(175, 230, 255, 0.34)');
  rad.addColorStop(0.76, 'rgba(110, 200, 255, 0.08)');
  rad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point Apple keynote optical diffraction glint
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 2; i++) {
    ctx.rotate((i * Math.PI) / 2);
    const flare = ctx.createLinearGradient(-c * 0.88, 0, c * 0.88, 0);
    flare.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
    flare.addColorStop(0.38, 'rgba(235, 248, 255, 0.25)');
    flare.addColorStop(0.5, 'rgba(255, 255, 255, 0.88)');
    flare.addColorStop(0.62, 'rgba(235, 248, 255, 0.25)');
    flare.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = flare;
    ctx.beginPath();
    ctx.ellipse(0, 0, c * 0.88, c * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512x512 seamless nocturnal emerald-pine meadow Canvas2D texture
 * with organic periodic moss variation & subtle moonlit frost-dew micro blades.
 */
function bakeGrassGroundTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Base periodic nocturnal emerald-pine ground moss variation
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicValueNoise(u, v, 6, 907);
      const mid = periodicValueNoise(u, v, 16, 941);
      const fine = periodicValueNoise(u, v, 48, 977);
      const grain = periodicValueNoise(u, v, 96, 1013);

      const m = macro * 0.48 + mid * 0.28 + fine * 0.16 + grain * 0.08;
      // Rich dark nocturnal pine-emerald palette (#07150f -> #163b2b)
      const r = Math.round(clamp01(0.025 + m * 0.068) * 255);
      const g = Math.round(clamp01(0.072 + m * 0.168) * 255);
      const b = Math.round(clamp01(0.052 + m * 0.122) * 255);

      const idx = (y * size + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle toroidal-wrapped fine grass blades & moonlit frost-dew flecks
  let seed = 42071;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  ctx.lineCap = 'round';
  const bladeCount = 1500;
  for (let i = 0; i < bladeCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 11;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 2.4;
    const bend = (rand() - 0.5) * 4.5;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    const cx = (x + ex) * 0.5 + bend;
    const cy = (y + ey) * 0.5 - Math.abs(bend) * 0.3;

    const shade = rand();
    if (shade < 0.45) {
      ctx.strokeStyle = 'rgba(11, 38, 25, 0.55)';
      ctx.lineWidth = 1.4;
    } else if (shade < 0.84) {
      ctx.strokeStyle = 'rgba(26, 74, 52, 0.44)';
      ctx.lineWidth = 1.15;
    } else {
      // Delicate moonlit silver-mint frost glint
      ctx.strokeStyle = 'rgba(135, 208, 184, 0.19)';
      ctx.lineWidth = 0.9;
    }

    // Wrap across periodic boundaries so tiling has zero seams
    for (let ox = -1; ox <= 1; ox++) {
      const tx = x + ox * size;
      if (tx < -18 || tx > size + 18) continue;
      for (let oy = -1; oy <= 1; oy++) {
        const ty = y + oy * size;
        if (ty < -18 || ty > size + 18) continue;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(cx + ox * size, cy + oy * size, ex + ox * size, ey + oy * size);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
   STAGE 3: Sculpted Smooth Rounded 3D SF-Pro-Inspired Digit Geometries
   Base stroke width = 0.082 (+ 2 * bevelSize 0.042 => crisp ~0.166 weight)
   Base height = 0.96 (+ 0.084 bevel => ~1.044 world units), centered on origin
============================================================================ */

const DIGIT_EXTRUDE_OPTS = {
  depth: 0.16,
  bevelEnabled: true,
  bevelThickness: 0.055,
  bevelSize: 0.042,
  bevelSegments: 6,
  curveSegments: 20,
};

function makeStadiumContour(rx, halfStraight, ccw = true, segs = 24) {
  const pts = [];
  if (ccw) {
    // Top semicircle 0 -> PI
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI;
      pts.push([Math.cos(a) * rx, halfStraight + Math.sin(a) * rx]);
    }
    // Bottom semicircle PI -> 2*PI
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI + (i / segs) * Math.PI;
      pts.push([Math.cos(a) * rx, -halfStraight + Math.sin(a) * rx]);
    }
  } else {
    // Clockwise for holes: top PI -> 0, bottom 0 -> -PI
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI - (i / segs) * Math.PI;
      pts.push([Math.cos(a) * rx, halfStraight + Math.sin(a) * rx]);
    }
    for (let i = 0; i <= segs; i++) {
      const a = -(i / segs) * Math.PI;
      pts.push([Math.cos(a) * rx, -halfStraight + Math.sin(a) * rx]);
    }
  }
  return pts;
}

function makeEllipseContour(cx, cy, rx, ry, ccw = true, segs = 32) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (ccw ? 1 : -1) * (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

function pointsToShape(pts) {
  const shape = new THREE.Shape();
  if (!pts.length) return shape;
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  return shape;
}

function pointsToPath(pts) {
  const path = new THREE.Path();
  if (!pts.length) return path;
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    path.lineTo(pts[i][0], pts[i][1]);
  }
  path.closePath();
  return path;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return a * 0.5;
}

function ensureWinding(pts, wantCCW) {
  const area = signedArea(pts);
  if ((wantCCW && area < 0) || (!wantCCW && area > 0)) {
    return pts.slice().reverse();
  }
  return pts;
}

/**
 * Rounds corners of a closed polygon with smooth tangent fillets to prevent bevel spikes.
 */
function filletClosedPolygon(rawPts, defaultRadius = 0.025, perVertexRadii = null, arcSteps = 6) {
  const n = rawPts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = rawPts[(i - 1 + n) % n];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % n];

    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    const reqR = perVertexRadii && perVertexRadii[i] != null ? perVertexRadii[i] : defaultRadius;
    if (l1 < 1e-5 || l2 < 1e-5 || reqR <= 0) {
      out.push(curr);
      continue;
    }

    const u1x = v1x / l1;
    const u1y = v1y / l1;
    const u2x = v2x / l2;
    const u2y = v2y / l2;
    const dot = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1y * u2y));
    const halfAngle = Math.acos(dot) * 0.5;
    const tanHalf = Math.tan(halfAngle);
    if (tanHalf < 1e-4) {
      out.push(curr);
      continue;
    }

    const maxDist = Math.min(l1, l2) * 0.42;
    const dist = Math.min(reqR / tanHalf, maxDist);

    const pStart = [curr[0] + u1x * dist, curr[1] + u1y * dist];
    const pEnd = [curr[0] + u2x * dist, curr[1] + u2y * dist];

    for (let s = 0; s <= arcSteps; s++) {
      const t = s / arcSteps;
      const omt = 1 - t;
      out.push([
        omt * omt * pStart[0] + 2 * omt * t * curr[0] + t * t * pEnd[0],
        omt * omt * pStart[1] + 2 * omt * t * curr[1] + t * t * pEnd[1],
      ]);
    }
  }
  return out;
}

function appendArcPoints(out, cx, cy, rx, ry, a0, a1, steps) {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = a0 + (a1 - a0) * t;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
}

function appendQuadPoints(out, p0, p1, p2, steps) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const omt = 1 - t;
    out.push([
      omt * omt * p0[0] + 2 * omt * t * p1[0] + t * t * p2[0],
      omt * omt * p0[1] + 2 * omt * t * p1[1] + t * t * p2[1],
    ]);
  }
}

function appendCubicPoints(out, p0, p1, p2, p3, steps) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const omt = 1 - t;
    const omt2 = omt * omt;
    const t2 = t * t;
    out.push([
      omt2 * omt * p0[0] + 3 * omt2 * t * p1[0] + 3 * omt * t2 * p2[0] + t2 * t * p3[0],
      omt2 * omt * p0[1] + 3 * omt2 * t * p1[1] + 3 * omt * t2 * p2[1] + t2 * t * p3[1],
    ]);
  }
}

function dedupeNearbyPoints(pts, eps = 0.0025) {
  const clean = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (clean.length === 0) {
      clean.push(p);
    } else {
      const prev = clean[clean.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > eps) {
        clean.push(p);
      }
    }
  }
  if (clean.length > 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= eps) {
      clean.pop();
    }
  }
  return clean;
}

/**
 * Offsets a smooth open centerline into a closed rounded-cap ribbon polygon.
 * Safe whenever halfWidth (0.041) < min radius of curvature along centerline.
 */
function buildOffsetRibbon(centerPts, halfW = 0.041, capSteps = 8) {
  const n = centerPts.length;
  const normals = new Array(n);

  for (let i = 0; i < n; i++) {
    const prev = centerPts[Math.max(0, i - 1)];
    const next = centerPts[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    normals[i] = [-ty, tx]; // left normal
  }

  const leftSide = [];
  const rightSide = [];
  for (let i = 0; i < n; i++) {
    const p = centerPts[i];
    const nm = normals[i];
    leftSide.push([p[0] + nm[0] * halfW, p[1] + nm[1] * halfW]);
    rightSide.push([p[0] - nm[0] * halfW, p[1] - nm[1] * halfW]);
  }

  const out = [];
  // Left side forward
  for (let i = 0; i < n; i++) out.push(leftSide[i]);

  // Rounded end cap around last point
  const endP = centerPts[n - 1];
  const endN = normals[n - 1];
  const aEndStart = Math.atan2(endN[1], endN[0]);
  for (let s = 1; s < capSteps; s++) {
    const a = aEndStart - (s / capSteps) * Math.PI;
    out.push([endP[0] + Math.cos(a) * halfW, endP[1] + Math.sin(a) * halfW]);
  }

  // Right side backward
  for (let i = n - 1; i >= 0; i--) out.push(rightSide[i]);

  // Rounded start cap around first point
  const startP = centerPts[0];
  const startN = normals[0];
  const aStartBegin = Math.atan2(-startN[1], -startN[0]);
  for (let s = 1; s < capSteps; s++) {
    const a = aStartBegin - (s / capSteps) * Math.PI;
    out.push([startP[0] + Math.cos(a) * halfW, startP[1] + Math.sin(a) * halfW]);
  }

  return ensureWinding(dedupeNearbyPoints(out), true);
}

function buildDigitShapes(char) {
  const hw = 0.041; // base half-stroke (becomes ~0.083 half-stroke / 0.166 total with bevelSize=0.042)

  switch (char) {
    case '0': {
      const outer = ensureWinding(makeStadiumContour(0.285, 0.195, true, 24), true);
      const hole = ensureWinding(makeStadiumContour(0.203, 0.195, false, 24), false);
      const shape = pointsToShape(outer);
      shape.holes.push(pointsToPath(hole));
      return [shape];
    }

    case '1': {
      // Sleek SF Pro Display '1': crisp vertical stem + sculpted angled top-left beak
      const raw = [
        [-0.018, -0.48],
        [0.066, -0.48],
        [0.066, 0.48],
        [-0.015, 0.48],
        [-0.222, 0.308],
        [-0.174, 0.242],
        [-0.018, 0.368],
      ];
      const filleted = filletClosedPolygon(raw, 0.018, [0.018, 0.018, 0.018, 0.02, 0.016, 0.016, 0.045], 6);
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filleted), true))];
    }

    case '2': {
      // Explicit outer/inner SF Pro '2' with rounded upper arch, graceful diagonal & clean baseline
      const pts = [];
      // Outer upper arch from 166° clockwise to -26°
      appendArcPoints(pts, 0.0, 0.225, 0.265, 0.255, (166 * Math.PI) / 180, (-26 * Math.PI) / 180, 26);
      // Right outer diagonal sweeping smoothly down & filleting cleanly into top of horizontal baseline
      const pDiagOuterStart = pts[pts.length - 1];
      appendCubicPoints(
        pts,
        pDiagOuterStart,
        [0.195, 0.01],
        [-0.015, -0.215],
        [-0.112, -0.360],
        18
      );
      appendQuadPoints(pts, [-0.112, -0.360], [-0.138, -0.398], [-0.088, -0.398], 6);
      // Top of baseline to right end
      pts.push([0.245, -0.398]);
      // Rounded right end cap
      appendArcPoints(pts, 0.245, -0.439, 0.041, 0.041, Math.PI * 0.5, -Math.PI * 0.5, 8);
      // Bottom of baseline to bottom-left corner
      pts.push([-0.245, -0.48]);
      appendQuadPoints(pts, [-0.245, -0.48], [-0.278, -0.48], [-0.272, -0.432], 6);
      // Left outer diagonal sweeping smoothly up to meet inner arch at -28°
      const aInnerMeet = (-28 * Math.PI) / 180;
      const pInnerMeet = [Math.cos(aInnerMeet) * 0.183, 0.225 + Math.sin(aInnerMeet) * 0.173];
      appendCubicPoints(
        pts,
        [-0.272, -0.432],
        [-0.145, -0.245],
        [0.095, 0.01],
        pInnerMeet,
        18
      );
      // Inner upper arch CCW back to 166°
      appendArcPoints(pts, 0.0, 0.225, 0.183, 0.173, aInnerMeet, (166 * Math.PI) / 180, 24);
      // Rounded top-left terminal cap closing back to outer 166°
      const aCap = (166 * Math.PI) / 180;
      const capCx = Math.cos(aCap) * 0.224;
      const capCy = 0.225 + Math.sin(aCap) * 0.214;
      appendArcPoints(pts, capCx, capCy, 0.041, 0.041, aCap + Math.PI, aCap, 8);

      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case '3': {
      // Sculpted twin-bowl SF Pro '3' with open left side & smooth center waist
      const pts = [];
      // Outer upper arch from 158° clockwise to -58°
      appendArcPoints(pts, -0.005, 0.245, 0.245, 0.235, (158 * Math.PI) / 180, (-58 * Math.PI) / 180, 24);
      // Smooth waist transition into lower outer bowl (+55°)
      const pWaistIn = pts[pts.length - 1];
      const aLowStart = (55 * Math.PI) / 180;
      const pWaistOut = [Math.cos(aLowStart) * 0.272, -0.225 + Math.sin(aLowStart) * 0.255];
      appendQuadPoints(pts, pWaistIn, [0.115, 0.032], pWaistOut, 8);
      // Outer lower bowl from +55° clockwise down to -162°
      appendArcPoints(pts, 0.0, -0.225, 0.272, 0.255, aLowStart, (-162 * Math.PI) / 180, 26);
      // Bottom-left rounded cap (outward tangent at -162° points up-left = aBotCap - PI/2)
      const aBotCap = (-162 * Math.PI) / 180;
      const botCapCx = Math.cos(aBotCap) * 0.231;
      const botCapCy = -0.225 + Math.sin(aBotCap) * 0.214;
      appendArcPoints(pts, botCapCx, botCapCy, 0.041, 0.041, aBotCap, aBotCap - Math.PI, 8);
      // Inner lower bowl CCW from -162° to +74°
      appendArcPoints(pts, 0.0, -0.225, 0.190, 0.173, (-162 * Math.PI) / 180, (74 * Math.PI) / 180, 22);
      // Smooth turn into underside of middle tongue
      appendQuadPoints(pts, pts[pts.length - 1], [0.025, -0.012], [-0.045, -0.012], 6);
      // Rounded left end of middle tongue
      appendArcPoints(pts, -0.045, 0.030, 0.042, 0.042, -Math.PI * 0.5, -Math.PI * 1.5, 8);
      // Top of middle tongue smoothly entering upper inner arch (-74°)
      const aUpInnerStart = (-74 * Math.PI) / 180;
      const pUpInnerStart = [-0.005 + Math.cos(aUpInnerStart) * 0.163, 0.245 + Math.sin(aUpInnerStart) * 0.153];
      appendQuadPoints(pts, [-0.045, 0.072], [0.020, 0.072], pUpInnerStart, 6);
      // Inner upper bowl CCW from -74° to 158°
      appendArcPoints(pts, -0.005, 0.245, 0.163, 0.153, aUpInnerStart, (158 * Math.PI) / 180, 22);
      // Top-left rounded cap closing loop
      const aTopCap = (158 * Math.PI) / 180;
      const topCapCx = -0.005 + Math.cos(aTopCap) * 0.204;
      const topCapCy = 0.245 + Math.sin(aTopCap) * 0.194;
      appendArcPoints(pts, topCapCx, topCapCy, 0.041, 0.041, aTopCap + Math.PI, aTopCap, 8);

      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case '4': {
      // Iconic SF Pro closed-counter '4'
      const rawOuter = [
        [0.088, -0.48],
        [0.172, -0.48],
        [0.172, -0.236],
        [0.278, -0.236],
        [0.278, -0.154],
        [0.172, -0.154],
        [0.172, 0.48],
        [0.078, 0.48],
        [-0.285, -0.154],
        [-0.285, -0.236],
        [0.088, -0.236],
      ];
      const outer = filletClosedPolygon(
        rawOuter,
        0.018,
        [0.016, 0.016, 0.025, 0.016, 0.016, 0.025, 0.016, 0.02, 0.02, 0.018, 0.025],
        5
      );
      const rawHole = [
        [0.088, 0.348],
        [0.088, -0.154],
        [-0.184, -0.154],
      ];
      const hole = filletClosedPolygon(rawHole, 0.038, [0.034, 0.038, 0.038], 6);

      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(outer), true));
      shape.holes.push(pointsToPath(ensureWinding(dedupeNearbyPoints(hole), false)));
      return [shape];
    }

    case '5': {
      // Clean SF Pro '5' via explicit contour: crisp top bar, slightly tilted left stem, plump lower bowl
      const pts = [];
      // Start at top-right outer corner, subtly rounding top-left corner for smooth bevel
      pts.push([0.228, 0.48]);
      pts.push([-0.168, 0.48]);
      appendQuadPoints(pts, [-0.168, 0.48], [-0.197, 0.48], [-0.199, 0.450], 5);
      // Left outer stem descending slightly angled
      pts.push([-0.228, 0.008]);
      // Rounded step-in where stem meets lower bowl shoulder
      appendQuadPoints(pts, [-0.228, 0.008], [-0.224, -0.042], [-0.165, -0.028], 6);
      // Inner top of lower bowl sweeping clockwise around inner bowl
      appendCubicPoints(
        pts,
        [-0.165, -0.028],
        [-0.095, 0.015],
        [-0.03, 0.020],
        [0.02, 0.012],
        10
      );
      // Inner lower bowl from +82° clockwise to -158°
      appendArcPoints(pts, 0.0, -0.195, 0.195, 0.203, (82 * Math.PI) / 180, (-158 * Math.PI) / 180, 24);
      // Rounded bottom-left terminal cap (outward tangent at -158° points up-left = a5Cap - PI/2)
      const a5Cap = (-158 * Math.PI) / 180;
      const cap5Cx = Math.cos(a5Cap) * 0.236;
      const cap5Cy = -0.195 + Math.sin(a5Cap) * 0.244;
      appendArcPoints(pts, cap5Cx, cap5Cy, 0.041, 0.041, a5Cap - Math.PI, a5Cap, 8);
      // Outer lower bowl CCW from -158° up to +110°
      appendArcPoints(pts, 0.0, -0.195, 0.277, 0.285, a5Cap, (110 * Math.PI) / 180, 28);
      // Smooth concave shoulder curving gently up into inside of left stem (no sharp kink)
      appendCubicPoints(
        pts,
        pts[pts.length - 1],
        [-0.132, 0.088],
        [-0.145, 0.112],
        [-0.138, 0.165],
        10
      );
      // Inner vertical-ish left stem curving smoothly into underside of top bar
      pts.push([-0.120, 0.366]);
      appendQuadPoints(pts, [-0.120, 0.366], [-0.116, 0.398], [-0.082, 0.398], 6);
      // Underside of top bar to right end
      pts.push([0.228, 0.398]);
      // Rounded right end cap of top bar
      appendArcPoints(pts, 0.228, 0.439, 0.041, 0.041, -Math.PI * 0.5, Math.PI * 0.5, 8);

      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case '6': {
      // Sculpted SF Pro '6' (and '9' is its exact 180° twin!)
      const pts = [];
      // Outer upper spine starting from top-right terminal (66°) CCW over top arch & down left spine
      const a6Start = (56 * Math.PI) / 180;
      const topOuterR = 0.285;
      // Top-right rounded cap (connects inner spine at a6Start - PI through outward tip a6Start - PI/2 to outer spine at a6Start)
      const cap6Cx = 0.015 + Math.cos(a6Start) * 0.232;
      const cap6Cy = 0.205 + Math.sin(a6Start) * 0.234;
      appendArcPoints(pts, cap6Cx, cap6Cy, 0.041, 0.041, a6Start - Math.PI, a6Start, 8);
      // Outer top curve CCW from 56° -> 180°
      appendArcPoints(pts, 0.015, 0.205, 0.273, 0.275, a6Start, Math.PI, 20);
      // Left outer spine descending smoothly into lower circular bowl
      appendCubicPoints(
        pts,
        [-0.258, 0.205],
        [-0.286, 0.06],
        [-0.286, -0.08],
        [-0.285, -0.195],
        12
      );
      // Outer lower circular bowl CCW from 180° -> 360° -> 454° (+94°)
      appendArcPoints(pts, 0.0, -0.195, topOuterR, 0.285, Math.PI, Math.PI * 2 + (94 * Math.PI) / 180, 32);
      // Smoothly tuck top of lower bowl into inner left spine
      appendCubicPoints(
        pts,
        pts[pts.length - 1],
        [-0.125, 0.082],
        [-0.192, 0.048],
        [-0.194, 0.148],
        12
      );
      // Inner upper spine curving CW back to top-right terminal
      appendArcPoints(pts, 0.015, 0.205, 0.191, 0.193, (192 * Math.PI) / 180, a6Start, 18);

      const hole = ensureWinding(makeEllipseContour(0.0, -0.195, 0.203, 0.203, false, 32), false);
      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true));
      shape.holes.push(pointsToPath(hole));
      return [shape];
    }

    case '7': {
      // Sleek SF Pro '7': crisp top horizontal bar sweeping smoothly into gentle curved diagonal leg
      const pts = [];
      // Top-left rounded terminal
      appendArcPoints(pts, -0.235, 0.439, 0.041, 0.041, Math.PI * 0.5, Math.PI * 1.5, 8);
      // Underside of top bar filleting smoothly into inner curved diagonal leg
      pts.push([0.115, 0.398]);
      appendQuadPoints(pts, [0.115, 0.398], [0.168, 0.398], [0.148, 0.352], 6);
      // Inner curved diagonal leg down to bottom terminal
      appendCubicPoints(
        pts,
        [0.148, 0.352],
        [0.062, 0.13],
        [-0.045, -0.16],
        [-0.125, -0.445],
        20
      );
      // Bottom rounded cap
      appendArcPoints(pts, -0.084, -0.442, 0.041, 0.041, Math.PI * 1.05, Math.PI * 2.02, 8);
      // Outer curved diagonal leg up to top-right shoulder
      appendCubicPoints(
        pts,
        [-0.043, -0.442],
        [0.045, -0.14],
        [0.160, 0.16],
        [0.268, 0.432],
        20
      );
      // Smooth top-right corner into top bar
      appendQuadPoints(pts, [0.268, 0.432], [0.282, 0.48], [0.232, 0.48], 6);
      pts.push([-0.235, 0.48]);

      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case '8': {
      // Sculpted twin-bowl SF Pro '8' with smooth waist & two optical-weight holes
      const pts = [];
      // Upper outer bowl from right waist (-32°) CCW around top to left waist (212°)
      appendArcPoints(pts, 0.0, 0.240, 0.255, 0.240, (-32 * Math.PI) / 180, (212 * Math.PI) / 180, 28);
      // Smooth left waist curve into lower outer bowl (+146°)
      const aBotLeft = (146 * Math.PI) / 180;
      const pBotLeft = [Math.cos(aBotLeft) * 0.285, -0.220 + Math.sin(aBotLeft) * 0.260];
      appendQuadPoints(pts, pts[pts.length - 1], [-0.158, 0.028], pBotLeft, 8);
      // Lower outer bowl CCW from +146° around bottom to +34°
      appendArcPoints(pts, 0.0, -0.220, 0.285, 0.260, aBotLeft, (394 * Math.PI) / 180, 28);
      // Smooth right waist curve back to start
      const aTopRight = (-32 * Math.PI) / 180;
      const pTopRight = [Math.cos(aTopRight) * 0.255, 0.240 + Math.sin(aTopRight) * 0.240];
      appendQuadPoints(pts, pts[pts.length - 1], [0.158, 0.028], pTopRight, 8);

      const topHole = ensureWinding(makeEllipseContour(0.0, 0.236, 0.173, 0.162, false, 28), false);
      const botHole = ensureWinding(makeEllipseContour(0.0, -0.205, 0.203, 0.193, false, 28), false);

      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true));
      shape.holes.push(pointsToPath(topHole));
      shape.holes.push(pointsToPath(botHole));
      return [shape];
    }

    case '9': {
      // Exact 180° rotational twin of SF Pro '6'
      const [sixShape] = buildDigitShapes('6');
      const outerPts = sixShape.getPoints(48).map((v) => [-v.x, -v.y]);
      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(outerPts), true));
      for (const h of sixShape.holes) {
        const hPts = h.getPoints(32).map((v) => [-v.x, -v.y]);
        shape.holes.push(pointsToPath(ensureWinding(dedupeNearbyPoints(hPts), false)));
      }
      return [shape];
    }

    case ':': {
      const topDot = pointsToShape(ensureWinding(makeEllipseContour(0, 0.20, 0.056, 0.056, true, 20), true));
      const botDot = pointsToShape(ensureWinding(makeEllipseContour(0, -0.20, 0.056, 0.056, true, 20), true));
      return [topDot, botDot];
    }

    default:
      return buildDigitShapes('0');
  }
}

function bakeDigitGeometries() {
  const chars = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':'];
  const digitGeometries = {};

  for (const ch of chars) {
    const shapes = buildDigitShapes(ch);
    const geo = new THREE.ExtrudeGeometry(shapes, DIGIT_EXTRUDE_OPTS);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    // Center X and Z cleanly while keeping uniform Y baseline centered around 0
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cy = ch === ':' ? (bb.min.y + bb.max.y) * 0.5 : (bb.min.y + bb.max.y) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    geo.translate(-cx, -cy, -cz);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    digitGeometries[ch] = geo;
  }

  return digitGeometries;
}

const TITLE_EXTRUDE_OPTS = {
  depth: 0.19,
  bevelEnabled: true,
  bevelThickness: 0.056,
  bevelSize: 0.034,
  bevelSegments: 6,
  curveSegments: 20,
};

/**
 * Rounds corners of a closed polygon with true constant-radius circular arcs.
 * Keeps concave curvature radius strictly > bevelSize so ExtrudeGeometry bevels never fold or spike.
 */
function filletClosedPolygonCircular(rawPts, perVertexRadii, arcSteps = 8) {
  const n = rawPts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = rawPts[(i - 1 + n) % n];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % n];

    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    const reqR = perVertexRadii && perVertexRadii[i] != null ? perVertexRadii[i] : 0;
    if (l1 < 1e-5 || l2 < 1e-5 || reqR <= 0) {
      out.push(curr);
      continue;
    }

    const u1x = v1x / l1;
    const u1y = v1y / l1;
    const u2x = v2x / l2;
    const u2y = v2y / l2;
    const dot = Math.max(-0.9999, Math.min(0.9999, u1x * u2x + u1y * u2y));
    const halfAngle = Math.acos(dot) * 0.5;
    const tanHalf = Math.tan(halfAngle);
    const sinHalf = Math.sin(halfAngle);
    if (tanHalf < 1e-4 || sinHalf < 1e-4) {
      out.push(curr);
      continue;
    }

    const maxDist = Math.min(l1, l2) * 0.48;
    let dist = reqR / tanHalf;
    let effR = reqR;
    if (dist > maxDist) {
      dist = maxDist;
      effR = dist * tanHalf;
    }

    const t1x = curr[0] + u1x * dist;
    const t1y = curr[1] + u1y * dist;
    const t2x = curr[0] + u2x * dist;
    const t2y = curr[1] + u2y * dist;

    let bx = u1x + u2x;
    let by = u1y + u2y;
    const bLen = Math.hypot(bx, by) || 1;
    bx /= bLen;
    by /= bLen;

    const cDist = effR / sinHalf;
    const cx = curr[0] + bx * cDist;
    const cy = curr[1] + by * cDist;

    const a1 = Math.atan2(t1y - cy, t1x - cx);
    const a2 = Math.atan2(t2y - cy, t2x - cx);
    let da = a2 - a1;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;

    for (let s = 0; s <= arcSteps; s++) {
      const a = a1 + da * (s / arcSteps);
      out.push([cx + Math.cos(a) * effR, cy + Math.sin(a) * effR]);
    }
  }
  return out;
}

/**
 * Builds sculpted SF-Pro-inspired uppercase letter shapes for 3D "FINAL" / "SUBMISSION".
 * Base stroke width ~0.092 (+ 2 * bevelSize 0.034 => crisp ~0.160 visual weight, matching 3D digits).
 * Vertical span y in [-0.46, +0.46] (+ bevel => ~0.99 height).
 */
function buildTitleLetterShapes(char) {
  switch (char) {
    case 'F': {
      const raw = [
        [-0.24, -0.46],
        [-0.148, -0.46],
        [-0.148, -0.015],
        [0.20, -0.015],
        [0.20, 0.077],
        [-0.148, 0.077],
        [-0.148, 0.368],
        [0.245, 0.368],
        [0.245, 0.46],
        [-0.24, 0.46],
      ];
      const radii = [0.016, 0.016, 0.026, 0.016, 0.016, 0.026, 0.026, 0.016, 0.016, 0.018];
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filletClosedPolygon(raw, 0.018, radii, 5)), true))];
    }

    case 'I': {
      const raw = [
        [-0.046, -0.46],
        [0.046, -0.46],
        [0.046, 0.46],
        [-0.046, 0.46],
      ];
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filletClosedPolygon(raw, 0.016, null, 5)), true))];
    }

    case 'L': {
      const raw = [
        [-0.235, -0.46],
        [0.235, -0.46],
        [0.235, -0.368],
        [-0.143, -0.368],
        [-0.143, 0.46],
        [-0.235, 0.46],
      ];
      const radii = [0.018, 0.016, 0.016, 0.028, 0.016, 0.016];
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filletClosedPolygon(raw, 0.018, radii, 5)), true))];
    }

    case 'E': {
      const raw = [
        [-0.24, -0.46],
        [0.245, -0.46],
        [0.245, -0.368],
        [-0.148, -0.368],
        [-0.148, -0.046],
        [0.198, -0.046],
        [0.198, 0.046],
        [-0.148, 0.046],
        [-0.148, 0.368],
        [0.245, 0.368],
        [0.245, 0.46],
        [-0.24, 0.46],
      ];
      const radii = [0.018, 0.016, 0.016, 0.026, 0.026, 0.016, 0.016, 0.026, 0.026, 0.016, 0.016, 0.018];
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filletClosedPolygon(raw, 0.018, radii, 5)), true))];
    }

    case 'N': {
      const raw = [
        [-0.29, -0.46],
        [-0.198, -0.46],
        [-0.198, 0.235],
        [0.195, -0.46],
        [0.29, -0.46],
        [0.29, 0.46],
        [0.198, 0.46],
        [0.198, -0.235],
        [-0.195, 0.46],
        [-0.29, 0.46],
      ];
      // Generous concave fillets at inner V-crotches (indices 2 and 7) keep bevels 100% smooth
      const radii = [0.016, 0.016, 0.044, 0.020, 0.016, 0.016, 0.016, 0.044, 0.020, 0.016];
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filletClosedPolygon(raw, 0.018, radii, 6)), true))];
    }

    case 'A': {
      const rawOuter = [
        [-0.325, -0.46],
        [-0.222, -0.46],
        [-0.153, -0.225],
        [0.153, -0.225],
        [0.222, -0.46],
        [0.325, -0.46],
        [0.056, 0.46],
        [-0.056, 0.46],
      ];
      const outerRadii = [0.016, 0.016, 0.028, 0.028, 0.016, 0.016, 0.022, 0.022];
      const outer = filletClosedPolygon(rawOuter, 0.018, outerRadii, 6);

      const rawHole = [
        [0.0, 0.298],
        [0.126, -0.133],
        [-0.126, -0.133],
      ];
      const hole = filletClosedPolygon(rawHole, 0.026, [0.024, 0.028, 0.028], 6);

      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(outer), true));
      shape.holes.push(pointsToPath(ensureWinding(dedupeNearbyPoints(hole), false)));
      return [shape];
    }

    case 'C': {
      const pts = [];
      const cx = 0.015;
      const aTop = (38 * Math.PI) / 180;
      const aBot = Math.PI * 2 - aTop;
      // Outer arch CCW from +38° around top, left, bottom to 322°
      appendArcPoints(pts, cx, 0.0, 0.305, 0.46, aTop, aBot, 38);
      // Rounded bottom-right terminal cap
      const botCapCx = cx + Math.cos(aBot) * 0.259;
      const botCapCy = Math.sin(aBot) * 0.414;
      appendArcPoints(pts, botCapCx, botCapCy, 0.046, 0.046, aBot, aBot + Math.PI, 8);
      // Inner arch CW back from 322° to +38°
      appendArcPoints(pts, cx, 0.0, 0.213, 0.368, aBot, aTop, 36);
      // Rounded top-right terminal cap closing back to outer +38°
      const topCapCx = cx + Math.cos(aTop) * 0.259;
      const topCapCy = Math.sin(aTop) * 0.414;
      appendArcPoints(pts, topCapCx, topCapCy, 0.046, 0.046, aTop - Math.PI, aTop, 8);
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case 'G': {
      const pts = [];
      const aTop = (44 * Math.PI) / 180;
      const aOuterJoin = (352 * Math.PI) / 180;
      const aInnerJoin = (348 * Math.PI) / 180;
      // Outer arch CCW from +44° around top, left, bottom to 352°
      appendArcPoints(pts, 0.0, 0.0, 0.31, 0.46, aTop, aOuterJoin, 40);
      // Right outer wall up to crossbar top-right
      pts.push([0.31, 0.032]);
      appendQuadPoints(pts, [0.31, 0.032], [0.31, 0.056], [0.284, 0.056], 5);
      // Top of horizontal crossbar inward to rounded left cap
      pts.push([0.015, 0.056]);
      appendArcPoints(pts, 0.015, 0.010, 0.046, 0.046, Math.PI * 0.5, Math.PI * 1.5, 8);
      // Underside of crossbar out to inner right wall
      pts.push([0.194, -0.036]);
      appendQuadPoints(pts, [0.194, -0.036], [0.218, -0.036], [0.218, -0.062], 5);
      // Inner arch CW back around bottom, left, top to +44°
      appendArcPoints(pts, 0.0, 0.0, 0.218, 0.368, aInnerJoin, aTop, 38);
      // Rounded top-right terminal cap closing back to outer +44°
      const topCapCx = Math.cos(aTop) * 0.264;
      const topCapCy = Math.sin(aTop) * 0.414;
      appendArcPoints(pts, topCapCx, topCapCy, 0.046, 0.046, aTop - Math.PI, aTop, 8);
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case 'R': {
      const pts = [];
      // Bottom-left of vertical stem -> bottom-right -> up to bowl underside
      pts.push([-0.26, -0.442]);
      appendQuadPoints(pts, [-0.26, -0.442], [-0.26, -0.46], [-0.242, -0.46], 4);
      pts.push([-0.186, -0.46]);
      appendQuadPoints(pts, [-0.186, -0.46], [-0.168, -0.46], [-0.168, -0.442], 4);
      pts.push([-0.168, -0.062]);
      appendQuadPoints(pts, [-0.168, -0.062], [-0.168, -0.035], [-0.140, -0.035], 5);
      // Bowl underside -> inner diagonal leg
      pts.push([-0.006, -0.035]);
      appendQuadPoints(pts, [-0.006, -0.035], [0.022, -0.035], [0.033, -0.062], 5);
      pts.push([0.178, -0.442]);
      appendQuadPoints(pts, [0.178, -0.442], [0.186, -0.46], [0.205, -0.46], 4);
      pts.push([0.270, -0.46]);
      appendQuadPoints(pts, [0.270, -0.46], [0.290, -0.46], [0.283, -0.440], 4);
      // Outer diagonal leg up to outer bowl shoulder (-64°)
      const aShoulder = (-64 * Math.PI) / 180;
      const shX = 0.02 + Math.cos(aShoulder) * 0.25;
      const shY = 0.215 + Math.sin(aShoulder) * 0.245;
      pts.push([shX + 0.014, shY - 0.032]);
      appendQuadPoints(pts, [shX + 0.014, shY - 0.032], [shX - 0.004, shY - 0.006], [shX, shY], 5);
      // Outer upper bowl CCW from -64° around 0° to +90°
      appendArcPoints(pts, 0.02, 0.215, 0.25, 0.245, aShoulder, Math.PI * 0.5, 24);
      // Top bar back to top-left corner
      pts.push([-0.242, 0.46]);
      appendQuadPoints(pts, [-0.242, 0.46], [-0.26, 0.46], [-0.26, 0.442], 4);

      // D-shaped counter hole (CW)
      const holePts = [];
      holePts.push([-0.146, 0.368]);
      appendArcPoints(holePts, 0.02, 0.2125, 0.158, 0.1555, Math.PI * 0.5, -Math.PI * 0.5, 22);
      holePts.push([-0.146, 0.057]);
      appendQuadPoints(holePts, [-0.146, 0.057], [-0.168, 0.057], [-0.168, 0.079], 4);
      holePts.push([-0.168, 0.346]);
      appendQuadPoints(holePts, [-0.168, 0.346], [-0.168, 0.368], [-0.146, 0.368], 4);

      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true));
      shape.holes.push(pointsToPath(ensureWinding(dedupeNearbyPoints(holePts), false)));
      return [shape];
    }

    case 'S': {
      // Smooth C1-continuous 4-cubic SF Pro 'S' centerline -> rounded-cap offset ribbon
      const center = [[0.205, 0.315]];
      appendCubicPoints(center, [0.205, 0.315], [0.155, 0.445], [-0.215, 0.445], [-0.215, 0.220], 18);
      appendCubicPoints(center, [-0.215, 0.220], [-0.215, 0.085], [-0.095, 0.045], [0.0, 0.015], 14);
      appendCubicPoints(center, [0.0, 0.015], [0.095, -0.015], [0.228, -0.058], [0.228, -0.210], 14);
      appendCubicPoints(center, [0.228, -0.210], [0.228, -0.450], [-0.165, -0.450], [-0.222, -0.305], 18);
      const ribbon = buildOffsetRibbon(dedupeNearbyPoints(center, 0.002), 0.046, 10);
      return [pointsToShape(ribbon)];
    }

    case 'U': {
      // Symmetrical SF Pro 'U': vertical stems descending into smooth C1 semicircular bottom arch
      const pts = [];
      pts.push([-0.295, 0.444]);
      pts.push([-0.295, -0.160]);
      // Outer bottom arch CCW from PI -> 2*PI (exact y = -0.460 baseline)
      appendArcPoints(pts, 0.0, -0.160, 0.295, 0.300, Math.PI, Math.PI * 2, 32);
      pts.push([0.295, 0.444]);
      appendQuadPoints(pts, [0.295, 0.444], [0.295, 0.46], [0.279, 0.46], 4);
      pts.push([0.219, 0.46]);
      appendQuadPoints(pts, [0.219, 0.46], [0.203, 0.46], [0.203, 0.444], 4);
      pts.push([0.203, -0.160]);
      // Inner bottom arch CW from 0 -> -PI (uniform 0.092 stroke thickness)
      appendArcPoints(pts, 0.0, -0.160, 0.203, 0.208, 0.0, -Math.PI, 28);
      pts.push([-0.203, 0.444]);
      appendQuadPoints(pts, [-0.203, 0.444], [-0.203, 0.46], [-0.219, 0.46], 4);
      pts.push([-0.279, 0.46]);
      appendQuadPoints(pts, [-0.279, 0.46], [-0.295, 0.46], [-0.295, 0.444], 4);
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true))];
    }

    case 'B': {
      // Sculpted SF Pro 'B': vertical left stem + two optical-weighted bowls + analytical C1 waist fillet
      const leftOuterX = -0.268;
      const leftInnerX = -0.176;
      const cxUp = 0.018;
      const cyUp = 0.220;
      const rUp = 0.240; // top = +0.460, right = +0.258
      const cxLo = 0.026;
      const cyLo = -0.194;
      const rLo = 0.266; // bottom = -0.460, right = +0.292 (optically wider lower bowl)
      const rWaist = 0.044; // > bevelSize (0.034) so concave waist never pinches

      // Exact externally-tangent concave waist circle between upper & lower outer bowls
      const d12 = Math.hypot(cxLo - cxUp, cyLo - cyUp);
      const d1 = rUp + rWaist;
      const d2 = rLo + rWaist;
      const ux = (cxLo - cxUp) / d12;
      const uy = (cyLo - cyUp) / d12;
      const aDist = (d12 * d12 + d1 * d1 - d2 * d2) / (2 * d12);
      const hDist = Math.sqrt(Math.max(0, d1 * d1 - aDist * aDist));
      const cwX = cxUp + ux * aDist - uy * hDist;
      const cwY = cyUp + uy * aDist + ux * hDist;

      const angUpJoin = Math.atan2(cwY - cyUp, cwX - cxUp);
      const angLoJoin = Math.atan2(cwY - cyLo, cwX - cxLo);
      const angWStart = Math.atan2(cyLo - cwY, cxLo - cwX);
      let angWEnd = Math.atan2(cyUp - cwY, cxUp - cwX);
      while (angWEnd > angWStart) angWEnd -= Math.PI * 2;

      const pts = [];
      pts.push([leftOuterX, -0.444]);
      appendQuadPoints(pts, [leftOuterX, -0.444], [leftOuterX, -0.46], [leftOuterX + 0.016, -0.46], 4);
      pts.push([cxLo, -0.46]);
      // Lower outer bowl CCW from -PI/2 up to waist tangent
      appendArcPoints(pts, cxLo, cyLo, rLo, rLo, -Math.PI * 0.5, angLoJoin, 26);
      // Smooth concave waist fillet CW bridging lower bowl to upper bowl
      appendArcPoints(pts, cwX, cwY, rWaist, rWaist, angWStart, angWEnd, 10);
      // Upper outer bowl CCW from waist tangent up to +PI/2
      appendArcPoints(pts, cxUp, cyUp, rUp, rUp, angUpJoin, Math.PI * 0.5, 26);
      pts.push([leftOuterX + 0.016, 0.46]);
      appendQuadPoints(pts, [leftOuterX + 0.016, 0.46], [leftOuterX, 0.46], [leftOuterX, 0.444], 4);

      const buildDHole = (cx, cy, rHole, cornerR = 0.040) => {
        const hPts = [];
        const topY = cy + rHole;
        const botY = cy - rHole;
        hPts.push([leftInnerX + cornerR, topY]);
        appendArcPoints(hPts, cx, cy, rHole, rHole, Math.PI * 0.5, -Math.PI * 0.5, 24);
        hPts.push([leftInnerX + cornerR, botY]);
        appendArcPoints(hPts, leftInnerX + cornerR, botY + cornerR, cornerR, cornerR, -Math.PI * 0.5, -Math.PI, 6);
        appendArcPoints(hPts, leftInnerX + cornerR, topY - cornerR, cornerR, cornerR, Math.PI, Math.PI * 0.5, 6);
        return ensureWinding(dedupeNearbyPoints(hPts), false);
      };

      const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true));
      shape.holes.push(pointsToPath(buildDHole(cxUp, cyUp, rUp - 0.092, 0.040)));
      shape.holes.push(pointsToPath(buildDHole(cxLo, cyLo, rLo - 0.092, 0.040)));
      return [shape];
    }

    case 'M': {
      // Sculpted SF Pro 'M': slightly tapered outer stems + central V-wedge to baseline
      // True circular fillets (r = 0.043 > bevelSize 0.034) at all 3 inner V-crotches guarantee zero spikes
      const raw = [
        [-0.402, -0.46],
        [-0.310, -0.46],
        [-0.298, 0.340],
        [-0.042, -0.46],
        [0.042, -0.46],
        [0.298, 0.340],
        [0.310, -0.46],
        [0.402, -0.46],
        [0.388, 0.46],
        [0.244, 0.46],
        [0.0, -0.303],
        [-0.244, 0.46],
        [-0.388, 0.46],
      ];
      const radii = [0.016, 0.016, 0.043, 0.018, 0.018, 0.043, 0.016, 0.016, 0.018, 0.018, 0.043, 0.018, 0.018];
      const filleted = filletClosedPolygonCircular(raw, radii, 8);
      return [pointsToShape(ensureWinding(dedupeNearbyPoints(filleted), true))];
    }

    case 'O': {
      // Symmetrical SF Pro stadium 'O' with uniform 0.092 stroke & open CW inner counter
      const outer = ensureWinding(dedupeNearbyPoints(makeStadiumContour(0.312, 0.148, true, 28)), true);
      const hole = ensureWinding(dedupeNearbyPoints(makeStadiumContour(0.220, 0.148, false, 28)), false);
      const shape = pointsToShape(outer);
      shape.holes.push(pointsToPath(hole));
      return [shape];
    }

    default:
      return buildTitleLetterShapes('I');
  }
}

/**
 * Bakes a single merged 3D sculpted Liquid Glass geometry for stacked "FINAL" / "SUBMISSION".
 * Bottom baseline sits at y = 0, top sits at y ~= 2.47, centered horizontally (x = 0) and in Z (z = 0).
 */
function bakeTitleGeometry() {
  const uniqueChars = ['F', 'I', 'N', 'A', 'L', 'S', 'U', 'B', 'M', 'O'];
  const glyphTemplates = {};

  for (const ch of uniqueChars) {
    const shapes = buildTitleLetterShapes(ch);
    const geo = new THREE.ExtrudeGeometry(shapes, TITLE_EXTRUDE_OPTS);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cy = (bb.min.y + bb.max.y) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    geo.translate(-cx, -cy, -cz);
    geo.computeVertexNormals();
    glyphTemplates[ch] = {
      geo,
      width: bb.max.x - bb.min.x,
      height: bb.max.y - bb.min.y,
    };
  }

  const lines = [
    { text: 'FINAL', centerY: 1.98 },
    { text: 'SUBMISSION', centerY: 0.50 },
  ];
  const letterGap = 0.27;
  const parts = [];

  for (let l = 0; l < lines.length; l++) {
    const line = lines[l];
    let totalW = 0;
    for (let i = 0; i < line.text.length; i++) {
      totalW += glyphTemplates[line.text[i]].width;
      if (i > 0) totalW += letterGap;
    }

    let cursorX = -totalW * 0.5;
    for (let i = 0; i < line.text.length; i++) {
      const tpl = glyphTemplates[line.text[i]];
      const placed = tpl.geo.clone();
      placed.translate(cursorX + tpl.width * 0.5, line.centerY, 0);
      parts.push(placed);
      cursorX += tpl.width + letterGap;
    }
  }

  for (const ch of uniqueChars) {
    glyphTemplates[ch].geo.dispose();
  }

  const merged = mergeSimpleGeometries(parts);
  merged.computeBoundingBox();
  const mbb = merged.boundingBox;
  // Normalize cleanly so bottom rests at y = 0 and X/Z are centered on 0
  merged.translate(-(mbb.min.x + mbb.max.x) * 0.5, -mbb.min.y, -(mbb.min.z + mbb.max.z) * 0.5);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const CJK_EXTRUDE_OPTS = {
  depth: 0.17,
  bevelEnabled: true,
  bevelThickness: 0.046,
  bevelSize: 0.0065,
  bevelSegments: 5,
  curveSegments: 12,
};

/**
 * Extracts strictly closed contour loops from a 2D scalar alpha field via Marching Squares.
 * Uses integer grid-edge IDs and consistent directed winding (inside on right in Y-down canvas
 * coords => CCW outer / CW hole after flipping to Y-up 3D coords), handling saddle cases 5 & 10.
 */
function extractMarchingSquaresContours(field, width, height, iso = 122.5 / 255) {
  const nextEdge = new Map();
  const edgePos = new Map();

  const hKey = (x, y) => (y * width + x) * 2;
  const vKey = (x, y) => (y * width + x) * 2 + 1;

  const hPoint = (x, y) => {
    const v0 = field[y * width + x];
    const v1 = field[y * width + x + 1];
    const denom = v1 - v0;
    const t = Math.abs(denom) > 1e-7 ? clamp01((iso - v0) / denom) : 0.5;
    return [x + t, y];
  };

  const vPoint = (x, y) => {
    const v0 = field[y * width + x];
    const v1 = field[(y + 1) * width + x];
    const denom = v1 - v0;
    const t = Math.abs(denom) > 1e-7 ? clamp01((iso - v0) / denom) : 0.5;
    return [x, y + t];
  };

  const addSeg = (fromK, fromP, toK, toP) => {
    if (!edgePos.has(fromK)) edgePos.set(fromK, fromP);
    if (!edgePos.has(toK)) edgePos.set(toK, toP);
    nextEdge.set(fromK, toK);
  };

  for (let y = 0; y < height - 1; y++) {
    const row0 = y * width;
    const row1 = (y + 1) * width;
    for (let x = 0; x < width - 1; x++) {
      const vTL = field[row0 + x];
      const vTR = field[row0 + x + 1];
      const vBR = field[row1 + x + 1];
      const vBL = field[row1 + x];

      const code =
        (vTL > iso ? 8 : 0) |
        (vTR > iso ? 4 : 0) |
        (vBR > iso ? 2 : 0) |
        (vBL > iso ? 1 : 0);

      if (code === 0 || code === 15) continue;

      switch (code) {
        case 1:
          addSeg(vKey(x, y), vPoint(x, y), hKey(x, y + 1), hPoint(x, y + 1));
          break;
        case 2:
          addSeg(hKey(x, y + 1), hPoint(x, y + 1), vKey(x + 1, y), vPoint(x + 1, y));
          break;
        case 3:
          addSeg(vKey(x, y), vPoint(x, y), vKey(x + 1, y), vPoint(x + 1, y));
          break;
        case 4:
          addSeg(vKey(x + 1, y), vPoint(x + 1, y), hKey(x, y), hPoint(x, y));
          break;
        case 5: {
          const center = 0.25 * (vTL + vTR + vBR + vBL);
          const kT = hKey(x, y);
          const pT = hPoint(x, y);
          const kR = vKey(x + 1, y);
          const pR = vPoint(x + 1, y);
          const kB = hKey(x, y + 1);
          const pB = hPoint(x, y + 1);
          const kL = vKey(x, y);
          const pL = vPoint(x, y);
          if (center > iso) {
            addSeg(kL, pL, kT, pT);
            addSeg(kR, pR, kB, pB);
          } else {
            addSeg(kR, pR, kT, pT);
            addSeg(kL, pL, kB, pB);
          }
          break;
        }
        case 6:
          addSeg(hKey(x, y + 1), hPoint(x, y + 1), hKey(x, y), hPoint(x, y));
          break;
        case 7:
          addSeg(vKey(x, y), vPoint(x, y), hKey(x, y), hPoint(x, y));
          break;
        case 8:
          addSeg(hKey(x, y), hPoint(x, y), vKey(x, y), vPoint(x, y));
          break;
        case 9:
          addSeg(hKey(x, y), hPoint(x, y), hKey(x, y + 1), hPoint(x, y + 1));
          break;
        case 10: {
          const center = 0.25 * (vTL + vTR + vBR + vBL);
          const kT = hKey(x, y);
          const pT = hPoint(x, y);
          const kR = vKey(x + 1, y);
          const pR = vPoint(x + 1, y);
          const kB = hKey(x, y + 1);
          const pB = hPoint(x, y + 1);
          const kL = vKey(x, y);
          const pL = vPoint(x, y);
          if (center > iso) {
            addSeg(kT, pT, kR, pR);
            addSeg(kB, pB, kL, pL);
          } else {
            addSeg(kT, pT, kL, pL);
            addSeg(kB, pB, kR, pR);
          }
          break;
        }
        case 11:
          addSeg(hKey(x, y), hPoint(x, y), vKey(x + 1, y), vPoint(x + 1, y));
          break;
        case 12:
          addSeg(vKey(x + 1, y), vPoint(x + 1, y), vKey(x, y), vPoint(x, y));
          break;
        case 13:
          addSeg(vKey(x + 1, y), vPoint(x + 1, y), hKey(x, y + 1), hPoint(x, y + 1));
          break;
        case 14:
          addSeg(hKey(x, y + 1), hPoint(x, y + 1), vKey(x, y), vPoint(x, y));
          break;
        default:
          break;
      }
    }
  }

  const visited = new Set();
  const loops = [];
  for (const startKey of nextEdge.keys()) {
    if (visited.has(startKey)) continue;
    const pts = [];
    let cur = startKey;
    while (cur !== undefined && !visited.has(cur)) {
      visited.add(cur);
      const p = edgePos.get(cur);
      if (p) pts.push(p);
      cur = nextEdge.get(cur);
    }
    if (cur === startKey && pts.length >= 4) {
      loops.push(pts);
    }
  }

  return loops;
}

function pointSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    const ex = p[0] - a[0];
    const ey = p[1] - a[1];
    return ex * ex + ey * ey;
  }
  const t = clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq);
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  const ex = p[0] - projX;
  const ey = p[1] - projY;
  return ex * ex + ey * ey;
}

function simplifyOpenDP(pts, eps) {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const epsSq = eps * eps;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    let maxDistSq = -1;
    let maxIdx = -1;
    const a = pts[start];
    const b = pts[end];
    for (let i = start + 1; i < end; i++) {
      const dSq = pointSegDistSq(pts[i], a, b);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }
    if (maxIdx !== -1 && maxDistSq > epsSq) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function simplifyClosedLoopDP(pts, eps = 0.9) {
  const n = pts.length;
  if (n <= 4) return pts.slice();

  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += pts[i][0];
    cy += pts[i][1];
  }
  cx /= n;
  cy /= n;

  let idxA = 0;
  let maxDistA = -1;
  for (let i = 0; i < n; i++) {
    const dx = pts[i][0] - cx;
    const dy = pts[i][1] - cy;
    const d = dx * dx + dy * dy;
    if (d > maxDistA) {
      maxDistA = d;
      idxA = i;
    }
  }

  let idxB = idxA;
  let maxDistB = -1;
  for (let i = 0; i < n; i++) {
    const dx = pts[i][0] - pts[idxA][0];
    const dy = pts[i][1] - pts[idxA][1];
    const d = dx * dx + dy * dy;
    if (d > maxDistB) {
      maxDistB = d;
      idxB = i;
    }
  }

  if (idxA === idxB) return pts.slice();

  const chain1 = [];
  for (let i = idxA; ; i = (i + 1) % n) {
    chain1.push(pts[i]);
    if (i === idxB) break;
  }
  const chain2 = [];
  for (let i = idxB; ; i = (i + 1) % n) {
    chain2.push(pts[i]);
    if (i === idxA) break;
  }

  const s1 = simplifyOpenDP(chain1, eps);
  const s2 = simplifyOpenDP(chain2, eps);
  const out = [];
  for (let i = 0; i < s1.length - 1; i++) out.push(s1[i]);
  for (let i = 0; i < s2.length - 1; i++) out.push(s2[i]);
  return out;
}

/**
 * Clamped-distance Chaikin corner-cutting: applies full classic 0.25/0.75 quadratic B-spline
 * smoothing on curved segments while preserving straight CJK strokes with crisp micro-rounded corners.
 */
function smoothClosedLoopChaikin(pts, passes = 2, maxCuts = [3.0, 1.8]) {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const n = cur.length;
    if (n < 3) break;
    const maxCut = maxCuts[p] != null ? maxCuts[p] : 1.8;
    const next = [];
    for (let i = 0; i < n; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % n];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const t = Math.min(0.25, maxCut / len);
      next.push([a[0] + dx * t, a[1] + dy * t]);
      next.push([b[0] - dx * t, b[1] - dy * t]);
    }
    cur = next;
  }
  return cur;
}

function sanitizeContourLoop(rawPts, minDist = 0.0025) {
  let pts = dedupeNearbyPoints(rawPts, minDist);
  for (let pass = 0; pass < 4 && pts.length >= 3; pass++) {
    const next = [];
    const n = pts.length;
    let removed = false;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const after = pts[(i + 1) % n];
      const v1x = curr[0] - prev[0];
      const v1y = curr[1] - prev[1];
      const v2x = after[0] - curr[0];
      const v2y = after[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < minDist * 0.5 || l2 < minDist * 0.5) {
        removed = true;
        continue;
      }
      const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
      const cross = Math.abs(v1x * v2y - v1y * v2x) / (l1 * l2);
      // Drop redundant strictly collinear midpoints or 180° zero-area hairpin spikes
      if ((cross < 1e-4 && dot > 0.9999) || dot < -0.992) {
        removed = true;
        continue;
      }
      next.push(curr);
    }
    pts = dedupeNearbyPoints(next, minDist);
    if (!removed) break;
  }
  return pts;
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersects = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function buildNestedShapesFromContours(loops) {
  const metas = [];
  for (let i = 0; i < loops.length; i++) {
    const pts = loops[i];
    if (pts.length < 3) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let perimeter = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const q = pts[(k + 1) % pts.length];
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      perimeter += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    const absArea = Math.abs(signedArea(pts));
    if (absArea < 1e-6) continue;
    metas.push({
      pts,
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
      absArea,
      perimeter,
    });
  }

  const m = metas.length;
  const enclosing = Array.from({ length: m }, () => []);

  for (let i = 0; i < m; i++) {
    const inner = metas[i];
    const n = inner.pts.length;
    const s0 = inner.pts[0];
    const s1 = inner.pts[Math.floor(n / 3)];
    const s2 = inner.pts[Math.floor((2 * n) / 3)];

    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      const outer = metas[j];
      if (outer.absArea <= inner.absArea) continue;
      if (
        inner.minX < outer.minX - 1e-4 ||
        inner.maxX > outer.maxX + 1e-4 ||
        inner.minY < outer.minY - 1e-4 ||
        inner.maxY > outer.maxY + 1e-4
      ) {
        continue;
      }
      let hits = 0;
      if (pointInPolygon(s0[0], s0[1], outer.pts)) hits++;
      if (pointInPolygon(s1[0], s1[1], outer.pts)) hits++;
      if (pointInPolygon(s2[0], s2[1], outer.pts)) hits++;
      if (hits >= 2) {
        enclosing[i].push(j);
      }
    }
  }

  const depth = new Int32Array(m);
  const parentIdx = new Int32Array(m).fill(-1);
  for (let i = 0; i < m; i++) {
    depth[i] = enclosing[i].length;
  }

  for (let i = 0; i < m; i++) {
    if (depth[i] === 0) continue;
    let bestParent = -1;
    let bestArea = Infinity;
    for (let k = 0; k < enclosing[i].length; k++) {
      const cand = enclosing[i][k];
      if (depth[cand] === depth[i] - 1 && metas[cand].absArea < bestArea) {
        bestArea = metas[cand].absArea;
        bestParent = cand;
      }
    }
    if (bestParent === -1) {
      for (let k = 0; k < enclosing[i].length; k++) {
        const cand = enclosing[i][k];
        if (metas[cand].absArea < bestArea) {
          bestArea = metas[cand].absArea;
          bestParent = cand;
        }
      }
    }
    parentIdx[i] = bestParent;
  }

  // Skip micro-holes whose min dim < 0.020 or hydraulic radius < 0.008 (would invert under bevelSize 0.0065)
  const skippedHole = new Uint8Array(m);
  for (let i = 0; i < m; i++) {
    if (depth[i] % 2 === 1) {
      const meta = metas[i];
      const minDim = Math.min(meta.width, meta.height);
      const hydraulicR = meta.perimeter > 1e-6 ? (2 * meta.absArea) / meta.perimeter : 0;
      if (minDim < 0.020 || hydraulicR < 0.008) {
        skippedHole[i] = 1;
      }
    }
  }

  const shapeMap = new Map();
  for (let i = 0; i < m; i++) {
    if (depth[i] % 2 !== 0) continue;
    if (depth[i] > 0 && parentIdx[i] >= 0 && skippedHole[parentIdx[i]]) continue;
    const ccw = ensureWinding(metas[i].pts, true);
    shapeMap.set(i, pointsToShape(ccw));
  }

  for (let i = 0; i < m; i++) {
    if (depth[i] % 2 !== 1 || skippedHole[i]) continue;
    const pIdx = parentIdx[i];
    const parentShape = shapeMap.get(pIdx);
    if (!parentShape) continue;
    const cw = ensureWinding(metas[i].pts, false);
    parentShape.holes.push(pointsToPath(cw));
  }

  return Array.from(shapeMap.values());
}

function sanitizeGeometryFinite(geo) {
  const pos = geo.attributes.position;
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        pos.setXYZ(i, Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0, Number.isFinite(z) ? z : 0);
      }
    }
    pos.needsUpdate = true;
  }
  const norm = geo.attributes.normal;
  if (norm) {
    for (let i = 0; i < norm.count; i++) {
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
        norm.setXYZ(i, 0, 0, 1);
      }
    }
    norm.needsUpdate = true;
  }
}

/**
 * Bakes a single merged 3D sculpted Liquid Glass geometry for CJK titles (e.g. "距离下班").
 * Rasterizes each character onto a crisp 360x360 Canvas2D at Regular 400 weight (elevated to
 * sleek Cupertino semibold by bevelSize 0.0065), extracts smooth closed vector contours via
 * Marching Squares + Douglas-Peucker + 2-pass clamped Chaikin smoothing + exact even-odd
 * hole nesting, extrudes with smooth beveled titanium-glass rims, and normalizes bottom to y = 0.
 */
function bakeCjkTitleGeometry(text = '距离下班') {
  const chars = Array.from(text);
  const size = 360;
  const font =
    '400 270px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const wholeMetrics = ctx.measureText(text);
  const hasBoxMetrics =
    Number.isFinite(wholeMetrics.actualBoundingBoxAscent) &&
    Number.isFinite(wholeMetrics.actualBoundingBoxDescent) &&
    wholeMetrics.actualBoundingBoxAscent + wholeMetrics.actualBoundingBoxDescent > 20;
  let drawY = size * 0.5;
  if (hasBoxMetrics) {
    drawY =
      size * 0.5 +
      (wholeMetrics.actualBoundingBoxAscent - wholeMetrics.actualBoundingBoxDescent) * 0.5;
  } else {
    ctx.textBaseline = 'middle';
  }

  const field = new Float32Array(size * size);
  const charPixelLoops = [];
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  for (let c = 0; c < chars.length; c++) {
    const ch = chars[c];
    ctx.clearRect(0, 0, size, size);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = hasBoxMetrics ? 'alphabetic' : 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(ch, size * 0.5, drawY);

    const imgData = ctx.getImageData(0, 0, size, size).data;
    field.fill(0);
    for (let y = 2; y < size - 2; y++) {
      const row = y * size;
      for (let x = 2; x < size - 2; x++) {
        field[row + x] = imgData[(row + x) * 4 + 3] / 255;
      }
    }

    const rawLoops = extractMarchingSquaresContours(field, size, size, 132.5 / 255);
    const processed = [];

    for (let i = 0; i < rawLoops.length; i++) {
      const raw = rawLoops[i];
      if (Math.abs(signedArea(raw)) < 18) continue;
      const simplified = simplifyClosedLoopDP(raw, 0.85);
      if (simplified.length < 3 || Math.abs(signedArea(simplified)) < 18) continue;
      const smoothed = smoothClosedLoopChaikin(simplified, 2, [2.4, 1.4]);
      if (smoothed.length < 3) continue;

      // Convert canvas Y-down into 3D Y-up pixel space
      const flipped = new Array(smoothed.length);
      for (let k = 0; k < smoothed.length; k++) {
        const px = smoothed[k][0];
        const py = size - smoothed[k][1];
        if (py < globalMinY) globalMinY = py;
        if (py > globalMaxY) globalMaxY = py;
        flipped[k] = [px, py];
      }
      processed.push(flipped);
    }

    charPixelLoops.push(processed);
  }

  const globalH =
    Number.isFinite(globalMaxY - globalMinY) && globalMaxY - globalMinY > 10
      ? globalMaxY - globalMinY
      : 200;
  const globalMidY =
    Number.isFinite(globalMinY) && Number.isFinite(globalMaxY)
      ? (globalMinY + globalMaxY) * 0.5
      : size * 0.5;
  const invScale = 1.0 / globalH;
  const minNormArea = 18 * invScale * invScale;

  const glyphTemplates = [];
  for (let c = 0; c < charPixelLoops.length; c++) {
    const loopsPx = charPixelLoops[c];
    let charMinX = Infinity;
    let charMaxX = -Infinity;
    for (let i = 0; i < loopsPx.length; i++) {
      const pts = loopsPx[i];
      for (let k = 0; k < pts.length; k++) {
        if (pts[k][0] < charMinX) charMinX = pts[k][0];
        if (pts[k][0] > charMaxX) charMaxX = pts[k][0];
      }
    }
    const charMidX =
      Number.isFinite(charMinX) && Number.isFinite(charMaxX)
        ? (charMinX + charMaxX) * 0.5
        : size * 0.5;

    const normLoops = [];
    for (let i = 0; i < loopsPx.length; i++) {
      const src = loopsPx[i];
      const scaled = new Array(src.length);
      for (let k = 0; k < src.length; k++) {
        scaled[k] = [(src[k][0] - charMidX) * invScale, (src[k][1] - globalMidY) * invScale];
      }
      const clean = sanitizeContourLoop(scaled, 0.002);
      if (clean.length >= 3 && Math.abs(signedArea(clean)) >= minNormArea) {
        normLoops.push(clean);
      }
    }

    let shapes = buildNestedShapesFromContours(normLoops);
    if (shapes.length === 0) {
      // Safe fallback bar if font rasterizer ever returns an empty glyph
      shapes = [makeRoundedSquareShape(0.38, 0.06, 6)];
    }

    const geo = new THREE.ExtrudeGeometry(shapes, CJK_EXTRUDE_OPTS);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    geo.translate(-cx, 0, -cz);
    geo.computeVertexNormals();
    sanitizeGeometryFinite(geo);

    glyphTemplates.push({
      geo,
      width: Math.max(0.2, bb.max.x - bb.min.x),
    });
  }

  const letterGap = 0.26;
  let totalW = 0;
  for (let i = 0; i < glyphTemplates.length; i++) {
    totalW += glyphTemplates[i].width;
    if (i > 0) totalW += letterGap;
  }

  const parts = [];
  let cursorX = -totalW * 0.5;
  for (let i = 0; i < glyphTemplates.length; i++) {
    const tpl = glyphTemplates[i];
    const placed = tpl.geo.clone();
    placed.translate(cursorX + tpl.width * 0.5, 0, 0);
    parts.push(placed);
    cursorX += tpl.width + letterGap;
    tpl.geo.dispose();
  }

  const merged = mergeSimpleGeometries(parts);
  sanitizeGeometryFinite(merged);
  merged.computeBoundingBox();
  const mbb = merged.boundingBox;
  // Normalize cleanly so bottom rests at y = 0 and X/Z are centered on 0
  merged.translate(-(mbb.min.x + mbb.max.x) * 0.5, -mbb.min.y, -(mbb.min.z + mbb.max.z) * 0.5);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/* ============================================================================
   STAGE 4: Smooth Sculpted 3D Apple Geometries (Whole, Half, Giant Wedge, Leaf)
============================================================================ */

/**
 * Iconic cute twin-lobe dimpled Apple profile (28 vertical rings, unit radius 1.0).
 * Guaranteed strictly positive inner pole radii & clamped fractional powers (zero NaN).
 */
function buildAppleProfile(rings = 28) {
  const pts = [];
  for (let i = 0; i <= rings; i++) {
    const t = clamp01(i / rings); // 0 = bottom dimple, 0.5 = equator, 1 = top stem dimple
    const theta = t * Math.PI; // 0 (bottom) -> PI (top)
    const s = Math.sin(theta);
    const c = -Math.cos(theta); // -1 (bottom) -> +1 (top)

    // Classic cute Apple curvature: plump upper shoulders, slight gentle taper toward base
    const shoulder = 1.0 + 0.12 * c - 0.07 * c * c;
    const radialShape = safePow(s, 0.84) * shoulder;
    const r = Math.max(0.002, radialShape * 0.96);

    // Sculpted bottom dimple & iconic deeper top stem cleft
    const bottomDimple = 0.22 * safePow(Math.max(0, 1 - t * 3.8), 2.0);
    const topDimple = 0.36 * safePow(Math.max(0, (t - 0.72) / 0.28), 2.1);

    // Subtle vertical fullness giving twin-shoulder silhouette from every 360° angle
    const y = c * 0.94 + bottomDimple - topDimple;

    pts.push(new THREE.Vector2(r, y));
  }

  // Normalize max radius strictly to 1.00
  let maxR = 0.001;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].x > maxR) maxR = pts[i].x;
  }
  const scale = 1.0 / maxR;
  for (let i = 0; i < pts.length; i++) {
    pts[i].x *= scale;
    pts[i].y *= scale;
  }
  return pts;
}

function buildHalfCutFaceGeometry(profile) {
  // Flat cut cap lying on x = 0 for phiStart = 0, phiLength = Math.PI (dome on +X, cut face facing -X).
  // Closed outline in (z, y): +r(i) from bottom->top, then -r(i) from top->bottom.
  const n = profile.length;
  const ring = [];
  for (let i = 0; i < n; i++) {
    ring.push([profile[i].x, profile[i].y]); // z = +r, y = y
  }
  for (let i = n - 1; i >= 0; i--) {
    ring.push([-profile[i].x, profile[i].y]); // z = -r, y = y
  }

  const m = ring.length;
  // Center vertex at index 0: (0, -0.04, 0)
  const positions = new Float32Array((m + 1) * 3);
  const normals = new Float32Array((m + 1) * 3);
  const uvs = new Float32Array((m + 1) * 2);

  const centerY = -0.04;
  positions[0] = 0;
  positions[1] = centerY;
  positions[2] = 0;
  normals[0] = -1;
  normals[1] = 0;
  normals[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5 + centerY * 0.47;

  for (let i = 0; i < m; i++) {
    const z = ring[i][0];
    const y = ring[i][1];
    const vi = i + 1;
    positions[vi * 3] = 0;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;

    normals[vi * 3] = -1;
    normals[vi * 3 + 1] = 0;
    normals[vi * 3 + 2] = 0;

    uvs[vi * 2] = clamp01(0.5 + z * 0.475);
    uvs[vi * 2 + 1] = clamp01(0.5 + y * 0.475);
  }

  // Build fan indices with outward normal = (-1, 0, 0).
  // On x = 0 plane, ring goes from bottom -> +z -> top -> -z -> bottom.
  // For (0, y1, z1) x (0, y2, z2) -> x-component = y1*z2 - z1*y2.
  // Going from bottom (y<0,z=0) to right (y=0,z>0): y1*z2 - z1*y2 < 0 => normal (-1, 0, 0)!
  const indices = [];
  for (let i = 0; i < m; i++) {
    const next = (i + 1) % m;
    indices.push(0, i + 1, next + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function buildWedgeCutFacesGeometry(profile, halfAngle) {
  // Two planar radial cut faces at phi = -halfAngle and phi = +halfAngle
  // for LatheGeometry(profile, 14, -halfAngle, halfAngle * 2) whose dome faces +Z.
  // Uses a star-shaped triangle fan from an interior centroid (r = 0.25, y = 0) so BOTH
  // the bottom dimple and top stem cleft triangulate with 100% outward CCW normals (zero foldover!).
  const n = profile.length;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const yBottom = profile[0].y;
  const yTop = profile[n - 1].y;

  const addRadialFace = (phi, flipNormal) => {
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    // Outward normal perpendicular to radial vector (sinP, 0, cosP):
    // phi = -halfAngle (flipNormal=false): outward normal = (-cosP, 0, +sinP)
    // phi = +halfAngle (flipNormal=true):  outward normal = (+cosP, 0, -sinP)
    const nx = flipNormal ? cosP : -cosP;
    const nz = flipNormal ? -sinP : sinP;
    const uSign = flipNormal ? 1 : -1;

    const centerIdx = positions.length / 3;
    const cR = 0.25;
    const cY = -0.02;
    positions.push(cR * sinP, cY, cR * cosP);
    normals.push(nx, 0, nz);
    uvs.push(clamp01(0.5 + uSign * cR * 0.475), clamp01(0.5 + cY * 0.475));

    // Build closed boundary ring in (r, y): profile[0..n-1] (bottom -> outer belly -> top)
    // then straight inner axis back down to bottom: (0, yTop) -> (0, yBottom)
    const ring = [];
    for (let i = 0; i < n; i++) {
      ring.push([profile[i].x, profile[i].y]);
    }
    ring.push([0, yTop]);
    ring.push([0, yBottom]);

    const ringStart = positions.length / 3;
    const m = ring.length;
    for (let i = 0; i < m; i++) {
      const r = ring[i][0];
      const y = ring[i][1];
      positions.push(r * sinP, y, r * cosP);
      normals.push(nx, 0, nz);
      uvs.push(clamp01(0.5 + uSign * r * 0.475), clamp01(0.5 + y * 0.475));
    }

    // Ring winds CCW in (r, y) plane: (r, y) tangent cross radial-out gives normal (+cosP, 0, -sinP)
    // for (center, v_next, v_curr) and (-cosP, 0, +sinP) for (center, v_curr, v_next).
    for (let i = 0; i < m; i++) {
      const v0 = ringStart + i;
      const v1 = ringStart + ((i + 1) % m);
      if (!flipNormal) {
        indices.push(centerIdx, v0, v1);
      } else {
        indices.push(centerIdx, v1, v0);
      }
    }
  };

  addRadialFace(-halfAngle, false);
  addRadialFace(halfAngle, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function buildLeafGeometry() {
  // Sculpted gracefully arched, cupped minimalist Apple leaf (double-sided solid loft)
  const uSegs = 14;
  const vSegs = 8;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = clamp01(iu / uSegs); // 0 = stem base, 1 = graceful pointed tip
    // Teardrop leaf half-width profile (fullest around u=0.42, tapered cleanly at base & tip)
    const widthProfile = Math.sin(u * Math.PI) * safePow(1 - u * 0.35, 0.55) * 0.25;
    // Graceful upward & outward arch along leaf length
    const archX = u * 0.62;
    const archY = Math.sin(u * Math.PI * 0.85) * 0.20 + u * 0.12;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = clamp01(iv / vSegs); // 0..1 across width
      const s = v * 2 - 1; // -1..1
      const z = s * widthProfile;
      // Gentle cupped midrib curvature so leaf catches crisp curved specular highlights
      const cupY = (s * s) * 0.045 * Math.sin(u * Math.PI);

      positions.push(archX, archY + cupY, z);
      uvs.push(u, v);
    }
  }

  const rowLen = vSegs + 1;
  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * rowLen + iv;
      const b = (iu + 1) * rowLen + iv;
      const c = (iu + 1) * rowLen + (iv + 1);
      const d = iu * rowLen + (iv + 1);
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildStemGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.60, 0.0),
    new THREE.Vector3(0.02, 0.84, 0.01),
    new THREE.Vector3(0.09, 1.08, -0.02),
    new THREE.Vector3(0.16, 1.24, -0.04),
  ]);
  const geo = new THREE.TubeGeometry(curve, 12, 0.045, 8, false);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function bakeAppleGeometries() {
  const profile = buildAppleProfile(28);

  // 1. Whole smooth sculpted apple (36 radial segments, 28 vertical rings, unit radius 1.0)
  const wholeAppleGeo = new THREE.LatheGeometry(profile, 36, 0, Math.PI * 2);
  wholeAppleGeo.computeVertexNormals();
  wholeAppleGeo.computeBoundingSphere();

  // 2. Sculpted half-apple slice (phiLength = PI, centered cleanly at its mass centroid!)
  const halfCenterOffsetX = -0.36;
  const halfAppleSkinGeo = new THREE.LatheGeometry(profile, 22, 0, Math.PI);
  halfAppleSkinGeo.translate(halfCenterOffsetX, 0, 0);
  halfAppleSkinGeo.computeVertexNormals();
  halfAppleSkinGeo.computeBoundingSphere();

  const halfAppleCutGeo = buildHalfCutFaceGeometry(profile);
  halfAppleCutGeo.translate(halfCenterOffsetX, 0, 0);
  halfAppleCutGeo.computeBoundingSphere();

  // 3. Hefty sculpted Giant Apple wedge/chunk (~72° thick plump wedge, centered on mass centroid!)
  const wedgeAngle = Math.PI * 0.40; // 72 deg
  const wedgeHalf = wedgeAngle * 0.5;
  const wedgeCenterOffsetZ = -0.44;

  const wedgeSkinGeo = new THREE.LatheGeometry(profile, 14, -wedgeHalf, wedgeAngle);
  wedgeSkinGeo.translate(0, 0, wedgeCenterOffsetZ);
  wedgeSkinGeo.computeVertexNormals();
  wedgeSkinGeo.computeBoundingSphere();

  const wedgeCutGeo = buildWedgeCutFacesGeometry(profile, wedgeHalf);
  wedgeCutGeo.translate(0, 0, wedgeCenterOffsetZ);
  wedgeCutGeo.computeBoundingSphere();

  // 4. Curved minimalist Apple leaf & graceful stem
  const leafGeo = buildLeafGeometry();
  const stemGeo = buildStemGeometry();

  return {
    wholeAppleGeo,
    halfAppleSkinGeo,
    halfAppleCutGeo,
    wedgeSkinGeo,
    wedgeCutGeo,
    leafGeo,
    stemGeo,
  };
}

/* ============================================================================
   STAGE 5: Sculpted 3D Christmas Gift Box, Tree Star Topper & Grass Tuft
============================================================================ */

/**
 * Clean zero-dependency BufferGeometry merger (normalizes indexed/non-indexed parts
 * into one smooth BufferGeometry with position, normal, uv and disposes source parts).
 */
function mergeSimpleGeometries(geos) {
  const expanded = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (let i = 0; i < expanded.length; i++) {
    totalVerts += expanded[i].attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (let i = 0; i < expanded.length; i++) {
    const g = expanded[i];
    if (!g.attributes.normal) g.computeVertexNormals();
    const posAttr = g.attributes.position;
    const normAttr = g.attributes.normal;
    const uvAttr = g.attributes.uv;
    const count = posAttr.count;

    for (let v = 0; v < count; v++) {
      const vi = offset + v;
      const i3 = vi * 3;
      const i2 = vi * 2;
      positions[i3] = posAttr.getX(v);
      positions[i3 + 1] = posAttr.getY(v);
      positions[i3 + 2] = posAttr.getZ(v);

      normals[i3] = normAttr.getX(v);
      normals[i3 + 1] = normAttr.getY(v);
      normals[i3 + 2] = normAttr.getZ(v);

      uvs[i2] = uvAttr ? uvAttr.getX(v) : 0;
      uvs[i2 + 1] = uvAttr ? uvAttr.getY(v) : 0;
    }
    offset += count;
    if (g !== geos[i]) g.dispose();
  }

  for (let i = 0; i < geos.length; i++) {
    geos[i].dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

function makeRoundedSquareShape(halfSize, radius, cornerSteps = 8) {
  const r = Math.min(radius, halfSize * 0.48);
  const s = halfSize - r;
  const pts = [];
  appendArcPoints(pts, s, s, r, r, 0, Math.PI * 0.5, cornerSteps);
  appendArcPoints(pts, -s, s, r, r, Math.PI * 0.5, Math.PI, cornerSteps);
  appendArcPoints(pts, -s, -s, r, r, Math.PI, Math.PI * 1.5, cornerSteps);
  appendArcPoints(pts, s, -s, r, r, Math.PI * 1.5, Math.PI * 2, cornerSteps);
  return pointsToShape(ensureWinding(dedupeNearbyPoints(pts), true));
}

/**
 * Sweeps a smooth rounded-oval satin ribbon cross-section along a planar 3D curve
 * using a constant perpendicular `sideVec` so bow loops and tails stay lush,
 * crisp, and 100% twist-free (zero gimbal flips at vertical tangents).
 */
function buildSatinRibbonTube(curve, tubularSegs, halfW, halfT, sideVec, radialSegs = 10) {
  const pts = curve.getSpacedPoints(tubularSegs);
  const tangents = [];
  const tmpT = new THREE.Vector3();
  const tmpSide = sideVec.clone().normalize();
  const tmpUp = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getTangentAt(u, tmpT).normalize();
    tangents.push(tmpT.clone());
  }

  const ringCount = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    const p = pts[i];
    const T = tangents[i];
    // Constant side vector perpendicular to loop plane; tmpUp = side x T stays smooth everywhere
    tmpUp.crossVectors(tmpSide, T).normalize();

    // Gentle width swell in the center of the loop, tapering smoothly at knot pinch
    const widthEnv = 0.52 + 0.48 * Math.sin(u * Math.PI);
    const w = halfW * widthEnv;
    const t = halfT * (0.72 + 0.28 * Math.sin(u * Math.PI));

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const a = v * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const vx = p.x + tmpSide.x * (cs * w) + tmpUp.x * (sn * t);
      const vy = p.y + tmpSide.y * (cs * w) + tmpUp.y * (sn * t);
      const vz = p.z + tmpSide.z * (cs * w) + tmpUp.z * (sn * t);
      positions.push(vx, vy, vz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringCount + j;
      const b = (i + 1) * ringCount + j;
      const c = (i + 1) * ringCount + (j + 1);
      const d = i * ringCount + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildGiftBoxGeometries() {
  // 1. Sleek beveled/rounded 3D gift box body (width/depth ~0.42, y in [-0.22, +0.13])
  const boxShape = makeRoundedSquareShape(0.188, 0.028, 8);
  const giftBoxGeo = new THREE.ExtrudeGeometry(boxShape, {
    depth: 0.310,
    bevelEnabled: true,
    bevelThickness: 0.020,
    bevelSize: 0.022,
    bevelSegments: 5,
    curveSegments: 12,
  });
  giftBoxGeo.rotateX(-Math.PI * 0.5);
  giftBoxGeo.computeBoundingBox();
  const boxBB = giftBoxGeo.boundingBox;
  giftBoxGeo.translate(
    -(boxBB.min.x + boxBB.max.x) * 0.5,
    -0.22 - boxBB.min.y,
    -(boxBB.min.z + boxBB.max.z) * 0.5
  );
  giftBoxGeo.computeVertexNormals();
  giftBoxGeo.computeBoundingSphere();

  // 2. Slightly overhanging beveled lid (width/depth ~0.456, y in [+0.105, +0.220])
  const lidShape = makeRoundedSquareShape(0.210, 0.032, 8);
  const giftLidGeo = new THREE.ExtrudeGeometry(lidShape, {
    depth: 0.083,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.018,
    bevelSegments: 5,
    curveSegments: 12,
  });
  giftLidGeo.rotateX(-Math.PI * 0.5);
  giftLidGeo.computeBoundingBox();
  const lidBB = giftLidGeo.boundingBox;
  giftLidGeo.translate(
    -(lidBB.min.x + lidBB.max.x) * 0.5,
    0.105 - lidBB.min.y,
    -(lidBB.min.z + lidBB.max.z) * 0.5
  );
  giftLidGeo.computeVertexNormals();
  giftLidGeo.computeBoundingSphere();

  // 3. Crossed satin ribbon straps hugging box & lid cleanly (zero z-fighting)
  const ribbonOuterRaw = [
    [-0.218, -0.228],
    [0.218, -0.228],
    [0.218, 0.098],
    [0.236, 0.106],
    [0.236, 0.228],
    [-0.236, 0.228],
    [-0.236, 0.106],
    [-0.218, 0.098],
  ];
  const ribbonInnerRaw = [
    [-0.203, -0.213],
    [0.203, -0.213],
    [0.203, 0.112],
    [0.221, 0.119],
    [0.221, 0.213],
    [-0.221, 0.213],
    [-0.221, 0.119],
    [-0.203, 0.112],
  ];
  const rOuterPts = filletClosedPolygon(ribbonOuterRaw, 0.014, null, 4);
  const rInnerPts = filletClosedPolygon(ribbonInnerRaw, 0.012, null, 4);
  const ribbonShape = pointsToShape(ensureWinding(dedupeNearbyPoints(rOuterPts), true));
  ribbonShape.holes.push(pointsToPath(ensureWinding(dedupeNearbyPoints(rInnerPts), false)));

  const ribbonExtrudeOpts = {
    depth: 0.064,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 3,
    curveSegments: 10,
  };
  const strapA = new THREE.ExtrudeGeometry(ribbonShape, ribbonExtrudeOpts);
  strapA.translate(0, 0, -0.032);
  strapA.computeVertexNormals();

  const strapB = strapA.clone();
  strapB.rotateY(Math.PI * 0.5);
  strapB.scale(1.004, 1.005, 1.004); // Tiny offset prevents coplanar z-fighting at top/bottom crossing
  strapB.computeVertexNormals();

  const giftRibbonGeo = mergeSimpleGeometries([strapA, strapB]);

  // 4. Sculpted double-loop 3D ribbon bow sitting neatly atop lid (y = +0.228..+0.36)
  const bowParts = [];
  const loopConfigs = [
    { angle: 0.26, reach: 0.155, lift: 0.115, halfW: 0.036 },
    { angle: -0.26, reach: 0.140, lift: 0.095, halfW: 0.032 },
    { angle: Math.PI + 0.26, reach: 0.155, lift: 0.115, halfW: 0.036 },
    { angle: Math.PI - 0.26, reach: 0.140, lift: 0.095, halfW: 0.032 },
  ];

  const bowBaseY = 0.236;
  for (let i = 0; i < loopConfigs.length; i++) {
    const cfg = loopConfigs[i];
    const ca = Math.cos(cfg.angle);
    const sa = Math.sin(cfg.angle);
    const r = cfg.reach;
    const h = cfg.lift;

    const loopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 0.012, bowBaseY + 0.012, sa * 0.012),
      new THREE.Vector3(ca * (r * 0.52), bowBaseY + h * 1.06, sa * (r * 0.52)),
      new THREE.Vector3(ca * r, bowBaseY + h * 0.68, sa * r),
      new THREE.Vector3(ca * (r * 0.78), bowBaseY + 0.012, sa * (r * 0.78)),
      new THREE.Vector3(ca * 0.015, bowBaseY + 0.004, sa * 0.015),
    ]);
    const loopSide = new THREE.Vector3(-sa, 0, ca);
    bowParts.push(buildSatinRibbonTube(loopCurve, 22, cfg.halfW, 0.009, loopSide, 10));
  }

  // Two short gracefully draped ribbon tails resting on the lid top
  const tailAngles = [Math.PI * 0.5 + 0.24, -Math.PI * 0.5 - 0.24];
  for (let i = 0; i < tailAngles.length; i++) {
    const a = tailAngles[i];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 0.018, bowBaseY + 0.010, sa * 0.018),
      new THREE.Vector3(ca * 0.088, bowBaseY + 0.018, sa * 0.088),
      new THREE.Vector3(ca * 0.155, bowBaseY + 0.002, sa * 0.155),
    ]);
    const tailSide = new THREE.Vector3(-sa, 0, ca);
    bowParts.push(buildSatinRibbonTube(tailCurve, 12, 0.025, 0.006, tailSide, 8));
  }

  // Plump central silk ribbon knot pillow
  const knotGeo = new THREE.SphereGeometry(0.044, 18, 14);
  knotGeo.scale(1.12, 0.84, 1.06);
  knotGeo.translate(0, bowBaseY + 0.018, 0);
  bowParts.push(knotGeo);

  const giftBowGeo = mergeSimpleGeometries(bowParts);

  return {
    giftBoxGeo,
    giftLidGeo,
    giftRibbonGeo,
    giftBowGeo,
  };
}

/**
 * Smooth 5-point beveled 3D crystal star for the Christmas tree topper (centered at origin).
 */
function buildStarTopperGeometry() {
  const outerR = 0.245;
  const innerR = 0.106;
  const rawPts = [];
  const radii = [];

  for (let i = 0; i < 10; i++) {
    const isOuter = i % 2 === 0;
    const r = isOuter ? outerR : innerR;
    const angle = Math.PI * 0.5 + (i / 10) * Math.PI * 2;
    rawPts.push([Math.cos(angle) * r, Math.sin(angle) * r]);
    radii.push(isOuter ? 0.016 : 0.024);
  }

  const filleted = filletClosedPolygon(rawPts, 0.018, radii, 5);
  const shape = pointsToShape(ensureWinding(dedupeNearbyPoints(filleted), true));

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.044,
    bevelSize: 0.020,
    bevelSegments: 6,
    curveSegments: 16,
  });
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  geo.translate(
    -(bb.min.x + bb.max.x) * 0.5,
    -(bb.min.y + bb.max.y) * 0.5,
    -(bb.min.z + bb.max.z) * 0.5
  );
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Lightweight sleek cluster of 5 curved, tapered 3D grass blades with smooth V-fold cross-section,
 * vertex color gradient (deep pine root -> frosted moonlit tip) and `aTipFactor` attribute (0..1)
 * for subtle shader wind sway & frost rim glow.
 */
function buildGrassTuftGeometry() {
  const blades = [
    { angle: 0.12, height: 0.34, lean: 0.14, width: 0.042, offsetR: 0.022 },
    { angle: 1.38, height: 0.40, lean: 0.16, width: 0.045, offsetR: 0.026 },
    { angle: 2.62, height: 0.30, lean: 0.13, width: 0.038, offsetR: 0.020 },
    { angle: 3.85, height: 0.37, lean: 0.15, width: 0.044, offsetR: 0.025 },
    { angle: 5.14, height: 0.27, lean: 0.12, width: 0.036, offsetR: 0.018 },
  ];

  const segs = 5; // 5 height rings + 1 tip point
  const positions = [];
  const uvs = [];
  const colors = [];
  const tipFactors = [];
  const indices = [];

  // Root: deep nocturnal pine, Mid: rich forest emerald, Tip: moonlit frost-mint
  const cRoot = [0.04, 0.14, 0.095];
  const cMid = [0.10, 0.33, 0.21];
  const cTip = [0.48, 0.78, 0.68];

  const sampleColor = (t) => {
    if (t < 0.55) {
      const k = t / 0.55;
      return [
        cRoot[0] + (cMid[0] - cRoot[0]) * k,
        cRoot[1] + (cMid[1] - cRoot[1]) * k,
        cRoot[2] + (cMid[2] - cRoot[2]) * k,
      ];
    }
    const k = (t - 0.55) / 0.45;
    const s = k * k;
    return [
      cMid[0] + (cTip[0] - cMid[0]) * s,
      cMid[1] + (cTip[1] - cMid[1]) * s,
      cMid[2] + (cTip[2] - cMid[2]) * s,
    ];
  };

  for (let b = 0; b < blades.length; b++) {
    const spec = blades[b];
    const ca = Math.cos(spec.angle);
    const sa = Math.sin(spec.angle);
    // Side vector perpendicular to radial outward lean direction
    const sx = -sa;
    const sz = ca;
    const baseX = ca * spec.offsetR;
    const baseZ = sa * spec.offsetR;

    const bladeStart = positions.length / 3;

    // 5 rows (i = 0..4), 3 vertices per row (left, center spine, right)
    for (let i = 0; i < segs; i++) {
      const t = i / segs; // 0.0, 0.2, 0.4, 0.6, 0.8
      const y = spec.height * (t - 0.06 * t * t * t);
      const out = spec.lean * (t * t * 0.85 + t * 0.15);
      const halfW = spec.width * 0.5 * (1.0 - t * 0.72) * (0.88 + 0.12 * Math.sin(t * Math.PI));
      const keel = halfW * 0.32; // subtle curved V-fold for real 3D specular highlights
      const col = sampleColor(t);

      const cx = baseX + ca * out;
      const cz = baseZ + sa * out;

      // Left edge
      positions.push(cx - sx * halfW, y, cz - sz * halfW);
      uvs.push(0.0, t);
      colors.push(col[0], col[1], col[2]);
      tipFactors.push(t);

      // Center spine (slightly pushed outward for crisp blade curvature)
      positions.push(cx + ca * keel, y, cz + sa * keel);
      uvs.push(0.5, t);
      colors.push(col[0] * 1.12, col[1] * 1.12, col[2] * 1.12);
      tipFactors.push(t);

      // Right edge
      positions.push(cx + sx * halfW, y, cz + sz * halfW);
      uvs.push(1.0, t);
      colors.push(col[0], col[1], col[2]);
      tipFactors.push(t);
    }

    // Tapered tip vertex (t = 1.0)
    const tipIdx = positions.length / 3;
    const tipCol = sampleColor(1.0);
    positions.push(baseX + ca * spec.lean, spec.height * 0.94, baseZ + sa * spec.lean);
    uvs.push(0.5, 1.0);
    colors.push(tipCol[0], tipCol[1], tipCol[2]);
    tipFactors.push(1.0);

    // Connect quads between consecutive 3-vertex rows
    for (let i = 0; i < segs - 1; i++) {
      const r0 = bladeStart + i * 3;
      const r1 = bladeStart + (i + 1) * 3;
      // Left strip
      indices.push(r0, r0 + 1, r1);
      indices.push(r0 + 1, r1 + 1, r1);
      // Right strip
      indices.push(r0 + 1, r0 + 2, r1 + 1);
      indices.push(r0 + 2, r1 + 2, r1 + 1);
    }

    // Connect top row to tip point
    const topRow = bladeStart + (segs - 1) * 3;
    indices.push(topRow, topRow + 1, tipIdx);
    indices.push(topRow + 1, topRow + 2, tipIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aTipFactor', new THREE.Float32BufferAttribute(tipFactors, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function bakeHolidayGeometries() {
  const giftGeos = buildGiftBoxGeometries();
  const starTopperGeo = buildStarTopperGeometry();
  const grassTuftGeo = buildGrassTuftGeometry();
  return {
    ...giftGeos,
    starTopperGeo,
    grassTuftGeo,
  };
}

/* ============================================================================
   MAIN ASYNC BAKER (4 Smooth requestAnimationFrame-Yielded Stages)
============================================================================ */

export async function bakeStudioAssets(renderer, onProgress, options = {}) {
  const titleVariant = options && options.titleVariant === 'offwork' ? 'offwork' : 'submission';
  const report = (ratio, label) => {
    if (typeof onProgress === 'function') {
      onProgress(clamp01(ratio), label);
    }
  };

  report(0.06, 'Initializing Cupertino optical studio…');
  await yieldFrame();

  // Stage 1: Studio HDR PMREM Environment Map (Obsidian Dark Pro Studio Only)
  const { envDarkRT, envDark } = bakeStudioEnvironments(renderer);
  report(0.28, 'Baking Liquid Glass HDR softboxes…');
  await yieldFrame();

  // Stage 2: Procedural PBR, Nocturnal Meadow & Sprite Textures
  const noiseTex = bakePeriodicNoiseTexture(512);
  const { titaniumNormalTex, titaniumRoughTex } = bakeTitaniumTextures(512);
  const fleshTex = bakeFleshTexture(512);
  const particleTex = bakeParticleTexture(128);
  const grassGroundTex = bakeGrassGroundTexture(512);
  report(0.58, 'Generating titanium, meadow & glass textures…');
  await yieldFrame();

  // Stage 3: Smooth Rounded Beveled 3D SF-Pro Digit & Title Geometries
  const digitGeometries = bakeDigitGeometries();
  const titleGeo =
    titleVariant === 'offwork' ? bakeCjkTitleGeometry('距离下班') : bakeTitleGeometry();
  report(0.80, 'Sculpting 3D Liquid Glass typography…');
  await yieldFrame();

  // Stage 4: Smooth Sculpted 3D Apple, Gift Box, Christmas Star & Grass Tuft Geometries
  const appleGeos = bakeAppleGeometries();
  const holidayGeos = bakeHolidayGeometries();
  report(1.0, 'Stage ready');
  await yieldFrame();

  return {
    envDark,
    noiseTex,
    titaniumNormalTex,
    titaniumRoughTex,
    fleshTex,
    particleTex,
    grassGroundTex,
    digitGeometries,
    titleGeo,
    wholeAppleGeo: appleGeos.wholeAppleGeo,
    halfAppleSkinGeo: appleGeos.halfAppleSkinGeo,
    halfAppleCutGeo: appleGeos.halfAppleCutGeo,
    wedgeSkinGeo: appleGeos.wedgeSkinGeo,
    wedgeCutGeo: appleGeos.wedgeCutGeo,
    leafGeo: appleGeos.leafGeo,
    stemGeo: appleGeos.stemGeo,
    giftBoxGeo: holidayGeos.giftBoxGeo,
    giftLidGeo: holidayGeos.giftLidGeo,
    giftRibbonGeo: holidayGeos.giftRibbonGeo,
    giftBowGeo: holidayGeos.giftBowGeo,
    starTopperGeo: holidayGeos.starTopperGeo,
    grassTuftGeo: holidayGeos.grassTuftGeo,
    dispose() {
      envDarkRT.dispose();
      noiseTex.dispose();
      titaniumNormalTex.dispose();
      titaniumRoughTex.dispose();
      fleshTex.dispose();
      particleTex.dispose();
      grassGroundTex.dispose();
      for (const k of Object.keys(digitGeometries)) {
        digitGeometries[k].dispose();
      }
      titleGeo.dispose();
      appleGeos.wholeAppleGeo.dispose();
      appleGeos.halfAppleSkinGeo.dispose();
      appleGeos.halfAppleCutGeo.dispose();
      appleGeos.wedgeSkinGeo.dispose();
      appleGeos.wedgeCutGeo.dispose();
      appleGeos.leafGeo.dispose();
      appleGeos.stemGeo.dispose();
      holidayGeos.giftBoxGeo.dispose();
      holidayGeos.giftLidGeo.dispose();
      holidayGeos.giftRibbonGeo.dispose();
      holidayGeos.giftBowGeo.dispose();
      holidayGeos.starTopperGeo.dispose();
      holidayGeos.grassTuftGeo.dispose();
    },
  };
}
