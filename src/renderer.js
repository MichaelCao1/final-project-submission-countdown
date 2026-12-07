// src/renderer.js — Cupertino Obsidian Studio WebGL2 Renderer, Adaptive Camera & Lighting Rig
// Locked to Obsidian Dark (#000000); zero per-frame allocations; antialias:false, pixelRatio:1, NoToneMapping.

import * as THREE from 'three';

const KEY_SHADOW_LEFT = -6.5;
const KEY_SHADOW_RIGHT = 6.5;
const KEY_SHADOW_TOP = 4.5;
const KEY_SHADOW_BOTTOM = -3.5;
const KEY_SHADOW_MAP_SIZE = 1024;
const KEY_TEXEL_SIZE_X = (KEY_SHADOW_RIGHT - KEY_SHADOW_LEFT) / KEY_SHADOW_MAP_SIZE;
const KEY_TEXEL_SIZE_Y = (KEY_SHADOW_TOP - KEY_SHADOW_BOTTOM) / KEY_SHADOW_MAP_SIZE;

const DESKTOP_FOV = 36;
const DESKTOP_BASE_DIST = 11.4;
const DESKTOP_CAM_X = 0.0;
const DESKTOP_CAM_Y = 0.55;
const DESKTOP_LOOK_X = 0.2;
const DESKTOP_LOOK_Y = 0.18;
const DESKTOP_LOOK_Z = 0.0;

const PORTRAIT_ASPECT_THRESHOLD = 0.85;
const PORTRAIT_LOOK_X = 0.36;
const PORTRAIT_LOOK_Y = 0.78;
const PORTRAIT_CAM_X = 0.22;

