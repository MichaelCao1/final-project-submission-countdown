import * as THREE from 'three';
import { BAR_CONFIG } from './countdown_math.js';

/**
 * Full 3D Cupertino Liquid Glass Stage:
 * - Studio reflective horizon floor + 3 optical glass-refraction light ribbons
 * - Sculpted 3D Liquid Glass countdown clock (6 digits + 2 colons) with spring tick
 * - Thick-walled 3D Liquid Glass progress capsule + glowing liquid core + meniscus orb
 *   + 120 pooled leftward-flowing (<-) 3D luminous particles + pooled caustic rings
 * - Sculpted Cupertino Liquid Glass miniature Apple Tree with brushed-titanium trunk,
 *   translucent jade canopy, 6 regrowing crystal apples & golden charge ring
 *
 * IRON RULES: smooth vertex normals, sculpted botanical forms, zero per-frame allocations.
 */

const PARTICLE_COUNT = 120;
const CAUSTIC_POOL_SIZE = 8;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function createFloorAlphaMap(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;
  const g = ctx.createRadialGradient(c, c, c * 0.08, c, c, c);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.36, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.58, 'rgba(255, 255, 255, 0.24)');
  g.addColorStop(0.78, 'rgba(255, 255, 255, 0.0)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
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
   CUSTOM SHADERS (Liquid Core + 120 Leftward-Flowing Luminous Particles)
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
  uniform float uLightTheme;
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

    vec3 baseCol = t < 0.62
      ? mix(c1, c2, t / 0.62)
      : mix(c2, c3, (t - 0.62) / 0.38);

    // Subtle internal right-to-left (<-) flowing optical caustic shimmer
    float waveA = sin(vWorldX * 5.2 + uTime * 3.1) * 0.5 + 0.5;
    float waveB = sin(vWorldX * 11.5 + uTime * 4.8 + vUv.x * 6.2831) * 0.5 + 0.5;
    float caustic = waveA * 0.6 + waveB * 0.4;

    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.2);

    // Sculpted internal highlight ridge along top of liquid core
    float topHighlight = smoothstep(0.25, 0.92, N.y) * mix(0.42, 0.22, uLightTheme);

    // Bright pearl boost right near leading meniscus tip (restrained in light mode so bar stays rich sapphire)
    float tipBoost = smoothstep(0.76, 1.0, t) * mix(0.48, 0.20, uLightTheme);
    float fresnelWeight = mix(0.55, 0.20, uLightTheme);
    float rimWhiteMix = mix(0.65, 0.30, uLightTheme);

    float hdrGain = mix(1.22, 0.86, uLightTheme);
    vec3 col = baseCol * (0.86 + caustic * 0.20 + topHighlight) * hdrGain;
    col += mix(c2, vec3(1.0), rimWhiteMix) * (fresnel * fresnelWeight + tipBoost);
    col += vec3(0.85, 0.95, 1.0) * (uImpactFlash * mix(0.42, 0.22, uLightTheme));

    gl_FragColor = vec4(col, 1.0);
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
   MAIN STAGE BUILDER
============================================================================ */

