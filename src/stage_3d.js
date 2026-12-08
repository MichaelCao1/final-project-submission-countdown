import * as THREE from 'three';
import { BAR_CONFIG, evaluateTreeIdlePulse } from './countdown_math.js?v=20261208-5';

/**
 * Full 3D Cupertino Obsidian Dark Liquid Glass Holiday Stage:
 * - Stylized nocturnal frosted emerald-pine grass meadow floor (smooth radial fade to #000000)
 *   + 320 GPU-instanced curved swaying grass tufts (1 single Draw Call)
 * - 3 subtle drifting optical glass-refraction light ribbons behind the bar
 * - Sculpted 3D Liquid Glass countdown clock (6 digits + 2 colons) with spring tick
 *   + setPortraitMode(isPortrait) mobile vertical elevation (y = 2.08 vs desktop 1.48)
 * - High-Visibility 3D Liquid Glass progress tube (smoked sapphire-slate unfilled chamber,
 *   metallic-glass 00:00/23:59 end rings, 25/50/75% frosted tick rings, Fresnel rim sheen,
 *   deeply saturated cobalt-to-cyan liquid core, 120 leftward-flowing (<-) luminous particles,
 *   meniscus orb & pooled impact caustic waves)
 * - Sculpted 3-tier Liquid Glass Christmas Apple Tree (zero ConeGeometry!) with glowing
 *   3D crystal gold star topper, 15 twinkling golden/ruby fairy-light beads, spiralling
 *   golden ribbon garland, frosted-snow crests, 6 regrowing crystal apples & charge ring
 *
 * IRON RULES: Obsidian Dark ONLY, zero flatShading, zero bare ConeGeometry, zero per-frame allocations.
 */

const PARTICLE_COUNT = 120;
const CAUSTIC_POOL_SIZE = 8;
const GRASS_TUFT_COUNT = 320;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function createSoftGlowMap(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 255, 255, 0.62)');
  g.addColorStop(0.65, 'rgba(255, 255, 255, 0.14)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
   CUSTOM SHADERS (Liquid Core, Fresnel Glass Tube Rim & 120 Leftward Particles)
============================================================================ */

const LIQUID_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vWorldX;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldX = worldPos.x;
    vec4 mvPos = viewMatrix * worldPos;
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const LIQUID_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFinalHour;
  uniform float uImpactFlash;
  uniform float uFillStartX;
  uniform float uFillLen;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform vec3 uFinalA;
  uniform vec3 uFinalB;
  uniform vec3 uFinalC;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vWorldX;

  void main() {
    // True normalized 0 (left end) -> 1 (right meniscus tip) across both cylinder & left cap
    float t = clamp((vWorldX - uFillStartX) / max(0.05, uFillLen), 0.0, 1.0);

    vec3 c1 = mix(uColorA, uFinalA, uFinalHour);
    vec3 c2 = mix(uColorB, uFinalB, uFinalHour);
    vec3 c3 = mix(uColorC, uFinalC, uFinalHour);

    // Rich electric cobalt -> vivid Apple sapphire -> luminous electric cyan (never washed-out flat white)
    vec3 baseCol = t < 0.58
      ? mix(c1, c2, t / 0.58)
      : mix(c2, c3, (t - 0.58) / 0.42);

    // Subtle internal right-to-left (<-) flowing optical caustic shimmer
    float waveA = sin(vWorldX * 5.4 + uTime * 3.1) * 0.5 + 0.5;
    float waveB = sin(vWorldX * 11.8 + uTime * 4.8 + vUv.x * 6.2831) * 0.5 + 0.5;
    float caustic = waveA * 0.62 + waveB * 0.38;

    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.3);

    // Sculpted internal highlight ridge along top of liquid core (restrained so AgX stays jewel-saturated)
    float topHighlight = smoothstep(0.42, 0.96, N.y) * 0.16;

    // Crisp jewel-cyan tip accent right near leading meniscus orb
    float tipBoost = smoothstep(0.84, 1.0, t) * 0.22;

    vec3 col = baseCol * (0.90 + caustic * 0.18 + topHighlight) * 0.98;
    col += mix(c2, c3, 0.45) * (fresnel * 0.28 + tipBoost);
    col += vec3(0.28, 0.68, 1.0) * (uImpactFlash * 0.34);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const BAR_FRESNEL_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BAR_FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;

  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    // Tight edge-only Fresnel glass silhouette (zero milky washout across center liquid!)
    float fresnel = pow(1.0 - ndv, 3.2);
    float edgeHighlight = smoothstep(0.58, 0.98, abs(N.y)) * 0.14;
    float alpha = clamp((fresnel * 0.88 + edgeHighlight) * uIntensity, 0.0, 0.56);
    gl_FragColor = vec4(uColor * (0.92 + fresnel * 0.55), alpha);
  }
`;

const PARTICLES_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  uniform float uPixelRatio;
  varying float vAlpha;

  void main() {
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 290.0) / dist, 2.0, 38.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLES_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uOpacityScale;
  varying float vAlpha;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vAlpha * uOpacityScale;
    if (alpha < 0.01) discard;
    vec3 col = tex.rgb * uTint;
    gl_FragColor = vec4(col, alpha);
  }
`;

/* ============================================================================
   MAIN STAGE BUILDER (Obsidian Dark Pro Studio Only)
============================================================================ */

