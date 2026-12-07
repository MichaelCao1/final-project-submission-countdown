import * as THREE from 'three';
import {
  MAX_APPLES,
  MAX_HALVES,
  TAP_SPLIT_CHANCE,
  BULLET_TIME_DURATION,
  BULLET_TIME_SCALE,
  GIANT_CHUNK_MIN,
  GIANT_CHUNK_MAX,
  BAR_CONFIG,
  rollTreeDrop,
  computeComboTier,
  planEvictions,
  computeLaunchVelocity,
  clampZoom,
  clampOrbit,
} from './countdown_math.js';

/**
 * 3D Cupertino Liquid Glass Apple Physics, Direct Manipulation &
 * Fruit Ninja Giant Apple Bullet-Time Frenzy Engine.
 *
 * IRON RULES:
 * - ZERO per-frame allocations inside `update()` or event handlers.
 * - Smooth sculpted vertex normals everywhere (no faceted shading).
 * - Full Desktop Mouse + Mobile Multi-Touch parity (click/tap, long-press charge,
 *   1:1 drag & velocity-handoff flick, 2-finger pinch + wheel zoom, bounded orbit).
 */

const GRAVITY = -13.5;
const GIANT_ARC_GRAVITY = -9.18;
const REGULAR_RADIUS = 0.23;
const GIANT_RADIUS = 0.44;
const HALF_RADIUS = 0.175;
const HALF_VISUAL_SCALE = 0.23;
const WEDGE_RADIUS = 0.245;
const WEDGE_VISUAL_SCALE = 0.35;

const WHOLE_POOL_SIZE = 36; // MAX_APPLES (24) + retiring headroom
const SLICE_POOL_SIZE = 24; // MAX_HALVES (10) + retiring headroom
const GIANT_HALO_POOL_SIZE = 4;
const SPARK_POOL_SIZE = 140;
const SLASH_POOL_SIZE = 12;
const SHOCKWAVE_POOL_SIZE = 8;
const TRAIL_MAX_POINTS = 24;

const LONG_PRESS_MS = 380;
const TAP_MAX_MS = 260;
const TAP_MAX_PX = 6;
const SWIPE_REARM_MS = 45;
const GIANT_POST_LAND_SLICE_WINDOW = 1.5;

const FLOOR_Y = BAR_CONFIG.treeBaseY - 0.02;
const Z_LIMIT = 0.14;
const STAGE_MIN_X = -5.1;
const STAGE_MAX_X = 4.9;

const VARIANT_CAUSTIC_HEX = Object.freeze({
  ruby: 0xff375f,
  silver: 0x8cd2ff,
  jade: 0x30d158,
  giant: 0xffc83d,
});