export function createStage3D(scene, bakedAssets) {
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

  let currentTheme = 'dark';
  let progressRatio = 0.72;
  let targetProgressRatio = 0.72;
  let finalHourTarget = 0.0;
  let finalHourSmooth = 0.0;
  let chargeGlowTarget = 0.0;
  let chargeGlowSmooth = 0.0;

  /* --------------------------------------------------------------------------
     1. Studio Horizon Floor + 3 Drifting 3D Optical Light Ribbons (z = -1.6)
  -------------------------------------------------------------------------- */
  const floorAlphaMap = track(createFloorAlphaMap(256));
  const softGlowMap = track(createSoftGlowMap(128));

  const floorGeo = track(new THREE.PlaneGeometry(52, 52));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x060910,
      roughness: 0.34,
      metalness: 0.12,
      alphaMap: floorAlphaMap,
      transparent: true,
      depthWrite: false,
      envMapIntensity: 0.85,
    })
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0.15, BAR_CONFIG.treeBaseY - 0.02, 0.0);
  floorMesh.receiveShadow = true;
  floorMesh.renderOrder = 0;
  group.add(floorMesh);

  // Subtle opaque shadow-catcher plane right under objects (low subtle opacity)
  const shadowMat = track(
    new THREE.ShadowMaterial({
      color: 0x050914,
      opacity: 0.32,
      transparent: true,
      depthWrite: false,
    })
  );
  const shadowFloorMesh = new THREE.Mesh(floorGeo, shadowMat);
  shadowFloorMesh.rotation.x = -Math.PI * 0.5;
  shadowFloorMesh.position.set(0.15, BAR_CONFIG.treeBaseY - 0.015, 0.0);
  shadowFloorMesh.receiveShadow = true;
  shadowFloorMesh.renderOrder = 1;
  group.add(shadowFloorMesh);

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
      radius: 0.041,
      darkColor: 0x2997ff,
      lightColor: 0x5aaeff,
      darkIntensity: 1.15,
      lightIntensity: 0.44,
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
      radius: 0.028,
      darkColor: 0x74d8ff,
      lightColor: 0x8cc8ff,
      darkIntensity: 1.00,
      lightIntensity: 0.38,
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
      radius: 0.022,
      darkColor: 0x7d6bff,
      lightColor: 0xaab4ff,
      darkIntensity: 0.86,
      lightIntensity: 0.30,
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
    // Opaque emissive ribbon so Three.js's transmission pass genuinely refracts it through the Liquid Glass bar!
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: cfg.darkColor,
        emissive: cfg.darkColor,
        emissiveIntensity: cfg.darkIntensity,
        roughness: 0.2,
        metalness: 0.1,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    ribbonGroup.add(mesh);
    ribbons.push({ mesh, mat, cfg, baseY: 0 });
  }

  /* --------------------------------------------------------------------------
     2. 3D Sculpted Liquid Glass Countdown Clock (y = BAR_CONFIG.clockY = 1.48)
  -------------------------------------------------------------------------- */
  const barCenterX = (BAR_CONFIG.barLeftX + BAR_CONFIG.barRightX) * 0.5; // -0.40
  const clockGroup = new THREE.Group();
  clockGroup.position.set(barCenterX, BAR_CONFIG.clockY, 0.0);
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

  // Aligns HH:MM:SS cleanly above barLeftX..barRightX (-3.55..+2.75) with crisp spacing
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

  /* --------------------------------------------------------------------------
     3. 3D Thick-Walled Liquid Glass Progress Capsule + Liquid Core + Meniscus
        + 120 Leftward-Flowing Particles + Pooled Caustic Shockwave Rings
  -------------------------------------------------------------------------- */
  const barGroup = new THREE.Group();
  barGroup.position.set(barCenterX, BAR_CONFIG.centerY, 0.0);
  group.add(barGroup);

  const barBounceGroup = new THREE.Group();
  barGroup.add(barBounceGroup);

  const barR = BAR_CONFIG.radius; // 0.24
  const barW = BAR_CONFIG.barWidth; // 6.30
  const capsuleCylLen = Math.max(0.1, barW - barR * 2); // 5.82

  // 3A. Outer Thick-Walled Clear Crystal Capsule Shell
  const outerBarGeo = track(new THREE.CapsuleGeometry(barR, capsuleCylLen, 20, 40));
  outerBarGeo.rotateZ(-Math.PI * 0.5);
  const outerBarMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transmission: 0.86,
      thickness: 0.65,
      ior: 1.48,
      roughness: 0.06,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      attenuationColor: new THREE.Color(0xcdeaff),
      attenuationDistance: 2.8,
      envMapIntensity: 1.65,
      depthWrite: false, // Allows internal glowing particles to shine crisply inside the glass wall
    })
  );
  const outerBarMesh = new THREE.Mesh(outerBarGeo, outerBarMat);
  outerBarMesh.castShadow = true;
  outerBarMesh.receiveShadow = true;
  outerBarMesh.renderOrder = 4;
  barBounceGroup.add(outerBarMesh);

  // Subtle recessed inner dark/silver glass track floor so empty right section reads crisply
  const innerTrackR = barR * 0.72;
  const innerTrackLen = Math.max(0.1, barW - barR * 2.15);
  const innerTrackGeo = track(new THREE.CapsuleGeometry(innerTrackR, innerTrackLen, 12, 24));
  innerTrackGeo.rotateZ(-Math.PI * 0.5);
  const innerTrackMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1526,
      roughness: 0.28,
      metalness: 0.15,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );
  const innerTrackMesh = new THREE.Mesh(innerTrackGeo, innerTrackMat);
  innerTrackMesh.renderOrder = 1;
  barBounceGroup.add(innerTrackMesh);

  // Crisp Top Specular Glass Rim Strip along the crest of the Liquid Glass capsule
  const rimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-capsuleCylLen * 0.5, barR * 0.76, barR * 0.58),
    new THREE.Vector3(0, barR * 0.79, barR * 0.60),
    new THREE.Vector3(capsuleCylLen * 0.5, barR * 0.76, barR * 0.58),
  ]);
  const rimGeo = track(new THREE.TubeGeometry(rimCurve, 44, 0.011, 8, false));
  const rimMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xeaf6ff,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.renderOrder = 6;
  barBounceGroup.add(rimMesh);

  // 3B. Inner Luminous Liquid Fill Core (Opaque -> Refracted by Outer Glass Capsule!)
  // Built as unit-length cylinder + left cap anchored cleanly at x = -barW/2 + 0.06
  const liquidR = barR * 0.67; // 0.1608
  const liquidLeftLocalX = -barW * 0.5 + barR * 0.78;
  const liquidMaxLen = barW - barR * 1.56;

  const liquidUniforms = {
    uTime: { value: 0 },
    uFinalHour: { value: 0 },
    uLightTheme: { value: 0 },
    uImpactFlash: { value: 0 },
    uFillStartX: { value: barCenterX + liquidLeftLocalX },
    uFillLen: { value: Math.max(0.06, liquidMaxLen * progressRatio) },
    uColorA: { value: new THREE.Color(0x0a84ff) },
    uColorB: { value: new THREE.Color(0x5ac8fa) },
    uColorC: { value: new THREE.Color(0xe5f6ff) },
    uFinalA: { value: new THREE.Color(0xff375f) },
    uFinalB: { value: new THREE.Color(0xff7a59) },
    uFinalC: { value: new THREE.Color(0xbf5af2) },
  };
  const liquidMat = track(
    new THREE.ShaderMaterial({
      vertexShader: LIQUID_VERT,
      fragmentShader: LIQUID_FRAG,
      uniforms: liquidUniforms,
    })
  );

  // Unit horizontal cylinder from x=0..1 so scaling .scale.x stretches smoothly with zero reallocation
  const liquidCylGeo = track(new THREE.CylinderGeometry(liquidR, liquidR, 1.0, 28, 1, false));
  liquidCylGeo.translate(0, 0.5, 0); // local Y in [0, 1] -> after rotateZ(-PI/2), local X in [0, 1]!
  liquidCylGeo.rotateZ(-Math.PI * 0.5);

  const liquidFillMesh = new THREE.Mesh(liquidCylGeo, liquidMat);
  liquidFillMesh.position.set(liquidLeftLocalX, 0, 0);
  liquidFillMesh.scale.set(Math.max(0.05, liquidMaxLen * progressRatio), 1, 1);
  barBounceGroup.add(liquidFillMesh);

  // Smooth rounded left end-cap dome of the liquid core
  const liquidCapGeo = track(new THREE.SphereGeometry(liquidR, 24, 16));
  const liquidLeftCapMesh = new THREE.Mesh(liquidCapGeo, liquidMat);
  liquidLeftCapMesh.position.set(liquidLeftLocalX, 0, 0);
  barBounceGroup.add(liquidLeftCapMesh);

  // 3C. Glowing Frosted-White 3D Meniscus Orb anchored at the leading edge
  const meniscusGroup = new THREE.Group();
  meniscusGroup.position.set(liquidLeftLocalX + liquidMaxLen * progressRatio, 0, 0);
  barBounceGroup.add(meniscusGroup);

  const meniscusGeo = track(new THREE.SphereGeometry(liquidR * 1.12, 28, 20));
  const meniscusMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0xdff5ff,
      emissiveIntensity: 1.55,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );
  const meniscusOrb = new THREE.Mesh(meniscusGeo, meniscusMat);
  meniscusGroup.add(meniscusOrb);

  const meniscusHaloMat = track(
    new THREE.SpriteMaterial({
      map: softGlowMap,
      color: 0x8be2ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const meniscusHalo = new THREE.Sprite(meniscusHaloMat);
  meniscusHalo.scale.set(0.86, 0.86, 1.0);
  meniscusHalo.renderOrder = 5;
  meniscusGroup.add(meniscusHalo);

  // 3D. 120 Pooled Leftward-Flowing (<-) 3D Luminous Particles inside filled volume
  const pPosArr = new Float32Array(PARTICLE_COUNT * 3);
  const pAlphaArr = new Float32Array(PARTICLE_COUNT);
  const pSizeArr = new Float32Array(PARTICLE_COUNT);

  const pNormX = new Float32Array(PARTICLE_COUNT);
  const pOffY = new Float32Array(PARTICLE_COUNT);
  const pOffZ = new Float32Array(PARTICLE_COUNT);
  const pSpeed = new Float32Array(PARTICLE_COUNT);
  const pPhase = new Float32Array(PARTICLE_COUNT);

  // Deterministic pseudo-random init so first frame looks balanced & lush
  let pSeed = 1337;
  const nextRand = () => {
    pSeed = (pSeed * 1664525 + 1013904223) >>> 0;
    return pSeed / 4294967296;
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    pNormX[i] = nextRand(); // 0 (left end) .. 1 (meniscus right tip)
    const ang = (nextRand() * 2 - 1) * 1.15; // spread across front inner liquid arc
    const r = liquidR * (0.35 + nextRand() * 0.72);
    pOffY[i] = Math.sin(ang) * r * 0.78;
    // Place in luminous front band inside outer crystal wall (0.165..0.215) so never depth-occluded by liquid core
    pOffZ[i] = liquidR + 0.008 + nextRand() * (barR - liquidR - 0.025);
    pSpeed[i] = 0.08 + nextRand() * 0.16; // normalized leftward velocity
    pPhase[i] = nextRand() * Math.PI * 2;
    pSizeArr[i] = 0.048 + nextRand() * 0.072;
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
    uTint: { value: new THREE.Color(0xe6f8ff) },
    uPixelRatio: { value: 1.0 },
    uOpacityScale: { value: 0.92 },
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
  particlesMesh.renderOrder = 5;
  barBounceGroup.add(particlesMesh);

  // 3E. Pooled Expanding Luminous Caustic Ring Waves along the glass bar on impact
  const causticBandGeo = track(new THREE.TorusGeometry(barR + 0.004, 0.007, 10, 32));
  causticBandGeo.rotateY(Math.PI * 0.5); // Wraps delicately around the horizontal bar tube!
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
     4. 3D Sculpted Cupertino Liquid Glass Miniature Apple Tree
        at (BAR_CONFIG.treeX = 3.78, BAR_CONFIG.treeBaseY = -1.04)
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

  // Swaying upper tree hierarchy (trunk + branches + canopy + 6 hanging apples)
  const treeSwayGroup = new THREE.Group();
  treeSwayGroup.position.set(0, 0.10, 0);
  treeGroup.add(treeSwayGroup);

  // 4C. Sleek Tapered Brushed-Titanium Sculpted Trunk & Curved Forks
  const trunkProfile = [
    new THREE.Vector2(0.165, 0.0),
    new THREE.Vector2(0.132, 0.12),
    new THREE.Vector2(0.098, 0.32),
    new THREE.Vector2(0.082, 0.58),
    new THREE.Vector2(0.078, 0.84),
    new THREE.Vector2(0.092, 1.04),
    new THREE.Vector2(0.045, 1.16),
    new THREE.Vector2(0.002, 1.18),
  ];
  const trunkGeo = track(new THREE.LatheGeometry(trunkProfile, 28));
  trunkGeo.computeVertexNormals();
  const trunkMesh = new THREE.Mesh(trunkGeo, titaniumMat);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  treeSwayGroup.add(trunkMesh);
  treeHitMeshes.push(trunkMesh);

  // 3 Curved Organic Branch Forks arching gracefully into the canopy
  const branchSpecs = [
    [
      [0.0, 0.78, 0.0],
      [-0.14, 0.98, 0.06],
      [-0.34, 1.22, 0.10],
    ],
    [
      [0.0, 0.82, 0.0],
      [0.16, 1.02, -0.05],
      [0.36, 1.24, -0.08],
    ],
    [
      [0.0, 0.88, 0.0],
      [0.02, 1.14, 0.14],
      [-0.04, 1.38, 0.22],
    ],
  ];
  for (let i = 0; i < branchSpecs.length; i++) {
    const pts = branchSpecs[i].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts);
    const bGeo = track(new THREE.TubeGeometry(curve, 14, 0.042, 12, false));
    const bMesh = new THREE.Mesh(bGeo, titaniumMat);
    bMesh.castShadow = true;
    treeSwayGroup.add(bMesh);
    treeHitMeshes.push(bMesh);
  }

  // Cute Translucent Glass Sprout Leaf on the trunk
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
  sproutLeafMesh.position.set(0.075, 0.44, 0.05);
  sproutLeafMesh.rotation.set(0.18, 0.25, 0.42);
  sproutLeafMesh.scale.setScalar(0.36);
  treeSwayGroup.add(sproutLeafMesh);

  // 4D. Plush Multi-Lobe Sculpted Translucent Emerald-Jade Liquid Glass Canopy
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 1.48, 0);
  treeSwayGroup.add(canopyGroup);

  const canopyGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x2fd66c,
      attenuationColor: new THREE.Color(0x0c7a38),
      attenuationDistance: 1.35,
      transmission: 0.62,
      thickness: 1.2,
      ior: 1.42,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.55,
      emissive: 0x0b4a22,
      emissiveIntensity: 0.28,
    })
  );

  // Warm inner jade subsurface luminescence core so canopy glows like sunlit Cupertino art glass
  const canopyInnerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26c760,
      emissive: 0x168f44,
      emissiveIntensity: 0.55,
      roughness: 0.42,
      metalness: 0.0,
    })
  );
  const canopyLobeGeo = track(new THREE.SphereGeometry(1.0, 32, 24));

  const innerCoreMesh = new THREE.Mesh(canopyLobeGeo, canopyInnerMat);
  innerCoreMesh.scale.set(0.46, 0.40, 0.42);
  innerCoreMesh.position.set(0, 0.02, -0.02);
  canopyGroup.add(innerCoreMesh);

  // 7 sculptural overlapping pillowy glass lobes (iconic miniature Apple Glass figurine!)
  const canopyLobes = [
    { pos: [0.0, 0.16, 0.0], scale: [0.56, 0.50, 0.52] },
    { pos: [-0.40, -0.04, 0.08], scale: [0.44, 0.39, 0.41] },
    { pos: [0.42, -0.02, 0.04], scale: [0.43, 0.38, 0.40] },
    { pos: [-0.22, 0.32, -0.10], scale: [0.39, 0.35, 0.38] },
    { pos: [0.24, 0.30, 0.10], scale: [0.38, 0.34, 0.36] },
    { pos: [0.02, -0.14, 0.26], scale: [0.40, 0.33, 0.34] },
    { pos: [0.0, 0.02, -0.26], scale: [0.44, 0.38, 0.36] },
  ];

  for (let i = 0; i < canopyLobes.length; i++) {
    const l = canopyLobes[i];
    const lobeMesh = new THREE.Mesh(canopyLobeGeo, canopyGlassMat);
    lobeMesh.position.set(l.pos[0], l.pos[1], l.pos[2]);
    lobeMesh.scale.set(l.scale[0], l.scale[1], l.scale[2]);
    lobeMesh.castShadow = true;
    lobeMesh.receiveShadow = true;
    canopyGroup.add(lobeMesh);
    treeHitMeshes.push(lobeMesh);
  }

  // Invisible ergonomic hit-volume around full tree so mobile & desktop clicks always feel effortless
  const hitProxyGeo = track(new THREE.CapsuleGeometry(0.82, 1.35, 8, 16));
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
  hitProxyMesh.position.set(0, 1.18, 0.12);
  treeSwayGroup.add(hitProxyMesh);
  treeHitMeshes.push(hitProxyMesh);

  // 4E. 6 Hanging 3D Crystal Apples nestled visibly in the canopy
  const hangingMaterials = {
    ruby: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff2d55,
        emissive: 0x5c081b,
        emissiveIntensity: 0.38,
        transmission: 0.34,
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
        emissiveIntensity: 0.32,
        transmission: 0.42,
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
        emissiveIntensity: 0.38,
        transmission: 0.38,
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

  const budGeo = track(new THREE.SphereGeometry(0.065, 16, 12));
  const budMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.95,
    })
  );

  const treeSlotSpecs = [
    { pos: [-0.42, -0.06, 0.44], variant: 'ruby', rotZ: 0.16 },
    { pos: [0.36, 0.02, 0.42], variant: 'silver', rotZ: -0.14 },
    { pos: [-0.08, 0.28, 0.46], variant: 'ruby', rotZ: 0.06 },
    { pos: [0.16, -0.22, 0.48], variant: 'jade', rotZ: -0.10 },
    { pos: [-0.34, 0.24, 0.34], variant: 'silver', rotZ: 0.20 },
    { pos: [0.46, 0.22, 0.28], variant: 'ruby', rotZ: -0.18 },
  ];

  const treeSlots = [];
  const appleHangScale = 0.145;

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
    leafMesh.position.set(0.012, 0.135, 0.0);
    leafMesh.rotation.set(0.2, 0.3, 0.35);
    leafMesh.scale.setScalar(appleHangScale * 0.9);
    appleWrap.add(leafMesh);

    slotHolder.add(appleWrap);
    treeHitMeshes.push(appleMesh);

    // Tiny glowing white bud shown during regrowth transition
    const budMesh = new THREE.Mesh(budGeo, budMat);
    budMesh.visible = false;
    slotHolder.add(budMesh);

    treeSlots.push({
      index: i,
      variant: spec.variant,
      slotHolder,
      appleWrap,
      budMesh,
      state: 'ready', // 'ready' | 'delay' | 'regrow'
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

  /* --------------------------------------------------------------------------
     PUBLIC METHODS
  -------------------------------------------------------------------------- */

  function getCanopySpawnPos() {
    treeSwayGroup.updateWorldMatrix(true, false);
    _tmpWorldPos.set(-0.18, 1.56, 0.34);
    treeSwayGroup.localToWorld(_tmpWorldPos);
    return {
      x: _tmpWorldPos.x,
      y: _tmpWorldPos.y,
      z: _tmpWorldPos.z,
    };
  }

  function pickTreeSlot() {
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

    // All 6 slots regrowing during rapid tapping -> smoothly spawn right from canopy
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
    const sign = dir >= 0 ? 1 : -1;
    treeSwayVel += sign * 1.65;
    treeSquashVel += 1.45;
  }

  function impulseBar(strength = 1.0, impactX = 0, colorHex = '#5ac8fa') {
    const s = clamp(Number.isFinite(strength) ? strength : 1.0, 0.2, 3.2);
    barDipVel -= 1.35 * s;
    const localX = clamp(impactX - barCenterX, -barW * 0.48, barW * 0.48);
    barTiltVel += (-localX / (barW * 0.5)) * 0.42 * s;
    barImpactFlash = Math.min(1.0, barImpactFlash + 0.55 * s);

    // Activate next pooled expanding luminous caustic ring wave
    const wave = causticPool[nextCausticIdx];
    nextCausticIdx = (nextCausticIdx + 1) % CAUSTIC_POOL_SIZE;
    wave.active = true;
    wave.age = 0;
    wave.duration = 0.38 + Math.min(0.08, s * 0.03);
    wave.originX = localX;
    wave.strength = s;
    _tmpColor.set(colorHex || '#5ac8fa');
    wave.bandMat.color.copy(_tmpColor);
    wave.bandMat.opacity = currentTheme === 'light' ? 0.26 : 0.34;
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
  }

  function updateCountdownDigits(state) {
    if (!state) return;
    const str = `${state.hStr || '00'}${state.mStr || '00'}${state.sStr || '00'}`;
    for (let i = 0; i < 6; i++) {
      const ch = str[i] || '0';
      if (digitChars[i] !== ch) {
        digitChars[i] = ch;
        const nextGeo = bakedAssets.digitGeometries[ch] || bakedAssets.digitGeometries['0'];
        digitSlots[i].mesh.geometry = nextGeo;
        // Tactile 3D spring lift & micro tilt on changed digit
        digitLiftVel[i] += 1.65;
        digitTiltVel[i] += 3.2;
      }
    }
    const dim = !state.isReached && (state.secs % 2 === 1);
    colonTargetDim = dim ? 1.0 : 0.0;
  }

  function updateProgress(ratio, isFinalHour = false) {
    targetProgressRatio = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
    finalHourTarget = isFinalHour ? 1.0 : 0.0;
  }

  function setTheme(themeName) {
    const isLight = themeName === 'light';
    currentTheme = isLight ? 'light' : 'dark';

    if (isLight) {
      // Gallery Alabaster Light (#F5F5F7) Look-Dev Calibration
      floorMat.color.setHex(0xeef0f5);
      floorMat.roughness = 0.48;
      floorMat.metalness = 0.03;
      floorMat.envMapIntensity = 0.65;
      shadowMat.color.setHex(0x1b2434);
      shadowMat.opacity = 0.16;

      // High-contrast sculpted Space-Black Titanium digits on light gallery canvas
      digitMat.color.setHex(0x1c1e24);
      digitMat.metalness = 0.62;
      digitMat.roughness = 0.22;
      digitMat.clearcoat = 1.0;
      digitMat.clearcoatRoughness = 0.08;
      digitMat.envMapIntensity = 1.18;
      digitMat.emissive.setHex(0x000000);
      digitMat.emissiveIntensity = 0.0;

      colonMat.color.setHex(0x0071e3);
      colonMat.emissive.setHex(0x0a84ff);
      colonMat.emissiveIntensity = 0.45;

      // Crystal-clear optical glass capsule over rich vivid Apple Sapphire liquid on #F5F5F7
      outerBarMat.color.setHex(0xffffff);
      outerBarMat.transmission = 0.92;
      outerBarMat.attenuationColor.setHex(0x6cb4ff);
      outerBarMat.attenuationDistance = 1.8;
      outerBarMat.envMapIntensity = 0.95;
      innerTrackMat.color.setHex(0x64748b);
      innerTrackMat.opacity = 0.34;
      rimMat.color.setHex(0xffffff);
      rimMat.opacity = 0.48;

      liquidUniforms.uLightTheme.value = 1.0;
      liquidUniforms.uColorA.value.setHex(0x0047b3);
      liquidUniforms.uColorB.value.setHex(0x0071e3);
      liquidUniforms.uColorC.value.setHex(0x38a3ff);

      meniscusMat.emissive.setHex(0x78c8ff);
      meniscusMat.emissiveIntensity = 0.72;
      meniscusHaloMat.color.setHex(0x0071e3);
      meniscusHaloMat.opacity = 0.34;

      particleUniforms.uTint.value.setHex(0xffffff);
      particleUniforms.uOpacityScale.value = 0.95;

      // Plinth, titanium trunk & jewel-saturated canopy/hanging apples in Light mode
      plinthMat.color.setHex(0xffffff);
      plinthMat.transmission = 0.78;
      plinthMat.envMapIntensity = 0.95;
      titaniumMat.color.setHex(0x687282);
      titaniumMat.envMapIntensity = 1.05;

      canopyGlassMat.color.setHex(0x1cb854);
      canopyGlassMat.transmission = 0.42;
      canopyGlassMat.emissive.setHex(0x073618);
      canopyGlassMat.emissiveIntensity = 0.14;
      canopyInnerMat.emissiveIntensity = 0.28;

      hangingMaterials.ruby.transmission = 0.20;
      hangingMaterials.ruby.color.setHex(0xe61945);
      hangingMaterials.silver.transmission = 0.24;
      hangingMaterials.silver.color.setHex(0x94c2ec);
      hangingMaterials.jade.transmission = 0.22;
      hangingMaterials.jade.color.setHex(0x16b34a);

      for (let i = 0; i < ribbons.length; i++) {
        const r = ribbons[i];
        r.mat.color.setHex(r.cfg.lightColor);
        r.mat.emissive.setHex(r.cfg.lightColor);
        r.mat.emissiveIntensity = r.cfg.lightIntensity;
      }
    } else {
      // Obsidian Pro Studio Dark (#000000) Look-Dev Calibration
      floorMat.color.setHex(0x060910);
      floorMat.roughness = 0.34;
      floorMat.metalness = 0.12;
      floorMat.envMapIntensity = 0.85;
      shadowMat.color.setHex(0x03060d);
      shadowMat.opacity = 0.36;

      // Gleaming Titanium-Silver Liquid Glass digits
      digitMat.color.setHex(0xeef5ff);
      digitMat.metalness = 0.72;
      digitMat.roughness = 0.15;
      digitMat.clearcoat = 1.0;
      digitMat.clearcoatRoughness = 0.05;
      digitMat.envMapIntensity = 1.55;
      digitMat.emissive.setHex(0x1b304e);
      digitMat.emissiveIntensity = 0.26;

      colonMat.color.setHex(0x9fd8ff);
      colonMat.emissive.setHex(0x3ea8ff);
      colonMat.emissiveIntensity = 0.95;

      outerBarMat.color.setHex(0xffffff);
      outerBarMat.transmission = 0.86;
      outerBarMat.attenuationColor.setHex(0xcdeaff);
      outerBarMat.attenuationDistance = 2.8;
      outerBarMat.envMapIntensity = 1.65;
      innerTrackMat.color.setHex(0x0d1526);
      innerTrackMat.opacity = 0.24;
      rimMat.color.setHex(0xeaf6ff);
      rimMat.opacity = 0.44;

      liquidUniforms.uLightTheme.value = 0.0;
      liquidUniforms.uColorA.value.setHex(0x0a84ff);
      liquidUniforms.uColorB.value.setHex(0x5ac8fa);
      liquidUniforms.uColorC.value.setHex(0xe5f6ff);

      meniscusMat.emissive.setHex(0xdff5ff);
      meniscusMat.emissiveIntensity = 1.55;
      meniscusHaloMat.color.setHex(0x8be2ff);
      meniscusHaloMat.opacity = 0.72;

      particleUniforms.uTint.value.setHex(0xe6f8ff);
      particleUniforms.uOpacityScale.value = 0.92;

      plinthMat.color.setHex(0xeaf4ff);
      plinthMat.transmission = 0.72;
      plinthMat.envMapIntensity = 1.45;
      titaniumMat.color.setHex(0xbac6d6);
      titaniumMat.envMapIntensity = 1.35;

      canopyGlassMat.color.setHex(0x2fd66c);
      canopyGlassMat.transmission = 0.62;
      canopyGlassMat.emissive.setHex(0x0b4a22);
      canopyGlassMat.emissiveIntensity = 0.28;
      canopyInnerMat.emissiveIntensity = 0.55;

      hangingMaterials.ruby.transmission = 0.34;
      hangingMaterials.ruby.color.setHex(0xff2d55);
      hangingMaterials.silver.transmission = 0.42;
      hangingMaterials.silver.color.setHex(0xdcf0ff);
      hangingMaterials.jade.transmission = 0.38;
      hangingMaterials.jade.color.setHex(0x34e068);

      for (let i = 0; i < ribbons.length; i++) {
        const r = ribbons[i];
        r.mat.color.setHex(r.cfg.darkColor);
        r.mat.emissive.setHex(r.cfg.darkColor);
        r.mat.emissiveIntensity = r.cfg.darkIntensity;
      }
    }
  }

  /* --------------------------------------------------------------------------
     HOT LOOP UPDATE (ZERO allocations!)
  -------------------------------------------------------------------------- */
  function update(dt, nowSec, timeScale = 1.0) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.05);
    const scaledDt = safeDt * clamp(Number.isFinite(timeScale) ? timeScale : 1.0, 0.02, 2.0);
    const tSec = Number.isFinite(nowSec) ? nowSec : 0;

    // 1. Drift optical light ribbons smoothly behind the Liquid Glass capsule
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i];
      r.mesh.position.y = Math.sin(tSec * r.cfg.speed + r.cfg.phase) * r.cfg.ampY;
      r.mesh.rotation.z = Math.cos(tSec * r.cfg.speed * 0.7 + r.cfg.phase) * 0.025;
    }

    // 2. Smooth 3D clock digit tick springs & colon pulse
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
    const baseColonEmissive = currentTheme === 'light' ? 0.45 : 0.95;
    colonMat.emissiveIntensity = baseColonEmissive * (1.0 - colonSmoothDim * 0.62);
    const colonScale = digitScale * (1.0 - colonSmoothDim * 0.05);
    colonMeshes[0].scale.setScalar(colonScale);
    colonMeshes[1].scale.setScalar(colonScale);

    // 3. Liquid Glass Progress Bar fill, meniscus & spring dip
    progressRatio += (targetProgressRatio - progressRatio) * Math.min(1, safeDt * 6.5);
    finalHourSmooth += (finalHourTarget - finalHourSmooth) * Math.min(1, safeDt * 3.5);
    barImpactFlash = Math.max(0, barImpactFlash - safeDt * 2.8);

    const filledLen = Math.max(0.06, liquidMaxLen * progressRatio);
    liquidFillMesh.scale.x = filledLen;
    meniscusGroup.position.x = liquidLeftLocalX + filledLen;

    const meniscusPulse = 1.0 + Math.sin(tSec * 3.2) * 0.04;
    meniscusOrb.scale.setScalar(meniscusPulse);
    meniscusHalo.scale.set(0.84 * meniscusPulse, 0.84 * meniscusPulse, 1.0);

    liquidUniforms.uTime.value = tSec;
    liquidUniforms.uFinalHour.value = finalHourSmooth;
    liquidUniforms.uImpactFlash.value = barImpactFlash;
    liquidUniforms.uFillLen.value = filledLen;

    // Bar cushion spring
    const barAccY = -165.0 * barDipY - 14.5 * barDipVel;
    barDipVel += barAccY * scaledDt;
    barDipY += barDipVel * scaledDt;

    const barAccR = -140.0 * barTiltZ - 13.0 * barTiltVel;
    barTiltVel += barAccR * scaledDt;
    barTiltZ += barTiltVel * scaledDt;

    barBounceGroup.position.y = clamp(barDipY, -0.18, 0.14);
    barBounceGroup.rotation.z = clamp(barTiltZ, -0.045, 0.045);

    // 4. 120 Pooled Leftward-Flowing (<-) Luminous Particles inside filled glass capsule
    const fillSpan = Math.max(0.18, filledLen);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      // Strictly RIGHT -> LEFT flow (pNormX decreases!)
      let nx = pNormX[i] - pSpeed[i] * scaledDt;
      if (nx < 0.0) {
        nx = 0.94 + (pPhase[i] * 0.0095) % 0.06;
      }
      pNormX[i] = nx;

      const lx = liquidLeftLocalX + nx * fillSpan;
      const ly = pOffY[i] + Math.sin(tSec * 2.2 + pPhase[i]) * 0.014;
      const lz = pOffZ[i];

      const i3 = i * 3;
      pPosArr[i3] = lx;
      pPosArr[i3 + 1] = ly;
      pPosArr[i3 + 2] = lz;

      // Smoothly emerge from meniscus orb (nx ~ 1) and fade cleanly at left end-cap (nx ~ 0)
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
      w.bandMat.opacity = fade * (currentTheme === 'light' ? 0.26 : 0.34);
      const ringScale = 1.0 + easeOut * (1.65 + w.strength * 0.55);
      w.topRing.scale.setScalar(ringScale);
    }

    // 6. 3D Apple Tree Sway, Golden Charge Ring & Hanging Apple Regrowth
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
      chargeDiscMat.opacity = chargeGlowSmooth * (currentTheme === 'light' ? 0.34 : 0.52);
    } else {
      chargeRingMesh.visible = false;
      chargeDiscMesh.visible = false;
    }

    // Subtle idle breeze + impact spring + long-press charge anticipation tremor
    const breeze = Math.sin(tSec * 1.25) * 0.016;
    const chargeTremor = chargeGlowSmooth > 0.05 ? Math.sin(tSec * 36.0) * 0.018 * chargeGlowSmooth : 0.0;

    const swayAcc = -95.0 * treeSwayAngle - 10.5 * treeSwayVel;
    treeSwayVel += swayAcc * scaledDt;
    treeSwayAngle += treeSwayVel * scaledDt;

    const squashAcc = -135.0 * treeSquash - 12.0 * treeSquashVel;
    treeSquashVel += squashAcc * scaledDt;
    treeSquash += treeSquashVel * scaledDt;

    treeSwayGroup.rotation.z = clamp(treeSwayAngle + breeze + chargeTremor, -0.26, 0.26);
    const sy = 1.0 + clamp(treeSquash * 0.06, -0.09, 0.11);
    const sxz = 1.0 / Math.sqrt(Math.max(0.75, sy));
    treeSwayGroup.scale.set(sxz, sy, sxz);

    // Update 6 hanging crystal apple slots (idle gentle sway + 1.1s delay -> glowing bud -> spring pop)
    for (let i = 0; i < treeSlots.length; i++) {
      const slot = treeSlots[i];
      if (slot.state === 'ready') {
        slot.appleWrap.rotation.z = Math.sin(tSec * 1.8 + slot.phase) * 0.055;
      } else if (slot.state === 'delay') {
        slot.timer -= scaledDt;
        // Show cute glowing white bud during the final 0.35s before pop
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

  // Initialize default dark theme cleanly
  setTheme('dark');

  function dispose() {
    scene.remove(group);
    for (let i = 0; i < disposables.length; i++) {
      disposables[i].dispose();
    }
  }

  return {
    group,
    treeHitMeshes,
    barGroup,
    pickTreeSlot,
    getCanopySpawnPos,
    impulseTree,
    impulseBar,
    setChargeGlow,
    updateCountdownDigits,
    updateProgress,
    setTheme,
    update,
    dispose,
  };
}
