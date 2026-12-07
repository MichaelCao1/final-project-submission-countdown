import * as THREE from 'three';
import {
  MAX_APPLES,
  MAX_HALVES,
  MAX_GIFTS,
  GIFT_DROP_CHANCE,
  GIFT_POP_CHANCE,
  GIFT_BONUS_MS,
  GIFT_SCAM_DELAY_MS,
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
 * 3D Cupertino Obsidian Dark Liquid Glass Apple Physics, Direct Manipulation,
 * Fruit Ninja Giant Apple Bullet-Time Frenzy & 3D Christmas Gift Box FX Engine
 * (3D Gift Box -> 36 Confetti Streamers -> Low-Air 54-Particle Firework -> +1:00 & 10s Scam Prank).
 *
 * IRON RULES:
 * - Obsidian Dark ONLY (`setTheme()` kept as safe no-op).
 * - ZERO per-frame `new THREE.*` allocations inside `update()` or event handlers.
 * - Smooth sculpted vertex normals everywhere (zero flatShading).
 * - Preserves MAX_APPLES = 24, MAX_HALVES = 10, MAX_GIFTS = 6, tree clicks never pre-split apples.
 */

const GRAVITY = -13.5;
const GIANT_ARC_GRAVITY = -9.18;
const REGULAR_RADIUS = 0.23;
const GIANT_RADIUS = 0.44;
const HALF_RADIUS = 0.175;
const HALF_VISUAL_SCALE = 0.23;
const WEDGE_RADIUS = 0.245;
const WEDGE_VISUAL_SCALE = 0.35;
const GIFT_RADIUS = 0.245;
const GIFT_VISUAL_SCALE = 1.02;
const GIFT_CONTACT_HALF_HEIGHT = 0.228 * GIFT_VISUAL_SCALE; // Matches baked giftRibbonGeo bottom (-0.228)

const WHOLE_POOL_SIZE = 36; // MAX_APPLES (24) + retiring headroom
const SLICE_POOL_SIZE = 24; // MAX_HALVES (10) + retiring headroom
const GIFT_POOL_SIZE = 10; // MAX_GIFTS (6) + retiring headroom
const POPPED_LID_POOL_SIZE = 6;
const GIANT_HALO_POOL_SIZE = 4;
const SPARK_POOL_SIZE = 200; // Expanded headroom for firework rocket trails + gift sparkles + apple FX
const SLASH_POOL_SIZE = 12;
const SHOCKWAVE_POOL_SIZE = 12;
const TRAIL_MAX_POINTS = 24;

const CONFETTI_PER_POP = 36;
const CONFETTI_POOL_SIZE = 144; // 4 simultaneous 36-ribbon bursts (1 InstancedMesh Draw Call)
const FIREWORK_ROCKET_POOL_SIZE = 6;
const FIREWORK_PARTICLES_PER_BURST = 54;
const FIREWORK_PARTICLE_POOL_SIZE = 270; // 5 simultaneous 54-particle blossoms (1 Points Draw Call)
const FIREWORK_FLASH_POOL_SIZE = 6;
const SCAM_TIMER_POOL_SIZE = 16;

const LONG_PRESS_MS = 380;
const TAP_MAX_MS = 260;
const TAP_MAX_PX = 6;
const GIFT_TAP_MAX_MS = 320;
const GIFT_TAP_MAX_PX = 12;
const SWIPE_REARM_MS = 45;
const GIFT_SLICE_COOLDOWN_MS = 280;
const GIANT_POST_LAND_SLICE_WINDOW = 1.5;

const FLOOR_Y = BAR_CONFIG.treeBaseY - 0.02;
const Z_LIMIT = 0.14;
const STAGE_MIN_X = -5.1;
const STAGE_MAX_X = 4.9;

const SCAM_MESSAGE = "That's a scam. Keep grinding!";
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// 3D Christmas Apple Tree collision volume (sculpted plinth, trunk, 3 pine tiers & star)
const TREE_COLLIDERS = Object.freeze([
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 0.08, z: 0, r: 0.48 }),
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 0.34, z: 0, r: 0.22 }),
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 0.68, z: 0, r: 0.72 }),
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 1.12, z: 0, r: 0.54 }),
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 1.50, z: 0, r: 0.36 }),
  Object.freeze({ x: BAR_CONFIG.treeX, y: BAR_CONFIG.treeBaseY + 1.98, z: 0, r: 0.22 }),
]);
const TREE_COLLIDE_GRACE_SEC = 0.36;

const VARIANT_CAUSTIC_HEX = Object.freeze({
  ruby: 0xff375f,
  silver: 0x8cd2ff,
  jade: 0x30d158,
  giant: 0xffc83d,
  gift: 0xffd60a,
});

const VARIANT_WAVE_HEX = Object.freeze({
  ruby: '#ff5277',
  silver: '#a8dcff',
  jade: '#44e574',
  giant: '#ffd60a',
  gift: '#ffd60a',
});

// Festive Apple Studio confetti & firework palettes
const CONFETTI_PALETTE_HEX = Object.freeze([
  0xffd60a, // Apple Gold
  0xff375f, // Crimson
  0x5ac8fa, // Electric Cyan
  0x30d158, // Emerald
  0xbf5af2, // Prism Violet
  0xffffff, // Pearl White
]);

const FIREWORK_THEMES = Object.freeze([
  Object.freeze([0xffd60a, 0xff375f, 0x5ac8fa, 0xfff8dc]),
  Object.freeze([0x5ac8fa, 0xbf5af2, 0xffd60a, 0xffffff]),
  Object.freeze([0x30d158, 0xffd60a, 0xff375f, 0xfff4d0]),
  Object.freeze([0xff375f, 0xbf5af2, 0x5ac8fa, 0xffd60a]),
]);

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

  const grad = ctx.createRadialGradient(c, c, c * 0.06, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.32, 'rgba(255, 234, 168, 0.52)');
  grad.addColorStop(0.68, 'rgba(255, 190, 64, 0.16)');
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

/**
 * Builds a sleek smoothly-waved 3D satin confetti streamer ribbon geometry
 * centered at origin (~0.185 long x 0.048 wide) so tumbling catches rich studio speculars.
 */
function buildConfettiRibbonGeometry(segs = 6) {
  const length = 0.185;
  const halfW = 0.025;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0..1
    const x = (u - 0.5) * length;
    const waveZ = Math.sin(u * Math.PI * 1.65) * 0.019;
    const twist = (u - 0.5) * 0.52;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);

    const vi = i * 2;
    // Top edge
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = halfW * ct;
    positions[vi * 3 + 2] = waveZ + halfW * st;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 1;

    // Bottom edge
    positions[(vi + 1) * 3] = x;
    positions[(vi + 1) * 3 + 1] = -halfW * ct;
    positions[(vi + 1) * 3 + 2] = waveZ - halfW * st;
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
   CUSTOM SHADERS (3D Luminous Blade Ribbon, Pooled Sparks & HDR Firework Blossom)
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
    gl_FragColor = vec4(tex.rgb * vColor * 1.38, alpha);
  }
