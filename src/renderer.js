// src/renderer.js — Cupertino Studio WebGL2 Renderer, Adaptive Camera & Lighting Rig
// Zero per-frame allocations; renderer locked to antialias:false, pixelRatio:1, NoToneMapping.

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

  // Pre-allocated theme colors (zero allocations on theme switch)
  const darkBgColor = new THREE.Color(0x000000);
  const lightBgColor = new THREE.Color(0xf5f5f7);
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

  // --- Cupertino Studio Lighting Rig ---

  // 1. Key Light: crisp upper-front studio softbox with texel-snapped 1024x1024 PCFSoft shadow map
  const keyLight = new THREE.DirectionalLight(0xfff9f2, 2.35);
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

  // 2. Rim Light: cool titanium-sapphire edge rim from upper-back-left
  const rimLight = new THREE.DirectionalLight(0x8ec8ff, 1.35);
  rimLight.position.set(-6.8, 5.4, -6.2);
  rimLight.target.position.set(0.2, 0.15, 0.0);
  rimLight.castShadow = false;
  scene.add(rimLight);
  scene.add(rimLight.target);

  // 3. Fill Light: soft studio hemisphere bounce
  const fillLight = new THREE.HemisphereLight(0xaec8e8, 0x161b28, 0.58);
  scene.add(fillLight);

  // 4. Bar Accent Light: subtle sapphire glow near progress bar meniscus
  const barAccentLight = new THREE.PointLight(0x38a3ff, 1.15, 7.5, 2.0);
  barAccentLight.position.set(1.55, -0.46, 0.95);
  barAccentLight.castShadow = false;
  scene.add(barAccentLight);

  const lights = {
    keyLight,
    rimLight,
    fillLight,
    barAccentLight,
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

  // Theme light color presets (pre-allocated)
  const _darkKeyCol = new THREE.Color(0xfff9f2);
  const _lightKeyCol = new THREE.Color(0xffffff);
  const _darkRimCol = new THREE.Color(0x8ec8ff);
  const _lightRimCol = new THREE.Color(0xc2e0ff);
  const _darkFillSky = new THREE.Color(0xaec8e8);
  const _darkFillGround = new THREE.Color(0x161b28);
  const _lightFillSky = new THREE.Color(0xffffff);
  const _lightFillGround = new THREE.Color(0xdbe1ea);
  const _darkAccentCol = new THREE.Color(0x38a3ff);
  const _lightAccentCol = new THREE.Color(0x0071e3);

  function computeAdaptiveFraming(aspect) {
    const safeAspect = Math.max(0.28, aspect);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));

    // Guarantee full horizontal clearance for 3D bar (-3.8) + right-side 3D apple tree (+4.85)
    // Smoothly adapts as viewport narrows (especially portrait mobile aspect < 0.85)
    const portraitBlend = THREE.MathUtils.clamp((0.85 - safeAspect) / 0.4, 0, 1);
    const desiredHalfWidth = THREE.MathUtils.lerp(4.92, 5.15, portraitBlend);
    const reqDist = desiredHalfWidth / (safeAspect * tanHalfFov);
    const baseDist = THREE.MathUtils.clamp(Math.max(DESKTOP_BASE_DIST, reqDist), DESKTOP_BASE_DIST, 36.0);

    const extraDist = baseDist - DESKTOP_BASE_DIST;
    const lookX = THREE.MathUtils.lerp(DESKTOP_LOOK_X, 0.34, portraitBlend);
    const camX = THREE.MathUtils.lerp(DESKTOP_CAM_X, 0.14, portraitBlend);
    const camY = DESKTOP_CAM_Y + extraDist * 0.032;

    basePosition.set(camX, camY, baseDist);
    baseTarget.set(lookX, DESKTOP_LOOK_Y, DESKTOP_LOOK_Z);
    camera.userData.baseDistance = baseDist;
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

  function applyTheme(themeName, bakedAssets) {
    const isLight = themeName === 'light';

    scene.background = isLight ? lightBgColor : darkBgColor;

    if (bakedAssets) {
      const env = isLight ? bakedAssets.envLight : bakedAssets.envDark;
      if (env) {
        scene.environment = env;
      }
    }

    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = isLight ? 0.82 : 1.05;
    }

    if (isLight) {
      keyLight.color.copy(_lightKeyCol);
      keyLight.intensity = 1.55;
      rimLight.color.copy(_lightRimCol);
      rimLight.intensity = 0.78;
      fillLight.color.copy(_lightFillSky);
      fillLight.groundColor.copy(_lightFillGround);
      fillLight.intensity = 0.52;
      barAccentLight.color.copy(_lightAccentCol);
      barAccentLight.intensity = 0.68;
    } else {
      keyLight.color.copy(_darkKeyCol);
      keyLight.intensity = 2.35;
      rimLight.color.copy(_darkRimCol);
      rimLight.intensity = 1.35;
      fillLight.color.copy(_darkFillSky);
      fillLight.groundColor.copy(_darkFillGround);
      fillLight.intensity = 0.58;
      barAccentLight.color.copy(_darkAccentCol);
      barAccentLight.intensity = 1.15;
    }
  }

  function getBaseFraming() {
    return {
      position: basePosition,
      target: baseTarget,
      distance: camera.userData.baseDistance,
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