export function createStudioRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
    depth: true,
    stencil: false,
  });

  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;

  const scene = new THREE.Scene();

  // Pre-allocated Obsidian Dark background (#000000)
  const darkBgColor = new THREE.Color(0x000000);
  scene.background = darkBgColor;

  const initW = (canvas && canvas.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const initH = (canvas && canvas.clientHeight) || (typeof window !== 'undefined' ? window.innerHeight : 800);
  const initAspect = Math.max(0.25, initW / Math.max(1, initH));

  const camera = new THREE.PerspectiveCamera(DESKTOP_FOV, initAspect, 0.1, 80);

  // Pre-allocated framing state stored on camera.userData for physics/orbit consumers
  const basePosition = new THREE.Vector3(DESKTOP_CAM_X, DESKTOP_CAM_Y, DESKTOP_BASE_DIST);
  const baseTarget = new THREE.Vector3(DESKTOP_LOOK_X, DESKTOP_LOOK_Y, DESKTOP_LOOK_Z);
  camera.userData.basePosition = basePosition;
  camera.userData.baseTarget = baseTarget;
  camera.userData.baseDistance = DESKTOP_BASE_DIST;
  camera.userData.isPortrait = initAspect < PORTRAIT_ASPECT_THRESHOLD;

  // --- Cupertino Obsidian Studio Lighting Rig ---

  // 1. Key Light: crisp upper-front studio softbox with texel-snapped 1024x1024 PCFSoft shadow map
  //    Casts crisp contact shadows onto the nocturnal frosted grass meadow & 3D progress tube.
  const keyLight = new THREE.DirectionalLight(0xfff8ef, 2.4);
  keyLight.position.set(4.6, 8.6, 7.2);
  keyLight.target.position.set(0.2, -0.2, 0.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(KEY_SHADOW_MAP_SIZE, KEY_SHADOW_MAP_SIZE);
  keyLight.shadow.camera.left = KEY_SHADOW_LEFT;
  keyLight.shadow.camera.right = KEY_SHADOW_RIGHT;
  keyLight.shadow.camera.top = KEY_SHADOW_TOP;
  keyLight.shadow.camera.bottom = KEY_SHADOW_BOTTOM;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 24;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 2.2;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // 2. Rim Light: cool moonlit titanium-sapphire edge separation from upper-back-left
  //    Sculpts frosted grass tips, glass progress tube silhouette & layered Christmas pine tiers.
  const rimLight = new THREE.DirectionalLight(0x8ecaff, 1.42);
  rimLight.position.set(-6.8, 5.6, -6.4);
  rimLight.target.position.set(0.25, 0.1, 0.0);
  rimLight.castShadow = false;
  scene.add(rimLight);
  scene.add(rimLight.target);

  // 3. Fill Light: cool sapphire sky + subtle nocturnal emerald ground bounce
  //    Gives frosted grass blades realistic studio depth without lifting #000000 backdrop.
  const fillLight = new THREE.HemisphereLight(0x88b4e8, 0x0b2218, 0.42);
  scene.add(fillLight);

  // 4. Bar Accent Light: vivid sapphire glow tracking the 3D progress bar meniscus
  const barAccentLight = new THREE.PointLight(0x2ea8ff, 1.25, 8.0, 2.0);
  barAccentLight.position.set(1.55, -0.46, 1.05);
  barAccentLight.castShadow = false;
  scene.add(barAccentLight);

  // 5. Christmas Tree Warm Holiday Accent: soft localized golden-star / fairy-light pool
  const treeAccentLight = new THREE.PointLight(0xffcf70, 0.95, 5.2, 2.0);
  treeAccentLight.position.set(3.78, 1.05, 0.85);
  treeAccentLight.castShadow = false;
  scene.add(treeAccentLight);

  const lights = {
    keyLight,
    rimLight,
    fillLight,
    barAccentLight,
    treeAccentLight,
  };

  // Pre-allocated scratch objects for zero-allocation texel snapping
  const _lightOffset = new THREE.Vector3(4.4, 8.8, 7.2);
  const _lightFwd = new THREE.Vector3();
  const _lightRight = new THREE.Vector3();
  const _lightUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _snappedTarget = new THREE.Vector3();

  function snapKeyLightTarget(tx = 0.2, ty = -0.2, tz = 0.0) {
    _lightFwd.copy(_lightOffset).normalize();
    _lightRight.crossVectors(_worldUp, _lightFwd).normalize();
    _lightUp.crossVectors(_lightFwd, _lightRight).normalize();

    _snappedTarget.set(tx, ty, tz);
    const rx = Math.round(_snappedTarget.dot(_lightRight) / KEY_TEXEL_SIZE_X) * KEY_TEXEL_SIZE_X;
    const ry = Math.round(_snappedTarget.dot(_lightUp) / KEY_TEXEL_SIZE_Y) * KEY_TEXEL_SIZE_Y;
    const rz = _snappedTarget.dot(_lightFwd);

    keyLight.target.position
      .set(0, 0, 0)
      .addScaledVector(_lightRight, rx)
      .addScaledVector(_lightUp, ry)
      .addScaledVector(_lightFwd, rz);
    keyLight.position.copy(keyLight.target.position).add(_lightOffset);
    keyLight.target.updateMatrixWorld();
    keyLight.updateMatrixWorld();
  }

  snapKeyLightTarget(0.2, -0.2, 0.0);

  // Pre-allocated Obsidian Dark light color presets
  const _obsidianKeyCol = new THREE.Color(0xfff8ef);
  const _obsidianRimCol = new THREE.Color(0x8ecaff);
  const _obsidianFillSky = new THREE.Color(0x88b4e8);
  const _obsidianFillGround = new THREE.Color(0x0b2218);
  const _obsidianAccentCol = new THREE.Color(0x2ea8ff);
  const _obsidianTreeCol = new THREE.Color(0xffcf70);

  function computeAdaptiveFraming(aspect) {
    const safeAspect = Math.max(0.28, aspect);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const isPortrait = safeAspect < PORTRAIT_ASPECT_THRESHOLD;

    // Guarantee full horizontal clearance for 3D bar (-3.8) + right-side 3D Christmas Apple Tree (+4.85)
    // Smoothly elevates target (baseTarget.y -> 0.78) & pitch in portrait mobile so elevated 3D digits
    // sit prominently in the upper-middle third with generous air above bar, apples, tree & fireworks.
    const portraitBlend = THREE.MathUtils.clamp((PORTRAIT_ASPECT_THRESHOLD - safeAspect) / 0.28, 0, 1);
    const desiredHalfWidth = THREE.MathUtils.lerp(4.92, 5.02, portraitBlend);
    const reqDist = desiredHalfWidth / (safeAspect * tanHalfFov);
    const baseDist = THREE.MathUtils.clamp(Math.max(DESKTOP_BASE_DIST, reqDist), DESKTOP_BASE_DIST, 35.0);

    const extraDist = baseDist - DESKTOP_BASE_DIST;
    const lookX = THREE.MathUtils.lerp(DESKTOP_LOOK_X, PORTRAIT_LOOK_X, portraitBlend);
    const lookY = THREE.MathUtils.lerp(DESKTOP_LOOK_Y, PORTRAIT_LOOK_Y, portraitBlend);
    const camX = THREE.MathUtils.lerp(DESKTOP_CAM_X, PORTRAIT_CAM_X, portraitBlend);
    const camY = lookY + (DESKTOP_CAM_Y - DESKTOP_LOOK_Y) + extraDist * 0.042;

    basePosition.set(camX, camY, baseDist);
    baseTarget.set(lookX, lookY, DESKTOP_LOOK_Z);
    camera.userData.baseDistance = baseDist;
    camera.userData.isPortrait = isPortrait;
  }

  function resize(w, h) {
    const width = Math.max(1, Math.floor(w || 1));
    const height = Math.max(1, Math.floor(h || 1));
    const aspect = width / height;

    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    computeAdaptiveFraming(aspect);
    camera.position.copy(basePosition);
    camera.lookAt(baseTarget);
  }

  // Configures Obsidian Pro Studio lighting & PMREM environment.
  // Accepts either applyTheme(bakedAssets) or backward-compatible applyTheme(themeName, bakedAssets).
  function applyTheme(themeOrAssets, maybeAssets) {
    const bakedAssets =
      maybeAssets !== undefined
        ? maybeAssets
        : themeOrAssets && typeof themeOrAssets === 'object'
          ? themeOrAssets
          : null;

    scene.background = darkBgColor;

    if (bakedAssets && bakedAssets.envDark) {
      scene.environment = bakedAssets.envDark;
    }

    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 1.08;
    }

    keyLight.color.copy(_obsidianKeyCol);
    keyLight.intensity = 2.4;
    rimLight.color.copy(_obsidianRimCol);
    rimLight.intensity = 1.42;
    fillLight.color.copy(_obsidianFillSky);
    fillLight.groundColor.copy(_obsidianFillGround);
    fillLight.intensity = 0.42;
    barAccentLight.color.copy(_obsidianAccentCol);
    barAccentLight.intensity = 1.25;
    treeAccentLight.color.copy(_obsidianTreeCol);
    treeAccentLight.intensity = 0.95;
  }

  function getBaseFraming() {
    return {
      position: basePosition,
      target: baseTarget,
      distance: camera.userData.baseDistance,
      isPortrait: camera.userData.isPortrait,
    };
  }

  function dispose() {
    if (keyLight.shadow && keyLight.shadow.map) {
      keyLight.shadow.map.dispose();
    }
    renderer.dispose();
  }

  // Initial framing setup
  resize(initW, initH);

  return {
    renderer,
    scene,
    camera,
    lights,
    applyTheme,
    resize,
    getBaseFraming,
    snapKeyLightTarget,
    dispose,
  };
}