`;

const FIREWORK_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aTwinkle;
  uniform float uPixelRatio;
  uniform float uTime;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vTwinkle = 0.68 + 0.32 * sin(uTime * 28.0 + aTwinkle);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 430.0) / dist, 2.0, 68.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FIREWORK_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vAlpha;
    if (alpha < 0.01) discard;
    float hotCore = smoothstep(0.32, 0.94, tex.a);
    vec3 hdrCol = mix(vColor, vec3(1.0, 0.98, 0.92), hotCore * 0.44) * (1.72 + 0.82 * vTwinkle);
    gl_FragColor = vec4(tex.rgb * hdrCol, alpha);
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
  const cbFireworkBloom =
    typeof callbacks.onFireworkBloom === 'function' ? callbacks.onFireworkBloom : null;
  const cbTimeBonus = typeof callbacks.onTimeBonus === 'function' ? callbacks.onTimeBonus : null;
  const cbTimeScam = typeof callbacks.onTimeScam === 'function' ? callbacks.onTimeScam : null;
  const cbSfx = typeof callbacks.onSfx === 'function' ? callbacks.onSfx : null;

  let lastGlobalBounceSfxMs = 0;

  const emitSfx = (event, data) => {
    if (event === 'glassBounce') {
      const now = performance.now();
      if (now - lastGlobalBounceSfxMs < 55) return;
      lastGlobalBounceSfxMs = now;
    }
    if (cbSfx) cbSfx(event, data);
  };

  const initialPixelRatio =
    typeof window !== 'undefined' ? Math.min(2.0, window.devicePixelRatio || 1.0) : 1.0;

  /* --------------------------------------------------------------------------
     PRE-ALLOCATED SCRATCH OBJECTS (STRICTLY ZERO PER-FRAME ALLOCATIONS!)
  -------------------------------------------------------------------------- */
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _bladePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.4);
  const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const _giantPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const _giftPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const _planeNormal = new THREE.Vector3(0, 0, 1);
  const _tmpVecA = new THREE.Vector3();
  const _tmpVecB = new THREE.Vector3();
  const _tmpVecC = new THREE.Vector3();
  const _tmpVecD = new THREE.Vector3();
  const _tmpProj = new THREE.Vector3();
  const _camTarget = new THREE.Vector3();
  const _camOffset = new THREE.Vector3();
  const _tmpColor = new THREE.Color();
  const _giantBaseEmissive = new THREE.Color(0x8f2208);
  const _giantPulseEmissive = new THREE.Color(0xffd60a);
  const _fallbackBasePos = new THREE.Vector3(0, 0.55, 11.4);
  const _fallbackBaseTarget = new THREE.Vector3(0.2, 0.18, 0);

  // Pre-allocated scratch transforms for InstancedMesh Confetti Streamers
  const _confettiPos = new THREE.Vector3();
  const _confettiEuler = new THREE.Euler();
  const _confettiQuat = new THREE.Quaternion();
  const _confettiScale = new THREE.Vector3();
  const _confettiMat4 = new THREE.Matrix4();
  const _zeroMat4 = new THREE.Matrix4().makeScale(0, 0, 0);

  // Pre-allocated collision body pointer array (avoids concat/allocation per frame!)
  const _activeBodies = [];

  /* --------------------------------------------------------------------------
     MATERIALS (Obsidian Dark Pro Studio Liquid Glass Apples & Festive Gift Boxes)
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
        emissiveIntensity: 0.42,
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
        envMapIntensity: 2.05,
      })
    ),
  };

  // Glossy Holiday Crimson & Emerald Glass-Lacquer Gift Box Materials + Metallic Gold Ribbon
  const giftMaterials = {
    crimson: track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff2952,
        attenuationColor: new THREE.Color(0xa60026),
        attenuationDistance: 0.62,
        emissive: new THREE.Color(0x520618),
        emissiveIntensity: 0.34,
        transmission: 0.22,
        thickness: 0.72,
        ior: 1.5,
        roughness: 0.075,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        envMapIntensity: 1.88,
      })
    ),
    emerald: track(
      new THREE.MeshPhysicalMaterial({
        color: 0x1fd165,
        attenuationColor: new THREE.Color(0x06632a),
        attenuationDistance: 0.66,
        emissive: new THREE.Color(0x07401c),
        emissiveIntensity: 0.32,
        transmission: 0.22,
        thickness: 0.72,
        ior: 1.49,
        roughness: 0.075,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        envMapIntensity: 1.82,
      })
    ),
  };

  const giftGoldMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffd966,
      emissive: new THREE.Color(0x704906),
      emissiveIntensity: 0.38,
      metalness: 0.88,
      roughness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 2.15,
    })
  );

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
      supported: false,
      hasLandedOnce: false,
      timeSinceLanded: 0,
      useHeroArcGravity: false,
      lastBounceSfxMs: 0,
      treeCollideGrace: 0,
      lastTreeHitMs: 0,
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
      supported: false,
      hasLandedOnce: false,
      timeSinceLanded: 0,
      useHeroArcGravity: false,
      lastBounceSfxMs: 0,
      treeCollideGrace: 0,
      lastTreeHitMs: 0,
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
     OBJECT POOL 2B: 3D CHRISTMAS GIFT BOXES (10 pre-allocated rigs, cap = 6)
  -------------------------------------------------------------------------- */
  const giftPool = [];
  for (let i = 0; i < GIFT_POOL_SIZE; i++) {
    const root = new THREE.Group();
    root.visible = false;
    rootGroup.add(root);

    const spinGroup = new THREE.Group();
    root.add(spinGroup);

    const boxMesh = new THREE.Mesh(bakedAssets.giftBoxGeo, giftMaterials.crimson);
    boxMesh.castShadow = true;
    boxMesh.receiveShadow = true;
    spinGroup.add(boxMesh);

    const ribbonMesh = new THREE.Mesh(bakedAssets.giftRibbonGeo, giftGoldMat);
    ribbonMesh.castShadow = true;
    ribbonMesh.receiveShadow = true;
    spinGroup.add(ribbonMesh);

    // Lid + sculpted 4-loop bow grouped together so resist-rattle bounces the lid smoothly!
    const lidGroup = new THREE.Group();
    spinGroup.add(lidGroup);

    const lidMesh = new THREE.Mesh(bakedAssets.giftLidGeo, giftMaterials.crimson);
    lidMesh.castShadow = true;
    lidMesh.receiveShadow = true;
    lidGroup.add(lidMesh);

    const bowMesh = new THREE.Mesh(bakedAssets.giftBowGeo, giftGoldMat);
    bowMesh.castShadow = true;
    bowMesh.receiveShadow = true;
    lidGroup.add(bowMesh);

    const causticMat = track(
      new THREE.MeshBasicMaterial({
        map: causticTex,
        color: VARIANT_CAUSTIC_HEX.gift,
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

    giftPool.push({
      kind: 'gift',
      poolIndex: i,
      active: false,
      retiring: false,
      retireAge: 0,
      spawnSeq: 0,
      variant: 'gift',
      giftColorVariant: 'crimson',
      isGiant: false,
      isWedge: false,
      radius: GIFT_RADIUS,
      visualScale: GIFT_VISUAL_SCALE,
      mass: GIFT_RADIUS * GIFT_RADIUS * GIFT_RADIUS * 1.15,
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
      wiggleAngle: 0,
      wiggleVel: 0,
      lidLiftY: 0,
      lidLiftVel: 0,
      lidTiltZ: 0,
      lidTiltVel: 0,
      lastSliceAttemptMs: 0,
      grounded: false,
      supported: false,
      hasLandedOnce: false,
      timeSinceLanded: 0,
      useHeroArcGravity: false,
      lastBounceSfxMs: 0,
      treeCollideGrace: 0,
      lastTreeHitMs: 0,
      sparkAccum: 0,
      haloIndex: -1,
      root,
      spinGroup,
      boxMesh,
      ribbonMesh,
      lidGroup,
      lidMesh,
      bowMesh,
      causticMesh,
      causticMat,
    });
  }

  /* --------------------------------------------------------------------------
     OBJECT POOL 2C: POPPED TUMBLING GIFT LIDS (6 pre-allocated rigs)
  -------------------------------------------------------------------------- */
  const poppedLidPool = [];
  for (let i = 0; i < POPPED_LID_POOL_SIZE; i++) {
    const holder = new THREE.Group();
    holder.visible = false;
    rootGroup.add(holder);

    const lidMesh = new THREE.Mesh(bakedAssets.giftLidGeo, giftMaterials.crimson);
    lidMesh.castShadow = true;
    holder.add(lidMesh);

    const bowMesh = new THREE.Mesh(bakedAssets.giftBowGeo, giftGoldMat);
    bowMesh.castShadow = true;
    holder.add(bowMesh);

    poppedLidPool.push({
      active: false,
      age: 0,
      duration: 0.68,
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
      holder,
      lidMesh,
    });
  }
  let nextPoppedLidCursor = 0;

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
    uIntensity: { value: 1.05 },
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
     OBJECT POOL 5: 3D FLASHING SLASH ARCS (12 pre-allocated)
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
     OBJECT POOL 6: 3D EXPANDING SHOCKWAVE / FIREWORK FLASH RINGS (12)
  -------------------------------------------------------------------------- */
  const shockRingGeo = track(new THREE.TorusGeometry(0.45, 0.008, 12, 64));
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
     OBJECT POOL 7: 200 POOLED 3D CRYSTAL JUICE & SPARK PARTICLES (1 Draw Call)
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
    uPixelRatio: { value: initialPixelRatio },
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

  /* --------------------------------------------------------------------------
     OBJECT POOL 8: 144 GLOSSY 3D CONFETTI STREAMERS (1 Single InstancedMesh Call!)
  -------------------------------------------------------------------------- */
  const confettiGeo = track(buildConfettiRibbonGeometry(6));
  const confettiMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0x161820),
      emissiveIntensity: 0.28,
      metalness: 0.34,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 2.35,
      side: THREE.DoubleSide,
    })
  );
  const confettiInstancedMesh = new THREE.InstancedMesh(
    confettiGeo,
    confettiMat,
    CONFETTI_POOL_SIZE
  );
  confettiInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  confettiInstancedMesh.frustumCulled = false;
  confettiInstancedMesh.visible = false;
  confettiInstancedMesh.renderOrder = 11;
  rootGroup.add(confettiInstancedMesh);

  // Pre-allocate instanceColor buffer and zero out matrices at startup (zero lazy runtime alloc!)
  _tmpColor.setHex(0xffffff);
  for (let i = 0; i < CONFETTI_POOL_SIZE; i++) {
    confettiInstancedMesh.setMatrixAt(i, _zeroMat4);
    confettiInstancedMesh.setColorAt(i, _tmpColor);
  }
  confettiInstancedMesh.instanceMatrix.needsUpdate = true;
  if (confettiInstancedMesh.instanceColor) {
    confettiInstancedMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    confettiInstancedMesh.instanceColor.needsUpdate = true;
  }

  const confettiActive = new Uint8Array(CONFETTI_POOL_SIZE);
  const confettiX = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiY = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiZ = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiVx = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiVy = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiVz = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiRx = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiRy = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiRz = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiOx = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiOy = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiOz = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiAge = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiLife = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiScaleArr = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiFlutterPhase = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiFlutterFreq = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiFlutterAmp = new Float32Array(CONFETTI_POOL_SIZE);
  const confettiDrag = new Float32Array(CONFETTI_POOL_SIZE);

  let nextConfettiCursor = 0;
  let activeConfettiCount = 0;

  /* --------------------------------------------------------------------------
     OBJECT POOL 9: MINI 3D FIREWORK ROCKETS + 270 HDR BLOSSOM PARTICLES + FLASH ORBS
  -------------------------------------------------------------------------- */
  const rocketHeadGeo = track(new THREE.SphereGeometry(0.052, 16, 12));
  const rocketTailGeo = track(new THREE.CylinderGeometry(0.036, 0.004, 0.34, 12, 1, true));
  rocketTailGeo.translate(0, -0.18, 0);

  const fireworkRockets = [];
  for (let i = 0; i < FIREWORK_ROCKET_POOL_SIZE; i++) {
    const holder = new THREE.Group();
    holder.visible = false;
    rootGroup.add(holder);

    const headMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
      })
    );
    headMat.color.setRGB(2.4, 2.0, 1.1);
    const headMesh = new THREE.Mesh(rocketHeadGeo, headMat);
    headMesh.scale.set(0.88, 1.85, 0.88);
    headMesh.renderOrder = 14;
    holder.add(headMesh);

    const tailMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffc845,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const tailMesh = new THREE.Mesh(rocketTailGeo, tailMat);
    tailMesh.renderOrder = 13;
    holder.add(tailMesh);

    const glowMat = track(
      new THREE.SpriteMaterial({
        map: softHaloTex,
        color: 0xffe07a,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(0.62, 0.62, 1.0);
    glowSprite.renderOrder = 13;
    holder.add(glowSprite);

    fireworkRockets.push({
      active: false,
      age: 0,
      duration: 0.42,
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 0,
      targetY: 0.8,
      targetZ: 0.24,
      prevX: 0,
      prevY: 0,
      prevZ: 0,
      wobblePhase: 0,
      emberAccum: 0,
      themeIndex: 0,
      holder,
      headMat,
      tailMat,
      glowMat,
    });
  }
  let nextRocketCursor = 0;

  // Apex radial flash orbs + active burst counters (for getState().activeFireworks)
  const fireworkFlashes = [];
  for (let i = 0; i < FIREWORK_FLASH_POOL_SIZE; i++) {
    const mat = track(
      new THREE.SpriteMaterial({
        map: softHaloTex,
        color: 0xfff2b2,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 14;
    rootGroup.add(sprite);

    fireworkFlashes.push({
      active: false,
      age: 0,
      flashDuration: 0.28,
      blossomDuration: 1.55,
      sprite,
      mat,
    });
  }
  let nextFlashCursor = 0;

  // 270 HDR Spherical Firework Blossom Particles (1 Single Points Draw Call)
  const fwPosArr = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE * 3);
  const fwAlphaArr = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwSizeArr = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwColorArr = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE * 3);
  const fwTwinkleArr = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);

  const fwVelX = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwVelY = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwVelZ = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwAge = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwLife = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwBaseSize = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwDrag = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwGravity = new Float32Array(FIREWORK_PARTICLE_POOL_SIZE);
  const fwActive = new Uint8Array(FIREWORK_PARTICLE_POOL_SIZE);

  const fwGeo = track(new THREE.BufferGeometry());
  const fwPosAttr = new THREE.BufferAttribute(fwPosArr, 3);
  const fwAlphaAttr = new THREE.BufferAttribute(fwAlphaArr, 1);
  const fwSizeAttr = new THREE.BufferAttribute(fwSizeArr, 1);
  const fwColorAttr = new THREE.BufferAttribute(fwColorArr, 3);
  const fwTwinkleAttr = new THREE.BufferAttribute(fwTwinkleArr, 1);
  fwPosAttr.setUsage(THREE.DynamicDrawUsage);
  fwAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  fwSizeAttr.setUsage(THREE.DynamicDrawUsage);
  fwColorAttr.setUsage(THREE.DynamicDrawUsage);
  fwTwinkleAttr.setUsage(THREE.DynamicDrawUsage);
  fwGeo.setAttribute('position', fwPosAttr);
  fwGeo.setAttribute('aAlpha', fwAlphaAttr);
  fwGeo.setAttribute('aSize', fwSizeAttr);
  fwGeo.setAttribute('aColor', fwColorAttr);
  fwGeo.setAttribute('aTwinkle', fwTwinkleAttr);

  const fireworkUniforms = {
    uMap: { value: bakedAssets.particleTex },
    uPixelRatio: { value: initialPixelRatio },
    uTime: { value: 0 },
  };
  const fwMat = track(
    new THREE.ShaderMaterial({
      vertexShader: FIREWORK_VERT,
      fragmentShader: FIREWORK_FRAG,
      uniforms: fireworkUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    })
  );
  const fireworkPointsMesh = new THREE.Points(fwGeo, fwMat);
  fireworkPointsMesh.frustumCulled = false;
  fireworkPointsMesh.renderOrder = 14;
  rootGroup.add(fireworkPointsMesh);

  let nextFwParticleCursor = 0;

  /* --------------------------------------------------------------------------
     OBJECT POOL 10: 10-SECOND SCAM REVEAL TIMERS (Pre-allocated, Zero GC)
  -------------------------------------------------------------------------- */
  const scamTimers = [];
  for (let i = 0; i < SCAM_TIMER_POOL_SIZE; i++) {
    scamTimers.push({
      active: false,
      remaining: 0,
      deadlineMs: 0,
      deltaMs: GIFT_BONUS_MS,
    });
  }

  /* --------------------------------------------------------------------------
     VFX SPAWNERS (ZERO PER-FRAME ALLOCATIONS)
  -------------------------------------------------------------------------- */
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

  function spawnPoppedLid(x, y, z, rx, ry, rz, giftColorVariant) {
    const lid = poppedLidPool[nextPoppedLidCursor];
    nextPoppedLidCursor = (nextPoppedLidCursor + 1) % POPPED_LID_POOL_SIZE;
    lid.active = true;
    lid.age = 0;
    lid.duration = 0.68;
    lid.x = x;
    lid.y = y + 0.04;
    lid.z = z;
    lid.vx = (Math.random() - 0.5) * 2.5;
    lid.vy = 4.4 + Math.random() * 1.4;
    lid.vz = 0.35 + Math.random() * 0.65;
    lid.rx = rx;
    lid.ry = ry;
    lid.rz = rz;
    lid.omegaX = (Math.random() - 0.5) * 10.0;
    lid.omegaY = (Math.random() - 0.5) * 9.0;
    lid.omegaZ = (Math.random() < 0.5 ? 1 : -1) * (7.0 + Math.random() * 4.5);
    lid.lidMesh.material = giftMaterials[giftColorVariant] || giftMaterials.crimson;
    lid.holder.position.set(lid.x, lid.y, lid.z);
    lid.holder.rotation.set(lid.rx, lid.ry, lid.rz);
    lid.holder.scale.setScalar(GIFT_VISUAL_SCALE);
    lid.holder.visible = true;
  }

  function spawnConfettiBurst(x, y, z, count = CONFETTI_PER_POP) {
    let colorChanged = false;
    for (let k = 0; k < count; k++) {
      const idx = nextConfettiCursor;
      nextConfettiCursor = (nextConfettiCursor + 1) % CONFETTI_POOL_SIZE;

      if (!confettiActive[idx]) {
        activeConfettiCount += 1;
      }
      confettiActive[idx] = 1;

      const az = (k / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const radialSpeed = 1.45 + Math.random() * 3.1;
      confettiX[idx] = x + Math.cos(az) * 0.08;
      confettiY[idx] = y + 0.14 + Math.random() * 0.08;
      confettiZ[idx] = z + Math.sin(az) * 0.06 + 0.05;

      confettiVx[idx] = Math.cos(az) * radialSpeed;
      confettiVy[idx] = 4.1 + Math.random() * 3.5;
      confettiVz[idx] = Math.sin(az) * radialSpeed * 0.58 + 0.35;

      confettiRx[idx] = Math.random() * Math.PI * 2;
      confettiRy[idx] = Math.random() * Math.PI * 2;
      confettiRz[idx] = Math.random() * Math.PI * 2;
      confettiOx[idx] = (Math.random() - 0.5) * 15.0;
      confettiOy[idx] = (Math.random() - 0.5) * 13.0;
      confettiOz[idx] = (Math.random() - 0.5) * 15.0;

      confettiAge[idx] = 0;
      confettiLife[idx] = 2.05 + Math.random() * 0.95;
      confettiScaleArr[idx] = 0.88 + Math.random() * 0.44;
      confettiFlutterPhase[idx] = Math.random() * Math.PI * 2;
      confettiFlutterFreq[idx] = 5.2 + Math.random() * 4.2;
      confettiFlutterAmp[idx] = 0.42 + Math.random() * 0.48;
      confettiDrag[idx] = 1.85 + Math.random() * 0.75;

      // Cycle all 6 festive Apple colors evenly so every pop looks brilliantly colorful!
      const colorHex = CONFETTI_PALETTE_HEX[k % CONFETTI_PALETTE_HEX.length];
      _tmpColor.setHex(colorHex).multiplyScalar(1.24);
      confettiInstancedMesh.setColorAt(idx, _tmpColor);

      // Write valid initial matrix immediately so frame-0 renders cleanly without 1-frame delay
      _confettiPos.set(confettiX[idx], confettiY[idx], confettiZ[idx]);
      _confettiEuler.set(confettiRx[idx], confettiRy[idx], confettiRz[idx]);
      _confettiQuat.setFromEuler(_confettiEuler);
      const sc0 = confettiScaleArr[idx];
      _confettiScale.set(sc0, sc0, sc0);
      _confettiMat4.compose(_confettiPos, _confettiQuat, _confettiScale);
      confettiInstancedMesh.setMatrixAt(idx, _confettiMat4);
      colorChanged = true;
    }

    confettiInstancedMesh.visible = true;
    confettiInstancedMesh.instanceMatrix.needsUpdate = true;
    if (colorChanged && confettiInstancedMesh.instanceColor) {
      confettiInstancedMesh.instanceColor.needsUpdate = true;
    }
  }

  let fireworkThemeCursor = 0;

  function launchFireworkRocket(x, y, z) {
    const rocket = fireworkRockets[nextRocketCursor];
    nextRocketCursor = (nextRocketCursor + 1) % FIREWORK_ROCKET_POOL_SIZE;

    const themeIndex = fireworkThemeCursor % FIREWORK_THEMES.length;
    fireworkThemeCursor += 1;

    rocket.active = true;
    rocket.age = 0;
    rocket.duration = 0.42;
    rocket.startX = x;
    rocket.startY = y + 0.14;
    rocket.startZ = z + 0.08;
    // Low-air apex right above progress bar (y = 0.58..0.94), crystal clear below 3D clock on Desktop & Mobile!
    rocket.targetX = clamp(x + (Math.random() - 0.5) * 0.72, -2.35, 2.05);
    rocket.targetY = 0.58 + Math.random() * 0.36;
    rocket.targetZ = 0.24;
    rocket.prevX = rocket.startX;
    rocket.prevY = rocket.startY;
    rocket.prevZ = rocket.startZ;
    rocket.wobblePhase = Math.random() * Math.PI * 2;
    rocket.emberAccum = 0;
    rocket.themeIndex = themeIndex;

    const primaryHex = FIREWORK_THEMES[themeIndex][0];
    rocket.tailMat.color.setHex(primaryHex);
    rocket.glowMat.color.setHex(primaryHex);
    rocket.holder.position.set(rocket.startX, rocket.startY, rocket.startZ);
    rocket.holder.rotation.set(0, 0, 0);
    rocket.holder.visible = true;

    emitSfx('fireworkLaunch');
  }

  function detonateFirework(x, y, z, themeIndex) {
    const theme = FIREWORK_THEMES[themeIndex % FIREWORK_THEMES.length];
    const outerCount = 42;
    const coreCount = FIREWORK_PARTICLES_PER_BURST - outerCount; // 12 -> total = 54!

    // 1. 42-particle 3D Fibonacci spherical peony shell
    for (let i = 0; i < outerCount; i++) {
      const idx = nextFwParticleCursor;
      nextFwParticleCursor = (nextFwParticleCursor + 1) % FIREWORK_PARTICLE_POOL_SIZE;

      const u = (i + 0.5) / outerCount;
      const ny = 1 - 2 * u;
      const rRing = Math.sqrt(Math.max(0, 1 - ny * ny));
      const theta = GOLDEN_ANGLE * i + (Math.random() - 0.5) * 0.18;
      const nx = Math.cos(theta) * rRing;
      const nz = Math.sin(theta) * rRing;

      const speed = 2.6 + Math.random() * 1.45;
      const i3 = idx * 3;
      fwPosArr[i3] = x + nx * 0.04;
      fwPosArr[i3 + 1] = y + ny * 0.04;
      fwPosArr[i3 + 2] = z + nz * 0.04;

      fwVelX[idx] = nx * speed;
      fwVelY[idx] = ny * speed + 0.35;
      fwVelZ[idx] = nz * speed * 0.72;
      fwAge[idx] = 0;
      fwLife[idx] = 1.25 + Math.random() * 0.45;
      fwBaseSize[idx] = 0.125 + Math.random() * 0.055;
      fwDrag[idx] = 2.05 + Math.random() * 0.35;
      fwGravity[idx] = -2.35;
      fwTwinkleArr[idx] = Math.random() * Math.PI * 2;
      fwActive[idx] = 1;

      const colHex = theme[i % theme.length];
      _tmpColor.setHex(colHex);
      fwColorArr[i3] = _tmpColor.r;
      fwColorArr[i3 + 1] = _tmpColor.g;
      fwColorArr[i3 + 2] = _tmpColor.b;
      fwAlphaArr[idx] = 1.0;
      fwSizeArr[idx] = fwBaseSize[idx];
    }

    // 2. 12-particle dazzling golden-pearl inner core starburst
    for (let i = 0; i < coreCount; i++) {
      const idx = nextFwParticleCursor;
      nextFwParticleCursor = (nextFwParticleCursor + 1) % FIREWORK_PARTICLE_POOL_SIZE;

      const u = (i + 0.5) / coreCount;
      const ny = 1 - 2 * u;
      const rRing = Math.sqrt(Math.max(0, 1 - ny * ny));
      const theta = GOLDEN_ANGLE * (i + 7) + (Math.random() - 0.5) * 0.25;
      const nx = Math.cos(theta) * rRing;
      const nz = Math.sin(theta) * rRing;

      const speed = 1.05 + Math.random() * 0.85;
      const i3 = idx * 3;
      fwPosArr[i3] = x;
      fwPosArr[i3 + 1] = y;
      fwPosArr[i3 + 2] = z;

      fwVelX[idx] = nx * speed;
      fwVelY[idx] = ny * speed + 0.2;
      fwVelZ[idx] = nz * speed * 0.65;
      fwAge[idx] = 0;
      fwLife[idx] = 0.85 + Math.random() * 0.38;
      fwBaseSize[idx] = 0.15 + Math.random() * 0.04;
      fwDrag[idx] = 2.6;
      fwGravity[idx] = -1.6;
      fwTwinkleArr[idx] = Math.random() * Math.PI * 2;
      fwActive[idx] = 1;

      _tmpColor.setHex(i % 2 === 0 ? 0xfff8dc : 0xffd60a);
      fwColorArr[i3] = _tmpColor.r;
      fwColorArr[i3 + 1] = _tmpColor.g;
      fwColorArr[i3 + 2] = _tmpColor.b;
      fwAlphaArr[idx] = 1.0;
      fwSizeArr[idx] = fwBaseSize[idx];
    }

    fwPosAttr.needsUpdate = true;
    fwAlphaAttr.needsUpdate = true;
    fwSizeAttr.needsUpdate = true;
    fwColorAttr.needsUpdate = true;
    fwTwinkleAttr.needsUpdate = true;

    // 3. Brief radial flash ring + luminous central flash orb + Karis Bloom pulse
    const flash = fireworkFlashes[nextFlashCursor];
    nextFlashCursor = (nextFlashCursor + 1) % FIREWORK_FLASH_POOL_SIZE;
    flash.active = true;
    flash.age = 0;
    flash.flashDuration = 0.28;
    flash.blossomDuration = 1.55;
    flash.mat.color.setHex(theme[0]);
    flash.mat.opacity = 0.96;
    flash.sprite.position.set(x, y, z);
    flash.sprite.scale.set(0.45, 0.45, 1.0);
    flash.sprite.visible = true;

    spawnShockwave(x, y, z + 0.02, theme[0], 2.45, 0.38);
    spawnShockwave(x, y, z + 0.04, 0xfff8e0, 1.55, 0.26);

    fireworkBloomBoost = 1.0;
    shakeAmp = Math.min(0.18, shakeAmp + 0.055);
    emitSfx('fireworkBurst');
  }

  /* --------------------------------------------------------------------------
     ENGINE STATE
  -------------------------------------------------------------------------- */
  const currentTheme = 'dark';
  let totalDropped = 0;
  let spawnCounter = 0;
  let giftVariantToggle = 0;
  let hitSeqCounter = 0;
  let giantGlowPulse = 0;
  let hitStopTimer = 0;
  let fireworkBloomBoost = 0;
  let lastNotifiedFwBloom = -1;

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
    if (b.kind === 'gift') return GIFT_CONTACT_HALF_HEIGHT;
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

  function countActiveGifts() {
    let n = 0;
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      if (giftPool[i].active && !giftPool[i].retiring) n++;
    }
    return n;
  }

  function countPendingScams() {
    let n = 0;
    for (let i = 0; i < SCAM_TIMER_POOL_SIZE; i++) {
      if (scamTimers[i].active) n++;
    }
    return n;
  }

  function countActiveFireworks() {
    let n = 0;
    for (let i = 0; i < FIREWORK_ROCKET_POOL_SIZE; i++) {
      if (fireworkRockets[i].active) n++;
    }
    for (let i = 0; i < FIREWORK_FLASH_POOL_SIZE; i++) {
      if (fireworkFlashes[i].active) n++;
    }
    return n;
  }

  function emitCounts() {
    if (!cbCountChange) return;
    cbCountChange({
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
      giftCount: countActiveGifts(),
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

  function acquireFromPool(pool) {
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) return pool[i];
    }
    // Fallback: recycle oldest retiring slot
    let best = null;
    for (let i = 0; i < pool.length; i++) {
      const b = pool[i];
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

  function findActiveGift() {
    let best = null;
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const g = giftPool[i];
      if (!g.active || g.retiring) continue;
      if (!best || g.spawnSeq > best.spawnSeq) best = g;
    }
    return best;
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
     CORE ACTION 1B: 3D CHRISTMAS GIFT BOX SPAWN, RATTLE, POP & 10s SCAM PRANK
  -------------------------------------------------------------------------- */
  function spawnGiftFromTree({ targetX = null } = {}) {
    // Enforce MAX_GIFTS = 6 cleanly before inserting
    const activeGifts = countActiveGifts();
    const toEvict = planEvictions(activeGifts, 1, MAX_GIFTS);
    if (toEvict > 0) {
      evictOldestFromPool(giftPool, toEvict, draggedBody);
    }

    const slot = acquireFromPool(giftPool);
    if (!slot) return null;

    let spawnX = BAR_CONFIG.treeX - 0.16;
    let spawnY = BAR_CONFIG.treeBaseY + 1.58;
    let spawnZ = 0.34;
    if (stage3D) {
      const picked = stage3D.getCanopySpawnPos();
      if (picked) {
        spawnX = picked.x;
        spawnY = picked.y;
        spawnZ = picked.z;
      }
      stage3D.impulseTree(-1.18);
    }

    const minBarX = BAR_CONFIG.barLeftX + GIFT_RADIUS + 0.24;
    const maxBarX = BAR_CONFIG.barRightX - GIFT_RADIUS - 0.24;
    let landX;
    if (Number.isFinite(targetX)) {
      landX = clamp(targetX, minBarX, maxBarX);
    } else {
      // Favor prominent, easily clickable middle-to-right stage band on both Desktop & Mobile
      landX = clamp(-1.85 + Math.random() * 3.85, minBarX, maxBarX);
    }

    const landY = BAR_CONFIG.surfaceY + GIFT_CONTACT_HALF_HEIGHT;
    const initialVy = 4.25 + Math.random() * 0.95;
    const launch = computeLaunchVelocity(spawnX, spawnY, landX, landY, initialVy, GRAVITY);

    spawnCounter += 1;
    // Alternate holiday crimson & emerald lacquer so multiple gifts look festive together!
    const giftColorVariant = giftVariantToggle % 2 === 0 ? 'crimson' : 'emerald';
    giftVariantToggle += 1;
    const bodyMat = giftMaterials[giftColorVariant];

    slot.active = true;
    slot.retiring = false;
    slot.retireAge = 0;
    slot.spawnSeq = spawnCounter;
    slot.variant = 'gift';
    slot.giftColorVariant = giftColorVariant;
    slot.radius = GIFT_RADIUS;
    slot.visualScale = GIFT_VISUAL_SCALE;
    slot.mass = GIFT_RADIUS * GIFT_RADIUS * GIFT_RADIUS * 1.15;

    slot.x = spawnX;
    slot.y = spawnY;
    slot.z = clamp(0.06 + (Math.random() - 0.5) * 0.14, -Z_LIMIT, Z_LIMIT);
    slot.vx = launch.vx;
    slot.vy = launch.vy;
    slot.vz = (Math.random() - 0.5) * 0.14;

    slot.rx = (Math.random() - 0.5) * 0.22;
    slot.ry = (Math.random() - 0.5) * 0.9 + 0.32; // Slightly angled 3/4 view shows beveled cube & bow!
    slot.rz = (Math.random() - 0.5) * 0.22;
    slot.omegaX = (Math.random() - 0.5) * 2.2;
    slot.omegaY = (Math.random() < 0.5 ? 1 : -1) * (2.6 + Math.random() * 1.2);
    slot.omegaZ = 2.8 + Math.random() * 1.5;

    slot.squash = 0;
    slot.squashVel = 1.25;
    slot.hitOffsetX = 0;
    slot.hitOffsetY = 0;
    slot.hitVelX = 0;
    slot.hitVelY = 0;
    slot.wiggleAngle = 0;
    slot.wiggleVel = 0;
    slot.lidLiftY = 0;
    slot.lidLiftVel = 0;
    slot.lidTiltZ = 0;
    slot.lidTiltVel = 0;
    slot.lastSliceAttemptMs = 0;
    slot.grounded = false;
    slot.hasLandedOnce = false;
    slot.timeSinceLanded = 0;
    slot.useHeroArcGravity = false;
    slot.lastBounceSfxMs = 0;
    slot.treeCollideGrace = TREE_COLLIDE_GRACE_SEC;
    slot.lastTreeHitMs = 0;
    slot.sparkAccum = 0;

    slot.boxMesh.material = bodyMat;
    slot.lidMesh.material = bodyMat;
    slot.causticMat.color.setHex(VARIANT_CAUSTIC_HEX.gift);
    slot.lidGroup.position.set(0, 0, 0);
    slot.lidGroup.rotation.set(0, 0, 0);
    slot.root.position.set(slot.x, slot.y, slot.z);
    slot.root.scale.setScalar(slot.visualScale);
    slot.spinGroup.rotation.set(slot.rx, slot.ry, slot.rz);
    slot.root.visible = true;

    // Subtle festive golden shimmer off the Christmas tree!
    spawnSparkBurst(spawnX, spawnY, spawnZ + 0.08, 8, '#ffd60a', 0.9, 2.5, 0.06, false);
    emitSfx('treePluck');
    emitCounts();

    return {
      isGift: true,
      isGiant: false,
      isSplit: false,
      variant: 'gift',
      giftColorVariant,
      giftCount: countActiveGifts(),
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
    };
  }

  function armScamTimer() {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let slot = null;
    for (let i = 0; i < SCAM_TIMER_POOL_SIZE; i++) {
      if (!scamTimers[i].active) {
        slot = scamTimers[i];
        break;
      }
    }
    if (!slot) {
      // Recycle slot closest to expiring if >16 simultaneous gifts popped
      slot = scamTimers[0];
      for (let i = 1; i < SCAM_TIMER_POOL_SIZE; i++) {
        if (scamTimers[i].remaining < slot.remaining) {
          slot = scamTimers[i];
        }
      }
    }
    slot.active = true;
    slot.remaining = GIFT_SCAM_DELAY_MS / 1000;
    slot.deadlineMs = nowMs + GIFT_SCAM_DELAY_MS;
    slot.deltaMs = GIFT_BONUS_MS;
    return slot;
  }

  function fireScamRevealForSlot(slot) {
    const revertDelta = -slot.deltaMs;
    slot.active = false;
    slot.remaining = 0;
    slot.deadlineMs = 0;

    shakeAmp = Math.min(0.22, shakeAmp + 0.085);
    if (cbTimeScam) {
      cbTimeScam({
        deltaMs: revertDelta,
        message: SCAM_MESSAGE,
      });
    }
    emitSfx('scamReveal');
    return Math.abs(revertDelta);
  }

  function rattleGift(gift) {
    // Cute spring wiggle + lid lift bounce + golden sparkles + rattle SFX!
    const dir = Math.random() < 0.5 ? 1 : -1;
    gift.wiggleVel += dir * 14.5;
    gift.squashVel -= 2.2;
    gift.hitVelX += dir * 1.4;
    gift.hitVelY += 1.25;
    gift.lidLiftVel = 3.6;
    gift.lidTiltVel = dir * 6.8;
    gift.vy = Math.max(gift.vy, 1.95);
    gift.vx += dir * 0.42;
    gift.grounded = false;

    spawnSparkBurst(gift.x, gift.y + 0.14, gift.z + 0.1, 10, '#ffd60a', 1.1, 2.9, 0.062, true);
    emitSfx('giftRattle');
  }

  function popGiftOpen(gift) {
    const gx = gift.x;
    const gy = gift.y;
    const gz = gift.z;
    const rx = gift.rx;
    const ry = gift.ry;
    const rz = gift.rz;
    const giftColorVariant = gift.giftColorVariant;

    if (draggedBody === gift) {
      draggedBody = null;
      if (mode === 'drag') {
        mode = 'idle';
        primaryPointerId = -1;
      }
    }

    // 1. Remove gift box body & kick lid tumbling joyfully upward
    deactivateBody(gift);
    spawnPoppedLid(gx, gy, gz, rx, ry, rz, giftColorVariant);
    emitSfx('giftPop');
    if (stage3D) stage3D.impulseBar(1.12, gx, '#ffd60a');

    // Immediate opening flash & celebratory golden sparks
    spawnShockwave(gx, gy + 0.1, gz + 0.14, 0xffd60a, 1.75, 0.32);
    spawnSparkBurst(gx, gy + 0.12, gz + 0.12, 16, '#ffd60a', 1.8, 4.8, 0.078, true);

    // 2. Colorful 36-ribbon 3D Confetti Streamers Burst
    spawnConfettiBurst(gx, gy, gz, CONFETTI_PER_POP);

    // 3. Mini 3D Firework Rocket -> Low-Air 54-Particle Spherical Explosion
    launchFireworkRocket(gx, gy, gz);

    // 4. Grant +1:00 Bonus Time immediately & arm 10-second Scam Reveal
    const { screenX, screenY } = projectToScreen(gx, Math.max(gy + 0.56, 0.36), gz);
    armScamTimer();
    if (cbTimeBonus) {
      cbTimeBonus({
        deltaMs: GIFT_BONUS_MS,
        screenX,
        screenY,
      });
    }
    emitSfx('timeBonus');
    emitCounts();

    return {
      popped: true,
      resisted: false,
      found: true,
      deltaMs: GIFT_BONUS_MS,
      screenX,
      screenY,
      giftCount: countActiveGifts(),
      pendingScamCount: countPendingScams(),
    };
  }

  function attemptPopGift(gift, { force = false } = {}) {
    if (!gift || !gift.active || gift.retiring) {
      return {
        popped: false,
        resisted: false,
        found: false,
        giftCount: countActiveGifts(),
        pendingScamCount: countPendingScams(),
      };
    }

    const shouldPop = force || Math.random() < GIFT_POP_CHANCE;
    if (shouldPop) {
      return popGiftOpen(gift);
    }

    rattleGift(gift);
    return {
      popped: false,
      resisted: true,
      found: true,
      giftCount: countActiveGifts(),
      pendingScamCount: countPendingScams(),
    };
  }

  function dropGiftBox(opts = {}) {
    return spawnGiftFromTree(opts);
  }

  function popGiftBox({ force = true } = {}) {
    const target = findActiveGift();
    if (!target) {
      return {
        popped: false,
        resisted: false,
        found: false,
        giftCount: 0,
        pendingScamCount: countPendingScams(),
      };
    }
    return attemptPopGift(target, { force: Boolean(force) });
  }

  function triggerScamNow() {
    let triggered = 0;
    let revertedMs = 0;
    for (let i = 0; i < SCAM_TIMER_POOL_SIZE; i++) {
      if (scamTimers[i].active) {
        revertedMs += fireScamRevealForSlot(scamTimers[i]);
        triggered += 1;
      }
    }
    return {
      triggered,
      revertedMs,
      pendingScamCount: countPendingScams(),
    };
  }

  /* --------------------------------------------------------------------------
     CORE ACTION 1: DROP FROM 3D CHRISTMAS TREE (Whole Apple, Giant, or Gift Box!)
  -------------------------------------------------------------------------- */
  function dropFromTree({ forceGiant = false, forceGift = false, forceApple = false, targetX = null } = {}) {
    const roll = forceApple
      ? rollTreeDrop({ forceGiant: false, forceGift: false, rng: () => 0.25 + Math.random() * 0.74 })
      : rollTreeDrop({ forceGiant, forceGift });
    if (roll.isGift) {
      return spawnGiftFromTree({ targetX });
    }

    const isGiant = Boolean(roll.isGiant);
    const variant = roll.variant || 'ruby';

    // Enforce MAX_APPLES = 24 cap cleanly before inserting
    const activeWholes = countActiveWholes();
    const toEvict = planEvictions(activeWholes, 1, MAX_APPLES);
    if (toEvict > 0) {
      evictOldestFromPool(wholePool, toEvict, bulletTime.targetApple);
    }

    const slot = acquireFromPool(wholePool);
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
    slot.treeCollideGrace = TREE_COLLIDE_GRACE_SEC;
    slot.lastTreeHitMs = 0;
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
      isGift: false,
      isGiant,
      isSplit: false,
      variant,
      totalDropped,
      wholeCount: countActiveWholes(),
      halfCount: countActiveSlices(),
      giftCount: countActiveGifts(),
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
      const s = acquireFromPool(slicePool);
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

    // End Bullet Time cleanly & restore base Obsidian Dark Giant material emissive
    bulletTime.active = false;
    bulletTime.targetApple = null;
    bulletTime.elapsed = 0;
    bulletTime.timeScale = 1.0;
    bulletTime.impactFlash = 0.88;
    giantGlowPulse = 0;
    appleMaterials.giant.emissive.copy(_giantBaseEmissive);
    appleMaterials.giant.emissiveIntensity = 0.42;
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

    // Explode into 5-6 hefty 3D Giant Apple Wedges/Chunks (capped <= MAX_HALVES = 10, NEVER increments totalDropped!)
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
      const s = acquireFromPool(slicePool);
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
     CLEAR ALL & RESET CAMERA & THEME (Obsidian Dark Only)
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
      appleMaterials.giant.emissive.copy(_giantBaseEmissive);
      appleMaterials.giant.emissiveIntensity = 0.42;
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
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const g = giftPool[i];
      if (g.active && !g.retiring) {
        g.retiring = true;
        g.retireAge = 0;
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

  // Locked to Obsidian Dark Pro Studio materials only (kept as safe no-op for compatibility)
  function setTheme() {}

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

  // Orbit + fast gift-slash detection tracking
  let orbitLastX = 0;
  let orbitLastY = 0;
  let orbitLastMoveMs = 0;
  let giftSwipePrevValid = false;
  let giftSwipePrevX = 0;
  let giftSwipePrevY = 0;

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

    // Check 3D Christmas Gift Boxes first/equally with generous click area (including bow)
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const b = giftPool[i];
      if (!b.active || b.retiring) continue;
      _tmpVecA.set(b.x, b.y + 0.03, b.z);
      const hitR = b.radius + extraRadius + 0.07;
      const dSq = ray.distanceSqToPoint(_tmpVecA);
      if (dSq <= hitR * hitR) {
        const camDistSq = _tmpVecA.distanceToSquared(camera.position);
        if (camDistSq < bestDistSq) {
          bestDistSq = camDistSq;
          best = b;
        }
      }
    }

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

  /**
   * Checks whether a 2D swipe segment (ax, ay) -> (bx, by) on z = 0 slices across
   * any active 3D Christmas Gift Box (airborne or resting).
   */
  function checkGiftSliceSegment(ax, ay, bx, by, nowMs) {
    const segDx = bx - ax;
    const segDy = by - ay;
    const segLen = Math.hypot(segDx, segDy);
    if (segLen < 0.03) return false;

    const angle = Math.atan2(segDy, segDx);
    let slicedAny = false;

    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const g = giftPool[i];
      if (!g.active || g.retiring) continue;
      if (nowMs - g.lastSliceAttemptMs < GIFT_SLICE_COOLDOWN_MS) continue;

      const hitR = g.radius * 1.42;
      const dSq = segmentDistSqToPoint2D(ax, ay, bx, by, g.x, g.y + 0.03);
      if (dSq <= hitR * hitR) {
        g.lastSliceAttemptMs = nowMs;
        spawnSlashArc(g.x, g.y + 0.03, g.z + g.radius + 0.14, angle, '#ffd60a', 0.92);
        attemptPopGift(g, { force: false });
        slicedAny = true;
      }
    }
    return slicedAny;
  }

  function processBladeSwipe(clientX, clientY, nowMs) {
    if (!setRayFromClient(clientX, clientY)) return;

    // Project onto blade plane z = 0.40 for crisp ribbon visuals
    if (_raycaster.ray.intersectPlane(_bladePlane, _tmpVecB)) {
      pushTrailPoint(_tmpVecB.x, _tmpVecB.y, 0.42);
    }

    // Also allow slicing across any active 3D Christmas Gift Box during blade swipe!
    if (countActiveGifts() > 0) {
      _giftPlane.set(_planeNormal, 0);
      if (_raycaster.ray.intersectPlane(_giftPlane, _tmpVecD)) {
        if (giftSwipePrevValid) {
          checkGiftSliceSegment(giftSwipePrevX, giftSwipePrevY, _tmpVecD.x, _tmpVecD.y, nowMs);
        }
        giftSwipePrevValid = true;
        giftSwipePrevX = _tmpVecD.x;
        giftSwipePrevY = _tmpVecD.y;
      }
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
    giftSwipePrevValid = false;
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
    giftSwipePrevValid = false;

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

    // PRIORITY 2: 3D Christmas Apple Tree Tap / Long-Press Charge
    if (hitTestTree()) {
      mode = 'tree';
      treePressStartMs = nowMs;
      treePressStartX = e.clientX;
      treePressStartY = e.clientY;
      treeChargeAmount = 0;
      treeChargeSparkAccum = 0;
      return;
    }

    // PRIORITY 3: 3D Gift Box / Apple / Slice 1:1 Drag + Quick-Tap Pop/Split + Flick
    const hitBody = hitTestBodyByRay(e.pointerType === 'touch' ? 0.14 : 0.08);
    if (hitBody) {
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

    // PRIORITY 4: Empty space gentle bounded 3D orbit (also supports fast swipe-slicing across gifts!)
    mode = 'orbit';
    orbitLastX = e.clientX;
    orbitLastY = e.clientY;
    orbitLastMoveMs = nowMs;
    _giftPlane.set(_planeNormal, 0);
    if (_raycaster.ray.intersectPlane(_giftPlane, _tmpVecD)) {
      giftSwipePrevValid = true;
      giftSwipePrevX = _tmpVecD.x;
      giftSwipePrevY = _tmpVecD.y;
    }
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
        } else {
          const hovered = hitTestBodyByRay(0.06);
          if (hovered) {
            setCursor(hovered.kind === 'gift' ? 'pointer' : 'grab');
          } else {
            setCursor('');
          }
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
        draggedBody.treeCollideGrace = 0;
        draggedBody.omegaZ = clamp(-dragVelX * 0.6, -8, 8);
        resolveTreeCollision(draggedBody, true, nowMs);
      }
      return;
    }

    if (mode === 'orbit') {
      const dx = e.clientX - orbitLastX;
      const dy = e.clientY - orbitLastY;
      const dtSec = Math.max(0.004, (nowMs - orbitLastMoveMs) * 0.001);
      const pxSpeed = Math.hypot(dx, dy) / dtSec;
      orbitLastX = e.clientX;
      orbitLastY = e.clientY;
      orbitLastMoveMs = nowMs;

      // Fast swipe starting in open air across a 3D Christmas Gift Box slices it open!
      if (countActiveGifts() > 0 && setRayFromClient(e.clientX, e.clientY)) {
        _giftPlane.set(_planeNormal, 0);
        if (_raycaster.ray.intersectPlane(_giftPlane, _tmpVecD)) {
          if (giftSwipePrevValid && pxSpeed > 320) {
            const sliced = checkGiftSliceSegment(
              giftSwipePrevX,
              giftSwipePrevY,
              _tmpVecD.x,
              _tmpVecD.y,
              nowMs
            );
            if (sliced) {
              bladeUniforms.uOuterColor.value.set('#ffd60a');
              if (_raycaster.ray.intersectPlane(_bladePlane, _tmpVecB)) {
                pushTrailPoint(_tmpVecB.x, _tmpVecB.y, 0.42);
              }
              giftSwipePrevX = _tmpVecD.x;
              giftSwipePrevY = _tmpVecD.y;
              return;
            }
          }
          giftSwipePrevValid = true;
          giftSwipePrevX = _tmpVecD.x;
          giftSwipePrevY = _tmpVecD.y;
        }
      }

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

      if (b.kind === 'gift') {
        const isGiftTap = !isCancel && dragMovedDist < GIFT_TAP_MAX_PX && elapsedMs < GIFT_TAP_MAX_MS;
        if (isGiftTap) {
          // Clicking/tapping a 3D Christmas Gift Box (airborne OR resting) rolls pop chance!
          attemptPopGift(b, { force: false });
        } else {
          // 1:1 Velocity-handoff flick for gift boxes
          const staleMs = nowMs - dragLastMoveMs;
          const decay = staleMs > 90 ? 0.2 : 1.0;
          b.vx = clamp(dragVelX * decay, -13.5, 13.5);
          b.vy = clamp(dragVelY * decay, -11.0, 13.5);
          b.omegaZ = clamp(-b.vx * 1.15, -11, 11);
          b.omegaY = clamp((Math.random() - 0.5) * 3.0 + b.vx * 0.35, -7, 7);
        }
      } else {
        const isQuickTap = !isCancel && dragMovedDist < TAP_MAX_PX && elapsedMs < TAP_MAX_MS;
        if (
          isQuickTap &&
          b.kind === 'whole' &&
          !b.isGiant &&
          (b.grounded || b.y <= BAR_CONFIG.surfaceY + b.radius + 0.35)
        ) {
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
    }

    draggedBody = null;
    bladePrevValid = false;
    giftSwipePrevValid = false;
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
     3D CHRISTMAS TREE COLLISION VOLUME & BOUNCE RESPONSE (Zero Allocations)
  -------------------------------------------------------------------------- */
  function resolveTreeCollision(b, isDragged, nowMs, allowFeedback = true) {
    if (!b || !b.active || b.retiring) return false;
    if (!isDragged && b.treeCollideGrace > 0) return false;
    if (bulletTime.active && b === bulletTime.targetApple) return false;

    const maxTreeReach = 0.78 + b.radius;
    if (Math.abs(b.x - BAR_CONFIG.treeX) > maxTreeReach) return false;
    if (b.y > BAR_CONFIG.treeBaseY + 2.30 + b.radius) return false;

    let hitAny = false;
    let strongestImpact = 0;
    let hitDirX = 1;
    let hitContactX = b.x;
    let hitContactY = b.y;
    let hitContactZ = b.z;

    for (let k = 0; k < TREE_COLLIDERS.length; k++) {
      const col = TREE_COLLIDERS[k];
      const dx = b.x - col.x;
      const dy = b.y - col.y;
      const dz = (b.z - col.z) * 0.65;
      const minDist = (b.radius + col.r) * 0.94;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= minDist * minDist) continue;

      let nx;
      let ny;
      let nz;
      let dist;
      if (distSq < 1e-6) {
        nx = -1;
        ny = 0.15;
        nz = 0;
        dist = 0;
      } else {
        dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
        nz = dz / dist;
      }

      const overlap = minDist - dist;
      b.x += nx * overlap;
      b.y = Math.max(FLOOR_Y + contactHalfHeight(b), b.y + ny * overlap);
      b.z = clamp(b.z + nz * overlap * 0.35, -Z_LIMIT, Z_LIMIT);

      hitAny = true;
      hitDirX = nx < 0 ? 1 : -1;
      hitContactX = col.x + nx * col.r;
      hitContactY = col.y + ny * col.r;
      hitContactZ = b.z + 0.08;

      if (isDragged) {
        const dragSpeed = Math.hypot(dragVelX, dragVelY);
        if (dragSpeed > strongestImpact) strongestImpact = dragSpeed * 0.65;
      } else {
        const vn = b.vx * nx + b.vy * ny + b.vz * nz;
        if (vn < 0) {
          const impact = -vn;
          if (impact > strongestImpact) strongestImpact = impact;
          const rest = impact > 0.85 ? (b.isGiant ? 0.38 : b.kind === 'gift' ? 0.36 : 0.44) : 0.0;
          b.vx -= (1 + rest) * vn * nx;
          b.vy -= (1 + rest) * vn * ny;
          b.vz -= (1 + rest) * vn * nz * 0.35;
          if (impact > 0.85) {
            b.omegaZ = clamp(b.omegaZ + clamp((ny * b.vx - nx * b.vy) * 0.45, -3.0, 3.0), -8, 8);
            b.squashVel -= clamp(impact * 0.34, 0.22, 1.7);
          } else {
            b.omegaZ *= 0.80;
          }
          b.useHeroArcGravity = false;
        }
      }
    }

    if (allowFeedback && hitAny && strongestImpact > 1.15 && nowMs - b.lastTreeHitMs > 260) {
      b.lastTreeHitMs = nowMs;
      const norm = clamp(strongestImpact / 5.5, 0.25, 1.35);
      const massBoost = b.isGiant ? 1.55 : b.kind === 'gift' ? 1.15 : 0.85;
      if (stage3D && typeof stage3D.nudgeTreeCollision === 'function') {
        stage3D.nudgeTreeCollision(hitDirX, norm * massBoost);
      }
      spawnSparkBurst(
        hitContactX,
        hitContactY,
        hitContactZ,
        b.isGiant ? 8 : 4,
        b.isGiant ? '#ffd60a' : '#74f09d',
        0.7,
        2.3,
        0.048,
        false
      );
      if (nowMs - b.lastBounceSfxMs > 220) {
        b.lastBounceSfxMs = nowMs;
        emitSfx('glassBounce', { intensity: clamp(norm * 0.6, 0.18, 0.8), isGiant: b.isGiant });
      }
    }

    return hitAny;
  }

  /* --------------------------------------------------------------------------
     HOT-LOOP PHYSICS, COLLISIONS, GIFT/CONFETTI/FIREWORK FX & CAMERA (0 ALLOCS!)
  -------------------------------------------------------------------------- */
  function updateBodyPhysics(b, simDt, barBounceY, nowMs) {
    if (b.treeCollideGrace > 0) {
      b.treeCollideGrace = Math.max(0, b.treeCollideGrace - simDt);
    }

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

    // Soft elastic Z-channel confinement so apples & gifts nestle richly in 3D [-0.14, 0.14]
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

    // Resolve physical 3D Christmas Tree collision so apples, giant apples & gifts bounce cleanly
    resolveTreeCollision(b, false, nowMs);

    // Bar-top vs Studio Floor collision (tight sculpted contact height so apples & gifts sit flush)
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
      if (b.vy < 0) {
        impactSpeed = -b.vy;
        const rest = b.isGiant ? 0.34 : b.kind === 'gift' ? 0.32 : b.kind === 'slice' ? 0.36 : 0.42;
        if (impactSpeed > 0.72) {
          b.vy = impactSpeed * rest;
          b.vx *= b.kind === 'gift' ? 0.72 : 0.84;
        } else {
          b.vy = 0;
          b.vx *= Math.max(0, 1 - (b.kind === 'gift' ? 9.5 : 7.5) * simDt);
        }
        hitSurface = true;
      }
      b.y = barTopY;
      b.grounded = true;
      onBar = true;

      // Gentle end-cap corral so slow-rolling items don't spill off the rounded ends
      if (b.x < barMinX && Math.abs(b.vx) < 2.8) {
        b.x = barMinX;
        b.vx = Math.abs(b.vx) * 0.35 + 0.15;
      } else if (b.x > barMaxX && Math.abs(b.vx) < 2.8) {
        b.x = barMaxX;
        b.vx = -Math.abs(b.vx) * 0.35 - 0.15;
      }
    } else if (b.y <= floorTopY) {
      if (b.vy < 0) {
        impactSpeed = -b.vy;
        if (impactSpeed > 0.72) {
          b.vy = impactSpeed * 0.36;
          b.vx *= 0.80;
        } else {
          b.vy = 0;
          b.vx *= Math.max(0, 1 - 8.5 * simDt);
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
      b.squashVel -= clamp(impactSpeed * (b.kind === 'gift' ? 0.46 : 0.52), 0.35, 2.3);
      b.omegaZ = clamp(b.omegaZ * 0.55 - b.vx * (b.kind === 'gift' ? 0.65 : 1.1), -12, 12);

      if (onBar && stage3D) {
        const barStrength = b.isGiant
          ? clamp(normIntensity * 2.4, 0.9, 2.5)
          : b.kind === 'gift'
            ? normIntensity * 0.95
            : normIntensity * 0.85;
        stage3D.impulseBar(barStrength, b.x, VARIANT_WAVE_HEX[b.variant] || '#5ac8fa');
      }

      if (b.kind === 'gift' && normIntensity > 0.3) {
        b.lidLiftVel = Math.max(b.lidLiftVel, normIntensity * 1.4);
        spawnSparkBurst(b.x, b.y - contactH * 0.7, b.z + 0.08, 6, '#ffd60a', 0.8, 2.2, 0.052, false);
      } else if (b.isGiant && normIntensity > 0.35) {
        shakeAmp = Math.min(0.16, shakeAmp + normIntensity * 0.1);
        spawnSparkBurst(b.x, b.y - b.radius * 0.7, b.z + 0.1, 16, '#ffd60a', 1.4, 4.2, 0.08, false);
      }

      if (impactSpeed > 1.15 && nowMs - b.lastBounceSfxMs > 180) {
        b.lastBounceSfxMs = nowMs;
        emitSfx('glassBounce', { intensity: normIntensity, isGiant: b.isGiant });
      }
    }

    if (b.hasLandedOnce) {
      b.timeSinceLanded += simDt;
    }

    // 3D Spin integration + rolling friction + upper-stack damping (prevents runaway pile spin!)
    const isResting = b.grounded || b.supported;
    b.omegaX = clamp(b.omegaX, -10, 10);
    b.omegaY = clamp(b.omegaY, -10, 10);
    b.omegaZ = clamp(b.omegaZ, -10, 10);

    if (!isResting) {
      const airDamp = Math.max(0, 1 - 1.2 * simDt);
      b.omegaX *= airDamp;
      b.omegaY *= airDamp;
      b.omegaZ *= airDamp;
      b.rx += b.omegaX * simDt;
      b.ry += b.omegaY * simDt;
      b.rz += b.omegaZ * simDt;
    } else if (b.kind === 'gift') {
      // Gift box quickly settles flat on its base so the bow stands proud & upright!
      b.omegaX *= Math.max(0, 1 - 9.5 * simDt);
      b.omegaY *= Math.max(0, 1 - 7.5 * simDt);
      b.omegaZ *= Math.max(0, 1 - 9.5 * simDt);
      b.rx = (((b.rx + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      b.rz = (((b.rz + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      b.rx *= Math.max(0, 1 - 8.5 * simDt);
      b.rz *= Math.max(0, 1 - 8.5 * simDt);
      b.ry += b.omegaY * simDt;

      if (Math.abs(b.vx) < 0.05) b.vx = 0;
      if (Math.abs(b.omegaX) < 0.06) b.omegaX = 0;
      if (Math.abs(b.omegaY) < 0.06) b.omegaY = 0;
      if (Math.abs(b.omegaZ) < 0.06) b.omegaZ = 0;
    } else {
      // Resting on bar OR perched on upper layers of a stack: damp cleanly to rock-steady stillness
      const linDamp = b.supported && !b.grounded ? Math.max(0, 1 - 8.0 * simDt) : 1.0;
      b.vx *= linDamp;
      const targetOmegaZ = Math.abs(b.vx) > 0.08 ? clamp(-b.vx / Math.max(0.12, b.radius), -8, 8) : 0;
      b.omegaZ += (targetOmegaZ - b.omegaZ) * Math.min(1, simDt * 10.5);
      b.omegaX *= Math.max(0, 1 - 8.5 * simDt);
      b.omegaY *= Math.max(0, 1 - 7.5 * simDt);
      b.rx += b.omegaX * simDt;
      b.ry += b.omegaY * simDt;
      b.rz += b.omegaZ * simDt;

      // Gentle upright relaxation for whole apples at rest so leaf & stem look charming
      if (b.kind === 'whole' && Math.abs(b.vx) < 0.25 && Math.abs(b.omegaZ) < 0.6) {
        b.rx *= Math.max(0, 1 - 2.6 * simDt);
        const wrappedRz = (((b.rz + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        b.rz = wrappedRz * Math.max(0, 1 - 2.2 * simDt);
      }

      // Micro-sleep damping so multi-layer stacks never jitter or spin up
      if (Math.abs(b.vx) < 0.055) b.vx = 0;
      if (Math.abs(b.omegaX) < 0.08) b.omegaX = 0;
      if (Math.abs(b.omegaY) < 0.08) b.omegaY = 0;
      if (Math.abs(b.omegaZ) < 0.08) b.omegaZ = 0;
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

  function resolvePairwiseCollisions(barBounceY, nowMs) {
    const count = _activeBodies.length;
    for (let i = 0; i < count; i++) {
      _activeBodies[i].supported = false;
    }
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
          const sepFactor = a.kind === 'gift' || b.kind === 'gift' ? 0.96 : 0.90;
          const minDist = (a.radius + b.radius) * sepFactor;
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

          // Mark upper-layer stacked bodies as supported so they damp cleanly & never spin up!
          if (ny > 0.32 && (a.grounded || a.supported)) {
            b.supported = true;
          } else if (ny < -0.32 && (b.grounded || b.supported)) {
            a.supported = true;
          }

          // Keep pairwise pushes from forcing items through the Christmas tree collider
          if (a.treeCollideGrace <= 0) resolveTreeCollision(a, aDragged, nowMs, false);
          if (b.treeCollideGrace <= 0) resolveTreeCollision(b, bDragged, nowMs, false);

          // Velocity impulse on first solver iteration
          if (iter === 0) {
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const rvz = b.vz - a.vz;
            const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

            if (velAlongNormal < 0) {
              const impactSpeed = -velAlongNormal;
              const isDynamicHit = impactSpeed > 0.85;
              const e = isDynamicHit ? 0.30 : 0.0;
              const jImp = (-(1 + e) * velAlongNormal) / invSum;
              a.vx -= jImp * nx * invMassA;
              a.vy -= jImp * ny * invMassA;
              a.vz -= jImp * nz * invMassA * 0.4;
              b.vx += jImp * nx * invMassB;
              b.vy += jImp * ny * invMassB;
              b.vz += jImp * nz * invMassB * 0.4;

              // Only couple tangential spin on genuine dynamic collisions; damp resting stack contacts!
              if (isDynamicHit) {
                const tx = -ny;
                const ty = nx;
                const vt = rvx * tx + rvy * ty;
                if (Math.abs(vt) > 0.55) {
                  const spinKick = clamp(vt * 0.32, -2.2, 2.2);
                  if (a.kind !== 'gift') a.omegaZ = clamp(a.omegaZ + spinKick * 0.28, -9, 9);
                  if (b.kind !== 'gift') b.omegaZ = clamp(b.omegaZ - spinKick * 0.28, -9, 9);
                }
              } else {
                // Resting contact friction inside stacks: calm down micro-jitter & spin!
                a.vx *= 0.90;
                b.vx *= 0.90;
                if (a.kind !== 'gift') a.omegaZ *= 0.82;
                if (b.kind !== 'gift') b.omegaZ *= 0.82;
              }
            }
          }
        }
      }
    }
  }

  function syncBodyVisuals(b, realDt, nowSec, barBounceY) {
    // Hit recoil spring (runs in real time for razor-sharp Bullet-Time & gift rattle feel!)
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

    if (b.kind === 'gift') {
      // Cute wiggle + lid lift spring when gift resists opening!
      b.wiggleVel += (-260.0 * b.wiggleAngle - 16.0 * b.wiggleVel) * realDt;
      b.wiggleAngle = clamp(b.wiggleAngle + b.wiggleVel * realDt, -0.45, 0.45);

      b.lidLiftVel += (-240.0 * b.lidLiftY - 14.0 * b.lidLiftVel) * realDt;
      b.lidLiftY += b.lidLiftVel * realDt;
      if (b.lidLiftY < 0) {
        b.lidLiftY = 0;
        if (b.lidLiftVel < 0) b.lidLiftVel = -b.lidLiftVel * 0.28;
      }
      b.lidLiftY = Math.min(0.14, b.lidLiftY);

      b.lidTiltVel += (-220.0 * b.lidTiltZ - 15.0 * b.lidTiltVel) * realDt;
      b.lidTiltZ = clamp(b.lidTiltZ + b.lidTiltVel * realDt, -0.34, 0.34);

      b.spinGroup.rotation.set(b.rx, b.ry, b.rz + b.wiggleAngle);
      b.lidGroup.position.set(0, b.lidLiftY, 0);
      b.lidGroup.rotation.set(0, 0, b.lidTiltZ);
    } else {
      b.spinGroup.rotation.set(b.rx, b.ry, b.rz);
    }

    // Sync Giant Apple Golden Halo Ring
    if (b.isGiant && b.haloIndex >= 0) {
      const h = giantHalos[b.haloIndex];
      h.holder.position.set(b.x + b.hitOffsetX, b.y + b.hitOffsetY, b.z);
      const pulse = 1.0 + Math.sin(nowSec * 5.2) * 0.04 + giantGlowPulse * 0.12;
      h.holder.scale.setScalar(retireScale * pulse);
      h.ringA.rotation.set(0.55 + Math.sin(nowSec * 1.7) * 0.2, nowSec * 1.4, 0.2);
      h.ringB.rotation.set(-0.65, -nowSec * 1.1, nowSec * 0.45);
      h.ringMat.opacity = clamp((0.52 + giantGlowPulse * 0.22) * 0.76 * retireScale, 0, 1);
      h.outerMat.opacity = clamp((0.28 + giantGlowPulse * 0.18) * 0.76 * retireScale, 0, 1);
      h.coronaMat.opacity = clamp((0.24 + giantGlowPulse * 0.16) * 0.76 * retireScale, 0, 1);
    }

    // Sync Soft Glowing 3D Caustic Light Disc right onto top of 3D Progress Bar beneath each apple/gift!
    const overBar = b.x >= BAR_CONFIG.barLeftX + 0.04 && b.x <= BAR_CONFIG.barRightX - 0.04;
    const heightAboveBar = b.y - contactHalfHeight(b) - (BAR_CONFIG.surfaceY + barBounceY);
    if (overBar && heightAboveBar > -0.15 && heightAboveBar < 2.2) {
      const prox = clamp(1.0 - Math.max(0, heightAboveBar) / 2.2, 0, 1);
      const proxCurve = prox * prox;
      const radiusMul = b.kind === 'gift' ? 2.85 : 2.45;
      const discScale = b.radius * radiusMul * (0.9 + (1 - prox) * 0.75) * retireScale;
      const discDepth = Math.min(0.48 * retireScale, discScale * 0.56);
      const causticGain = b.kind === 'gift' ? 0.86 : 0.78;
      b.causticMesh.visible = true;
      b.causticMesh.position.set(
        b.x,
        BAR_CONFIG.surfaceY + barBounceY + 0.014,
        clamp(b.z * 0.6, -0.09, 0.09)
      );
      b.causticMesh.scale.set(discScale, 1.0, discDepth);
      b.causticMat.opacity = clamp(proxCurve * causticGain * retireScale, 0, 0.88);
    } else {
      b.causticMesh.visible = false;
    }
  }

  function updatePoppedLids(realDt) {
    for (let i = 0; i < POPPED_LID_POOL_SIZE; i++) {
      const lid = poppedLidPool[i];
      if (!lid.active) continue;
      lid.age += realDt;
      const u = lid.age / lid.duration;
      if (u >= 1.0) {
        lid.active = false;
        lid.holder.visible = false;
        continue;
      }
      lid.vy += GRAVITY * 0.78 * realDt;
      lid.x += lid.vx * realDt;
      lid.y += lid.vy * realDt;
      lid.z += lid.vz * realDt;
      lid.rx += lid.omegaX * realDt;
      lid.ry += lid.omegaY * realDt;
      lid.rz += lid.omegaZ * realDt;

      // Shrink smoothly over the final 45% of its tumble
      const fadeStart = 0.55;
      const fadeU = u > fadeStart ? (u - fadeStart) / (1 - fadeStart) : 0;
      const sc = GIFT_VISUAL_SCALE * Math.max(0.001, 1.0 - fadeU * fadeU);
      lid.holder.position.set(lid.x, lid.y, lid.z);
      lid.holder.rotation.set(lid.rx, lid.ry, lid.rz);
      lid.holder.scale.setScalar(sc);
    }
  }

  function updateConfetti(realDt) {
    if (activeConfettiCount <= 0) {
      if (confettiInstancedMesh.visible) confettiInstancedMesh.visible = false;
      return;
    }

    let matrixDirty = false;
    for (let i = 0; i < CONFETTI_POOL_SIZE; i++) {
      if (!confettiActive[i]) continue;
      matrixDirty = true;

      confettiAge[i] += realDt;
      const u = confettiAge[i] / confettiLife[i];
      if (u >= 1.0) {
        confettiActive[i] = 0;
        activeConfettiCount = Math.max(0, activeConfettiCount - 1);
        confettiInstancedMesh.setMatrixAt(i, _zeroMat4);
        continue;
      }

      // Realistic confetti aerodynamics: strong drag + gentle floating descent + fluttering sway!
      const dragFactor = Math.exp(-confettiDrag[i] * realDt);
      confettiVx[i] *= dragFactor;
      confettiVz[i] *= dragFactor;
      confettiVy[i] = confettiVy[i] * Math.exp(-1.35 * realDt) - 3.6 * realDt;
      if (confettiVy[i] < -1.55) confettiVy[i] = -1.55;

      const phase = confettiAge[i] * confettiFlutterFreq[i] + confettiFlutterPhase[i];
      const flutterX = Math.sin(phase) * confettiFlutterAmp[i];
      const flutterZ = Math.cos(phase * 0.82) * confettiFlutterAmp[i] * 0.55;

      confettiX[i] += (confettiVx[i] + flutterX) * realDt;
      confettiY[i] += confettiVy[i] * realDt;
      confettiZ[i] += (confettiVz[i] + flutterZ) * realDt;

      const spinDecay = Math.exp(-0.55 * realDt);
      confettiOx[i] *= spinDecay;
      confettiOy[i] *= spinDecay;
      confettiOz[i] *= spinDecay;
      confettiRx[i] += confettiOx[i] * realDt;
      confettiRy[i] += confettiOy[i] * realDt;
      confettiRz[i] += confettiOz[i] * realDt;

      // Smooth fade-scale out during final 22% of lifetime
      const fadeOut = u > 0.78 ? clamp(1.0 - (u - 0.78) / 0.22, 0.001, 1.0) : 1.0;
      const sc = confettiScaleArr[i] * fadeOut;

      _confettiPos.set(confettiX[i], confettiY[i], confettiZ[i]);
      _confettiEuler.set(confettiRx[i], confettiRy[i], confettiRz[i]);
      _confettiQuat.setFromEuler(_confettiEuler);
      _confettiScale.set(sc, sc, sc);
      _confettiMat4.compose(_confettiPos, _confettiQuat, _confettiScale);
      confettiInstancedMesh.setMatrixAt(i, _confettiMat4);
    }

    if (matrixDirty) {
      confettiInstancedMesh.instanceMatrix.needsUpdate = true;
    }
    if (activeConfettiCount <= 0) {
      confettiInstancedMesh.visible = false;
    }
  }

  function updateFireworks(realDt, nowSec) {
    fireworkUniforms.uTime.value = nowSec;

    // 1. Update ascending mini 3D firework rockets -> detonate at low-air apex!
    for (let i = 0; i < FIREWORK_ROCKET_POOL_SIZE; i++) {
      const r = fireworkRockets[i];
      if (!r.active) continue;
      r.age += realDt;
      const u = clamp(r.age / r.duration, 0, 1);

      const easeY = 1.0 - Math.pow(1.0 - u, 2.15);
      const wobble = Math.sin(u * Math.PI * 3.0 + r.wobblePhase) * 0.055 * (1.0 - u);
      const curX = r.startX + (r.targetX - r.startX) * u + wobble;
      const curY = r.startY + (r.targetY - r.startY) * easeY;
      const curZ = r.startZ + (r.targetZ - r.startZ) * u;

      const vx = curX - r.prevX;
      const vy = curY - r.prevY;
      r.prevX = curX;
      r.prevY = curY;
      r.prevZ = curZ;

      r.holder.position.set(curX, curY, curZ);
      const heading = Math.atan2(vy, vx) - Math.PI * 0.5;
      if (Number.isFinite(heading)) {
        r.holder.rotation.set(0, 0, heading);
      }

      // Trailing glowing rocket embers
      r.emberAccum += realDt;
      if (r.emberAccum >= 0.02) {
        r.emberAccum = 0;
        spawnSpark(
          curX + (Math.random() - 0.5) * 0.04,
          curY - 0.08,
          curZ,
          (Math.random() - 0.5) * 0.65,
          -0.9 - Math.random() * 0.9,
          (Math.random() - 0.5) * 0.45,
          Math.random() < 0.55 ? '#ffd60a' : '#fff5d1',
          0.068 + Math.random() * 0.032,
          0.32,
          -2.4,
          true
        );
      }

      if (u >= 1.0) {
        r.active = false;
        r.holder.visible = false;
        detonateFirework(curX, curY, curZ, r.themeIndex);
      }
    }

    // 2. Update apex flash orbs & active burst lifetimes
    for (let i = 0; i < FIREWORK_FLASH_POOL_SIZE; i++) {
      const f = fireworkFlashes[i];
      if (!f.active) continue;
      f.age += realDt;
      if (f.age <= f.flashDuration) {
        const fu = f.age / f.flashDuration;
        const easeOut = 1.0 - (1.0 - fu) * (1.0 - fu);
        const s = 0.45 + easeOut * 1.55;
        f.sprite.scale.set(s, s, 1.0);
        f.mat.opacity = (1.0 - fu) * (1.0 - fu) * 0.96;
        f.sprite.visible = true;
      } else {
        f.sprite.visible = false;
      }
      if (f.age >= f.blossomDuration) {
        f.active = false;
        f.sprite.visible = false;
      }
    }

    // 3. Update 270 HDR 3D spherical firework blossom particles
    let anyFwUpdated = false;
    for (let i = 0; i < FIREWORK_PARTICLE_POOL_SIZE; i++) {
      if (!fwActive[i]) continue;
      anyFwUpdated = true;

      fwAge[i] += realDt;
      const u = fwAge[i] / fwLife[i];
      if (u >= 1.0) {
        fwActive[i] = 0;
        fwAlphaArr[i] = 0;
        fwSizeArr[i] = 0;
        continue;
      }

      const drag = Math.exp(-fwDrag[i] * realDt);
      fwVelX[i] *= drag;
      fwVelY[i] = fwVelY[i] * drag + fwGravity[i] * realDt;
      fwVelZ[i] *= drag;

      const i3 = i * 3;
      fwPosArr[i3] += fwVelX[i] * realDt;
      fwPosArr[i3 + 1] += fwVelY[i] * realDt;
      fwPosArr[i3 + 2] += fwVelZ[i] * realDt;

      // Bright bloom hold followed by crisp shimmering fade
      const fadeCurve = u < 0.25 ? 1.0 : Math.pow(1.0 - (u - 0.25) / 0.75, 1.55);
      fwAlphaArr[i] = clamp(fadeCurve, 0, 1);
      fwSizeArr[i] = fwBaseSize[i] * (1.12 - u * 0.52);
    }

    if (anyFwUpdated) {
      fwPosAttr.needsUpdate = true;
      fwAlphaAttr.needsUpdate = true;
      fwSizeAttr.needsUpdate = true;
    }

    // 4. Decay firework bloom pulse & optionally notify post-processing
    if (fireworkBloomBoost > 0) {
      fireworkBloomBoost = Math.max(0, fireworkBloomBoost - realDt * 2.1);
    }
    if (cbFireworkBloom && Math.abs(fireworkBloomBoost - lastNotifiedFwBloom) > 0.004) {
      lastNotifiedFwBloom = fireworkBloomBoost;
      cbFireworkBloom(fireworkBloomBoost);
    }
  }

  function updateScamTimers(realDt, nowMs) {
    for (let i = 0; i < SCAM_TIMER_POOL_SIZE; i++) {
      const slot = scamTimers[i];
      if (!slot.active) continue;
      slot.remaining -= realDt;
      if (slot.remaining <= 0 || nowMs >= slot.deadlineMs) {
        fireScamRevealForSlot(slot);
      }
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
      r.mat.opacity = fade * 0.68;
    }

    // 3. 200 Pooled 3D Crystal Sparks & Juice Particles
    let anySparkUpdated = false;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      if (!sparkActive[i]) continue;
      anySparkUpdated = true;
      const dtUse = sparkRealTime[i] ? realDt * 0.72 : simDt;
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

    // Damped milestone & scam micro-shake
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

    // Subtle ruby-gold crystal specular pulse on Giant Apple (Obsidian Dark studio calibration)
    if (giantGlowPulse > 0.001) {
      giantGlowPulse = Math.max(0, giantGlowPulse - realDt * 4.5);
      appleMaterials.giant.emissive.copy(_giantBaseEmissive).lerp(_giantPulseEmissive, giantGlowPulse * 0.28);
      appleMaterials.giant.emissiveIntensity = 0.42 + giantGlowPulse * 0.36;
    } else if (bulletTime.active) {
      const shimmer = 0.05 * (Math.sin(nowSec * 10.0) * 0.5 + 0.5);
      appleMaterials.giant.emissiveIntensity = 0.45 + shimmer;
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

      if (bulletTime.targetApple && bulletTime.targetApple.active && cbComboChange && bulletTime.combo > 0) {
        const { screenX, screenY } = projectToScreen(
          bulletTime.targetApple.x,
          bulletTime.targetApple.y + bulletTime.targetApple.radius * 0.55,
          bulletTime.targetApple.z
        );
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

    // Hit-stop micro freeze on 10x milestone impact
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

    // 3. Gather active non-retiring bodies (apples, slices, AND Christmas gift boxes) into scratch array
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
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const g = giftPool[i];
      if (!g.active) continue;
      if (!g.retiring) {
        updateBodyPhysics(g, simDt, barBounceY, nowMs);
        _activeBodies.push(g);
      }
    }

    // 4. Full 3D Pairwise Collisions (apples, slices, and 3D gift boxes)
    resolvePairwiseCollisions(barBounceY, nowMs);

    // 5. Sync 3D transforms, caustic light discs, gift lids & giant halos
    for (let i = 0; i < WHOLE_POOL_SIZE; i++) {
      const a = wholePool[i];
      if (a.active) syncBodyVisuals(a, realDt, tSec, barBounceY);
    }
    for (let i = 0; i < SLICE_POOL_SIZE; i++) {
      const s = slicePool[i];
      if (s.active) syncBodyVisuals(s, realDt, tSec, barBounceY);
    }
    for (let i = 0; i < GIFT_POOL_SIZE; i++) {
      const g = giftPool[i];
      if (g.active) syncBodyVisuals(g, realDt, tSec, barBounceY);
    }

    // 6. Update 3D Light-Blade, Popped Gift Lids, Confetti Streamers, Low-Air Fireworks & 10s Scam Timers
    updateBladeTrail(realDt);
    updateVfxPools(realDt, simDt);
    updatePoppedLids(realDt);
    updateConfetti(realDt);
    updateFireworks(realDt, tSec);
    updateScamTimers(realDt, nowMs);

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
      giftCount: countActiveGifts(),
      pendingScamCount: countPendingScams(),
      activeFireworks: countActiveFireworks(),
      activeConfetti: activeConfettiCount,
      giftDropChance: GIFT_DROP_CHANCE,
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
    confettiInstancedMesh.dispose();
    for (let i = 0; i < disposables.length; i++) {
      if (typeof disposables[i].dispose === 'function') {
        disposables[i].dispose();
      }
    }
  }

  return {
    update,
    dropFromTree,
    dropGiftBox,
    popGiftBox,
    triggerScamNow,
    sliceGiantApple,
    clearAll,
    resetCamera,
    getState,
    setTheme,
    dispose,
  };
}
