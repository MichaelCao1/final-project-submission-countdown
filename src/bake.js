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
   STAGE 1: Studio HDR PMREM Environment Maps (Obsidian Dark & Alabaster Light)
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
  // Warm pearl-amber jewel rim (back-right) for ruby & gold apple depth
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 8.5,
    h: 2.6,
    pos: [9.5, 2.2, -6.4],
    color: [3.4, 2.55, 1.95],
  });
  // Sleek front-low horizon highlight strip (gives crisp lower bevel edge on digits & bar)
  addSoftbox(darkScene, darkDisposables, softboxTex, {
    w: 18.0,
    h: 1.5,
    pos: [0.0, -3.8, 9.5],
    color: [1.15, 1.55, 2.35],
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

  // --- 1B. Cupertino Alabaster Gallery (Light) ---
  const lightScene = new THREE.Scene();
  const lightDisposables = [];

  const lightDome = buildGradientDome(
    [0.52, 0.55, 0.62], // cool satin studio floor
    [0.92, 0.94, 0.98], // bright alabaster horizon
    [0.78, 0.84, 0.94]  // crisp skylight zenith
  );
  lightScene.add(lightDome.mesh);
  lightDisposables.push(lightDome.geo, lightDome.mat);

  // Broad overhead gallery skylight softbox
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 16.0,
    h: 6.0,
    pos: [-1.5, 10.2, 4.5],
    color: [4.3, 4.45, 4.7],
  });
  // Right sculptural gallery window light
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 10.0,
    h: 5.0,
    pos: [10.0, 5.2, 3.8],
    color: [3.2, 3.4, 3.8],
  });
  // Subtle Cupertino sky-blue optical rim strip
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 14.0,
    h: 2.4,
    pos: [-8.5, 4.0, -6.5],
    color: [1.2, 2.5, 4.4],
  });
  // Studio "negative fill" charcoal gobos: essential so brushed titanium & crystal glass
  // display bold Apple-catalog contour reflections against the light #F5F5F7 backdrop!
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 7.5,
    h: 9.0,
    pos: [-10.5, 0.2, 2.2],
    color: [0.06, 0.08, 0.12],
    useDiffuser: false,
  });
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 7.5,
    h: 9.0,
    pos: [10.8, 0.0, -2.5],
    color: [0.07, 0.09, 0.13],
    useDiffuser: false,
  });
  addSoftbox(lightScene, lightDisposables, softboxTex, {
    w: 14.0,
    h: 2.2,
    pos: [0.0, -1.6, -10.5],
    color: [0.10, 0.13, 0.18],
    useDiffuser: false,
  });

  const envLightRT = pmrem.fromScene(lightScene, 0.022, 0.1, 60);
  for (let i = 0; i < lightDisposables.length; i++) lightDisposables[i].dispose();

  softboxTex.dispose();
  pmrem.dispose();

  return {
    envDarkRT,
    envLightRT,
    envDark: envDarkRT.texture,
    envLight: envLightRT.texture,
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
   MAIN ASYNC BAKER (4 Smooth requestAnimationFrame-Yielded Stages)
============================================================================ */

export async function bakeStudioAssets(renderer, onProgress) {
  const report = (ratio, label) => {
    if (typeof onProgress === 'function') {
      onProgress(clamp01(ratio), label);
    }
  };

  report(0.06, '初始化 Cupertino 光学工作室环境...');
  await yieldFrame();

  // Stage 1: Studio HDR PMREM Environment Maps
  const { envDarkRT, envLightRT, envDark, envLight } = bakeStudioEnvironments(renderer);
  report(0.32, '烘焙液态玻璃 HDR 柔光棚反射...');
  await yieldFrame();

  // Stage 2: Procedural PBR & Sprite Textures
  const noiseTex = bakePeriodicNoiseTexture(512);
  const { titaniumNormalTex, titaniumRoughTex } = bakeTitaniumTextures(512);
  const fleshTex = bakeFleshTexture(512);
  const particleTex = bakeParticleTexture(128);
  report(0.62, '生成拉丝钛金属与果肉微观材质...');
  await yieldFrame();

  // Stage 3: Smooth Rounded Beveled 3D SF-Pro Digit Geometries
  const digitGeometries = bakeDigitGeometries();
  report(0.84, '雕刻 3D 液态玻璃倒计时数字...');
  await yieldFrame();

  // Stage 4: Smooth Sculpted 3D Apple, Half, Giant Wedge & Leaf Geometries
  const appleGeos = bakeAppleGeometries();
  report(1.0, '舞台准备就绪');
  await yieldFrame();

  return {
    envDark,
    envLight,
    noiseTex,
    titaniumNormalTex,
    titaniumRoughTex,
    fleshTex,
    particleTex,
    digitGeometries,
    wholeAppleGeo: appleGeos.wholeAppleGeo,
    halfAppleSkinGeo: appleGeos.halfAppleSkinGeo,
    halfAppleCutGeo: appleGeos.halfAppleCutGeo,
    wedgeSkinGeo: appleGeos.wedgeSkinGeo,
    wedgeCutGeo: appleGeos.wedgeCutGeo,
    leafGeo: appleGeos.leafGeo,
    stemGeo: appleGeos.stemGeo,
    dispose() {
      envDarkRT.dispose();
      envLightRT.dispose();
      noiseTex.dispose();
      titaniumNormalTex.dispose();
      titaniumRoughTex.dispose();
      fleshTex.dispose();
      particleTex.dispose();
      for (const k of Object.keys(digitGeometries)) {
        digitGeometries[k].dispose();
      }
      appleGeos.wholeAppleGeo.dispose();
      appleGeos.halfAppleSkinGeo.dispose();
      appleGeos.halfAppleCutGeo.dispose();
      appleGeos.wedgeSkinGeo.dispose();
      appleGeos.wedgeCutGeo.dispose();
      appleGeos.leafGeo.dispose();
      appleGeos.stemGeo.dispose();
    },
  };
}