export function createStage3D(scene, bakedAssets, options = {}) {
  const isOffworkTitle = Boolean(options && options.titleVariant === 'offwork');
  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();
  group.name = 'CupertinoStage3D';
  scene.add(group);

  // Pre-allocated zero-GC scratch objects (never allocate inside update!)
  const _tmpWorldPos = new THREE.Vector3();
  const _tmpColor = new THREE.Color();

  let progressRatio = 0.72;
  let targetProgressRatio = 0.72;
  let finalHourTarget = 0.0;
  let finalHourSmooth = 0.0;
  let chargeGlowTarget = 0.0;
  let chargeGlowSmooth = 0.0;

  // Portrait elevation & heroic scale state
  const barCenterX = (BAR_CONFIG.barLeftX + BAR_CONFIG.barRightX) * 0.5; // -0.40
  const portraitClockX = 0.22;
  const desktopTitleY = isOffworkTitle ? 0.86 : 0.82;
  const portraitTitleY = isOffworkTitle ? 1.04 : 1.00;
  const desktopTitleScale = isOffworkTitle ? 0.43 : 0.218;
  const portraitTitleScale = isOffworkTitle ? 0.62 : 0.355;
  let isPortraitMode = false;
  let clockXCurrent = barCenterX;
  let clockXTarget = barCenterX;
  let clockYCurrent = BAR_CONFIG.clockY;
  let clockYTarget = BAR_CONFIG.clockY;
  let clockScaleCurrent = 1.0;
  let clockScaleTarget = 1.0;
  let titleYCurrent = desktopTitleY;
  let titleYTarget = desktopTitleY;
  let titleScaleCurrent = desktopTitleScale;
  let titleScaleTarget = desktopTitleScale;
  let hasRunUpdate = false;

  /* --------------------------------------------------------------------------
     1. Stylized Nocturnal Frosted Grass Meadow Floor + 320 Instanced Grass Tufts
        + 3 Drifting 3D Optical Light Ribbons (z = -1.62)
  -------------------------------------------------------------------------- */
  const softGlowMap = track(createSoftGlowMap(128));

  const grassGroundTex = bakedAssets.grassGroundTex;
  if (grassGroundTex) {
    grassGroundTex.repeat.set(7.5, 7.5);
    grassGroundTex.needsUpdate = true;
  }

  const floorGeo = track(new THREE.PlaneGeometry(54, 54));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x385c49, // Deep nocturnal pine-emerald #091912 under obsidian lighting
      map: grassGroundTex || null,
      roughness: 0.90,
      metalness: 0.02,
      transparent: true,
      depthWrite: false,
      envMapIntensity: 0.16,
    })
  );
  // Unrepeated local-plane radial fade (immune to grassGroundTex.repeat UV matrix!)
  // Reaches alpha = 0.0 cleanly inside the 54x54 plane -> ZERO hard horizon or mobile bottom cutoff!
  floorMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vFloorLocal;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vFloorLocal = position.xy;
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vFloorLocal;
        `
      )
      .replace(
        '#include <alphamap_fragment>',
        /* glsl */ `
        #include <alphamap_fragment>
        float fDist = length(vFloorLocal / vec2(11.2, 7.0));
        float fFade = 1.0 - smoothstep(0.20, 0.88, fDist);
        diffuseColor.a *= fFade * fFade;
        `
      );
  };
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0.25, BAR_CONFIG.treeBaseY - 0.02, 0.0);
  floorMesh.receiveShadow = true;
  floorMesh.renderOrder = 0;
  group.add(floorMesh);

  // Crisp grounding shadow-catcher right over the meadow
  const shadowMat = track(
    new THREE.ShadowMaterial({
      color: 0x020806,
      opacity: 0.42,
      transparent: true,
      depthWrite: false,
    })
  );
  const shadowFloorMesh = new THREE.Mesh(floorGeo, shadowMat);
  shadowFloorMesh.rotation.x = -Math.PI * 0.5;
  shadowFloorMesh.position.set(0.25, BAR_CONFIG.treeBaseY - 0.015, 0.0);
  shadowFloorMesh.receiveShadow = true;
  shadowFloorMesh.renderOrder = 1;
  group.add(shadowFloorMesh);

  // 320 GPU-Instanced Sleek Stylized Nocturnal Grass Tufts (1 Single Draw Call!)
  const grassShaderUniforms = {
    uTime: { value: 0 },
  };
  const grassTuftMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.06,
      side: THREE.DoubleSide,
      envMapIntensity: 0.72,
    })
  );
  grassTuftMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = grassShaderUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aTipFactor;
        uniform float uTime;
        varying float vGrassTip;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vGrassTip = aTipFactor;
        #ifdef USE_INSTANCING
          vec2 gInstXZ = instanceMatrix[3].xz;
        #else
          vec2 gInstXZ = vec2(0.0);
        #endif
        float gBend = aTipFactor * aTipFactor;
        float gWaveA = sin(uTime * 1.45 + gInstXZ.x * 0.85 + gInstXZ.y * 0.62);
        float gWaveB = cos(uTime * 2.15 + gInstXZ.x * 1.4 - gInstXZ.y * 0.95);
        transformed.x += (gWaveA * 0.042 + gWaveB * 0.014) * gBend;
        transformed.z += (gWaveB * 0.026) * gBend;
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying float vGrassTip;
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        vec3 gN = normalize(normal);
        vec3 gV = normalize(vViewPosition);
        float gRim = pow(1.0 - clamp(abs(dot(gN, gV)), 0.0, 1.0), 2.4);
        float gFrost = smoothstep(0.45, 1.0, vGrassTip);
        // Subtle moonlit frosted tips + soft nocturnal green-silver rim sheen
        totalEmissiveRadiance += vec3(0.03, 0.11, 0.08) * gFrost
          + vec3(0.08, 0.20, 0.17) * gRim * (0.35 + 0.65 * gFrost);
        `
      );
  };

  const grassInstancedMesh = track(
    new THREE.InstancedMesh(
      bakedAssets.grassTuftGeo,
      grassTuftMat,
      GRASS_TUFT_COUNT
    )
  );
  grassInstancedMesh.castShadow = false;
  grassInstancedMesh.receiveShadow = true;
  grassInstancedMesh.frustumCulled = false;

  // Deterministic organic scattering around tree plinth & bar framing (clear reflection pocket under bar!)
  let gSeed = 88217;
  const gRand = () => {
    gSeed = (gSeed * 1664525 + 1013904223) >>> 0;
    return gSeed / 4294967296;
  };

  const _grassDummy = new THREE.Object3D();
  const grassFloorY = BAR_CONFIG.treeBaseY - 0.018;
  const treeX = BAR_CONFIG.treeX;

  const grassTints = [
    new THREE.Color(0x69ab8a), // nocturnal emerald-pine
    new THREE.Color(0x528f76), // deep forest spruce
    new THREE.Color(0x7ebaa6), // moonlit frost-sage
    new THREE.Color(0x5e9a8a), // cool blue-pine
  ];

  let placed = 0;
  let safety = 0;
  while (placed < GRASS_TUFT_COUNT && safety < 5500) {
    safety++;
    let x = 0;
    let z = 0;
    let scaleBase = 0.85;

    if (placed < 120) {
      // Cluster 1: Lush organic meadow collar around the Christmas tree plinth
      const angle = gRand() * Math.PI * 2;
      const rad = 0.72 + Math.pow(gRand(), 0.75) * 2.15;
      x = treeX + Math.cos(angle) * rad;
      z = Math.sin(angle) * rad * 0.92;
      scaleBase = 0.76 + (1.0 - clamp((rad - 0.72) / 2.15, 0, 1)) * 0.42;
    } else if (placed < 210) {
      // Cluster 2: Subtle organic tufts framing the front meadow (strictly clear of 00:00/当前/23:59 label strip!)
      x = -5.4 + gRand() * 11.0;
      z = 1.38 + Math.pow(gRand(), 0.85) * 1.95;
      scaleBase = 0.56 + (1.0 - clamp((z - 1.38) / 1.95, 0, 1)) * 0.36;
    } else if (placed < 285) {
      // Cluster 3: Back meadow framing behind the progress bar & tree
      x = -5.8 + gRand() * 11.8;
      z = -0.82 - Math.pow(gRand(), 0.82) * 2.85;
      scaleBase = 0.66 + (1.0 - clamp((-z - 0.82) / 2.85, 0, 1)) * 0.44;
    } else {
      // Cluster 4: Left flank organic framing around 00:00 side of the progress bar
      const angle = Math.PI * 0.5 + (gRand() - 0.5) * Math.PI * 1.15;
      const rad = 0.62 + gRand() * 2.35;
      x = BAR_CONFIG.barLeftX - 0.30 + Math.cos(angle) * rad;
      z = Math.sin(angle) * rad * 0.95;
      scaleBase = 0.62 + (1.0 - clamp((rad - 0.62) / 2.35, 0, 1)) * 0.34;
    }

    // Keep circular plinth footprint cleanly clear
    const dTreeSq = (x - treeX) * (x - treeX) + z * z;
    if (dTreeSq < 0.71 * 0.71) continue;

    // Keep clean reflection pocket under bar AND crisp legibility corridor behind 00:00 / 当前 / 23:59 strip
    if (x > BAR_CONFIG.barLeftX - 0.12 && x < BAR_CONFIG.barRightX + 0.12 && z > -0.66 && z < 1.35) {
      continue;
    }

    // Smooth radial distance attenuation so tufts feather gently toward pure black horizon
    const stageDist = Math.hypot((x - 0.35) * 0.78, z * 1.15);
    const radialFade = clamp(1.0 - Math.max(0, stageDist - 4.2) / 3.4, 0.25, 1.0);
    const sxz = scaleBase * radialFade * (0.76 + gRand() * 0.52);
    const sy = scaleBase * radialFade * (0.72 + gRand() * 0.64);

    _grassDummy.position.set(x, grassFloorY, z);
    _grassDummy.rotation.set(
      (gRand() - 0.5) * 0.10,
      gRand() * Math.PI * 2,
      (gRand() - 0.5) * 0.10
    );
    _grassDummy.scale.set(sxz, sy, sxz);
    _grassDummy.updateMatrix();
    grassInstancedMesh.setMatrixAt(placed, _grassDummy.matrix);

    const tint = grassTints[Math.floor(gRand() * grassTints.length)];
    const brightness = (0.78 + gRand() * 0.34) * (0.55 + 0.45 * radialFade);
    _tmpColor.copy(tint).multiplyScalar(brightness);
    grassInstancedMesh.setColorAt(placed, _tmpColor);

    placed++;
  }
  grassInstancedMesh.instanceMatrix.needsUpdate = true;
  if (grassInstancedMesh.instanceColor) {
    grassInstancedMesh.instanceColor.needsUpdate = true;
  }
  group.add(grassInstancedMesh);

  // 3 Delicate Glowing 3D Curved Optical Light Ribbons behind the Liquid Glass bar
  const ribbonGroup = new THREE.Group();
  ribbonGroup.position.set(0, BAR_CONFIG.centerY + 0.12, -1.62);
  group.add(ribbonGroup);

  const ribbonConfigs = [
    {
      pts: [
        [-6.2, -0.52, 0.0],
        [-2.8, 0.42, -0.18],
        [0.4, -0.26, 0.05],
        [3.6, 0.48, -0.12],
        [6.4, -0.18, 0.08],
      ],
      radius: 0.038,
      color: 0x2997ff,
      intensity: 1.05,
      speed: 0.42,
      ampY: 0.14,
      phase: 0.0,
    },
    {
      pts: [
        [-6.0, 0.36, -0.35],
        [-2.2, -0.38, -0.22],
        [1.1, 0.35, -0.42],
        [4.2, -0.22, -0.28],
        [6.6, 0.30, -0.38],
      ],
      radius: 0.026,
      color: 0x4cd4ff,
      intensity: 0.92,
      speed: 0.33,
      ampY: 0.11,
      phase: 2.1,
    },
    {
      pts: [
        [-5.8, -0.12, -0.64],
        [-1.8, 0.64, -0.58],
        [1.8, -0.45, -0.68],
        [5.6, 0.24, -0.52],
      ],
      radius: 0.021,
      color: 0x6b7cff,
      intensity: 0.78,
      speed: 0.27,
      ampY: 0.16,
      phase: 4.2,
    },
  ];

  const ribbons = [];
  for (let i = 0; i < ribbonConfigs.length; i++) {
    const cfg = ribbonConfigs[i];
    const vecPts = cfg.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vecPts);
    const geo = track(new THREE.TubeGeometry(curve, 64, cfg.radius, 12, false));
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: cfg.color,
        emissive: cfg.color,
        emissiveIntensity: cfg.intensity,
        roughness: 0.2,
        metalness: 0.1,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    ribbonGroup.add(mesh);
    ribbons.push({ mesh, mat, cfg });
  }

  /* --------------------------------------------------------------------------
     2. 3D Sculpted Liquid Glass Countdown Clock
        Desktop y = 1.48, Mobile Portrait y = 2.08 via setPortraitMode(isPortrait)
  -------------------------------------------------------------------------- */
  const clockGroup = new THREE.Group();
  clockGroup.position.set(barCenterX, clockYCurrent, 0.0);
  group.add(clockGroup);

  const digitMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xeef5ff,
      metalness: 0.72,
      roughness: 0.15,
      roughnessMap: bakedAssets.titaniumRoughTex,
      normalMap: bakedAssets.titaniumNormalTex,
      normalScale: new THREE.Vector2(0.14, 0.14),
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.55,
      emissive: 0x1b304e,
      emissiveIntensity: 0.26,
    })
  );

  const colonMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x9fd8ff,
      metalness: 0.25,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.5,
      emissive: 0x3ea8ff,
      emissiveIntensity: 0.95,
    })
  );

  const digitScale = 1.20;
  const digitSlotX = [-2.70, -1.78, -0.46, 0.46, 1.78, 2.70];
  const colonSlotX = [-1.12, 1.12];

  const digitSlots = [];
  const digitChars = ['0', '0', '0', '0', '0', '0'];
  const digitLift = new Float32Array(6);
  const digitLiftVel = new Float32Array(6);
  const digitTilt = new Float32Array(6);
  const digitTiltVel = new Float32Array(6);

  for (let i = 0; i < 6; i++) {
    const holder = new THREE.Group();
    holder.position.set(digitSlotX[i], 0, 0);
    const mesh = new THREE.Mesh(bakedAssets.digitGeometries['0'], digitMat);
    mesh.scale.setScalar(digitScale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    holder.add(mesh);
    clockGroup.add(holder);
    digitSlots.push({ holder, mesh });
  }

  const colonMeshes = [];
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh(bakedAssets.digitGeometries[':'], colonMat);
    mesh.position.set(colonSlotX[i], 0, 0);
    mesh.scale.setScalar(digitScale);
    mesh.castShadow = true;
    clockGroup.add(mesh);
    colonMeshes.push(mesh);
  }

  let colonTargetDim = 0.0;
  let colonSmoothDim = 0.0;

  // 2B. 3D Sculpted Liquid Glass Hero Title (same PBR titanium-glass lighting + subtle optical light-sweep)
  const titleShaderUniforms = {
    uTime: { value: 0 },
    uSweepHalfSpan: { value: isOffworkTitle ? 4.0 : 5.8 },
    uSweepSharpness: { value: isOffworkTitle ? 1.10 : 0.72 },
  };
  const titleMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xeef5ff,
      metalness: 0.72,
      roughness: 0.15,
      roughnessMap: bakedAssets.titaniumRoughTex,
      normalMap: bakedAssets.titaniumNormalTex,
      normalScale: new THREE.Vector2(0.14, 0.14),
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.62,
      emissive: 0x1b304e,
      emissiveIntensity: 0.28,
    })
  );
  titleMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = titleShaderUniforms.uTime;
    shader.uniforms.uSweepHalfSpan = titleShaderUniforms.uSweepHalfSpan;
    shader.uniforms.uSweepSharpness = titleShaderUniforms.uSweepSharpness;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vTitleLocalPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vTitleLocalPos = position;
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uSweepHalfSpan;
        uniform float uSweepSharpness;
        varying vec3 vTitleLocalPos;
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        float tSweepPhase = fract(uTime * 0.28);
        float tSweepX = mix(-uSweepHalfSpan, uSweepHalfSpan, tSweepPhase);
        float tDiag = (vTitleLocalPos.x - vTitleLocalPos.y * 0.34 - tSweepX) * uSweepSharpness;
        float tSweepBand = exp(-(tDiag * tDiag));
        totalEmissiveRadiance += vec3(0.46, 0.72, 1.0) * (tSweepBand * 0.40);
        `
      );
  };

  let titleMesh = null;
  if (bakedAssets.titleGeo) {
    titleMesh = new THREE.Mesh(bakedAssets.titleGeo, titleMat);
    titleMesh.position.set(0, titleYCurrent, 0);
    titleMesh.scale.setScalar(titleScaleCurrent);
    titleMesh.castShadow = true;
    titleMesh.receiveShadow = true;
    clockGroup.add(titleMesh);
  }

  /* --------------------------------------------------------------------------
     3. High-Visibility 3D Liquid Glass Progress Bar (00:00 -> 23:59)
        - Clearly visible smoked frosted sapphire-slate unfilled chamber
        - Crisp metallic-glass end rings (00:00 & 23:59) + 25/50/75% frosted tick rings
        - Outer clear crystal tube + Fresnel edge-sheen shell + top & bottom specular rails
        - Deeply saturated Apple Electric-Cobalt-to-Cyan liquid core + meniscus orb
        - 120 pooled leftward-flowing (<-) luminous particles + pooled caustic waves
  -------------------------------------------------------------------------- */
  const barGroup = new THREE.Group();
  barGroup.position.set(barCenterX, BAR_CONFIG.centerY, 0.0);
  group.add(barGroup);

  const barBounceGroup = new THREE.Group();
  barGroup.add(barBounceGroup);

  const barR = BAR_CONFIG.radius; // 0.24
  const barW = BAR_CONFIG.barWidth; // 6.30
  const capsuleCylLen = Math.max(0.1, barW - barR * 2); // 5.82

  // 3A. Inner Unfilled Chamber: Sculpted Smoked Frosted Sapphire-Slate Core
  // Radius 0.64*barR sits cleanly INSIDE the opaque liquid core (0.70*barR) so the filled side stays
  // 100% deeply saturated cobalt-cyan, while the unfilled right side reads crisply against obsidian!
  const innerTrackR = barR * 0.64;
  const innerTrackLen = Math.max(0.1, barW - barR * 2.02);
  const innerTrackGeo = track(new THREE.CapsuleGeometry(innerTrackR, innerTrackLen, 14, 28));
  innerTrackGeo.rotateZ(-Math.PI * 0.5);
  const innerTrackMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b4d6e,
      emissive: 0x162238,
      emissiveIntensity: 0.55,
      roughness: 0.30,
      metalness: 0.16,
      clearcoat: 0.65,
      clearcoatRoughness: 0.16,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  const innerTrackMesh = new THREE.Mesh(innerTrackGeo, innerTrackMat);
  innerTrackMesh.renderOrder = 1;
  barBounceGroup.add(innerTrackMesh);

  // 3B. Outer Thick-Walled Clear Crystal Capsule Shell
  const outerBarGeo = track(new THREE.CapsuleGeometry(barR, capsuleCylLen, 20, 40));
  outerBarGeo.rotateZ(-Math.PI * 0.5);
  const outerBarMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transmission: 0.90,
      thickness: 0.62,
      ior: 1.48,
      roughness: 0.05,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      attenuationColor: new THREE.Color(0x5aa8ff),
      attenuationDistance: 2.8,
      envMapIntensity: 1.12,
      depthWrite: false,
    })
  );
  const outerBarMesh = new THREE.Mesh(outerBarGeo, outerBarMat);
  outerBarMesh.castShadow = true;
  outerBarMesh.receiveShadow = true;
  outerBarMesh.renderOrder = 4;
  barBounceGroup.add(outerBarMesh);

  // Tight Edge-Only Fresnel Glass Rim Outline Shell (crisp silhouette without washing out liquid core!)
  const barFresnelMat = track(
    new THREE.ShaderMaterial({
      vertexShader: BAR_FRESNEL_VERT,
      fragmentShader: BAR_FRESNEL_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(0x9ec5ff) },
        uIntensity: { value: 0.30 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const barFresnelMesh = new THREE.Mesh(outerBarGeo, barFresnelMat);
  barFresnelMesh.scale.set(1.003, 1.012, 1.012);
  barFresnelMesh.renderOrder = 5;
  barBounceGroup.add(barFresnelMesh);

  // Crisp Top & Bottom Specular Highlight Rails along the entire Liquid Glass cylinder
  const topRimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-capsuleCylLen * 0.5, barR * 0.78, barR * 0.56),
    new THREE.Vector3(0, barR * 0.81, barR * 0.58),
    new THREE.Vector3(capsuleCylLen * 0.5, barR * 0.78, barR * 0.56),
  ]);
  const topRimGeo = track(new THREE.TubeGeometry(topRimCurve, 44, 0.011, 8, false));
  const topRimMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xdcf0ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const topRimMesh = new THREE.Mesh(topRimGeo, topRimMat);
  topRimMesh.renderOrder = 6;
  barBounceGroup.add(topRimMesh);

  const botRimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-capsuleCylLen * 0.5, -barR * 0.78, barR * 0.52),
    new THREE.Vector3(0, -barR * 0.81, barR * 0.54),
    new THREE.Vector3(capsuleCylLen * 0.5, -barR * 0.78, barR * 0.52),
  ]);
  const botRimGeo = track(new THREE.TubeGeometry(botRimCurve, 44, 0.008, 8, false));
  const botRimMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x9ec5ff,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const botRimMesh = new THREE.Mesh(botRimGeo, botRimMat);
  botRimMesh.renderOrder = 6;
  barBounceGroup.add(botRimMesh);

  // Crisp Specular Metallic-Glass End Rings at 00:00 and 23:59
  const endRingGeo = track(new THREE.TorusGeometry(barR + 0.006, 0.015, 14, 40));
  endRingGeo.rotateY(Math.PI * 0.5);
  const endRingMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      emissive: 0x3b6ca8,
      emissiveIntensity: 0.48,
      metalness: 0.86,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.65,
    })
  );
  const leftEndRing = new THREE.Mesh(endRingGeo, endRingMat);
  leftEndRing.position.set(-capsuleCylLen * 0.5, 0, 0);
  leftEndRing.renderOrder = 6;
  const rightEndRing = new THREE.Mesh(endRingGeo, endRingMat);
  rightEndRing.position.set(capsuleCylLen * 0.5, 0, 0);
  rightEndRing.renderOrder = 6;
  barBounceGroup.add(leftEndRing, rightEndRing);

  // 3C. Inner Luminous Liquid Fill Core (Opaque -> Refracted by Outer Glass Capsule!)
  const liquidR = barR * 0.70; // 0.168 (encloses innerTrackR = 0.64*barR cleanly on filled side!)
  const liquidLeftLocalX = -barW * 0.5 + barR * 0.78;
  const liquidMaxLen = barW - barR * 1.56;

  // Subtle Thin Frosted Tick Rings at 25%, 50%, 75% along the tube
  const tickRingGeo = track(new THREE.TorusGeometry(barR + 0.003, 0.006, 10, 36));
  tickRingGeo.rotateY(Math.PI * 0.5);
  const tickRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc4e2ff,
      emissive: 0x5c96db,
      emissiveIntensity: 0.48,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  const tickFracs = [0.25, 0.5, 0.75];
  for (let i = 0; i < tickFracs.length; i++) {
    const tickMesh = new THREE.Mesh(tickRingGeo, tickRingMat);
    tickMesh.position.set(liquidLeftLocalX + liquidMaxLen * tickFracs[i], 0, 0);
    tickMesh.renderOrder = 6;
    barBounceGroup.add(tickMesh);
  }

  const liquidUniforms = {
    uTime: { value: 0 },
    uFinalHour: { value: 0 },
    uImpactFlash: { value: 0 },
    uFillStartX: { value: barCenterX + liquidLeftLocalX },
    uFillLen: { value: Math.max(0.06, liquidMaxLen * progressRatio) },
    uColorA: { value: new THREE.Color(0x0036d6) },
    uColorB: { value: new THREE.Color(0x0071ff) },
    uColorC: { value: new THREE.Color(0x1ebeff) },
    uFinalA: { value: new THREE.Color(0xe6003a) },
    uFinalB: { value: new THREE.Color(0xff3b30) },
    uFinalC: { value: new THREE.Color(0xb838ff) },
  };
  const liquidMat = track(
    new THREE.ShaderMaterial({
      vertexShader: LIQUID_VERT,
      fragmentShader: LIQUID_FRAG,
      uniforms: liquidUniforms,
    })
  );

  const liquidCylGeo = track(new THREE.CylinderGeometry(liquidR, liquidR, 1.0, 28, 1, false));
  liquidCylGeo.translate(0, 0.5, 0);
  liquidCylGeo.rotateZ(-Math.PI * 0.5);

  const liquidFillMesh = new THREE.Mesh(liquidCylGeo, liquidMat);
  liquidFillMesh.position.set(liquidLeftLocalX, 0, 0);
  liquidFillMesh.scale.set(Math.max(0.05, liquidMaxLen * progressRatio), 1, 1);
  liquidFillMesh.renderOrder = 2;
  barBounceGroup.add(liquidFillMesh);

  const liquidCapGeo = track(new THREE.SphereGeometry(liquidR, 24, 16));
  const liquidLeftCapMesh = new THREE.Mesh(liquidCapGeo, liquidMat);
  liquidLeftCapMesh.position.set(liquidLeftLocalX, 0, 0);
  liquidLeftCapMesh.renderOrder = 2;
  barBounceGroup.add(liquidLeftCapMesh);

  // 3D. Glowing Frosted-Cyan/White 3D Meniscus Orb anchored at the leading edge
  const meniscusGroup = new THREE.Group();
  meniscusGroup.position.set(liquidLeftLocalX + liquidMaxLen * progressRatio, 0, 0);
  barBounceGroup.add(meniscusGroup);

  const meniscusGeo = track(new THREE.SphereGeometry(liquidR * 1.12, 28, 20));
  const meniscusMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x9ce2ff,
      emissiveIntensity: 1.28,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );
  const meniscusOrb = new THREE.Mesh(meniscusGeo, meniscusMat);
  meniscusOrb.renderOrder = 3;
  meniscusGroup.add(meniscusOrb);

  const meniscusHaloMat = track(
    new THREE.SpriteMaterial({
      map: softGlowMap,
      color: 0x4ccbff,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const meniscusHalo = new THREE.Sprite(meniscusHaloMat);
  meniscusHalo.scale.set(0.88, 0.88, 1.0);
  meniscusHalo.renderOrder = 6;
  meniscusGroup.add(meniscusHalo);

  // 3E. 120 Pooled Leftward-Flowing (<-) 3D Star Particles inside filled volume
  const pPosArr = new Float32Array(PARTICLE_COUNT * 3);
  const pAlphaArr = new Float32Array(PARTICLE_COUNT);
  const pSizeArr = new Float32Array(PARTICLE_COUNT);

  const pNormX = new Float32Array(PARTICLE_COUNT);
  const pOffY = new Float32Array(PARTICLE_COUNT);
  const pOffZ = new Float32Array(PARTICLE_COUNT);
  const pSpeed = new Float32Array(PARTICLE_COUNT);
  const pPhase = new Float32Array(PARTICLE_COUNT);

  let pSeed = 1337;
  const nextRand = () => {
    pSeed = (pSeed * 1664525 + 1013904223) >>> 0;
    return pSeed / 4294967296;
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    pNormX[i] = nextRand();
    const ang = (nextRand() * 2 - 1) * 1.15;
    const r = liquidR * (0.35 + nextRand() * 0.72);
    pOffY[i] = Math.sin(ang) * r * 0.76;
    pOffZ[i] = liquidR + 0.009 + nextRand() * (barR - liquidR - 0.022);
    pSpeed[i] = 0.08 + nextRand() * 0.16;
    pPhase[i] = nextRand() * Math.PI * 2;
    pSizeArr[i] = 0.050 + nextRand() * 0.074;
  }

  const particleGeo = track(new THREE.BufferGeometry());
  const pPosAttr = new THREE.BufferAttribute(pPosArr, 3);
  const pAlphaAttr = new THREE.BufferAttribute(pAlphaArr, 1);
  const pSizeAttr = new THREE.BufferAttribute(pSizeArr, 1);
  particleGeo.setAttribute('position', pPosAttr);
  particleGeo.setAttribute('aAlpha', pAlphaAttr);
  particleGeo.setAttribute('aSize', pSizeAttr);

  const particleUniforms = {
    uMap: { value: bakedAssets.particleTex },
    uTint: { value: new THREE.Color(0xfff5dc) }, // Crisp warm white-gold starlight against vivid cobalt-cyan!
    uPixelRatio: { value: 1.0 },
    uOpacityScale: { value: 0.96 },
  };
  const particleMat = track(
    new THREE.ShaderMaterial({
      vertexShader: PARTICLES_VERT,
      fragmentShader: PARTICLES_FRAG,
      uniforms: particleUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    })
  );
  const particlesMesh = new THREE.Points(particleGeo, particleMat);
  particlesMesh.frustumCulled = false;
  particlesMesh.renderOrder = 6;
  barBounceGroup.add(particlesMesh);

  // 3F. Pooled Expanding Luminous Caustic Ring Waves along the glass bar on impact
  const causticBandGeo = track(new THREE.TorusGeometry(barR + 0.005, 0.007, 10, 32));
  causticBandGeo.rotateY(Math.PI * 0.5);
  const causticTopGeo = track(new THREE.RingGeometry(0.04, 0.062, 28));
  causticTopGeo.rotateX(-Math.PI * 0.5);

  const causticPool = [];
  for (let i = 0; i < CAUSTIC_POOL_SIZE; i++) {
    const bandMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x8be2ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const bandLeft = new THREE.Mesh(causticBandGeo, bandMat);
    const bandRight = new THREE.Mesh(causticBandGeo, bandMat);
    const topRing = new THREE.Mesh(causticTopGeo, bandMat);
    bandLeft.visible = false;
    bandRight.visible = false;
    topRing.visible = false;
    bandLeft.renderOrder = 6;
    bandRight.renderOrder = 6;
    topRing.renderOrder = 6;
    barBounceGroup.add(bandLeft, bandRight, topRing);

    causticPool.push({
      active: false,
      age: 0,
      duration: 0.65,
      originX: 0,
      strength: 1,
      bandMat,
      bandLeft,
      bandRight,
      topRing,
    });
  }
  let nextCausticIdx = 0;

  // Bar spring state
  let barDipY = 0;
  let barDipVel = 0;
  let barTiltZ = 0;
  let barTiltVel = 0;
  let barImpactFlash = 0;

  /* --------------------------------------------------------------------------
     4. 3D Sculpted Cupertino Liquid Glass Christmas Apple Tree
        at (BAR_CONFIG.treeX = 3.78, BAR_CONFIG.treeBaseY = -1.04)
        - Frosted crystal plinth + brushed titanium trunk
        - 3 sculpted layered scalloped emerald-pine Liquid Glass tiers (ZERO ConeGeometry!)
        - Glowing 3D Crystal Gold Star Topper + warm additive halo
        - 15 twinkling warm golden & ruby fairy-light beads
        - Graceful spiralling thin golden metallic ribbon garland
        - Subtle frosted-snow specular crest highlights
        - 6 hanging regrowing 3D crystal apples + golden long-press charge ring
  -------------------------------------------------------------------------- */
  const treeGroup = new THREE.Group();
  treeGroup.position.set(BAR_CONFIG.treeX, BAR_CONFIG.treeBaseY, 0.0);
  group.add(treeGroup);

  const treeHitMeshes = [];

  // 4A. Frosted Crystal Glass Circular Plinth Base (smooth Lathe chamfered disc)
  const plinthProfile = [
    new THREE.Vector2(0.002, 0.0),
    new THREE.Vector2(0.60, 0.0),
    new THREE.Vector2(0.64, 0.025),
    new THREE.Vector2(0.64, 0.085),
    new THREE.Vector2(0.59, 0.115),
    new THREE.Vector2(0.18, 0.12),
    new THREE.Vector2(0.002, 0.12),
  ];
  const plinthGeo = track(new THREE.LatheGeometry(plinthProfile, 48));
  plinthGeo.computeVertexNormals();
  const plinthMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xeaf4ff,
      transmission: 0.72,
      thickness: 0.45,
      ior: 1.46,
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
    })
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  treeGroup.add(plinthMesh);
  treeHitMeshes.push(plinthMesh);

  // Brushed titanium inlay ring around crystal plinth edge
  const plinthRingGeo = track(new THREE.TorusGeometry(0.635, 0.012, 12, 52));
  plinthRingGeo.rotateX(Math.PI * 0.5);
  const titaniumMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xbac6d6,
      metalness: 0.80,
      roughness: 0.28,
      roughnessMap: bakedAssets.titaniumRoughTex,
      normalMap: bakedAssets.titaniumNormalTex,
      normalScale: new THREE.Vector2(0.28, 0.28),
      clearcoat: 0.55,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.35,
    })
  );
  const plinthRingMesh = new THREE.Mesh(plinthRingGeo, titaniumMat);
  plinthRingMesh.position.y = 0.055;
  treeGroup.add(plinthRingMesh);

  // 4B. Glowing Golden 3D Charge Ring around Tree Base (for long-press Giant Apple)
  const chargeRingGeo = track(new THREE.TorusGeometry(0.71, 0.024, 14, 56));
  chargeRingGeo.rotateX(Math.PI * 0.5);
  const chargeRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd60a,
      emissive: 0xffc400,
      emissiveIntensity: 0.0,
      roughness: 0.16,
      metalness: 0.4,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    })
  );
  const chargeRingMesh = new THREE.Mesh(chargeRingGeo, chargeRingMat);
  chargeRingMesh.position.y = 0.06;
  chargeRingMesh.visible = false;
  treeGroup.add(chargeRingMesh);

  const chargeDiscGeo = track(new THREE.PlaneGeometry(1.95, 1.95));
  chargeDiscGeo.rotateX(-Math.PI * 0.5);
  const chargeDiscMat = track(
    new THREE.MeshBasicMaterial({
      map: softGlowMap,
      color: 0xffd60a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const chargeDiscMesh = new THREE.Mesh(chargeDiscGeo, chargeDiscMat);
  chargeDiscMesh.position.y = 0.03;
  chargeDiscMesh.visible = false;
  treeGroup.add(chargeDiscMesh);

  // Swaying upper Christmas tree hierarchy
  const treeSwayGroup = new THREE.Group();
  treeSwayGroup.position.set(0, 0.10, 0);
  treeGroup.add(treeSwayGroup);

  // 4C. Sleek Tapered Brushed-Titanium Sculpted Trunk
  const trunkProfile = [
    new THREE.Vector2(0.165, 0.0),
    new THREE.Vector2(0.130, 0.12),
    new THREE.Vector2(0.102, 0.32),
    new THREE.Vector2(0.088, 0.54),
    new THREE.Vector2(0.072, 0.92),
    new THREE.Vector2(0.048, 1.38),
    new THREE.Vector2(0.022, 1.72),
    new THREE.Vector2(0.002, 1.76),
  ];
  const trunkGeo = track(new THREE.LatheGeometry(trunkProfile, 28));
  trunkGeo.computeVertexNormals();
  const trunkMesh = new THREE.Mesh(trunkGeo, titaniumMat);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  treeSwayGroup.add(trunkMesh);
  treeHitMeshes.push(trunkMesh);

  // Cute Translucent Glass Sprout Leaf near the trunk base
  const sproutLeafMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x38e072,
      emissive: 0x0f5c28,
      emissiveIntensity: 0.35,
      transmission: 0.45,
      thickness: 0.25,
      ior: 1.42,
      roughness: 0.14,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
    })
  );
  const sproutLeafMesh = new THREE.Mesh(bakedAssets.leafGeo, sproutLeafMat);
  sproutLeafMesh.position.set(0.082, 0.28, 0.06);
  sproutLeafMesh.rotation.set(0.18, 0.25, 0.42);
  sproutLeafMesh.scale.setScalar(0.32);
  treeSwayGroup.add(sproutLeafMesh);

  // 4D. 3 Sculpted Layered Scalloped Emerald-Pine Liquid Glass Tiers (ZERO ConeGeometry!)
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 0.0, 0);
  treeSwayGroup.add(canopyGroup);

  const pineGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x1fc763,
      attenuationColor: new THREE.Color(0x075e2c),
      attenuationDistance: 1.25,
      transmission: 0.58,
      thickness: 1.15,
      ior: 1.44,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.58,
      emissive: 0x0a4220,
      emissiveIntensity: 0.32,
    })
  );

  // Luminous emerald-pine subsurface heart (smooth sculpted Lathe cupola, zero ConeGeometry)
  const coreProfile = [
    new THREE.Vector2(0.002, 0.48),
    new THREE.Vector2(0.36, 0.50),
    new THREE.Vector2(0.42, 0.62),
    new THREE.Vector2(0.31, 0.88),
    new THREE.Vector2(0.32, 1.04),
    new THREE.Vector2(0.21, 1.28),
    new THREE.Vector2(0.22, 1.42),
    new THREE.Vector2(0.11, 1.66),
    new THREE.Vector2(0.045, 1.80),
    new THREE.Vector2(0.002, 1.84),
  ];
  const pineCoreGeo = track(new THREE.LatheGeometry(coreProfile, 28));
  pineCoreGeo.computeVertexNormals();
  const pineInnerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1eb858,
      emissive: 0x107839,
      emissiveIntensity: 0.62,
      roughness: 0.38,
      metalness: 0.0,
    })
  );
  const pineCoreMesh = new THREE.Mesh(pineCoreGeo, pineInnerMat);
  canopyGroup.add(pineCoreMesh);

  // Subtle Frosted-Snow Specular Crest Highlight material on pine tier shoulders
  const frostCrestMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xeaf7ff,
      emissive: 0x456e92,
      emissiveIntensity: 0.32,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      envMapIntensity: 1.6,
    })
  );

  const lobeGeo = track(new THREE.SphereGeometry(1.0, 26, 20));
  const frostCapGeo = track(new THREE.SphereGeometry(1.0, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42));

  // Build 3 sculpted scalloped pine bough tiers tapering gracefully upward
  const tierSpecs = [
    {
      y: 0.64,
      ringR: 0.40,
      count: 7,
      phase: 0.22,
      lobeScale: [0.33, 0.24, 0.31],
      tiltDown: 0.26,
      hubScale: [0.46, 0.28, 0.46],
    },
    {
      y: 1.07,
      ringR: 0.29,
      count: 6,
      phase: 0.68,
      lobeScale: [0.27, 0.21, 0.25],
      tiltDown: 0.24,
      hubScale: [0.35, 0.25, 0.35],
    },
    {
      y: 1.46,
      ringR: 0.17,
      count: 5,
      phase: 0.15,
      lobeScale: [0.20, 0.17, 0.19],
      tiltDown: 0.20,
      hubScale: [0.24, 0.21, 0.24],
    },
  ];

  for (let t = 0; t < tierSpecs.length; t++) {
    const tier = tierSpecs[t];

    // Smooth central glass pillow bridging each tier cleanly
    const hubMesh = new THREE.Mesh(lobeGeo, pineGlassMat);
    hubMesh.position.set(0, tier.y + 0.05, 0);
    hubMesh.scale.set(tier.hubScale[0], tier.hubScale[1], tier.hubScale[2]);
    hubMesh.castShadow = true;
    hubMesh.receiveShadow = true;
    canopyGroup.add(hubMesh);
    treeHitMeshes.push(hubMesh);

    for (let k = 0; k < tier.count; k++) {
      const ang = tier.phase + (k / tier.count) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      const lobeHolder = new THREE.Group();
      lobeHolder.position.set(ca * tier.ringR, tier.y, sa * tier.ringR);
      lobeHolder.rotation.y = -ang;
      lobeHolder.rotation.z = -tier.tiltDown;

      const lobeMesh = new THREE.Mesh(lobeGeo, pineGlassMat);
      lobeMesh.scale.set(tier.lobeScale[0], tier.lobeScale[1], tier.lobeScale[2]);
      lobeMesh.castShadow = true;
      lobeMesh.receiveShadow = true;
      lobeHolder.add(lobeMesh);
      treeHitMeshes.push(lobeMesh);

      // Subtle frosted-snow specular cap nestled along the upper crest of each pine lobe
      const frostMesh = new THREE.Mesh(frostCapGeo, frostCrestMat);
      frostMesh.position.set(0.012, 0.010, 0);
      frostMesh.scale.set(
        tier.lobeScale[0] * 0.94,
        tier.lobeScale[1] * 0.96,
        tier.lobeScale[2] * 0.94
      );
      frostMesh.renderOrder = 3;
      lobeHolder.add(frostMesh);

      canopyGroup.add(lobeHolder);
    }
  }

  // Smooth sculpted teardrop cupola spire crown (LatheGeometry, zero ConeGeometry!)
  const spireProfile = [
    new THREE.Vector2(0.002, 1.54),
    new THREE.Vector2(0.20, 1.56),
    new THREE.Vector2(0.185, 1.64),
    new THREE.Vector2(0.135, 1.73),
    new THREE.Vector2(0.078, 1.81),
    new THREE.Vector2(0.032, 1.87),
    new THREE.Vector2(0.002, 1.89),
  ];
  const spireGeo = track(new THREE.LatheGeometry(spireProfile, 28));
  spireGeo.computeVertexNormals();
  const spireMesh = new THREE.Mesh(spireGeo, pineGlassMat);
  spireMesh.castShadow = true;
  spireMesh.receiveShadow = true;
  canopyGroup.add(spireMesh);
  treeHitMeshes.push(spireMesh);

  // 4E. Graceful Thin Golden Metallic Ribbon Garland spiralling gently around the 3 tiers
  const garlandPts = [];
  const garlandSteps = 44;
  for (let i = 0; i <= garlandSteps; i++) {
    const u = i / garlandSteps; // 0 (bottom skirt) -> 1 (upper crown)
    const turns = 2.65;
    const ang = -0.5 + u * Math.PI * 2 * turns;
    const y = 0.56 + u * 1.14;
    // Gently hug the 3 tapering pine tiers with delicate scallop wave
    const baseR = 0.72 * (1.0 - u * 0.68) + 0.03 * Math.sin(u * Math.PI * 6.0);
    garlandPts.push(new THREE.Vector3(Math.cos(ang) * baseR, y, Math.sin(ang) * baseR));
  }
  const garlandCurve = new THREE.CatmullRomCurve3(garlandPts);
  const garlandGeo = track(new THREE.TubeGeometry(garlandCurve, 108, 0.017, 10, false));
  const garlandMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffe28a,
      emissive: 0x996212,
      emissiveIntensity: 0.48,
      metalness: 0.88,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.75,
    })
  );
  const garlandMesh = new THREE.Mesh(garlandGeo, garlandMat);
  garlandMesh.castShadow = true;
  canopyGroup.add(garlandMesh);

  // 4F. Glowing 3D Crystal Gold Star Topper (starTopperGeo catching Karis Bloom!)
  const starCollarGeo = track(new THREE.CylinderGeometry(0.026, 0.038, 0.09, 16));
  const starCollarMesh = new THREE.Mesh(starCollarGeo, garlandMat);
  starCollarMesh.position.set(0, 1.88, 0);
  canopyGroup.add(starCollarMesh);

  const starTopperGroup = new THREE.Group();
  starTopperGroup.position.set(0, 2.02, 0);
  canopyGroup.add(starTopperGroup);

  const starMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffe88c,
      emissive: 0xffb824,
      emissiveIntensity: 1.52,
      metalness: 0.68,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
    })
  );
  const starMesh = new THREE.Mesh(bakedAssets.starTopperGeo, starMat);
  starMesh.scale.setScalar(0.88);
  starMesh.castShadow = true;
  starTopperGroup.add(starMesh);
  treeHitMeshes.push(starMesh);

  const starHaloMat = track(
    new THREE.SpriteMaterial({
      map: softGlowMap,
      color: 0xffd86b,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const starHaloSprite = new THREE.Sprite(starHaloMat);
  starHaloSprite.scale.set(0.92, 0.92, 1.0);
  starHaloSprite.renderOrder = 5;
  starTopperGroup.add(starHaloSprite);

  // 4G. 15 Delicate Warm Golden & Ruby Fairy-Light Ornament Beads (twinkling gently in update!)
  const fairyGeo = track(new THREE.SphereGeometry(0.036, 14, 10));
  const fairyMats = [
    track(
      new THREE.MeshStandardMaterial({
        color: 0xfff0a8,
        emissive: 0xffcc44,
        emissiveIntensity: 1.45,
        roughness: 0.14,
        metalness: 0.25,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xffe89c,
        emissive: 0xffb62e,
        emissiveIntensity: 1.35,
        roughness: 0.14,
        metalness: 0.25,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xff6b8b,
        emissive: 0xff2d55,
        emissiveIntensity: 1.40,
        roughness: 0.14,
        metalness: 0.20,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xff7c98,
        emissive: 0xff3b69,
        emissiveIntensity: 1.30,
        roughness: 0.14,
        metalness: 0.20,
      })
    ),
  ];

  const fairySpecs = [
    // Tier 1 skirt beads (6)
    { ang: 0.15, y: 0.62, r: 0.72, matIdx: 0 },
    { ang: 1.05, y: 0.67, r: 0.70, matIdx: 2 },
    { ang: 1.98, y: 0.60, r: 0.72, matIdx: 1 },
    { ang: 2.95, y: 0.66, r: 0.71, matIdx: 3 },
    { ang: 4.02, y: 0.61, r: 0.72, matIdx: 0 },
    { ang: 5.15, y: 0.68, r: 0.70, matIdx: 2 },
    // Tier 2 middle beads (5)
    { ang: 0.55, y: 1.06, r: 0.54, matIdx: 1 },
    { ang: 1.65, y: 1.11, r: 0.52, matIdx: 0 },
    { ang: 2.75, y: 1.04, r: 0.54, matIdx: 2 },
    { ang: 3.92, y: 1.10, r: 0.52, matIdx: 1 },
    { ang: 5.20, y: 1.05, r: 0.54, matIdx: 3 },
    // Tier 3 upper crown beads (4)
    { ang: 0.25, y: 1.46, r: 0.35, matIdx: 2 },
    { ang: 1.75, y: 1.50, r: 0.34, matIdx: 0 },
    { ang: 3.30, y: 1.45, r: 0.35, matIdx: 3 },
    { ang: 4.85, y: 1.52, r: 0.33, matIdx: 1 },
  ];

  const fairyBeads = [];
  for (let i = 0; i < fairySpecs.length; i++) {
    const sp = fairySpecs[i];
    const bead = new THREE.Mesh(fairyGeo, fairyMats[sp.matIdx]);
    bead.position.set(Math.cos(sp.ang) * sp.r, sp.y, Math.sin(sp.ang) * sp.r);
    canopyGroup.add(bead);
    fairyBeads.push({ mesh: bead, phase: i * 0.93 });
  }

  // Invisible ergonomic hit-volume around full Christmas tree (plinth -> star)
  const hitProxyGeo = track(new THREE.CapsuleGeometry(0.84, 1.45, 8, 16));
  const hitProxyMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      colorWrite: false,
      depthWrite: false,
    })
  );
  const hitProxyMesh = new THREE.Mesh(hitProxyGeo, hitProxyMat);
  hitProxyMesh.position.set(0, 1.16, 0.10);
  treeSwayGroup.add(hitProxyMesh);
  treeHitMeshes.push(hitProxyMesh);

  // 4H. 6 Hanging 3D Crystal Apples nestled visibly across the 3 Christmas pine tiers
  const hangingMaterials = {
    ruby: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff2d55,
        emissive: 0x5c081b,
        emissiveIntensity: 0.42,
        transmission: 0.32,
        thickness: 0.45,
        ior: 1.48,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.65,
      })
    ),
    silver: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xdcf0ff,
        emissive: 0x264b6e,
        emissiveIntensity: 0.36,
        transmission: 0.40,
        thickness: 0.45,
        ior: 1.5,
        roughness: 0.07,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.8,
      })
    ),
    jade: track(
      new THREE.MeshPhysicalMaterial({
        color: 0x34e068,
        emissive: 0x0b5222,
        emissiveIntensity: 0.42,
        transmission: 0.36,
        thickness: 0.45,
        ior: 1.46,
        roughness: 0.09,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.6,
      })
    ),
  };

  const budGeo = track(new THREE.SphereGeometry(0.062, 16, 12));
  const budMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfff6dc,
      transparent: true,
      opacity: 0.95,
    })
  );

  // Positioned cleanly on outer front/side pine boughs across Tiers 1, 2 & 3
  const treeSlotSpecs = [
    { pos: [-0.46, 0.72, 0.56], variant: 'ruby', rotZ: 0.15 },
    { pos: [0.46, 0.76, 0.54], variant: 'silver', rotZ: -0.14 },
    { pos: [0.02, 0.64, 0.72], variant: 'jade', rotZ: 0.05 },
    { pos: [-0.36, 1.15, 0.44], variant: 'silver', rotZ: 0.18 },
    { pos: [0.34, 1.16, 0.44], variant: 'ruby', rotZ: -0.16 },
    { pos: [-0.04, 1.48, 0.38], variant: 'ruby', rotZ: 0.08 },
  ];

  const treeSlots = [];
  const appleHangScale = 0.140;

  for (let i = 0; i < treeSlotSpecs.length; i++) {
    const spec = treeSlotSpecs[i];
    const slotHolder = new THREE.Group();
    slotHolder.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    slotHolder.rotation.z = spec.rotZ;
    canopyGroup.add(slotHolder);

    const appleWrap = new THREE.Group();
    const appleMesh = new THREE.Mesh(bakedAssets.wholeAppleGeo, hangingMaterials[spec.variant]);
    appleMesh.scale.setScalar(appleHangScale);
    appleMesh.castShadow = true;
    appleWrap.add(appleMesh);

    const stemMesh = new THREE.Mesh(bakedAssets.stemGeo, titaniumMat);
    stemMesh.scale.setScalar(appleHangScale);
    appleWrap.add(stemMesh);

    const leafMesh = new THREE.Mesh(bakedAssets.leafGeo, sproutLeafMat);
    leafMesh.position.set(0.012, 0.130, 0.0);
    leafMesh.rotation.set(0.2, 0.3, 0.35);
    leafMesh.scale.setScalar(appleHangScale * 0.9);
    appleWrap.add(leafMesh);

    slotHolder.add(appleWrap);
    treeHitMeshes.push(appleMesh);

    const budMesh = new THREE.Mesh(budGeo, budMat);
    budMesh.visible = false;
    slotHolder.add(budMesh);

    treeSlots.push({
      index: i,
      variant: spec.variant,
      slotHolder,
      appleWrap,
      budMesh,
      state: 'ready',
      timer: 0,
      scale: 1.0,
      scaleVel: 0.0,
      phase: i * 1.15,
    });
  }

  let nextPickCursor = 0;
  let treeSwayAngle = 0;
  let treeSwayVel = 0;
  let treeSquash = 0;
  let treeSquashVel = 0;

  // 10s Idle Christmas Tree Nudge Animation state (zero per-frame allocations)
  let treeIdleSec = 0;
  const _idlePulseOut = {
    active: false,
    scaleXZ: 1.0,
    scaleY: 1.0,
    starBoost: 0.0,
    swayOffset: 0.0,
  };
  let prefersReducedMotion = false;
  let reducedMotionMql = null;
  const onReducedMotionChange = (e) => {
    prefersReducedMotion = Boolean(e.matches);
  };
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotion = Boolean(reducedMotionMql.matches);
    if (typeof reducedMotionMql.addEventListener === 'function') {
      reducedMotionMql.addEventListener('change', onReducedMotionChange);
    }
  }

  function resetTreeIdle() {
    treeIdleSec = 0;
    _idlePulseOut.active = false;
    _idlePulseOut.scaleXZ = 1.0;
    _idlePulseOut.scaleY = 1.0;
    _idlePulseOut.starBoost = 0.0;
    _idlePulseOut.swayOffset = 0.0;
  }

  function setTreeIdleSeconds(sec) {
    treeIdleSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
    evaluateTreeIdlePulse(treeIdleSec, _idlePulseOut);
  }

  function getTreeIdleState() {
    return {
      treeIdleSec,
      active: _idlePulseOut.active,
      scaleXZ: _idlePulseOut.scaleXZ,
      scaleY: _idlePulseOut.scaleY,
    };
  }

  /* --------------------------------------------------------------------------
     PUBLIC METHODS
  -------------------------------------------------------------------------- */

  function getCanopySpawnPos() {
    treeSwayGroup.updateWorldMatrix(true, false);
    _tmpWorldPos.set(-0.22, 1.32, 0.44);
    treeSwayGroup.localToWorld(_tmpWorldPos);
    return {
      x: _tmpWorldPos.x,
      y: _tmpWorldPos.y,
      z: _tmpWorldPos.z,
    };
  }

  function pickTreeSlot() {
    resetTreeIdle();
    treeSwayGroup.updateWorldMatrix(true, true);
    for (let attempt = 0; attempt < treeSlots.length; attempt++) {
      const idx = (nextPickCursor + attempt) % treeSlots.length;
      const slot = treeSlots[idx];
      if (slot.state === 'ready') {
        nextPickCursor = (idx + 1) % treeSlots.length;
        slot.slotHolder.getWorldPosition(_tmpWorldPos);
        slot.state = 'delay';
        slot.timer = 1.1;
        slot.scale = 0.0001;
        slot.scaleVel = 0;
        slot.appleWrap.visible = false;
        slot.budMesh.visible = false;
        return {
          x: _tmpWorldPos.x,
          y: _tmpWorldPos.y,
          z: _tmpWorldPos.z,
          variant: slot.variant,
          slotIndex: slot.index,
        };
      }
    }

    const pos = getCanopySpawnPos();
    return {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      variant: 'ruby',
      slotIndex: -1,
    };
  }

  function impulseTree(dir = 1) {
    resetTreeIdle();
    const sign = dir >= 0 ? 1 : -1;
    treeSwayVel += sign * 1.65;
    treeSquashVel += 1.45;
  }

  // Physical collision reaction when an apple, giant apple, or gift box bumps the tree
  // (intentionally does NOT reset the user's unclicked 30s idle timer)
  function nudgeTreeCollision(dir = 1, strength = 1.0) {
    const sign = dir >= 0 ? 1 : -1;
    const s = clamp(Number.isFinite(strength) ? strength : 1.0, 0.25, 2.2);
    treeSwayVel += sign * 0.95 * s;
    treeSquashVel += 0.65 * s;
  }

  function impulseBar(strength = 1.0, impactX = 0, colorHex = '#5ac8fa') {
    const s = clamp(Number.isFinite(strength) ? strength : 1.0, 0.2, 3.2);
    barDipVel -= 1.35 * s;
    const localX = clamp(impactX - barCenterX, -barW * 0.48, barW * 0.48);
    barTiltVel += (-localX / (barW * 0.5)) * 0.42 * s;
    barImpactFlash = Math.min(1.0, barImpactFlash + 0.55 * s);

    const wave = causticPool[nextCausticIdx];
    nextCausticIdx = (nextCausticIdx + 1) % CAUSTIC_POOL_SIZE;
    wave.active = true;
    wave.age = 0;
    wave.duration = 0.38 + Math.min(0.08, s * 0.03);
    wave.originX = localX;
    wave.strength = s;
    _tmpColor.set(colorHex || '#5ac8fa');
    wave.bandMat.color.copy(_tmpColor);
    wave.bandMat.opacity = 0.36;
    wave.bandLeft.visible = true;
    wave.bandRight.visible = true;
    wave.topRing.visible = true;
    wave.bandLeft.position.set(localX, 0, 0);
    wave.bandRight.position.set(localX, 0, 0);
    wave.topRing.position.set(localX, barR + 0.005, 0);
    wave.topRing.scale.setScalar(1.0);
  }

  function setChargeGlow(amount) {
    chargeGlowTarget = clamp(Number.isFinite(amount) ? amount : 0, 0, 1);
    if (chargeGlowTarget > 0.01) {
      resetTreeIdle();
    }
  }

  function setPortraitMode(isPortrait) {
    isPortraitMode = Boolean(isPortrait);
    clockXTarget = isPortraitMode ? portraitClockX : barCenterX;
    clockYTarget = isPortraitMode ? BAR_CONFIG.clockYPortrait : BAR_CONFIG.clockY;
    clockScaleTarget = isPortraitMode ? 1.12 : 1.0;
    titleYTarget = isPortraitMode ? portraitTitleY : desktopTitleY;
    titleScaleTarget = isPortraitMode ? portraitTitleScale : desktopTitleScale;
    // Snap immediately if called during initial boot layout before first rendered frame
    if (!hasRunUpdate) {
      clockXCurrent = clockXTarget;
      clockYCurrent = clockYTarget;
      clockScaleCurrent = clockScaleTarget;
      titleYCurrent = titleYTarget;
      titleScaleCurrent = titleScaleTarget;
      clockGroup.position.set(clockXCurrent, clockYCurrent, 0.0);
      clockGroup.scale.setScalar(clockScaleCurrent);
      if (titleMesh) {
        titleMesh.position.y = titleYCurrent;
        titleMesh.scale.setScalar(titleScaleCurrent);
      }
    }
  }

  function getClockY() {
    return clockYCurrent;
  }

  function getTitleTopWorldY() {
    const titleH =
      bakedAssets.titleGeo && bakedAssets.titleGeo.boundingBox
        ? bakedAssets.titleGeo.boundingBox.max.y
        : isOffworkTitle
          ? 1.02
          : 2.42;
    return clockYCurrent + (titleYCurrent + titleH * titleScaleCurrent) * clockScaleCurrent;
  }

  function updateCountdownDigits(state) {
    if (!state) return;
    const rawH = String(state.hStr || '00');
    const h2 = rawH.length > 2 ? '99' : rawH.padStart(2, '0');
    const m2 = String(state.mStr || '00').slice(-2).padStart(2, '0');
    const s2 = String(state.sStr || '00').slice(-2).padStart(2, '0');
    const str = `${h2}${m2}${s2}`;
    for (let i = 0; i < 6; i++) {
      const ch = str[i] || '0';
      if (digitChars[i] !== ch) {
        digitChars[i] = ch;
        const nextGeo = bakedAssets.digitGeometries[ch] || bakedAssets.digitGeometries['0'];
        digitSlots[i].mesh.geometry = nextGeo;
        digitLiftVel[i] += 1.65;
        digitTiltVel[i] += 3.2;
      }
    }
    const dim = !state.isReached && state.secs % 2 === 1;
    colonTargetDim = dim ? 1.0 : 0.0;
  }

  function updateProgress(ratio, isFinalHour = false) {
    targetProgressRatio = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
    finalHourTarget = isFinalHour ? 1.0 : 0.0;
  }

  // Obsidian Dark ONLY — retained as a safe no-op for backward compatibility
  function setTheme() {}

  /* --------------------------------------------------------------------------
     HOT LOOP UPDATE (ZERO allocations!)
  -------------------------------------------------------------------------- */
  function update(dt, nowSec, timeScale = 1.0) {
    hasRunUpdate = true;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.05);
    const scaledDt = safeDt * clamp(Number.isFinite(timeScale) ? timeScale : 1.0, 0.02, 2.0);
    const tSec = Number.isFinite(nowSec) ? nowSec : 0;

    // 0. Nocturnal frosted grass breeze & 3D title light-sweep uniforms
    grassShaderUniforms.uTime.value = tSec;
    titleShaderUniforms.uTime.value = prefersReducedMotion ? 0.0 : tSec;

    // 1. Drift optical light ribbons smoothly behind the Liquid Glass capsule
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i];
      r.mesh.position.y = Math.sin(tSec * r.cfg.speed + r.cfg.phase) * r.cfg.ampY;
      r.mesh.rotation.z = Math.cos(tSec * r.cfg.speed * 0.7 + r.cfg.phase) * 0.025;
    }

    // 2. Smooth 3D clock vertical portrait elevation + optical centering/scale + 3D title layout + digit tick springs & colon pulse
    const clockLerp = Math.min(1, safeDt * 10.0);
    if (
      Math.abs(clockYTarget - clockYCurrent) > 0.0005 ||
      Math.abs(clockXTarget - clockXCurrent) > 0.0005 ||
      Math.abs(clockScaleTarget - clockScaleCurrent) > 0.0005 ||
      Math.abs(titleYTarget - titleYCurrent) > 0.0005 ||
      Math.abs(titleScaleTarget - titleScaleCurrent) > 0.0005
    ) {
      clockXCurrent += (clockXTarget - clockXCurrent) * clockLerp;
      clockYCurrent += (clockYTarget - clockYCurrent) * clockLerp;
      clockScaleCurrent += (clockScaleTarget - clockScaleCurrent) * clockLerp;
      titleYCurrent += (titleYTarget - titleYCurrent) * clockLerp;
      titleScaleCurrent += (titleScaleTarget - titleScaleCurrent) * clockLerp;
      clockGroup.position.set(clockXCurrent, clockYCurrent, 0.0);
      clockGroup.scale.setScalar(clockScaleCurrent);
      if (titleMesh) {
        titleMesh.position.y = titleYCurrent;
        titleMesh.scale.setScalar(titleScaleCurrent);
      }
    } else if (
      clockYCurrent !== clockYTarget ||
      clockXCurrent !== clockXTarget ||
      clockScaleCurrent !== clockScaleTarget ||
      titleYCurrent !== titleYTarget ||
      titleScaleCurrent !== titleScaleTarget
    ) {
      clockXCurrent = clockXTarget;
      clockYCurrent = clockYTarget;
      clockScaleCurrent = clockScaleTarget;
      titleYCurrent = titleYTarget;
      titleScaleCurrent = titleScaleTarget;
      clockGroup.position.set(clockXCurrent, clockYCurrent, 0.0);
      clockGroup.scale.setScalar(clockScaleCurrent);
      if (titleMesh) {
        titleMesh.position.y = titleYCurrent;
        titleMesh.scale.setScalar(titleScaleCurrent);
      }
    }

    const dStiff = 190.0;
    const dDamp = 18.0;
    for (let i = 0; i < 6; i++) {
      const accY = -dStiff * digitLift[i] - dDamp * digitLiftVel[i];
      digitLiftVel[i] += accY * safeDt;
      digitLift[i] += digitLiftVel[i] * safeDt;

      const accR = -210.0 * digitTilt[i] - 19.0 * digitTiltVel[i];
      digitTiltVel[i] += accR * safeDt;
      digitTilt[i] += digitTiltVel[i] * safeDt;

      const holder = digitSlots[i].holder;
      holder.position.y = digitLift[i] * 0.085;
      holder.rotation.x = clamp(digitTilt[i] * 0.065, -0.35, 0.35);
    }

    colonSmoothDim += (colonTargetDim - colonSmoothDim) * Math.min(1, safeDt * 12.0);
    colonMat.emissiveIntensity = 0.95 * (1.0 - colonSmoothDim * 0.62);
    const colonScale = digitScale * (1.0 - colonSmoothDim * 0.05);
    colonMeshes[0].scale.setScalar(colonScale);
    colonMeshes[1].scale.setScalar(colonScale);

    // 3. High-Visibility Liquid Glass Progress Bar fill, meniscus & spring dip
    progressRatio += (targetProgressRatio - progressRatio) * Math.min(1, safeDt * 6.5);
    finalHourSmooth += (finalHourTarget - finalHourSmooth) * Math.min(1, safeDt * 3.5);
    barImpactFlash = Math.max(0, barImpactFlash - safeDt * 2.8);

    const filledLen = Math.max(0.06, liquidMaxLen * progressRatio);
    liquidFillMesh.scale.x = filledLen;
    meniscusGroup.position.x = liquidLeftLocalX + filledLen;

    const meniscusPulse = 1.0 + Math.sin(tSec * 3.2) * 0.04;
    meniscusOrb.scale.setScalar(meniscusPulse);
    meniscusHalo.scale.set(0.86 * meniscusPulse, 0.86 * meniscusPulse, 1.0);

    liquidUniforms.uTime.value = tSec;
    liquidUniforms.uFinalHour.value = finalHourSmooth;
    liquidUniforms.uImpactFlash.value = barImpactFlash;
    liquidUniforms.uFillLen.value = filledLen;

    const barAccY = -165.0 * barDipY - 14.5 * barDipVel;
    barDipVel += barAccY * scaledDt;
    barDipY += barDipVel * scaledDt;

    const barAccR = -140.0 * barTiltZ - 13.0 * barTiltVel;
    barTiltVel += barAccR * scaledDt;
    barTiltZ += barTiltVel * scaledDt;

    barBounceGroup.position.y = clamp(barDipY, -0.18, 0.14);
    barBounceGroup.rotation.z = clamp(barTiltZ, -0.045, 0.045);

    // 4. 120 Pooled Leftward-Flowing (<-) Star Particles inside filled glass capsule
    const fillSpan = Math.max(0.18, filledLen);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      let nx = pNormX[i] - pSpeed[i] * scaledDt;
      if (nx < 0.0) {
        nx = 0.94 + ((pPhase[i] * 0.0095) % 0.06);
      }
      pNormX[i] = nx;

      const lx = liquidLeftLocalX + nx * fillSpan;
      const ly = pOffY[i] + Math.sin(tSec * 2.2 + pPhase[i]) * 0.014;
      const lz = pOffZ[i];

      const i3 = i * 3;
      pPosArr[i3] = lx;
      pPosArr[i3 + 1] = ly;
      pPosArr[i3 + 2] = lz;

      const fadeLeft = nx < 0.14 ? nx / 0.14 : 1.0;
      const fadeRight = nx > 0.90 ? (1.0 - nx) / 0.10 : 1.0;
      const twinkle = 0.68 + 0.32 * Math.sin(tSec * 3.8 + pPhase[i]);
      pAlphaArr[i] = clamp(fadeLeft * fadeRight * twinkle, 0, 1);
    }
    pPosAttr.needsUpdate = true;
    pAlphaAttr.needsUpdate = true;

    // 5. Pooled Caustic Ring Waves traveling outward along the glass capsule
    const halfSpan = barW * 0.48;
    for (let i = 0; i < CAUSTIC_POOL_SIZE; i++) {
      const w = causticPool[i];
      if (!w.active) continue;
      w.age += scaledDt;
      const u = w.age / w.duration;
      if (u >= 1.0) {
        w.active = false;
        w.bandLeft.visible = false;
        w.bandRight.visible = false;
        w.topRing.visible = false;
        continue;
      }
      const easeOut = 1.0 - (1.0 - u) * (1.0 - u);
      const travel = easeOut * (0.72 + w.strength * 0.32);
      const lx = w.originX - travel;
      const rx = w.originX + travel;

      w.bandLeft.visible = lx > -halfSpan;
      w.bandRight.visible = rx < halfSpan;
      w.bandLeft.position.x = clamp(lx, -halfSpan, halfSpan);
      w.bandRight.position.x = clamp(rx, -halfSpan, halfSpan);

      const fade = (1.0 - u) * (1.0 - u);
      w.bandMat.opacity = fade * 0.36;
      const ringScale = 1.0 + easeOut * (1.65 + w.strength * 0.55);
      w.topRing.scale.setScalar(ringScale);
    }

    // 6. 3D Christmas Apple Tree Sway, Star Shimmer, Fairy Twinkle, Charge Ring & Apple Regrowth
    chargeGlowSmooth += (chargeGlowTarget - chargeGlowSmooth) * Math.min(1, safeDt * 10.0);
    if (chargeGlowSmooth > 0.005) {
      chargeRingMesh.visible = true;
      chargeDiscMesh.visible = true;
      const pulse = 1.0 + Math.sin(tSec * 14.0) * 0.035 * chargeGlowSmooth;
      const ringExpand = (0.96 + chargeGlowSmooth * 0.14) * pulse;
      chargeRingMesh.scale.set(ringExpand, ringExpand, 1.0);
      chargeRingMat.opacity = clamp(chargeGlowSmooth * 0.95, 0, 1);
      chargeRingMat.emissiveIntensity = 0.6 + chargeGlowSmooth * 2.4;

      chargeDiscMesh.scale.setScalar(0.85 + chargeGlowSmooth * 0.45);
      chargeDiscMat.opacity = chargeGlowSmooth * 0.52;
    } else {
      chargeRingMesh.visible = false;
      chargeDiscMesh.visible = false;
    }

    const breeze = Math.sin(tSec * 1.25) * 0.015;
    const chargeTremor = chargeGlowSmooth > 0.05 ? Math.sin(tSec * 36.0) * 0.018 * chargeGlowSmooth : 0.0;

    const swayAcc = -95.0 * treeSwayAngle - 10.5 * treeSwayVel;
    treeSwayVel += swayAcc * scaledDt;
    treeSwayAngle += treeSwayVel * scaledDt;

    const squashAcc = -135.0 * treeSquash - 12.0 * treeSquashVel;
    treeSquashVel += squashAcc * scaledDt;
    treeSquash += treeSquashVel * scaledDt;

    // 30s idle nudge: if user stays still or hasn't clicked the Christmas tree for 30s,
    // gently pop slightly bigger then shrink back down every 15s!
    if (timeScale >= 0.5 && chargeGlowTarget <= 0.01) {
      treeIdleSec += safeDt;
    }
    evaluateTreeIdlePulse(treeIdleSec, _idlePulseOut);
    const idleScaleXZ = prefersReducedMotion ? 1.0 : _idlePulseOut.scaleXZ;
    const idleScaleY = prefersReducedMotion ? 1.0 : _idlePulseOut.scaleY;
    const idleSway = prefersReducedMotion ? 0.0 : _idlePulseOut.swayOffset;
    const idleStarBoost = _idlePulseOut.starBoost;

    treeSwayGroup.rotation.z = clamp(treeSwayAngle + breeze + chargeTremor + idleSway, -0.26, 0.26);
    const sy = 1.0 + clamp(treeSquash * 0.06, -0.09, 0.11);
    const sxz = 1.0 / Math.sqrt(Math.max(0.75, sy));
    treeSwayGroup.scale.set(sxz * idleScaleXZ, sy * idleScaleY, sxz * idleScaleXZ);

    // Subtle holiday star rotation & warm golden shimmer
    const starPulse = 1.0 + Math.sin(tSec * 2.6) * 0.06 + idleStarBoost * 0.24;
    starTopperGroup.rotation.y = Math.sin(tSec * 0.65) * 0.28;
    starMat.emissiveIntensity = 1.38 + Math.sin(tSec * 2.6) * 0.24 + chargeGlowSmooth * 0.6 + idleStarBoost * 0.9;
    starHaloSprite.scale.set(0.90 * starPulse, 0.90 * starPulse, 1.0);
    starHaloMat.opacity = clamp(0.66 + Math.sin(tSec * 2.6) * 0.10 + idleStarBoost * 0.22, 0, 1);

    // Gentle holiday fairy-light twinkle across the 4 phase-grouped materials & beads
    fairyMats[0].emissiveIntensity = 1.15 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 2.8));
    fairyMats[1].emissiveIntensity = 1.10 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 3.1 + 1.8));
    fairyMats[2].emissiveIntensity = 1.10 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 2.5 + 3.2));
    fairyMats[3].emissiveIntensity = 1.05 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 3.4 + 4.7));
    for (let i = 0; i < fairyBeads.length; i++) {
      const b = fairyBeads[i];
      const sc = 0.92 + 0.14 * (0.5 + 0.5 * Math.sin(tSec * 3.2 + b.phase));
      b.mesh.scale.setScalar(sc);
    }

    // Update 6 hanging crystal apple slots (idle gentle sway + 1.1s delay -> glowing bud -> spring pop)
    for (let i = 0; i < treeSlots.length; i++) {
      const slot = treeSlots[i];
      if (slot.state === 'ready') {
        slot.appleWrap.rotation.z = Math.sin(tSec * 1.8 + slot.phase) * 0.055;
      } else if (slot.state === 'delay') {
        slot.timer -= scaledDt;
        if (slot.timer <= 0.35 && slot.timer > 0) {
          slot.budMesh.visible = true;
          const budU = 1.0 - slot.timer / 0.35;
          slot.budMesh.scale.setScalar(0.35 + budU * 0.75);
        }
        if (slot.timer <= 0) {
          slot.state = 'regrow';
          slot.budMesh.visible = false;
          slot.appleWrap.visible = true;
          slot.scale = 0.05;
          slot.scaleVel = 5.2;
        }
      } else if (slot.state === 'regrow') {
        const sAcc = -165.0 * (slot.scale - 1.0) - 13.5 * slot.scaleVel;
        slot.scaleVel += sAcc * scaledDt;
        slot.scale += slot.scaleVel * scaledDt;
        const clampedS = Math.max(0.01, slot.scale);
        slot.appleWrap.scale.setScalar(clampedS);
        if (Math.abs(slot.scale - 1.0) < 0.004 && Math.abs(slot.scaleVel) < 0.02) {
          slot.scale = 1.0;
          slot.scaleVel = 0.0;
          slot.appleWrap.scale.setScalar(1.0);
          slot.state = 'ready';
        }
      }
    }
  }

  function dispose() {
    if (reducedMotionMql && typeof reducedMotionMql.removeEventListener === 'function') {
      reducedMotionMql.removeEventListener('change', onReducedMotionChange);
    }
    scene.remove(group);
    for (let i = 0; i < disposables.length; i++) {
      disposables[i].dispose();
    }
  }

  return {
    group,
    clockGroup,
    treeHitMeshes,
    barGroup,
    pickTreeSlot,
    getCanopySpawnPos,
    impulseTree,
    nudgeTreeCollision,
    impulseBar,
    setChargeGlow,
    resetTreeIdle,
    setTreeIdleSeconds,
    getTreeIdleState,
    setPortraitMode,
    getClockY,
    getTitleTopWorldY,
    updateCountdownDigits,
    updateProgress,
    setTheme,
    update,
    dispose,
  };
}