const VARIANT_WAVE_HEX = Object.freeze({
  ruby: '#ff5277',
  silver: '#a8dcff',
  jade: '#44e574',
  giant: '#ffd60a',
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function createCausticDiscTexture(size = 128) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  // Soft glowing core + subtle optical Liquid Glass refraction ring
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.58)');
  grad.addColorStop(0.52, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.68, 'rgba(255, 255, 255, 0.42)');
  grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.12)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSoftHaloTexture(size = 128) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  const grad = ctx.createRadialGradient(c, c, c * 0.1, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.35, 'rgba(255, 232, 160, 0.42)');
  grad.addColorStop(0.72, 'rgba(255, 190, 64, 0.12)');
  grad.addColorStop(1.0, 'rgba(255, 180, 40, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a sleek tapered luminous crescent slash geometry centered at origin,
 * oriented along the X axis (length ~ 1.8, needle tips at both ends).
 */
function buildSlashArcGeometry(segs = 20) {
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0..1
    const s = u * 2 - 1; // -1..1
    const x = s * 0.92;
    const archY = (1 - s * s) * 0.14; // graceful katana arc curvature
    const taper = Math.sin(u * Math.PI);
    const halfW = 0.052 * taper * Math.sqrt(Math.max(0.0001, taper));

    const vi = i * 2;
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = archY + halfW;
    positions[vi * 3 + 2] = 0;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 1;

    positions[(vi + 1) * 3] = x;
    positions[(vi + 1) * 3 + 1] = archY - halfW;
    positions[(vi + 1) * 3 + 2] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 0;

    if (i < segs) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/* ============================================================================
   CUSTOM SHADERS (3D Luminous Blade Ribbon & Pooled Crystal Sparks)
============================================================================ */

const BLADE_VERT = /* glsl */ `
  attribute float aEdge;
  attribute float aLife;
  varying float vEdge;
  varying float vLife;

  void main() {
    vEdge = aEdge;
    vLife = aLife;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BLADE_FRAG = /* glsl */ `
  uniform vec3 uOuterColor;
  uniform vec3 uCoreColor;
  uniform float uIntensity;
  varying float vEdge;
  varying float vLife;

  void main() {
    float dist = abs(vEdge);
    float core = smoothstep(0.52, 0.0, dist);
    float edgeGlow = smoothstep(1.0, 0.08, dist);
    float alpha = edgeGlow * vLife * uIntensity;
    if (alpha < 0.01) discard;
    vec3 col = mix(uOuterColor, uCoreColor, core * 0.88 + 0.12) * (1.25 + core * 1.15);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 340.0) / dist, 1.5, 48.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SPARK_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacityScale;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vAlpha * uOpacityScale;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(tex.rgb * vColor * 1.35, alpha);
  }
`;

/* ============================================================================
   MAIN FACTORY
============================================================================ */

export function createApplePhysics({
  scene,
  camera,
  domElement,
  stage3D,
  bakedAssets,
  callbacks = {},
}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };

  const rootGroup = new THREE.Group();
  rootGroup.name = 'ApplePhysics3D';
  scene.add(rootGroup);

  const cbCountChange = typeof callbacks.onCountChange === 'function' ? callbacks.onCountChange : null;
  const cbComboChange = typeof callbacks.onComboChange === 'function' ? callbacks.onComboChange : null;
  const cbBulletTimeChange =
    typeof callbacks.onBulletTimeChange === 'function' ? callbacks.onBulletTimeChange : null;
  const cbSfx = typeof callbacks.onSfx === 'function' ? callbacks.onSfx : null;

  const emitSfx = (event, data) => {
    if (cbSfx) cbSfx(event, data);
  };

  /* --------------------------------------------------------------------------
     PRE-ALLOCATED SCRATCH OBJECTS (STRICTLY ZERO PER-FRAME ALLOCATIONS!)
  -------------------------------------------------------------------------- */
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _bladePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.4);
  const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const _giantPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const _planeNormal = new THREE.Vector3(0, 0, 1);
  const _tmpVecA = new THREE.Vector3();
  const _tmpVecB = new THREE.Vector3();
  const _tmpVecC = new THREE.Vector3();
  const _tmpProj = new THREE.Vector3();
  const _camTarget = new THREE.Vector3();
  const _camOffset = new THREE.Vector3();
  const _tmpColor = new THREE.Color();
  const _giantBaseEmissive = new THREE.Color(0x8f2208);
  const _giantPulseEmissive = new THREE.Color(0xffd60a);
  const _giantLightEmissive = new THREE.Color(0x5a1806);
  const _fallbackBasePos = new THREE.Vector3(0, 0.55, 11.4);
  const _fallbackBaseTarget = new THREE.Vector3(0.2, 0.18, 0);

  // Pre-allocated collision body pointer array (avoids concat/allocation per frame!)
  const _activeBodies = [];

  /* --------------------------------------------------------------------------
     MATERIALS (Cupertino Liquid Glass Ruby, Pearl-Silver, Jade, Giant Gold-Ruby)
  -------------------------------------------------------------------------- */
  const causticTex = track(createCausticDiscTexture(128));
  const softHaloTex = track(createSoftHaloTexture(128));

  const appleMaterials = {
    ruby: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff375f,
        attenuationColor: new THREE.Color(0xc2002f),
        attenuationDistance: 0.72,
        emissive: new THREE.Color(0x5c061a),
        emissiveIntensity: 0.32,
        transmission: 0.44,
        thickness: 0.85,
        ior: 1.5,
        roughness: 0.06,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.75,
      })
    ),
    silver: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xd8eeff,
        attenuationColor: new THREE.Color(0x7cb8e8),
        attenuationDistance: 1.1,
        emissive: new THREE.Color(0x1d3b5c),
        emissiveIntensity: 0.24,
        transmission: 0.5,
        thickness: 0.8,
        ior: 1.52,
        roughness: 0.05,
        metalness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.025,
        envMapIntensity: 1.9,
      })
    ),
    jade: track(
      new THREE.MeshPhysicalMaterial({
        color: 0x30d158,
        attenuationColor: new THREE.Color(0x0b6e2c),
        attenuationDistance: 0.85,
        emissive: new THREE.Color(0x0a4a1f),
        emissiveIntensity: 0.3,
        transmission: 0.46,
        thickness: 0.85,
        ior: 1.47,
        roughness: 0.07,
        metalness: 0.03,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        envMapIntensity: 1.7,
      })
    ),
    giant: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff3b5c,
        attenuationColor: new THREE.Color(0xff9f0a),
        attenuationDistance: 0.95,
        emissive: new THREE.Color(0x8f2208),
        emissiveIntensity: 0.48,
        transmission: 0.38,
        thickness: 1.35,
        ior: 1.54,
        roughness: 0.05,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        sheen: 1.0,
        sheenColor: new THREE.Color(0xffd60a),
        sheenRoughness: 0.24,
        envMapIntensity: 2.1,
      })
    ),
  };

  const leafMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x34e06e,
      emissive: new THREE.Color(0x0d5224),
      emissiveIntensity: 0.28,
      transmission: 0.38,
      thickness: 0.25,
      ior: 1.42,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.4,
      side: THREE.DoubleSide,
    })
  );

  const stemMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xaab4c2,
      metalness: 0.78,
      roughness: 0.26,
      roughnessMap: bakedAssets.titaniumRoughTex,
      normalMap: bakedAssets.titaniumNormalTex,
      normalScale: new THREE.Vector2(0.22, 0.22),
      clearcoat: 0.6,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    })
  );

  const fleshMat = track(
    new THREE.MeshPhysicalMaterial({
      map: bakedAssets.fleshTex,
      color: 0xffffff,
      emissive: new THREE.Color(0x2b2214),
      emissiveIntensity: 0.18,
      roughness: 0.22,
      metalness: 0.0,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
    })
  );

  const causticDiscGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
  causticDiscGeo.rotateX(-Math.PI * 0.5);

  /* --------------------------------------------------------------------------
     OBJECT POOL 1: WHOLE 3D CRYSTAL APPLES (36 pre-allocated rigs)
  -------------------------------------------------------------------------- */
  const wholePool = [];
  for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
    const root = new THREE.Group();
    root.visible = false;
    rootGroup.add(root);

    const spinGroup = new THREE.Group();
    root.add(spinGroup);

    const skinMesh = new THREE.Mesh(bakedAssets.wholeAppleGeo, appleMaterials.ruby);
    skinMesh.castShadow = true;
    skinMesh.receiveShadow = true;
    spinGroup.add(skinMesh);

    const stemMesh = new THREE.Mesh(bakedAssets.stemGeo, stemMat);
    stemMesh.castShadow = true;
    spinGroup.add(stemMesh);

    const leafMesh = new THREE.Mesh(bakedAssets.leafGeo, leafMat);
    leafMesh.position.set(0.08, 0.88, 0.02);
    leafMesh.rotation.set(0.18, 0.28, 0.36);
    leafMesh.scale.setScalar(0.88);
    spinGroup.add(leafMesh);

    const causticMat = track(
      new THREE.MeshBasicMaterial({
        map: causticTex,
        color: VARIANT_CAUSTIC_HEX.ruby,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const causticMesh = new THREE.Mesh(causticDiscGeo, causticMat);
    causticMesh.visible = false;
    causticMesh.renderOrder = 7;
    rootGroup.add(causticMesh);

    wholePool.push({
      kind: 'whole',
      poolIndex: i,
      active: false,
      retiring: false,
      retireAge: 0,
      spawnSeq: 0,
      variant: 'ruby',
      isGiant: false,
      isWedge: false,
      radius: REGULAR_RADIUS,
      visualScale: REGULAR_RADIUS,
      mass: REGULAR_RADIUS * REGULAR_RADIUS * REGULAR_RADIUS,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      omegaX: 0,
      omegaY: 0,
      omegaZ: 0,
      squash: 0,
      squashVel: 0,
      hitOffsetX: 0,
      hitOffsetY: 0,
      hitVelX: 0,
      hitVelY: 0,
      grounded: false,
      hasLandedOnce: false,
      timeSinceLanded: 0,
      useHeroArcGravity: false,
      lastBounceSfxMs: 0,
      sparkAccum: 0,
      haloIndex: -1,
      root,
      spinGroup,
      skinMesh,
      causticMesh,
      causticMat,
    });
  }

  /* --------------------------------------------------------------------------
     OBJECT POOL 2: HALF APPLES & GIANT APPLE WEDGES (24 pre-allocated rigs)
  -------------------------------------------------------------------------- */
  const slicePool = [];
  for (let i = 0; i < SLICE_POOL_SIZE; i++) {
    const root = new THREE.Group();
    root.visible = false;
    rootGroup.add(root);

    const spinGroup = new THREE.Group();
    root.add(spinGroup);

    const skinMesh = new THREE.Mesh(bakedAssets.halfAppleSkinGeo, appleMaterials.ruby);
    skinMesh.castShadow = true;
    skinMesh.receiveShadow = true;
    spinGroup.add(skinMesh);

    const cutMesh = new THREE.Mesh(bakedAssets.halfAppleCutGeo, fleshMat);
    cutMesh.castShadow = true;
    cutMesh.receiveShadow = true;
    spinGroup.add(cutMesh);

    const causticMat = track(
      new THREE.MeshBasicMaterial({
        map: causticTex,
        color: VARIANT_CAUSTIC_HEX.ruby,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const causticMesh = new THREE.Mesh(causticDiscGeo, causticMat);
    causticMesh.visible = false;
    causticMesh.renderOrder = 7;
    rootGroup.add(causticMesh);

    slicePool.push({
      kind: 'slice',
      poolIndex: i,
      active: false,
      retiring: false,
      retireAge: 0,
      spawnSeq: 0,
      variant: 'ruby',
      isGiant: false,
      isWedge: false,
      radius: HALF_RADIUS,
      visualScale: HALF_VISUAL_SCALE,
      mass: HALF_RADIUS * HALF_RADIUS * HALF_RADIUS,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      omegaX: 0,
      omegaY: 0,
      omegaZ: 0,
      squash: 0,
      squashVel: 0,
      hitOffsetX: 0,
      hitOffsetY: 0,
      hitVelX: 0,
      hitVelY: 0,
      grounded: false,
      hasLandedOnce: false,
      timeSinceLanded: 0,
      useHeroArcGravity: false,
      lastBounceSfxMs: 0,
      sparkAccum: 0,
      haloIndex: -1,
      root,
      spinGroup,
      skinMesh,
      cutMesh,
      causticMesh,
      causticMat,
    });
  }

  /* --------------------------------------------------------------------------
     OBJECT POOL 3: GIANT APPLE GOLDEN HALO RINGS (4 pre-allocated rigs)
  -------------------------------------------------------------------------- */
  const haloRingGeo = track(new THREE.TorusGeometry(0.58, 0.011, 14, 60));
  const haloOuterGeo = track(new THREE.TorusGeometry(0.68, 0.006, 10, 60));
  const giantHalos = [];
  for (let i = 0; i < GIANT_HALO_POOL_SIZE; i++) {
    const holder = new THREE.Group();
    holder.visible = false;
    rootGroup.add(holder);

    const ringMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffd60a,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const outerMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffeaa0,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ringA = new THREE.Mesh(haloRingGeo, ringMat);
    const ringB = new THREE.Mesh(haloOuterGeo, outerMat);
    ringA.renderOrder = 8;
    ringB.renderOrder = 8;
    holder.add(ringA, ringB);

    const coronaMat = track(
      new THREE.SpriteMaterial({
        map: softHaloTex,
        color: 0xffd60a,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const corona = new THREE.Sprite(coronaMat);
    corona.scale.set(1.75, 1.75, 1.0);
    corona.renderOrder = 7;
    holder.add(corona);

    giantHalos.push({
      inUse: false,
      holder,
      ringA,
      ringB,
      ringMat,
      outerMat,
      corona,
      coronaMat,
    });
  }

  /* --------------------------------------------------------------------------
     OBJECT POOL 4: 3D LUMINOUS KATANA / GLASS LIGHT-BLADE RIBBON (Pre-allocated)
  -------------------------------------------------------------------------- */
  const trailPts = [];
  for (let i = 0; i < TRAIL_MAX_POINTS; i++) {
    trailPts.push({ x: 0, y: 0, z: 0.4, age: 1.0 });
  }
  let trailCount = 0;

  const bladePosArr = new Float32Array(TRAIL_MAX_POINTS * 2 * 3);
  const bladeEdgeArr = new Float32Array(TRAIL_MAX_POINTS * 2);
  const bladeLifeArr = new Float32Array(TRAIL_MAX_POINTS * 2);
  const bladeIndices = [];
  for (let i = 0; i < TRAIL_MAX_POINTS - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    bladeIndices.push(a, b, c, b, d, c);
  }
  const bladeGeo = track(new THREE.BufferGeometry());
  const bladePosAttr = new THREE.BufferAttribute(bladePosArr, 3);
  const bladeEdgeAttr = new THREE.BufferAttribute(bladeEdgeArr, 1);
  const bladeLifeAttr = new THREE.BufferAttribute(bladeLifeArr, 1);
  bladePosAttr.setUsage(THREE.DynamicDrawUsage);
  bladeLifeAttr.setUsage(THREE.DynamicDrawUsage);
  bladeGeo.setAttribute('position', bladePosAttr);
  bladeGeo.setAttribute('aEdge', bladeEdgeAttr);
  bladeGeo.setAttribute('aLife', bladeLifeAttr);
  bladeGeo.setIndex(bladeIndices);
  bladeGeo.setDrawRange(0, 0);

  const bladeUniforms = {
    uOuterColor: { value: new THREE.Color(0x5ac8fa) },
    uCoreColor: { value: new THREE.Color(0xffffff) },
    uIntensity: { value: 1.0 },
  };
  const bladeMat = track(
    new THREE.ShaderMaterial({
      vertexShader: BLADE_VERT,
      fragmentShader: BLADE_FRAG,
      uniforms: bladeUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  const bladeMesh = new THREE.Mesh(bladeGeo, bladeMat);
  bladeMesh.frustumCulled = false;
  bladeMesh.renderOrder = 15;
  bladeMesh.visible = false;
  rootGroup.add(bladeMesh);

  /* --------------------------------------------------------------------------
     OBJECT POOL 5: 3D FLASHING SLASH ARCS ON GIANT APPLE (12 pre-allocated)
  -------------------------------------------------------------------------- */
  const slashGeo = track(buildSlashArcGeometry(20));
  const slashPool = [];
  for (let i = 0; i < SLASH_POOL_SIZE; i++) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
      })
    );
    const mesh = new THREE.Mesh(slashGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 14;
    rootGroup.add(mesh);

    slashPool.push({
      active: false,
      age: 0,
      duration: 0.24,
      baseScale: 1.0,
      dirX: 1,
      dirY: 0,
      originX: 0,
      originY: 0,
      originZ: 0.5,
      mesh,
      mat,
    });
  }
  let nextSlashCursor = 0;

  /* --------------------------------------------------------------------------
     OBJECT POOL 6: 3D EXPANDING MILESTONE / SHATTER SHOCKWAVE RINGS (8)
  -------------------------------------------------------------------------- */
  const shockRingGeo = track(new THREE.TorusGeometry(0.45, 0.0075, 12, 64));
  const shockPool = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffd60a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    const mesh = new THREE.Mesh(shockRingGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 13;
    rootGroup.add(mesh);

    shockPool.push({
      active: false,
      age: 0,
      duration: 0.52,
      maxScale: 3.4,
      mesh,
      mat,
    });
  }
  let nextShockCursor = 0;

  /* --------------------------------------------------------------------------
     OBJECT POOL 7: 140 POOLED 3D CRYSTAL JUICE & SPARK PARTICLES (1 Draw Call)
  -------------------------------------------------------------------------- */
  const sparkPosArr = new Float32Array(SPARK_POOL_SIZE * 3);
  const sparkAlphaArr = new Float32Array(SPARK_POOL_SIZE);
  const sparkSizeArr = new Float32Array(SPARK_POOL_SIZE);
  const sparkColorArr = new Float32Array(SPARK_POOL_SIZE * 3);

  const sparkVelX = new Float32Array(SPARK_POOL_SIZE);
  const sparkVelY = new Float32Array(SPARK_POOL_SIZE);
  const sparkVelZ = new Float32Array(SPARK_POOL_SIZE);
  const sparkAge = new Float32Array(SPARK_POOL_SIZE);
  const sparkLife = new Float32Array(SPARK_POOL_SIZE);
  const sparkBaseSize = new Float32Array(SPARK_POOL_SIZE);
  const sparkGravity = new Float32Array(SPARK_POOL_SIZE);
  const sparkActive = new Uint8Array(SPARK_POOL_SIZE);
  const sparkRealTime = new Uint8Array(SPARK_POOL_SIZE);

  const sparkGeo = track(new THREE.BufferGeometry());
  const sparkPosAttr = new THREE.BufferAttribute(sparkPosArr, 3);
  const sparkAlphaAttr = new THREE.BufferAttribute(sparkAlphaArr, 1);
  const sparkSizeAttr = new THREE.BufferAttribute(sparkSizeArr, 1);
  const sparkColorAttr = new THREE.BufferAttribute(sparkColorArr, 3);
  sparkPosAttr.setUsage(THREE.DynamicDrawUsage);
  sparkAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  sparkSizeAttr.setUsage(THREE.DynamicDrawUsage);
  sparkColorAttr.setUsage(THREE.DynamicDrawUsage);
  sparkGeo.setAttribute('position', sparkPosAttr);
  sparkGeo.setAttribute('aAlpha', sparkAlphaAttr);
  sparkGeo.setAttribute('aSize', sparkSizeAttr);
  sparkGeo.setAttribute('aColor', sparkColorAttr);

  const sparkUniforms = {
    uMap: { value: bakedAssets.particleTex },
    uPixelRatio: { value: 1.0 },
    uOpacityScale: { value: 1.0 },
  };
  const sparkMat = track(
    new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      uniforms: sparkUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    })
  );
  const sparkMesh = new THREE.Points(sparkGeo, sparkMat);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 12;
  rootGroup.add(sparkMesh);

  let nextSparkCursor = 0;

  function spawnSpark(x, y, z, vx, vy, vz, colorHex, size, life, gravity = -6.0, realTime = false) {
    const idx = nextSparkCursor;
    nextSparkCursor = (nextSparkCursor + 1) % SPARK_POOL_SIZE;

    const i3 = idx * 3;
    sparkPosArr[i3] = x;
    sparkPosArr[i3 + 1] = y;
    sparkPosArr[i3 + 2] = z;

    sparkVelX[idx] = vx;
    sparkVelY[idx] = vy;
    sparkVelZ[idx] = vz;
    sparkAge[idx] = 0;
    sparkLife[idx] = life;
    sparkBaseSize[idx] = size;
    sparkGravity[idx] = gravity;
    sparkActive[idx] = 1;
    sparkRealTime[idx] = realTime ? 1 : 0;

    _tmpColor.set(colorHex);
    sparkColorArr[i3] = _tmpColor.r;
    sparkColorArr[i3 + 1] = _tmpColor.g;
    sparkColorArr[i3 + 2] = _tmpColor.b;
    sparkAlphaArr[idx] = 1.0;
    sparkSizeArr[idx] = size;
  }

  function spawnSparkBurst(x, y, z, count, colorHex, speedMin, speedMax, sizeBase, realTime = false) {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.85;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const vx = Math.cos(theta) * Math.cos(phi) * spd;
      const vy = Math.sin(phi) * spd + speedMin * 0.45;
      const vz = Math.sin(theta) * Math.cos(phi) * spd * 0.55;
      const sz = sizeBase * (0.65 + Math.random() * 0.75);
      const lf = 0.28 + Math.random() * 0.34;
      spawnSpark(x, y, z, vx, vy, vz, colorHex, sz, lf, -4.5, realTime);
    }
  }

  function spawnSlashArc(x, y, z, angleRad, colorHex, scale = 1.0) {
    const s = slashPool[nextSlashCursor];
    nextSlashCursor = (nextSlashCursor + 1) % SLASH_POOL_SIZE;
    s.active = true;
    s.age = 0;
    s.duration = 0.24;
    s.baseScale = scale;
    s.originX = x;
    s.originY = y;
    s.originZ = z;
    s.dirX = Math.cos(angleRad);
    s.dirY = Math.sin(angleRad);
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(0, 0, angleRad);
    s.mesh.scale.set(0.35 * scale, 1.15 * scale, 1.0);
    s.mat.color.set(colorHex);
    s.mat.opacity = 1.0;
    s.mesh.visible = true;
  }

  function spawnShockwave(x, y, z, colorHex, maxScale = 3.4, duration = 0.52) {
    const ring = shockPool[nextShockCursor];
    nextShockCursor = (nextShockCursor + 1) % SHOCKWAVE_POOL_SIZE;
    ring.active = true;
    ring.age = 0;
    ring.duration = duration;
    ring.maxScale = maxScale;
    ring.mesh.position.set(x, y, z);
    ring.mesh.scale.setScalar(0.38);
    ring.mat.color.set(colorHex);
    ring.mat.opacity = 1.0;
    ring.mesh.visible = true;
  }

  /* --------------------------------------------------------------------------
     ENGINE STATE
  -------------------------------------------------------------------------- */
  let currentTheme = 'dark';
  let totalDropped = 0;
  let spawnCounter = 0;
  let hitSeqCounter = 0;
  let giantGlowPulse = 0;
  let hitStopTimer = 0;

  // Bullet-Time Frenzy state
  const bulletTime = {
    active: false,
    targetApple: null,
    elapsed: 0,
    duration: BULLET_TIME_DURATION,
    combo: 0,
    factor: 0,
    timeScale: 1.0,
    impactFlash: 0,
    lastSliceMs: 0,
    wasInside: false,
    lastSlashDirX: 1,
    lastSlashDirY: 0,
    strokeAccum: 0,
    autoSlashToggle: 0,
    lastNotifiedActive: false,
    lastNotifiedFactor: -1,
    lastNotifiedFlash: -1,
  };

  // Camera orbit, zoom, parallax & micro-shake state
  let yawTarget = 0;
  let yawCurrent = 0;
  let pitchTarget = 0;
  let pitchCurrent = 0;
  let zoomTarget = 1.0;
  let zoomCurrent = 1.0;
  let parallaxTargetX = 0;
  let parallaxTargetY = 0;
  let parallaxCurrentX = 0;
  let parallaxCurrentY = 0;
  let bulletFocusX = 0;
  let bulletFocusY = 0;
  let bulletZoomBoost = 0;
  let shakeAmp = 0;
  let shakePhase = 0;

  /* --------------------------------------------------------------------------
     POOL HELPERS & COUNTING
  -------------------------------------------------------------------------- */
  function contactHalfHeight(b) {
    return b.kind === 'whole' ? b.radius * 0.80 : b.radius * 0.68;
  }

  function countActiveWholes() {
    let n = 0;
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      if (wholePool[i].active && !wholePool[i].retiring) n++;
    }
    return n;
  }

  function countActiveSlices() {
    let n = 0;
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      if (slicePool[i].active && !slicePool[i].retiring) n++;
    }
    return n;
  }

  function emitCounts() {
    if (!cbCountChange) return;
    cbCountChange({
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
    });
  }

  function allocateHalo() {
    for (let i = 0; i < GIANT_HALO_POOL_SIZE; i++) {
      if (!giantHalos[i].inUse) {
        giantHalos[i].inUse = true;
        giantHalos[i].holder.visible = true;
        return i;
      }
    }
    return -1;
  }

  function releaseHalo(index) {
    if (index >= 0 && index < GIANT_HALO_POOL_SIZE) {
      giantHalos[index].inUse = false;
      giantHalos[index].holder.visible = false;
    }
  }

  function deactivateBody(body) {
    if (body.haloIndex >= 0) {
      releaseHalo(body.haloIndex);
      body.haloIndex = -1;
    }
    body.active = false;
    body.retiring = false;
    body.retireAge = 0;
    body.root.visible = false;
    body.causticMesh.visible = false;
  }

  function acquireWholeSlot() {
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      if (!wholePool[i].active) return wholePool[i];
    }
    // Fallback: recycle oldest retiring slot
    let best = null;
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const b = wholePool[i];
      if (b.retiring && (!best || b.retireAge > best.retireAge)) best = b;
    }
    if (best) {
      deactivateBody(best);
      return best;
    }
    return null;
  }

  function acquireSliceSlot() {
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      if (!slicePool[i].active) return slicePool[i];
    }
    let best = null;
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const b = slicePool[i];
      if (b.retiring && (!best || b.retireAge > best.retireAge)) best = b;
    }
    if (best) {
      deactivateBody(best);
      return best;
    }
    return null;
  }

  function evictOldestFromPool(pool, count, protectedBody = null) {
    for (let k = 0; k < count; k++) {
      let oldest = null;
      for (let i = 0; i < pool.length; i++) {
        const b = pool[i];
        if (!b.active || b.retiring || b === protectedBody) continue;
        if (!oldest || b.spawnSeq < oldest.spawnSeq) {
          oldest = b;
        }
      }
      if (!oldest) break;
      oldest.retiring = true;
      oldest.retireAge = 0;
    }
  }

  function findSliceableGiant(includeRestingFallback = false) {
    if (bulletTime.active && bulletTime.targetApple && bulletTime.targetApple.active && !bulletTime.targetApple.retiring) {
      return bulletTime.targetApple;
    }
    let bestAirborne = null;
    let bestRecent = null;
    let bestAny = null;
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const a = wholePool[i];
      if (!a.active || a.retiring || !a.isGiant) continue;
      if (!a.hasLandedOnce) {
        if (!bestAirborne || a.spawnSeq > bestAirborne.spawnSeq) bestAirborne = a;
      } else if (a.timeSinceLanded <= GIANT_POST_LAND_SLICE_WINDOW) {
        if (!bestRecent || a.spawnSeq > bestRecent.spawnSeq) bestRecent = a;
      }
      if (!bestAny || a.spawnSeq > bestAny.spawnSeq) bestAny = a;
    }
    if (bestAirborne) return bestAirborne;
    if (bestRecent) return bestRecent;
    return includeRestingFallback ? bestAny : null;
  }

  function projectToScreen(wx, wy, wz) {
    _tmpProj.set(wx, wy, wz);
    camera.updateMatrixWorld();
    _tmpProj.project(camera);
    const rect = domElement ? domElement.getBoundingClientRect() : null;
    const w = rect && rect.width > 0 ? rect.width : typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = rect && rect.height > 0 ? rect.height : typeof window !== 'undefined' ? window.innerHeight : 800;
    const rawX = (_tmpProj.x * 0.5 + 0.5) * w;
    const rawY = (-_tmpProj.y * 0.5 + 0.5) * h;
    return {
      screenX: clamp(rawX, 74, Math.max(74, w - 74)),
      screenY: clamp(rawY, 72, Math.max(72, h - 92)),
    };
  }

  /* --------------------------------------------------------------------------
     CORE ACTION 1: DROP WHOLE APPLE FROM 3D TREE (Regular or Rare Giant)
  -------------------------------------------------------------------------- */
  function dropFromTree({ forceGiant = false, targetX = null } = {}) {
    const roll = rollTreeDrop({ forceGiant });
    const isGiant = Boolean(roll.isGiant);
    const variant = roll.variant || 'ruby';

    // Enforce MAX_APPLES = 24 cap cleanly before inserting
    const activeWholes = countActiveWholes();
    const toEvict = planEvictions(activeWholes, 1, MAX_APPLES);
    if (toEvict > 0) {
      evictOldestFromPool(wholePool, toEvict, bulletTime.targetApple);
    }

    const slot = acquireWholeSlot();
    if (!slot) return null;

    // Detach hanging apple or pick canopy spawn point
    let spawnX = BAR_CONFIG.treeX - 0.18;
    let spawnY = BAR_CONFIG.treeBaseY + 1.66;
    let spawnZ = 0.34;
    if (stage3D) {
      const picked = isGiant ? stage3D.getCanopySpawnPos() : stage3D.pickTreeSlot();
      if (picked) {
        spawnX = picked.x;
        spawnY = picked.y;
        spawnZ = picked.z;
      }
      stage3D.impulseTree(isGiant ? -1.45 : -1.0);
    }

    const radius = isGiant ? GIANT_RADIUS : REGULAR_RADIUS;
    const minBarX = BAR_CONFIG.barLeftX + radius + 0.14;
    const maxBarX = BAR_CONFIG.barRightX - radius - 0.14;

    let landX;
    if (Number.isFinite(targetX)) {
      landX = clamp(targetX, minBarX, maxBarX);
    } else if (isGiant) {
      // Dramatic front-center hero arc target
      landX = clamp(-0.6 + Math.random() * 1.4, minBarX, maxBarX);
    } else {
      // Spread nicely across the full 3D progress capsule
      landX = minBarX + Math.random() * (maxBarX - minBarX);
    }

    const landY = BAR_CONFIG.surfaceY + radius * 0.80;
    let launch;
    if (isGiant) {
      // High dramatic slower hero arc peaking around y ~ 2.25
      const initialVy = 5.45 + Math.random() * 0.35;
      launch = computeLaunchVelocity(spawnX, spawnY, landX, landY, initialVy, GIANT_ARC_GRAVITY);
    } else {
      const initialVy = 3.8 + Math.random() * 1.45;
      launch = computeLaunchVelocity(spawnX, spawnY, landX, landY, initialVy, GRAVITY);
    }

    spawnCounter += 1;
    totalDropped += 1;

    slot.active = true;
    slot.retiring = false;
    slot.retireAge = 0;
    slot.spawnSeq = spawnCounter;
    slot.variant = variant;
    slot.isGiant = isGiant;
    slot.isWedge = false;
    slot.radius = radius;
    slot.visualScale = radius;
    slot.mass = radius * radius * radius;

    slot.x = spawnX;
    slot.y = spawnY;
    slot.z = isGiant ? 0.28 : clamp((Math.random() * 2 - 1) * Z_LIMIT, -Z_LIMIT, Z_LIMIT);
    slot.vx = launch.vx;
    slot.vy = launch.vy;
    slot.vz = isGiant ? -0.16 : (Math.random() - 0.5) * 0.18;

    slot.rx = (Math.random() - 0.5) * 0.45;
    slot.ry = Math.random() * Math.PI * 2;
    slot.rz = (Math.random() - 0.5) * 0.35;
    slot.omegaX = (Math.random() - 0.5) * (isGiant ? 1.8 : 3.2);
    slot.omegaY = (isGiant ? 2.4 : 3.6) * (Math.random() < 0.5 ? 1 : -1);
    slot.omegaZ = (isGiant ? 2.2 : 4.2) + Math.random() * 1.6;

    slot.squash = 0;
    slot.squashVel = isGiant ? 1.6 : 1.1;
    slot.hitOffsetX = 0;
    slot.hitOffsetY = 0;
    slot.hitVelX = 0;
    slot.hitVelY = 0;
    slot.grounded = false;
    slot.hasLandedOnce = false;
    slot.timeSinceLanded = 0;
    slot.useHeroArcGravity = isGiant;
    slot.lastBounceSfxMs = 0;
    slot.sparkAccum = 0;

    slot.skinMesh.material = appleMaterials[variant] || appleMaterials.ruby;
    slot.causticMat.color.setHex(VARIANT_CAUSTIC_HEX[variant] || VARIANT_CAUSTIC_HEX.ruby);
    slot.root.position.set(slot.x, slot.y, slot.z);
    slot.root.scale.setScalar(slot.visualScale);
    slot.spinGroup.rotation.set(slot.rx, slot.ry, slot.rz);
    slot.root.visible = true;

    if (isGiant) {
      slot.haloIndex = allocateHalo();
      spawnSparkBurst(spawnX, spawnY, spawnZ, 18, '#ffd60a', 1.4, 3.8, 0.085, false);
      emitSfx('giantLaunch');
    } else {
      slot.haloIndex = -1;
      emitSfx('treePluck');
    }

    emitCounts();
    return {
      isGiant,
      variant,
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
    };
  }

  /* --------------------------------------------------------------------------
     CORE ACTION 2: REGULAR APPLE TAP-TO-SPLIT (2 Cute 3D Halves, Cap <= 10)
  -------------------------------------------------------------------------- */
  function splitRegularApple(apple) {
    if (!apple || !apple.active || apple.retiring || apple.isGiant) return false;

    const ax = apple.x;
    const ay = apple.y;
    const az = apple.z;
    const variant = apple.variant;

    // Remove the whole apple (NEVER increments totalDropped!)
    deactivateBody(apple);

    // Enforce MAX_HALVES = 10 strictly via planEvictions
    const activeSlices = countActiveSlices();
    const toEvict = planEvictions(activeSlices, 2, MAX_HALVES);
    if (toEvict > 0) {
      evictOldestFromPool(slicePool, toEvict, null);
    }

    const mat = appleMaterials[variant] || appleMaterials.ruby;
    const causticHex = VARIANT_CAUSTIC_HEX[variant] || VARIANT_CAUSTIC_HEX.ruby;

    for (let side = 0; side < 2; side++) {
      const s = acquireSliceSlot();
      if (!s) continue;
      const dir = side === 0 ? -1 : 1;
      spawnCounter += 1;

      s.active = true;
      s.retiring = false;
      s.retireAge = 0;
      s.spawnSeq = spawnCounter;
      s.variant = variant;
      s.isGiant = false;
      s.isWedge = false;
      s.radius = HALF_RADIUS;
      s.visualScale = HALF_VISUAL_SCALE;
      s.mass = HALF_RADIUS * HALF_RADIUS * HALF_RADIUS;

      s.x = ax + dir * 0.08;
      s.y = ay + 0.04;
      s.z = clamp(az + dir * 0.04, -Z_LIMIT, Z_LIMIT);
      s.vx = dir * (1.25 + Math.random() * 0.65);
      s.vy = 2.6 + Math.random() * 0.8;
      s.vz = dir * (0.14 + Math.random() * 0.14);

      // Left half cut face +X (ry = PI), Right half cut face -X (ry = 0), angled slightly toward camera
      s.rx = (Math.random() - 0.5) * 0.35;
      s.ry = dir < 0 ? Math.PI - 0.35 : 0.35;
      s.rz = -dir * 0.25;
      s.omegaX = (Math.random() - 0.5) * 3.0;
      s.omegaY = dir * (2.2 + Math.random() * 1.4);
      s.omegaZ = -dir * (4.0 + Math.random() * 2.0);

      s.squash = 0;
      s.squashVel = 1.4;
      s.hitOffsetX = 0;
      s.hitOffsetY = 0;
      s.hitVelX = 0;
      s.hitVelY = 0;
      s.grounded = false;
      s.hasLandedOnce = false;
      s.timeSinceLanded = 0;
      s.useHeroArcGravity = false;
      s.lastBounceSfxMs = 0;

      s.skinMesh.geometry = bakedAssets.halfAppleSkinGeo;
      s.cutMesh.geometry = bakedAssets.halfAppleCutGeo;
      s.skinMesh.material = mat;
      s.causticMat.color.setHex(causticHex);
      s.root.position.set(s.x, s.y, s.z);
      s.root.scale.setScalar(s.visualScale);
      s.spinGroup.rotation.set(s.rx, s.ry, s.rz);
      s.root.visible = true;
    }

    spawnSparkBurst(ax, ay, az + 0.1, 12, VARIANT_WAVE_HEX[variant] || '#ffffff', 1.2, 3.2, 0.068, false);
    if (stage3D) stage3D.impulseBar(0.65, ax, VARIANT_WAVE_HEX[variant] || '#5ac8fa');
    emitSfx('splitPop');
    emitCounts();
    return true;
  }

  /* --------------------------------------------------------------------------
     CORE ACTION 3: FRUIT NINJA GIANT APPLE BULLET-TIME FRENZY & SHATTER
  -------------------------------------------------------------------------- */
  function pushBulletTimeState(force = false) {
    if (!cbBulletTimeChange) return;
    const active = bulletTime.active;
    const factor = bulletTime.factor;
    const flash = bulletTime.impactFlash;
    if (
      force ||
      active !== bulletTime.lastNotifiedActive ||
      Math.abs(factor - bulletTime.lastNotifiedFactor) > 0.004 ||
      Math.abs(flash - bulletTime.lastNotifiedFlash) > 0.004
    ) {
      bulletTime.lastNotifiedActive = active;
      bulletTime.lastNotifiedFactor = factor;
      bulletTime.lastNotifiedFlash = flash;
      cbBulletTimeChange({ active, factor, flash });
    }
  }

  function engageBulletTime(giantApple) {
    bulletTime.active = true;
    bulletTime.targetApple = giantApple;
    bulletTime.elapsed = 0;
    bulletTime.duration = BULLET_TIME_DURATION;
    bulletTime.combo = 0;
    bulletTime.lastSliceMs = 0;
    bulletTime.wasInside = true;
    bulletTime.strokeAccum = 0;
    bulletTime.impactFlash = 0.42;

    // Frame the Giant Apple gracefully in mid-air if it was low or near edges
    giantApple.x = clamp(giantApple.x, -2.1, 1.8);
    if (giantApple.y < 0.72) {
      giantApple.y = 0.78;
      giantApple.vy = Math.max(giantApple.vy, 1.8);
    }
    giantApple.z = Math.max(giantApple.z, 0.24);
    giantApple.useHeroArcGravity = true;
    giantApple.hasLandedOnce = false;
    giantApple.grounded = false;

    emitSfx('bulletTimeEnter');
    pushBulletTimeState(true);
  }

  function registerGiantSliceHit(giantApple, slashAngleRad = null) {
    if (!giantApple || !giantApple.active || giantApple.retiring) return null;

    if (!bulletTime.active) {
      engageBulletTime(giantApple);
    }

    bulletTime.combo += 1;
    hitSeqCounter += 1;
    const combo = bulletTime.combo;
    const tier = computeComboTier(combo);
    const isMilestone = tier.isMilestone;

    // Determine slash angle (real swipe direction or crisp alternating diagonal cuts)
    let angle = slashAngleRad;
    if (!Number.isFinite(angle)) {
      const presets = [-0.62, 0.54, -0.24, 0.82, -0.92, 0.28];
      angle = presets[bulletTime.autoSlashToggle % presets.length] + (Math.random() - 0.5) * 0.16;
      bulletTime.autoSlashToggle += 1;
    }

    // Shift blade ribbon color smoothly to current combo tier
    bladeUniforms.uOuterColor.value.set(tier.colorHex);

    // 1. Bright 3D slash arc across the Giant Apple
    const slashScale = isMilestone ? 1.55 : 1.05 + Math.min(0.28, combo * 0.01);
    spawnSlashArc(
      giantApple.x,
      giantApple.y,
      giantApple.z + giantApple.radius + 0.14,
      angle,
      isMilestone ? '#fff8d6' : tier.colorHex,
      slashScale
    );

    // 2. Pooled glowing crystal juice & spark burst
    const sparkCount = isMilestone ? 30 : 13;
    const burstColor = isMilestone ? '#ffd60a' : tier.colorHex;
    spawnSparkBurst(
      giantApple.x,
      giantApple.y,
      giantApple.z + 0.15,
      Math.ceil(sparkCount * 0.6),
      burstColor,
      2.2,
      isMilestone ? 6.8 : 4.8,
      isMilestone ? 0.105 : 0.075,
      true
    );
    // Ruby-gold crystal juice droplets
    spawnSparkBurst(
      giantApple.x,
      giantApple.y,
      giantApple.z + 0.1,
      Math.floor(sparkCount * 0.4),
      '#ff4d6d',
      1.6,
      4.4,
      0.068,
      true
    );

    // 3. Tactile hit-jiggle, micro-squash & specular blaze on Giant Apple
    const kickDirX = Math.cos(angle);
    const kickDirY = Math.sin(angle);
    const kickPower = isMilestone ? 3.8 : 2.1;
    giantApple.hitVelX += kickDirX * kickPower + (Math.random() - 0.5) * 1.1;
    giantApple.hitVelY += kickDirY * kickPower + (Math.random() - 0.5) * 1.1;
    giantApple.squashVel -= isMilestone ? 3.2 : 1.85;
    giantApple.omegaZ += (kickDirX >= 0 ? -1 : 1) * (isMilestone ? 12.0 : 6.0);
    giantApple.omegaY += (kickDirY >= 0 ? 1 : -1) * (isMilestone ? 10.0 : 5.0);
    giantGlowPulse = 1.0;

    // 4. Every multiple of 10 (10, 20, 30...) -> HEAVY IMPACT!
    if (isMilestone) {
      shakeAmp = Math.min(0.32, shakeAmp + 0.22);
      bulletTime.impactFlash = 1.0;
      hitStopTimer = 0.045;
      spawnShockwave(
        giantApple.x,
        giantApple.y,
        giantApple.z + 0.25,
        tier.colorHex,
        3.1,
        0.42
      );
      spawnShockwave(
        giantApple.x,
        giantApple.y,
        giantApple.z + 0.26,
        '#ffffff',
        2.15,
        0.30
      );
      if (stage3D) stage3D.impulseBar(1.35, giantApple.x, tier.colorHex);
      pushBulletTimeState(true);
    } else {
      shakeAmp = Math.min(0.14, shakeAmp + 0.042);
      bulletTime.impactFlash = Math.max(bulletTime.impactFlash, 0.22);
    }

    // 5. Project Giant Apple 3D -> 2D screen coordinates & notify Combo HUD
    const { screenX, screenY } = projectToScreen(
      giantApple.x,
      giantApple.y + giantApple.radius * 0.55,
      giantApple.z
    );
    if (cbComboChange) {
      cbComboChange({
        active: true,
        combo,
        tier,
        screenX,
        screenY,
        isMilestone,
        hitSeq: hitSeqCounter,
      });
    }

    emitSfx('sliceSlash', { combo, isMilestone });

    return {
      combo,
      tier,
      isMilestone,
      screenX,
      screenY,
      hitSeq: hitSeqCounter,
    };
  }

  function shatterGiantApple() {
    const giant = bulletTime.targetApple;
    const finalCombo = bulletTime.combo;
    const finalTier = computeComboTier(finalCombo);

    let gx = 0.0;
    let gy = 1.1;
    let gz = 0.16;
    if (giant && giant.active) {
      gx = giant.x;
      gy = giant.y;
      gz = giant.z;
      deactivateBody(giant);
    }

    const { screenX, screenY } = projectToScreen(gx, gy + GIANT_RADIUS * 0.5, gz);

    // End Bullet Time cleanly & restore base Giant material emissive
    bulletTime.active = false;
    bulletTime.targetApple = null;
    bulletTime.elapsed = 0;
    bulletTime.timeScale = 1.0;
    bulletTime.impactFlash = 0.88;
    giantGlowPulse = 0;
    appleMaterials.giant.emissive.copy(currentTheme === 'light' ? _giantLightEmissive : _giantBaseEmissive);
    appleMaterials.giant.emissiveIntensity = currentTheme === 'light' ? 0.16 : 0.42;
    shakeAmp = Math.min(0.32, shakeAmp + 0.2);

    if (cbComboChange) {
      cbComboChange({
        active: false,
        combo: finalCombo,
        tier: finalTier,
        screenX,
        screenY,
        isMilestone: false,
        hitSeq: hitSeqCounter,
      });
    }
    pushBulletTimeState(true);

    // Glorious shatter bursts & shockwaves
    spawnShockwave(gx, gy, gz + 0.2, '#ffd60a', 3.4, 0.48);
    spawnShockwave(gx, gy, gz + 0.22, '#ff4d6d', 2.4, 0.36);
    spawnSparkBurst(gx, gy, gz + 0.15, 28, '#ffd60a', 2.4, 7.2, 0.1, false);
    spawnSparkBurst(gx, gy, gz + 0.1, 20, '#ff3b5c', 1.8, 5.8, 0.085, false);
    emitSfx('giantShatter');

    // Explode into 5–6 hefty 3D Giant Apple Wedges/Chunks (capped <= MAX_HALVES = 10, NEVER increments totalDropped!)
    const chunkCount =
      GIANT_CHUNK_MIN + (Math.random() < 0.5 ? 0 : Math.max(0, GIANT_CHUNK_MAX - GIANT_CHUNK_MIN));
    const activeSlices = countActiveSlices();
    const toEvict = planEvictions(activeSlices, chunkCount, MAX_HALVES);
    if (toEvict > 0) {
      evictOldestFromPool(slicePool, toEvict, null);
    }

    const minBarX = BAR_CONFIG.barLeftX + WEDGE_RADIUS + 0.18;
    const maxBarX = BAR_CONFIG.barRightX - WEDGE_RADIUS - 0.18;
    const spreadSpan = Math.min(4.6, maxBarX - minBarX);
    const centerTargetX = clamp(gx, minBarX + spreadSpan * 0.35, maxBarX - spreadSpan * 0.35);
    const landY = BAR_CONFIG.surfaceY + WEDGE_RADIUS * 0.68;

    for (let i = 0; i < chunkCount; i++) {
      const s = acquireSliceSlot();
      if (!s) continue;
      spawnCounter += 1;

      const u = chunkCount > 1 ? i / (chunkCount - 1) - 0.5 : 0; // -0.5..+0.5
      const ringAngle = (i / chunkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const sx = gx + Math.cos(ringAngle) * 0.22;
      const sy = gy + Math.sin(ringAngle) * 0.18;
      const sz = clamp(gz + (Math.random() * 2 - 1) * 0.1, -Z_LIMIT, Z_LIMIT);

      const targetX = clamp(
        centerTargetX + u * spreadSpan + (Math.random() - 0.5) * 0.35,
        minBarX,
        maxBarX
      );
      const upVy = 3.2 + Math.random() * 2.1 + (1 - Math.abs(u) * 1.4) * 1.1;
      const launch = computeLaunchVelocity(sx, sy, targetX, landY, upVy, GRAVITY);

      s.active = true;
      s.retiring = false;
      s.retireAge = 0;
      s.spawnSeq = spawnCounter;
      s.variant = 'giant';
      s.isGiant = false;
      s.isWedge = true;
      s.radius = WEDGE_RADIUS;
      s.visualScale = WEDGE_VISUAL_SCALE;
      s.mass = WEDGE_RADIUS * WEDGE_RADIUS * WEDGE_RADIUS;

      s.x = sx;
      s.y = sy;
      s.z = sz;
      s.vx = launch.vx;
      s.vy = launch.vy;
      s.vz = (Math.random() - 0.5) * 0.45;

      s.rx = (Math.random() - 0.5) * 0.9;
      s.ry = ringAngle;
      s.rz = (Math.random() - 0.5) * 0.9;
      s.omegaX = (Math.random() - 0.5) * 7.5;
      s.omegaY = (Math.random() - 0.5) * 8.5;
      s.omegaZ = (u >= 0 ? -1 : 1) * (4.5 + Math.random() * 3.5);

      s.squash = 0;
      s.squashVel = 1.6;
      s.hitOffsetX = 0;
      s.hitOffsetY = 0;
      s.hitVelX = 0;
      s.hitVelY = 0;
      s.grounded = false;
      s.hasLandedOnce = false;
      s.timeSinceLanded = 0;
      s.useHeroArcGravity = false;
      s.lastBounceSfxMs = 0;

      s.skinMesh.geometry = bakedAssets.wedgeSkinGeo;
      s.cutMesh.geometry = bakedAssets.wedgeCutGeo;
      s.skinMesh.material = appleMaterials.giant;
      s.causticMat.color.setHex(VARIANT_CAUSTIC_HEX.giant);
      s.root.position.set(s.x, s.y, s.z);
      s.root.scale.setScalar(s.visualScale);
      s.spinGroup.rotation.set(s.rx, s.ry, s.rz);
      s.root.visible = true;
    }

    if (stage3D) stage3D.impulseBar(1.85, gx, '#ffd60a');
    emitCounts();
  }

  function sliceGiantApple() {
    const giant = findSliceableGiant(true);
    if (!giant) return null;
    return registerGiantSliceHit(giant, null);
  }

  /* --------------------------------------------------------------------------
     CLEAR ALL & RESET CAMERA & THEME
  -------------------------------------------------------------------------- */
  function clearAll() {
    let hadAny = false;
    if (mode === 'drag') {
      draggedBody = null;
      mode = 'idle';
      primaryPointerId = -1;
    }
    if (bulletTime.active) {
      bulletTime.active = false;
      bulletTime.targetApple = null;
      bulletTime.elapsed = 0;
      bulletTime.timeScale = 1.0;
      bulletTime.impactFlash = 0;
      giantGlowPulse = 0;
      appleMaterials.giant.emissive.copy(currentTheme === 'light' ? _giantLightEmissive : _giantBaseEmissive);
      appleMaterials.giant.emissiveIntensity = currentTheme === 'light' ? 0.16 : 0.42;
      if (cbComboChange) {
        cbComboChange({
          active: false,
          combo: 0,
          tier: computeComboTier(0),
          screenX: 0,
          screenY: 0,
          isMilestone: false,
          hitSeq: hitSeqCounter,
        });
      }
      pushBulletTimeState(true);
    }

    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const a = wholePool[i];
      if (a.active && !a.retiring) {
        a.retiring = true;
        a.retireAge = 0;
        hadAny = true;
      }
    }
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const s = slicePool[i];
      if (s.active && !s.retiring) {
        s.retiring = true;
        s.retireAge = 0;
        hadAny = true;
      }
    }

    if (hadAny) {
      emitSfx('clearChord');
    }
    emitCounts();
  }

  function resetCamera() {
    yawTarget = 0;
    pitchTarget = 0;
    zoomTarget = 1.0;
    parallaxTargetX = 0;
    parallaxTargetY = 0;
  }

  function setTheme(themeName) {
    const isLight = themeName === 'light';
    currentTheme = isLight ? 'light' : 'dark';

    if (isLight) {
      // Rich saturated jewel glass against bright #f5f5f7 Gallery Alabaster (no pale pastel washout)
      appleMaterials.ruby.color.setHex(0xe61945);
      appleMaterials.ruby.transmission = 0.20;
      appleMaterials.ruby.attenuationColor.setHex(0x990024);
      appleMaterials.ruby.attenuationDistance = 0.42;
      appleMaterials.ruby.roughness = 0.07;
      appleMaterials.ruby.emissiveIntensity = 0.08;
      appleMaterials.ruby.envMapIntensity = 1.38;

      appleMaterials.silver.color.setHex(0x8dbce8);
      appleMaterials.silver.transmission = 0.24;
      appleMaterials.silver.attenuationColor.setHex(0x4c88c4);
      appleMaterials.silver.attenuationDistance = 0.45;
      appleMaterials.silver.metalness = 0.28;
      appleMaterials.silver.roughness = 0.06;
      appleMaterials.silver.emissiveIntensity = 0.04;
      appleMaterials.silver.envMapIntensity = 1.38;

      appleMaterials.jade.color.setHex(0x16b34a);
      appleMaterials.jade.transmission = 0.22;
      appleMaterials.jade.attenuationColor.setHex(0x075c24);
      appleMaterials.jade.attenuationDistance = 0.42;
      appleMaterials.jade.roughness = 0.08;
      appleMaterials.jade.emissiveIntensity = 0.08;
      appleMaterials.jade.envMapIntensity = 1.35;

      appleMaterials.giant.color.setHex(0xe81e48);
      appleMaterials.giant.transmission = 0.18;
      appleMaterials.giant.attenuationColor.setHex(0xd97706);
      appleMaterials.giant.attenuationDistance = 0.42;
      appleMaterials.giant.roughness = 0.06;
      appleMaterials.giant.emissive.copy(_giantLightEmissive);
      appleMaterials.giant.emissiveIntensity = 0.16;
      appleMaterials.giant.envMapIntensity = 1.55;

      leafMat.color.setHex(0x1db954);
      leafMat.transmission = 0.20;
      leafMat.emissiveIntensity = 0.08;
      stemMat.color.setHex(0x7c8492);
      stemMat.envMapIntensity = 1.15;
      fleshMat.color.setHex(0xfff8eb);
      fleshMat.emissiveIntensity = 0.02;

      bladeUniforms.uIntensity.value = 0.88;
      sparkUniforms.uOpacityScale.value = 0.82;
    } else {
      // Luminous Obsidian Pro Studio Dark glass calibration
      appleMaterials.ruby.color.setHex(0xff375f);
      appleMaterials.ruby.transmission = 0.44;
      appleMaterials.ruby.attenuationColor.setHex(0xc2002f);
      appleMaterials.ruby.attenuationDistance = 0.72;
      appleMaterials.ruby.roughness = 0.06;
      appleMaterials.ruby.emissiveIntensity = 0.32;
      appleMaterials.ruby.envMapIntensity = 1.75;

      appleMaterials.silver.color.setHex(0xd8eeff);
      appleMaterials.silver.transmission = 0.50;
      appleMaterials.silver.attenuationColor.setHex(0x7cb8e8);
      appleMaterials.silver.attenuationDistance = 1.10;
      appleMaterials.silver.metalness = 0.16;
      appleMaterials.silver.roughness = 0.05;
      appleMaterials.silver.emissiveIntensity = 0.24;
      appleMaterials.silver.envMapIntensity = 1.90;

      appleMaterials.jade.color.setHex(0x30d158);
      appleMaterials.jade.transmission = 0.46;
      appleMaterials.jade.attenuationColor.setHex(0x0b6e2c);
      appleMaterials.jade.attenuationDistance = 0.85;
      appleMaterials.jade.roughness = 0.07;
      appleMaterials.jade.emissiveIntensity = 0.30;
      appleMaterials.jade.envMapIntensity = 1.70;

      appleMaterials.giant.color.setHex(0xff3b5c);
      appleMaterials.giant.transmission = 0.38;
      appleMaterials.giant.attenuationColor.setHex(0xff9f0a);
      appleMaterials.giant.attenuationDistance = 0.95;
      appleMaterials.giant.roughness = 0.05;
      appleMaterials.giant.emissive.copy(_giantBaseEmissive);
      appleMaterials.giant.emissiveIntensity = 0.42;
      appleMaterials.giant.envMapIntensity = 2.05;

      leafMat.color.setHex(0x34e06e);
      leafMat.transmission = 0.38;
      leafMat.emissiveIntensity = 0.28;
      stemMat.color.setHex(0xaab4c2);
      stemMat.envMapIntensity = 1.35;
      fleshMat.color.setHex(0xffffff);
      fleshMat.emissiveIntensity = 0.18;

      bladeUniforms.uIntensity.value = 1.05;
      sparkUniforms.uOpacityScale.value = 1.0;
    }
  }

  /* --------------------------------------------------------------------------
     POINTER INTERACTION, MULTI-TOUCH PINCH, DIRECT MANIPULATION & BLADE TRAIL
  -------------------------------------------------------------------------- */
  const activePointers = new Map();
  let mode = 'idle'; // 'idle' | 'slice' | 'tree' | 'drag' | 'orbit' | 'pinch'
  let primaryPointerId = -1;

  // Tree long-press tracking
  let treePressStartMs = 0;
  let treePressStartX = 0;
  let treePressStartY = 0;
  let treeChargeAmount = 0;
  let treeChargeSparkAccum = 0;

  // Drag & flick tracking
  let draggedBody = null;
  let dragStartMs = 0;
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragMovedDist = 0;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let dragVelX = 0;
  let dragVelY = 0;
  let dragLastMoveMs = 0;

  // Orbit tracking
  let orbitLastX = 0;
  let orbitLastY = 0;

  // Pinch tracking
  let pinchStartDist = 1;
  let pinchStartZoom = 1;

  // Blade swipe tracking
  let bladePrevValid = false;
  let bladePrevX = 0;
  let bladePrevY = 0;
  let lastCursor = '';

  function setCursor(next) {
    if (domElement && lastCursor !== next) {
      lastCursor = next;
      domElement.style.cursor = next;
    }
  }

  function setRayFromClient(clientX, clientY) {
    if (!domElement) return false;
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    _raycaster.setFromCamera(_ndc, camera);
    return true;
  }

  function intersectZPlane(zVal, outVec) {
    _dragPlane.set(_planeNormal, -zVal);
    return _raycaster.ray.intersectPlane(_dragPlane, outVec);
  }

  function pushTrailPoint(x, y, z) {
    if (trailCount > 0) {
      const head = trailPts[0];
      const dx = x - head.x;
      const dy = y - head.y;
      if (dx * dx + dy * dy < 0.0014) return;
    }
    const maxIdx = Math.min(trailCount, TRAIL_MAX_POINTS - 1);
    for (let i = maxIdx; i > 0; i--) {
      trailPts[i].x = trailPts[i - 1].x;
      trailPts[i].y = trailPts[i - 1].y;
      trailPts[i].z = trailPts[i - 1].z;
      trailPts[i].age = trailPts[i - 1].age;
    }
    trailPts[0].x = x;
    trailPts[0].y = y;
    trailPts[0].z = z;
    trailPts[0].age = 0;
    if (trailCount < TRAIL_MAX_POINTS) trailCount++;
  }

  function hitTestBodyByRay(extraRadius = 0.08) {
    let best = null;
    let bestDistSq = Infinity;
    const ray = _raycaster.ray;

    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const b = wholePool[i];
      if (!b.active || b.retiring) continue;
      _tmpVecA.set(b.x, b.y, b.z);
      const hitR = b.radius + extraRadius;
      const dSq = ray.distanceSqToPoint(_tmpVecA);
      if (dSq <= hitR * hitR) {
        const camDistSq = _tmpVecA.distanceToSquared(camera.position);
        if (camDistSq < bestDistSq) {
          bestDistSq = camDistSq;
          best = b;
        }
      }
    }
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const b = slicePool[i];
      if (!b.active || b.retiring) continue;
      _tmpVecA.set(b.x, b.y, b.z);
      const hitR = b.radius + extraRadius + 0.04;
      const dSq = ray.distanceSqToPoint(_tmpVecA);
      if (dSq <= hitR * hitR) {
        const camDistSq = _tmpVecA.distanceToSquared(camera.position);
        if (camDistSq < bestDistSq) {
          bestDistSq = camDistSq;
          best = b;
        }
      }
    }
    return best;
  }

  function hitTestGiantDirect(giant, scaleMul = 1.5) {
    if (!giant || !giant.active || giant.retiring) return false;
    _tmpVecA.set(giant.x, giant.y, giant.z);
    const hitR = giant.radius * scaleMul;
    return _raycaster.ray.distanceSqToPoint(_tmpVecA) <= hitR * hitR;
  }

  function hitTestTree() {
    if (!stage3D || !stage3D.treeHitMeshes || stage3D.treeHitMeshes.length === 0) return false;
    const hits = _raycaster.intersectObjects(stage3D.treeHitMeshes, false);
    return hits.length > 0;
  }

  function segmentDistSqToPoint2D(ax, ay, bx, by, px, py) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-6) {
      const dx = px - ax;
      const dy = py - ay;
      return dx * dx + dy * dy;
    }
    const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
    const cx = ax + abx * t;
    const cy = ay + aby * t;
    const dx = px - cx;
    const dy = py - cy;
    return dx * dx + dy * dy;
  }

  function processBladeSwipe(clientX, clientY, nowMs) {
    if (!setRayFromClient(clientX, clientY)) return;

    // Project onto blade plane z = 0.40 for crisp ribbon visuals
    if (_raycaster.ray.intersectPlane(_bladePlane, _tmpVecB)) {
      pushTrailPoint(_tmpVecB.x, _tmpVecB.y, 0.42);
    }

    const giant = findSliceableGiant(false);
    if (!giant) {
      bladePrevValid = false;
      return;
    }

    // Intersect with Giant Apple's exact Z plane for parallax-proof slice detection
    _giantPlane.set(_planeNormal, -giant.z);
    if (!_raycaster.ray.intersectPlane(_giantPlane, _tmpVecC)) return;

    const gx = _tmpVecC.x;
    const gy = _tmpVecC.y;

    if (!bladePrevValid) {
      bladePrevValid = true;
      bladePrevX = gx;
      bladePrevY = gy;
      return;
    }

    const segDx = gx - bladePrevX;
    const segDy = gy - bladePrevY;
    const segLen = Math.hypot(segDx, segDy);

    if (segLen > 0.025) {
      const hitRadius = giant.radius * 1.48;
      const dSq = segmentDistSqToPoint2D(bladePrevX, bladePrevY, gx, gy, giant.x, giant.y);
      const isInside = dSq <= hitRadius * hitRadius;

      if (isInside) {
        const invLen = 1 / segLen;
        const dirX = segDx * invLen;
        const dirY = segDy * invLen;
        const angle = Math.atan2(dirY, dirX);

        if (!bulletTime.active) {
          // First swipe across airborne/fresh Giant Apple engages Bullet Time!
          bulletTime.lastSliceMs = nowMs;
          bulletTime.lastSlashDirX = dirX;
          bulletTime.lastSlashDirY = dirY;
          bulletTime.wasInside = true;
          bulletTime.strokeAccum = 0;
          registerGiantSliceHit(giant, angle);
        } else {
          // Crazy speed-slicing during Bullet Time (45ms re-arm on re-entry, direction reversal, or long stroke)
          bulletTime.strokeAccum += segLen;
          const dot = dirX * bulletTime.lastSlashDirX + dirY * bulletTime.lastSlashDirY;
          const elapsedSinceLast = nowMs - bulletTime.lastSliceMs;
          const rearmed =
            !bulletTime.wasInside ||
            dot < 0.35 ||
            bulletTime.strokeAccum >= giant.radius * 0.82;

          if (elapsedSinceLast >= SWIPE_REARM_MS && rearmed) {
            bulletTime.lastSliceMs = nowMs;
            bulletTime.lastSlashDirX = dirX;
            bulletTime.lastSlashDirY = dirY;
            bulletTime.strokeAccum = 0;
            registerGiantSliceHit(giant, angle);
          }
          bulletTime.wasInside = true;
        }
      } else {
        bulletTime.wasInside = false;
        bulletTime.strokeAccum = 0;
      }

      bladePrevX = gx;
      bladePrevY = gy;
    }
  }

  function getTwoPointerDist() {
    let p1 = null;
    let p2 = null;
    for (const p of activePointers.values()) {
      if (!p1) p1 = p;
      else {
        p2 = p;
        break;
      }
    }
    if (!p1 || !p2) return 1;
    return Math.max(20, Math.hypot(p2.x - p1.x, p2.y - p1.y));
  }

  function cancelCurrentInteraction() {
    if (mode === 'tree') {
      treeChargeAmount = 0;
      if (stage3D) stage3D.setChargeGlow(0);
    }
    draggedBody = null;
    bladePrevValid = false;
    mode = 'idle';
    primaryPointerId = -1;
    setCursor('');
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const nowMs = performance.now();
    activePointers.set(e.pointerId, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      downTime: nowMs,
    });

    // Two-finger pinch zoom takes immediate priority on mobile multi-touch
    if (activePointers.size === 2) {
      cancelCurrentInteraction();
      mode = 'pinch';
      pinchStartDist = getTwoPointerDist();
      pinchStartZoom = zoomTarget;
      return;
    }
    if (activePointers.size > 2) return;

    if (!setRayFromClient(e.clientX, e.clientY)) return;
    primaryPointerId = e.pointerId;

    const sliceableGiant = findSliceableGiant(false);

    // PRIORITY 1: Active Bullet Time (every tap or swipe slices the Giant Apple!)
    if (bulletTime.active && sliceableGiant) {
      mode = 'slice';
      bladePrevValid = false;
      if (_raycaster.ray.intersectPlane(_bladePlane, _tmpVecB)) {
        pushTrailPoint(_tmpVecB.x, _tmpVecB.y, 0.42);
      }
      _giantPlane.set(_planeNormal, -sliceableGiant.z);
      if (_raycaster.ray.intersectPlane(_giantPlane, _tmpVecC)) {
        bladePrevValid = true;
        bladePrevX = _tmpVecC.x;
        bladePrevY = _tmpVecC.y;
      }
      if (hitTestGiantDirect(sliceableGiant, 1.55)) {
        bulletTime.lastSliceMs = nowMs;
        bulletTime.wasInside = true;
        registerGiantSliceHit(sliceableGiant, null);
      }
      setCursor('crosshair');
      return;
    }

    // PRIORITY 1B: Direct tap/click on an airborne Giant Apple immediately engages Bullet Time!
    if (sliceableGiant && !sliceableGiant.hasLandedOnce && hitTestGiantDirect(sliceableGiant, 1.48)) {
      mode = 'slice';
      bladePrevValid = false;
      if (_raycaster.ray.intersectPlane(_bladePlane, _tmpVecB)) {
        pushTrailPoint(_tmpVecB.x, _tmpVecB.y, 0.42);
      }
      _giantPlane.set(_planeNormal, -sliceableGiant.z);
      if (_raycaster.ray.intersectPlane(_giantPlane, _tmpVecC)) {
        bladePrevValid = true;
        bladePrevX = _tmpVecC.x;
        bladePrevY = _tmpVecC.y;
      }
      bulletTime.lastSliceMs = nowMs;
      bulletTime.wasInside = true;
      registerGiantSliceHit(sliceableGiant, null);
      setCursor('crosshair');
      return;
    }

    // PRIORITY 2: 3D Apple Tree Tap / Long-Press Charge
    if (hitTestTree()) {
      mode = 'tree';
      treePressStartMs = nowMs;
      treePressStartX = e.clientX;
      treePressStartY = e.clientY;
      treeChargeAmount = 0;
      treeChargeSparkAccum = 0;
      return;
    }

    // PRIORITY 3: 3D Apple / Slice 1:1 Drag + Quick-Tap Split + Flick
    const hitBody = hitTestBodyByRay(e.pointerType === 'touch' ? 0.14 : 0.08);
    if (hitBody) {
      // If user grabs a freshly landed Giant Apple and swipes fast, or regular drag:
      mode = 'drag';
      draggedBody = hitBody;
      dragStartMs = nowMs;
      dragStartClientX = e.clientX;
      dragStartClientY = e.clientY;
      dragMovedDist = 0;
      dragVelX = 0;
      dragVelY = 0;
      dragLastMoveMs = nowMs;

      if (intersectZPlane(hitBody.z, _tmpVecA)) {
        dragOffsetX = hitBody.x - _tmpVecA.x;
        dragOffsetY = hitBody.y - _tmpVecA.y;
      } else {
        dragOffsetX = 0;
        dragOffsetY = 0;
      }
      hitBody.vx = 0;
      hitBody.vy = 0;
      hitBody.vz = 0;
      hitBody.useHeroArcGravity = false;
      hitBody.grounded = false;
      return;
    }

    // PRIORITY 1C: Fruit Ninja swipe started in open air while Giant Apple is airborne/sliceable!
    if (sliceableGiant) {
      mode = 'slice';
      bladePrevValid = false;
      processBladeSwipe(e.clientX, e.clientY, nowMs);
      return;
    }

    // PRIORITY 4: Empty space gentle bounded 3D orbit
    mode = 'orbit';
    orbitLastX = e.clientX;
    orbitLastY = e.clientY;
  }

  function onPointerMove(e) {
    const nowMs = performance.now();

    // Desktop hover parallax & tactile cursor feedback when idle
    if (e.pointerType === 'mouse' && mode === 'idle' && domElement) {
      const rect = domElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        const ny = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
        parallaxTargetX = nx * 0.24;
        parallaxTargetY = -ny * 0.14;
      }
      if (bulletTime.active || findSliceableGiant(false)) {
        setCursor('crosshair');
      } else if (setRayFromClient(e.clientX, e.clientY)) {
        if (hitTestTree()) {
          setCursor('pointer');
        } else if (hitTestBodyByRay(0.06)) {
          setCursor('grab');
        } else {
          setCursor('');
        }
      }
    }

    const tracked = activePointers.get(e.pointerId);
    if (!tracked) return;
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    // 2-Finger Pinch Zoom
    if (mode === 'pinch' && activePointers.size >= 2) {
      const dist = getTwoPointerDist();
      zoomTarget = clampZoom(pinchStartZoom * (dist / pinchStartDist));
      return;
    }

    if (e.pointerId !== primaryPointerId) return;

    if (mode === 'slice') {
      processBladeSwipe(e.clientX, e.clientY, nowMs);
      return;
    }

    if (mode === 'tree') {
      const drift = Math.hypot(e.clientX - treePressStartX, e.clientY - treePressStartY);
      if (drift > 44) {
        // Finger wandered off tree -> cancel charge cleanly
        cancelCurrentInteraction();
      }
      return;
    }

    if (mode === 'drag' && draggedBody && draggedBody.active && !draggedBody.retiring) {
      dragMovedDist = Math.max(
        dragMovedDist,
        Math.hypot(e.clientX - dragStartClientX, e.clientY - dragStartClientY)
      );

      // If dragging a recently landed Giant Apple very fast, let it transition smoothly into a slice!
      if (
        draggedBody.isGiant &&
        draggedBody.timeSinceLanded <= GIANT_POST_LAND_SLICE_WINDOW &&
        dragMovedDist > 26
      ) {
        const targetGiant = draggedBody;
        draggedBody = null;
        mode = 'slice';
        bladePrevValid = false;
        registerGiantSliceHit(targetGiant, Math.atan2(e.clientY - dragStartClientY, e.clientX - dragStartClientX));
        return;
      }

      if (setRayFromClient(e.clientX, e.clientY) && intersectZPlane(draggedBody.z, _tmpVecA)) {
        setCursor('grabbing');
        const nextX = clamp(_tmpVecA.x + dragOffsetX, STAGE_MIN_X, STAGE_MAX_X);
        const minY = FLOOR_Y + contactHalfHeight(draggedBody);
        const nextY = clamp(_tmpVecA.y + dragOffsetY, minY, 3.6);
        const dtSec = Math.max(0.004, (nowMs - dragLastMoveMs) * 0.001);
        const instVx = clamp((nextX - draggedBody.x) / dtSec, -15, 15);
        const instVy = clamp((nextY - draggedBody.y) / dtSec, -15, 15);

        dragVelX = dragVelX * 0.55 + instVx * 0.45;
        dragVelY = dragVelY * 0.55 + instVy * 0.45;
        dragLastMoveMs = nowMs;

        draggedBody.x = nextX;
        draggedBody.y = nextY;
        draggedBody.omegaZ = clamp(-dragVelX * 0.6, -8, 8);
      }
      return;
    }

    if (mode === 'orbit') {
      const dx = e.clientX - orbitLastX;
      const dy = e.clientY - orbitLastY;
      orbitLastX = e.clientX;
      orbitLastY = e.clientY;
      const clamped = clampOrbit(yawTarget - dx * 0.0042, pitchTarget + dy * 0.0036);
      yawTarget = clamped.yaw;
      pitchTarget = clamped.pitch;
    }
  }

  function onPointerUpOrCancel(e) {
    const nowMs = performance.now();
    activePointers.delete(e.pointerId);

    if (mode === 'pinch') {
      if (activePointers.size < 2) {
        mode = 'idle';
        primaryPointerId = -1;
      }
      return;
    }

    if (e.pointerId !== primaryPointerId) return;

    const isCancel = e.type === 'pointercancel';

    if (mode === 'tree') {
      if (stage3D) stage3D.setChargeGlow(0);
      treeChargeAmount = 0;
      if (!isCancel) {
        const holdMs = nowMs - treePressStartMs;
        dropFromTree({ forceGiant: holdMs >= LONG_PRESS_MS });
      }
    } else if (mode === 'drag' && draggedBody && draggedBody.active && !draggedBody.retiring) {
      const b = draggedBody;
      const elapsedMs = nowMs - dragStartMs;
      const isQuickTap = !isCancel && dragMovedDist < TAP_MAX_PX && elapsedMs < TAP_MAX_MS;

      if (isQuickTap && b.kind === 'whole' && !b.isGiant && (b.grounded || b.y <= BAR_CONFIG.surfaceY + b.radius + 0.35)) {
        if (Math.random() < TAP_SPLIT_CHANCE) {
          splitRegularApple(b);
        } else {
          // Cute tactile hop on non-splitting quick tap
          b.vy = 2.65;
          b.vx = (Math.random() - 0.5) * 0.7;
          b.omegaZ = (Math.random() < 0.5 ? 1 : -1) * 3.8;
          b.squashVel = -1.6;
          emitSfx('glassBounce', { intensity: 0.35, isGiant: false });
        }
      } else {
        // Velocity-handoff flick (decay velocity if pointer paused before release)
        const staleMs = nowMs - dragLastMoveMs;
        const decay = staleMs > 90 ? 0.2 : 1.0;
        b.vx = clamp(dragVelX * decay, -13.5, 13.5);
        b.vy = clamp(dragVelY * decay, -11.0, 13.5);
        b.omegaZ = clamp(-b.vx * 1.45, -14, 14);
        b.omegaY = clamp((Math.random() - 0.5) * 3.5 + b.vx * 0.4, -8, 8);
      }
    }

    draggedBody = null;
    bladePrevValid = false;
    mode = 'idle';
    primaryPointerId = -1;
    setCursor('');
  }

  function onWheel(e) {
    if (!domElement) return;
    e.preventDefault();
    const delta = clamp(e.deltaY, -180, 180);
    zoomTarget = clampZoom(zoomTarget * (1.0 - delta * 0.0012));
  }

  if (domElement) {
    domElement.addEventListener('pointerdown', onPointerDown);
    domElement.addEventListener('wheel', onWheel, { passive: false });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUpOrCancel);
    window.addEventListener('pointercancel', onPointerUpOrCancel);
  }

  /* --------------------------------------------------------------------------
     HOT-LOOP PHYSICS, COLLISIONS, EFFECTS & CAMERA UPDATE (ZERO ALLOCATIONS!)
  -------------------------------------------------------------------------- */
  function updateBodyPhysics(b, simDt, barBounceY, nowMs) {
    if (b === draggedBody) {
      b.squashVel += (-180.0 * b.squash - 16.0 * b.squashVel) * simDt;
      b.squash += b.squashVel * simDt;
      return;
    }

    const isBulletTarget = bulletTime.active && b === bulletTime.targetApple;
    const g = b.useHeroArcGravity ? GIANT_ARC_GRAVITY : GRAVITY;

    // Gentle hover buoyancy on the Giant Apple while suspended in Bullet Time
    if (isBulletTarget) {
      b.vy += g * 0.25 * simDt;
      b.vx *= Math.pow(0.85, simDt * 10);
      b.x += b.vx * simDt;
      b.y += b.vy * simDt;
      b.y = Math.max(0.58, b.y);
    } else {
      b.vy += g * simDt;
      b.x += b.vx * simDt;
      b.y += b.vy * simDt;
      b.z += b.vz * simDt;
    }

    // Soft elastic Z-channel confinement so apples nestle richly in 3D [-0.14, 0.14]
    if (!b.useHeroArcGravity || b.hasLandedOnce) {
      if (b.z > Z_LIMIT) {
        b.z = Z_LIMIT;
        b.vz = -Math.abs(b.vz) * 0.35;
      } else if (b.z < -Z_LIMIT) {
        b.z = -Z_LIMIT;
        b.vz = Math.abs(b.vz) * 0.35;
      }
      b.vz *= Math.max(0, 1 - 3.0 * simDt);
    } else {
      // Giant Apple gently eases from foreground hero z=0.28 toward z=0.06
      b.z += (0.06 - b.z) * Math.min(1, simDt * 1.4);
    }

    // Horizontal stage boundaries
    const minStageX = STAGE_MIN_X + b.radius;
    const maxStageX = STAGE_MAX_X - b.radius;
    if (b.x < minStageX) {
      b.x = minStageX;
      b.vx = Math.abs(b.vx) * 0.45;
    } else if (b.x > maxStageX) {
      b.x = maxStageX;
      b.vx = -Math.abs(b.vx) * 0.45;
    }

    // Bar-top vs Studio Floor collision (tight sculpted contact height so apples sit flush on the glass bar)
    const barMinX = BAR_CONFIG.barLeftX + b.radius * 0.52;
    const barMaxX = BAR_CONFIG.barRightX - b.radius * 0.52;
    const overBar = b.x >= BAR_CONFIG.barLeftX - 0.04 && b.x <= BAR_CONFIG.barRightX + 0.04;
    const contactH = contactHalfHeight(b);
    const barTopY = BAR_CONFIG.surfaceY + barBounceY + contactH;
    const floorTopY = FLOOR_Y + contactH;

    let hitSurface = false;
    let impactSpeed = 0;
    let onBar = false;

    if (overBar && b.y <= barTopY && b.y >= BAR_CONFIG.centerY - 0.1) {
      // Resting / bouncing on top of the 3D Liquid Glass progress bar
      if (b.vy < 0) {
        impactSpeed = -b.vy;
        const rest = b.isGiant ? 0.34 : b.kind === 'slice' ? 0.36 : 0.42;
        if (impactSpeed > 0.72) {
          b.vy = impactSpeed * rest;
          b.vx *= 0.84;
        } else {
          b.vy = 0;
          b.vx *= Math.max(0, 1 - 7.5 * simDt);
        }
        hitSurface = true;
      }
      b.y = barTopY;
      b.grounded = true;
      onBar = true;

      // Gentle end-cap corral so slow-rolling apples don't spill off the rounded ends
      if (b.x < barMinX && Math.abs(b.vx) < 2.8) {
        b.x = barMinX;
        b.vx = Math.abs(b.vx) * 0.35 + 0.15;
      } else if (b.x > barMaxX && Math.abs(b.vx) < 2.8) {
        b.x = barMaxX;
        b.vx = -Math.abs(b.vx) * 0.35 - 0.15;
      }
    } else if (b.y <= floorTopY) {
      // Studio floor bounce if flicked off the bar
      if (b.vy < 0) {
        impactSpeed = -b.vy;
        if (impactSpeed > 0.72) {
          b.vy = impactSpeed * 0.38;
          b.vx *= 0.82;
        } else {
          b.vy = 0;
          b.vx *= Math.max(0, 1 - 8.0 * simDt);
        }
        hitSurface = true;
      }
      b.y = floorTopY;
      b.grounded = true;
    } else {
      b.grounded = false;
    }

    if (hitSurface && impactSpeed > 0.72) {
      b.useHeroArcGravity = false;
      if (!b.hasLandedOnce) {
        b.hasLandedOnce = true;
        b.timeSinceLanded = 0;
      }

      const normIntensity = clamp(impactSpeed / 8.0, 0.15, 1.0);
      b.squashVel -= clamp(impactSpeed * 0.52, 0.35, 2.3);
      b.omegaZ = clamp(b.omegaZ * 0.55 - b.vx * 1.1, -12, 12);

      if (onBar && stage3D) {
        const barStrength = b.isGiant ? clamp(normIntensity * 2.4, 0.9, 2.5) : normIntensity * 0.85;
        stage3D.impulseBar(barStrength, b.x, VARIANT_WAVE_HEX[b.variant] || '#5ac8fa');
      }

      if (b.isGiant && normIntensity > 0.35) {
        shakeAmp = Math.min(0.16, shakeAmp + normIntensity * 0.1);
        spawnSparkBurst(b.x, b.y - b.radius * 0.7, b.z + 0.1, 16, '#ffd60a', 1.4, 4.2, 0.08, false);
      }

      if (nowMs - b.lastBounceSfxMs > 95) {
        b.lastBounceSfxMs = nowMs;
        emitSfx('glassBounce', { intensity: normIntensity, isGiant: b.isGiant });
      }
    }

    if (b.hasLandedOnce) {
      b.timeSinceLanded += simDt;
    }

    // 3D Spin integration + rolling friction + upright gentle settle
    if (!b.grounded) {
      b.rx += b.omegaX * simDt;
      b.ry += b.omegaY * simDt;
      b.rz += b.omegaZ * simDt;
    } else {
      // Natural rolling coupled to horizontal velocity
      const targetOmegaZ = -b.vx / Math.max(0.1, b.radius);
      b.omegaZ += (targetOmegaZ - b.omegaZ) * Math.min(1, simDt * 8.0);
      b.omegaX *= Math.max(0, 1 - 6.5 * simDt);
      b.omegaY *= Math.max(0, 1 - 5.5 * simDt);
      b.rx += b.omegaX * simDt;
      b.ry += b.omegaY * simDt;
      b.rz += b.omegaZ * simDt;

      // Gentle upright relaxation for whole apples at rest so leaf & stem look charming
      if (b.kind === 'whole' && Math.abs(b.vx) < 0.25 && Math.abs(b.omegaZ) < 0.6) {
        b.rx *= Math.max(0, 1 - 2.6 * simDt);
        // Relax rz softly toward nearest gentle tilt (-0.25..0.25)
        const wrappedRz = ((b.rz + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        b.rz = wrappedRz * Math.max(0, 1 - 2.2 * simDt);
      }

      // Micro-sleep damping to keep 24-apple stacks completely rock-steady
      if (Math.abs(b.vx) < 0.035) b.vx = 0;
      if (Math.abs(b.omegaX) < 0.05) b.omegaX = 0;
      if (Math.abs(b.omegaY) < 0.05) b.omegaY = 0;
      if (Math.abs(b.omegaZ) < 0.05) b.omegaZ = 0;
    }

    // Giant Apple trailing airborne sparkles!
    if (b.isGiant && !b.hasLandedOnce && !isBulletTarget) {
      b.sparkAccum += simDt;
      if (b.sparkAccum >= 0.032) {
        b.sparkAccum = 0;
        const ox = (Math.random() - 0.5) * 0.36;
        const oy = (Math.random() - 0.5) * 0.36;
        spawnSpark(
          b.x + ox,
          b.y + oy,
          b.z + 0.05,
          -b.vx * 0.15 + (Math.random() - 0.5) * 0.6,
          0.35 + Math.random() * 0.6,
          (Math.random() - 0.5) * 0.4,
          '#ffd60a',
          0.072 + Math.random() * 0.04,
          0.42,
          -1.2,
          false
        );
      }
    }

    // Volume-preserving squash-and-stretch spring
    const sqStiff = 210.0;
    const sqDamp = 15.5;
    b.squashVel += (-sqStiff * b.squash - sqDamp * b.squashVel) * simDt;
    b.squash = clamp(b.squash + b.squashVel * simDt, -0.34, 0.34);
  }

  function resolvePairwiseCollisions(barBounceY) {
    const count = _activeBodies.length;
    if (count < 2) return;

    const iterations = 3;
    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < count; i++) {
        const a = _activeBodies[i];
        for (let j = i + 1; j < count; j++) {
          const b = _activeBodies[j];
          // Skip collision with currently Bullet-Time suspended Giant Apple
          if (bulletTime.active && (a === bulletTime.targetApple || b === bulletTime.targetApple)) {
            continue;
          }

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = (b.z - a.z) * 0.72; // Slight Z-nesting softness for plush 3D piles
          const minDist = (a.radius + b.radius) * 0.90;
          const distSq = dx * dx + dy * dy + dz * dz;

          if (distSq >= minDist * minDist || distSq < 1e-8) continue;

          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;

          const aDragged = a === draggedBody;
          const bDragged = b === draggedBody;
          const invMassA = aDragged ? 0 : 1 / a.mass;
          const invMassB = bDragged ? 0 : 1 / b.mass;
          const invSum = invMassA + invMassB;
          if (invSum <= 0) continue;

          const corr = (overlap / invSum) * 0.76;
          a.x -= nx * corr * invMassA;
          a.y -= ny * corr * invMassA;
          a.z = clamp(a.z - nz * corr * invMassA * 0.4, -Z_LIMIT, Z_LIMIT);

          b.x += nx * corr * invMassB;
          b.y += ny * corr * invMassB;
          b.z = clamp(b.z + nz * corr * invMassB * 0.4, -Z_LIMIT, Z_LIMIT);

          // Keep bodies from being pushed below bar surface or floor
          const aOver = a.x >= BAR_CONFIG.barLeftX - 0.04 && a.x <= BAR_CONFIG.barRightX + 0.04;
          const bOver = b.x >= BAR_CONFIG.barLeftX - 0.04 && b.x <= BAR_CONFIG.barRightX + 0.04;
          const aFloor = (aOver ? BAR_CONFIG.surfaceY + barBounceY : FLOOR_Y) + contactHalfHeight(a);
          const bFloor = (bOver ? BAR_CONFIG.surfaceY + barBounceY : FLOOR_Y) + contactHalfHeight(b);
          if (a.y < aFloor) a.y = aFloor;
          if (b.y < bFloor) b.y = bFloor;

          // Velocity impulse on first solver iteration
          if (iter === 0) {
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const rvz = b.vz - a.vz;
            const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

            if (velAlongNormal < 0) {
              const e = Math.abs(velAlongNormal) > 0.65 ? 0.36 : 0.08;
              const jImp = (-(1 + e) * velAlongNormal) / invSum;
              a.vx -= jImp * nx * invMassA;
              a.vy -= jImp * ny * invMassA;
              a.vz -= jImp * nz * invMassA * 0.4;
              b.vx += jImp * nx * invMassB;
              b.vy += jImp * ny * invMassB;
              b.vz += jImp * nz * invMassB * 0.4;

              // Tangential spin coupling
              const tx = -ny;
              const ty = nx;
              const vt = rvx * tx + rvy * ty;
              const spinKick = clamp(vt * 0.6, -4.0, 4.0);
              a.omegaZ += spinKick * 0.35;
              b.omegaZ -= spinKick * 0.35;
            }
          }
        }
      }
    }
  }

  function syncBodyVisuals(b, realDt, nowSec, barBounceY) {
    // Hit recoil spring (runs in real time for razor-sharp Bullet-Time slicing feel!)
    b.hitVelX += (-280.0 * b.hitOffsetX - 20.0 * b.hitVelX) * realDt;
    b.hitVelY += (-280.0 * b.hitOffsetY - 20.0 * b.hitVelY) * realDt;
    b.hitOffsetX = clamp(b.hitOffsetX + b.hitVelX * realDt, -0.22, 0.22);
    b.hitOffsetY = clamp(b.hitOffsetY + b.hitVelY * realDt, -0.22, 0.22);

    let retireScale = 1.0;
    if (b.retiring) {
      b.retireAge += realDt;
      const u = clamp(b.retireAge / 0.32, 0, 1);
      if (u >= 1.0) {
        deactivateBody(b);
        return;
      }
      retireScale = Math.max(0.001, (1 - u) * (1 - u));
    }

    const sy = 1.0 + b.squash * 0.24;
    const sxz = 1.0 / Math.sqrt(Math.max(0.55, sy));
    const baseS = b.visualScale * retireScale;

    b.root.position.set(b.x + b.hitOffsetX, b.y + b.hitOffsetY, b.z);
    b.root.scale.set(baseS * sxz, baseS * sy, baseS * sxz);
    b.spinGroup.rotation.set(b.rx, b.ry, b.rz);

    // Sync Giant Apple Golden Halo Ring
    if (b.isGiant && b.haloIndex >= 0) {
      const h = giantHalos[b.haloIndex];
      h.holder.position.set(b.x + b.hitOffsetX, b.y + b.hitOffsetY, b.z);
      const pulse = 1.0 + Math.sin(nowSec * 5.2) * 0.04 + giantGlowPulse * 0.12;
      h.holder.scale.setScalar(retireScale * pulse);
      h.ringA.rotation.set(0.55 + Math.sin(nowSec * 1.7) * 0.2, nowSec * 1.4, 0.2);
      h.ringB.rotation.set(-0.65, -nowSec * 1.1, nowSec * 0.45);
      const themeFade = currentTheme === 'light' ? 0.46 : 0.76;
      h.ringMat.opacity = clamp((0.52 + giantGlowPulse * 0.22) * themeFade * retireScale, 0, 1);
      h.outerMat.opacity = clamp((0.28 + giantGlowPulse * 0.18) * themeFade * retireScale, 0, 1);
      h.coronaMat.opacity = clamp((0.24 + giantGlowPulse * 0.16) * themeFade * retireScale, 0, 1);
    }

    // Sync Soft Glowing 3D Caustic Light Disc right onto top of 3D Progress Bar beneath each apple!
    const overBar = b.x >= BAR_CONFIG.barLeftX + 0.04 && b.x <= BAR_CONFIG.barRightX - 0.04;
    const heightAboveBar = b.y - contactHalfHeight(b) - (BAR_CONFIG.surfaceY + barBounceY);
    if (overBar && heightAboveBar > -0.15 && heightAboveBar < 2.2) {
      const prox = clamp(1.0 - Math.max(0, heightAboveBar) / 2.2, 0, 1);
      const proxCurve = prox * prox;
      const discScale = (b.radius * 2.45) * (0.9 + (1 - prox) * 0.75) * retireScale;
      const discDepth = Math.min(0.46 * retireScale, discScale * 0.56);
      const themeGain = currentTheme === 'light' ? 0.48 : 0.78;
      b.causticMesh.visible = true;
      b.causticMesh.position.set(b.x, BAR_CONFIG.surfaceY + barBounceY + 0.014, clamp(b.z * 0.6, -0.09, 0.09));
      b.causticMesh.scale.set(discScale, 1.0, discDepth);
      b.causticMat.opacity = clamp(proxCurve * themeGain * retireScale, 0, 0.85);
    } else {
      b.causticMesh.visible = false;
    }
  }

  function updateBladeTrail(realDt) {
    if (trailCount === 0) {
      bladeMesh.visible = false;
      bladeGeo.setDrawRange(0, 0);
      return;
    }

    // Age points & trim expired tail
    let alive = 0;
    for (let i = 0; i < trailCount; i++) {
      trailPts[i].age += realDt * 4.6; // crisp ~0.22s luminous blade persistence
      if (trailPts[i].age < 1.0) {
        alive = i + 1;
      }
    }
    trailCount = alive;

    if (trailCount < 2) {
      bladeMesh.visible = false;
      bladeGeo.setDrawRange(0, 0);
      return;
    }

    bladeMesh.visible = true;
    const maxWidth = bulletTime.active ? 0.145 : 0.115;

    for (let i = 0; i < trailCount; i++) {
      const p = trailPts[i];
      const prev = i > 0 ? trailPts[i - 1] : p;
      const next = i < trailCount - 1 ? trailPts[i + 1] : p;

      let tx = prev.x - next.x;
      let ty = prev.y - next.y;
      const len = Math.hypot(tx, ty);
      if (len > 1e-5) {
        tx /= len;
        ty /= len;
      } else {
        tx = 1;
        ty = 0;
      }
      const nx = -ty;
      const ny = tx;

      const u = i / (trailCount - 1); // 0 = bright tip, 1 = tapered tail
      const life = clamp(1.0 - p.age, 0, 1);
      const width = maxWidth * (1.0 - u) * Math.sqrt(life) * (i === 0 ? 0.35 : 1.0);

      const vi = i * 2;
      bladePosArr[vi * 3] = p.x + nx * width;
      bladePosArr[vi * 3 + 1] = p.y + ny * width;
      bladePosArr[vi * 3 + 2] = p.z;
      bladeEdgeArr[vi] = 1.0;
      bladeLifeArr[vi] = life * (1.0 - u * 0.65);

      bladePosArr[(vi + 1) * 3] = p.x - nx * width;
      bladePosArr[(vi + 1) * 3 + 1] = p.y - ny * width;
      bladePosArr[(vi + 1) * 3 + 2] = p.z;
      bladeEdgeArr[vi + 1] = -1.0;
      bladeLifeArr[vi + 1] = life * (1.0 - u * 0.65);
    }

    bladePosAttr.needsUpdate = true;
    bladeEdgeAttr.needsUpdate = true;
    bladeLifeAttr.needsUpdate = true;
    bladeGeo.setDrawRange(0, (trailCount - 1) * 6);
  }

  function updateVfxPools(realDt, simDt) {
    // 1. Slash arcs (always real-time snappy!)
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const s = slashPool[i];
      if (!s.active) continue;
      s.age += realDt;
      const u = s.age / s.duration;
      if (u >= 1.0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const easeOut = 1 - (1 - u) * (1 - u);
      const sx = (0.45 + easeOut * 1.45) * s.baseScale;
      const sy = (1.15 - u * 0.85) * s.baseScale;
      s.mesh.scale.set(sx, Math.max(0.05, sy), 1.0);
      s.mesh.position.set(
        s.originX + s.dirX * easeOut * 0.22,
        s.originY + s.dirY * easeOut * 0.22,
        s.originZ
      );
      s.mat.opacity = (1 - u) * (1 - u);
    }

    // 2. Shockwave rings (razor-thin optical pulse with crisp quadratic fade)
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const r = shockPool[i];
      if (!r.active) continue;
      r.age += realDt;
      const u = r.age / r.duration;
      if (u >= 1.0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const easeOut = 1 - (1 - u) * (1 - u) * (1 - u);
      const fade = (1 - u) * (1 - u);
      r.mesh.scale.setScalar(0.38 + easeOut * r.maxScale);
      r.mat.opacity = fade * (currentTheme === 'light' ? 0.48 : 0.68);
    }

    // 3. 140 Pooled 3D Crystal Sparks & Juice Particles
    let anySparkUpdated = false;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      if (!sparkActive[i]) continue;
      anySparkUpdated = true;
      const dtUse = sparkRealTime[i] ? realDt * 0.65 : simDt;
      sparkAge[i] += dtUse;
      const u = sparkAge[i] / sparkLife[i];
      if (u >= 1.0) {
        sparkActive[i] = 0;
        sparkAlphaArr[i] = 0;
        sparkSizeArr[i] = 0;
        continue;
      }
      const i3 = i * 3;
      sparkVelY[i] += sparkGravity[i] * dtUse;
      sparkPosArr[i3] += sparkVelX[i] * dtUse;
      sparkPosArr[i3 + 1] += sparkVelY[i] * dtUse;
      sparkPosArr[i3 + 2] += sparkVelZ[i] * dtUse;
      sparkAlphaArr[i] = (1.0 - u) * (1.0 - u);
      sparkSizeArr[i] = sparkBaseSize[i] * (1.0 - u * 0.45);
    }
    if (anySparkUpdated) {
      sparkPosAttr.needsUpdate = true;
      sparkAlphaAttr.needsUpdate = true;
      sparkSizeAttr.needsUpdate = true;
      sparkColorAttr.needsUpdate = true;
    }
  }

  function updateCamera(realDt, nowSec) {
    const basePos = (camera.userData && camera.userData.basePosition) || _fallbackBasePos;
    const baseTarget = (camera.userData && camera.userData.baseTarget) || _fallbackBaseTarget;
    const baseDistance = (camera.userData && camera.userData.baseDistance) || 11.4;

    const damp = Math.min(1, realDt * 8.5);
    yawCurrent += (yawTarget - yawCurrent) * damp;
    pitchCurrent += (pitchTarget - pitchCurrent) * damp;
    zoomCurrent += (zoomTarget - zoomCurrent) * damp;

    const pWeight = bulletTime.active ? 0.15 : 1.0;
    parallaxCurrentX += (parallaxTargetX * pWeight - parallaxCurrentX) * Math.min(1, realDt * 5.0);
    parallaxCurrentY += (parallaxTargetY * pWeight - parallaxCurrentY) * Math.min(1, realDt * 5.0);

    // Cinematic Bullet-Time focus pull toward Giant Apple
    let targetFocusX = 0;
    let targetFocusY = 0;
    let targetZoomBoost = 0;
    if (bulletTime.active && bulletTime.targetApple && bulletTime.targetApple.active) {
      targetFocusX = (bulletTime.targetApple.x - baseTarget.x) * 0.24;
      targetFocusY = (bulletTime.targetApple.y - baseTarget.y) * 0.22;
      targetZoomBoost = 0.16; // Smooth ~16% cinematic focus zoom-in
    }
    bulletFocusX += (targetFocusX - bulletFocusX) * Math.min(1, realDt * 6.5);
    bulletFocusY += (targetFocusY - bulletFocusY) * Math.min(1, realDt * 6.5);
    bulletZoomBoost += (targetZoomBoost - bulletZoomBoost) * Math.min(1, realDt * 6.5);

    // Damped milestone micro-shake
    let shakeX = 0;
    let shakeY = 0;
    if (shakeAmp > 0.001) {
      shakePhase += realDt * 64.0;
      shakeX = Math.sin(shakePhase * 1.13) * shakeAmp;
      shakeY = Math.cos(shakePhase * 1.47) * shakeAmp * 0.85;
      shakeAmp *= Math.pow(0.015, realDt);
      if (shakeAmp < 0.001) shakeAmp = 0;
    }

    const effectiveZoom = clamp(zoomCurrent + bulletZoomBoost, 0.72, 1.65);
    const dist = baseDistance / effectiveZoom;

    const baseOffX = basePos.x - baseTarget.x;
    const baseOffY = basePos.y - baseTarget.y;
    const basePitch = Math.atan2(baseOffY, baseDistance);
    const totalPitch = clamp(basePitch + pitchCurrent, -0.32, 0.46);
    const totalYaw = yawCurrent;

    const cosP = Math.cos(totalPitch);
    const sinP = Math.sin(totalPitch);
    const sinY = Math.sin(totalYaw);
    const cosY = Math.cos(totalYaw);

    _camTarget.set(
      baseTarget.x + bulletFocusX,
      baseTarget.y + bulletFocusY,
      baseTarget.z
    );

    _camOffset.set(
      dist * sinY * cosP + baseOffX + parallaxCurrentX + shakeX,
      dist * sinP + parallaxCurrentY + shakeY,
      dist * cosY * cosP
    );

    camera.position.copy(_camTarget).add(_camOffset);
    camera.lookAt(_camTarget);

    // Subtle ruby-gold crystal specular pulse on Giant Apple (capped so crystal depth stays rich!)
    if (giantGlowPulse > 0.001) {
      giantGlowPulse = Math.max(0, giantGlowPulse - realDt * 4.5);
      const baseEm = currentTheme === 'light' ? _giantLightEmissive : _giantBaseEmissive;
      const baseInt = currentTheme === 'light' ? 0.16 : 0.42;
      appleMaterials.giant.emissive.copy(baseEm).lerp(_giantPulseEmissive, giantGlowPulse * 0.28);
      appleMaterials.giant.emissiveIntensity = baseInt + giantGlowPulse * 0.36;
    } else if (bulletTime.active) {
      const shimmer = 0.05 * (Math.sin(nowSec * 10.0) * 0.5 + 0.5);
      appleMaterials.giant.emissiveIntensity = (currentTheme === 'light' ? 0.18 : 0.45) + shimmer;
    }
  }

  function update(dt, nowSec) {
    const realDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.05);
    const tSec = Number.isFinite(nowSec) ? nowSec : 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : tSec * 1000;

    // 1. Long-press Tree Charge Glow progression
    if (mode === 'tree') {
      const holdMs = nowMs - treePressStartMs;
      if (holdMs > 70) {
        const rawCharge = clamp((holdMs - 70) / (LONG_PRESS_MS - 70), 0, 1);
        treeChargeAmount =
          rawCharge >= 1.0 ? 0.88 + 0.12 * Math.sin(tSec * 22.0) : rawCharge;
        if (stage3D) stage3D.setChargeGlow(treeChargeAmount);

        treeChargeSparkAccum += realDt;
        if (treeChargeSparkAccum >= 0.045) {
          treeChargeSparkAccum = 0;
          const ang = Math.random() * Math.PI * 2;
          const rad = 0.42 + Math.random() * 0.32;
          spawnSpark(
            BAR_CONFIG.treeX + Math.cos(ang) * rad,
            BAR_CONFIG.treeBaseY + 0.14,
            Math.sin(ang) * rad,
            -Math.cos(ang) * 0.25,
            1.4 + Math.random() * 1.1,
            -Math.sin(ang) * 0.25,
            '#ffd60a',
            0.055 + treeChargeAmount * 0.04,
            0.55,
            0.6,
            true
          );
        }
      }
    }

    // 2. Bullet-Time Frenzy lifecycle & timeScale easing
    if (bulletTime.active) {
      bulletTime.elapsed += realDt;
      bulletTime.factor += (1.0 - bulletTime.factor) * Math.min(1, realDt * 12.0);
      bulletTime.timeScale += (BULLET_TIME_SCALE - bulletTime.timeScale) * Math.min(1, realDt * 14.0);

      // Keep Combo HUD screen coordinates pinned smoothly to Giant Apple
      if (bulletTime.targetApple && bulletTime.targetApple.active && cbComboChange && bulletTime.combo > 0) {
        const { screenX, screenY } = projectToScreen(
          bulletTime.targetApple.x,
          bulletTime.targetApple.y + bulletTime.targetApple.radius * 0.55,
          bulletTime.targetApple.z
        );
        // Only emit position update without changing hitSeq (so HUD doesn't re-pop on steady frames)
        if (bulletTime.elapsed >= bulletTime.duration) {
          shatterGiantApple();
        } else {
          const liveTier = computeComboTier(bulletTime.combo);
          cbComboChange({
            active: true,
            combo: bulletTime.combo,
            tier: liveTier,
            screenX,
            screenY,
            isMilestone: liveTier.isMilestone,
            hitSeq: hitSeqCounter,
          });
        }
      } else if (bulletTime.elapsed >= bulletTime.duration) {
        shatterGiantApple();
      }
    } else {
      bulletTime.factor = Math.max(0, bulletTime.factor - realDt * 4.5);
      bulletTime.timeScale += (1.0 - bulletTime.timeScale) * Math.min(1, realDt * 10.0);
      if (Math.abs(bulletTime.timeScale - 1.0) < 0.002) bulletTime.timeScale = 1.0;
    }

    // Decay impact flash smoothly
    if (bulletTime.impactFlash > 0) {
      bulletTime.impactFlash = Math.max(0, bulletTime.impactFlash - realDt * 3.4);
    }
    pushBulletTimeState(false);

    // Hit-stop micro freeze on 10× milestone impact
    let simScale = bulletTime.timeScale;
    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - realDt);
      simScale = 0.01;
    }
    const simDt = realDt * simScale;

    // Read bar live cushion dip from stage3D (zero allocation)
    const barBounceY =
      stage3D && stage3D.barGroup && stage3D.barGroup.children[0]
        ? stage3D.barGroup.children[0].position.y
        : 0;

    // 3. Gather active non-retiring bodies into pre-allocated scratch array
    _activeBodies.length = 0;
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const a = wholePool[i];
      if (!a.active) continue;
      if (!a.retiring) {
        updateBodyPhysics(a, simDt, barBounceY, nowMs);
        _activeBodies.push(a);
      }
    }
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const s = slicePool[i];
      if (!s.active) continue;
      if (!s.retiring) {
        updateBodyPhysics(s, simDt, barBounceY, nowMs);
        _activeBodies.push(s);
      }
    }

    // 4. Full 3D Pairwise Collisions (whole-whole, half-half, whole-half)
    resolvePairwiseCollisions(barBounceY);

    // 5. Sync 3D transforms, caustic light discs & giant halos
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const a = wholePool[i];
      if (a.active) syncBodyVisuals(a, realDt, tSec, barBounceY);
    }
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const s = slicePool[i];
      if (s.active) syncBodyVisuals(s, realDt, tSec, barBounceY);
    }

    // 6. Update 3D Light-Blade Ribbon, Slash Arcs, Shockwaves & Pooled Crystal Sparks
    updateBladeTrail(realDt);
    updateVfxPools(realDt, simDt);

    // 7. Update Studio Camera (Orbit, Zoom, Parallax, Bullet-Time Focus & Shake)
    updateCamera(realDt, tSec);

    return bulletTime.timeScale;
  }

  function getState() {
    const giant = findSliceableGiant(true);
    return {
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
      giantActive: Boolean(giant),
      bulletTimeActive: bulletTime.active,
      bulletTimeRemaining: bulletTime.active ? Math.max(0, bulletTime.duration - bulletTime.elapsed) : 0,
      bulletTimeFactor: bulletTime.factor,
      timeScale: bulletTime.timeScale,
      combo: bulletTime.combo,
      comboTier: computeComboTier(bulletTime.combo),
      zoom: zoomCurrent,
      yaw: yawCurrent,
      pitch: pitchCurrent,
      theme: currentTheme,
    };
  }

  function dispose() {
    if (domElement) {
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('wheel', onWheel);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUpOrCancel);
      window.removeEventListener('pointercancel', onPointerUpOrCancel);
    }
    scene.remove(rootGroup);
    for (let i = 0; i < disposables.length; i++) {
      if (typeof disposables[i].dispose === 'function') {
        disposables[i].dispose();
      }
    }
  }

  // Initialize default dark theme cleanly
  setTheme('dark');

  return {
    update,
    dropFromTree,
    sliceGiantApple,
    clearAll,
    resetCamera,
    getState,
    setTheme,
    dispose,
  };
}
