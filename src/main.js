import * as THREE from 'three';
import {
  BAR_CONFIG,
  MAX_APPLES,
  MAX_HALVES,
  computeCountdown,
} from './countdown_math.js';
import { createPerfMonitor } from './perf.js';
import { createStudioRenderer } from './renderer.js';
import { bakeStudioAssets } from './bake.js';
import { createPostProcess } from './postprocess.js';
import { createStage3D } from './stage_3d.js';
import { createAudioEngine } from './audio.js';
import { createApplePhysics } from './apples_physics.js';

const THEME_STORAGE_KEY = 'apple-inc-countdown-theme';
const INITIAL_HINT = '点/长按右侧 3D 苹果树掉落苹果 · 划切大大苹果触发子弹时间';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function bindInstantPress(el) {
  if (!el) return;
  const press = () => el.classList.add('is-pressed');
  const release = () => el.classList.remove('is-pressed');
  el.addEventListener('pointerdown', press);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', release);
}

async function boot() {
  const rootEl = document.documentElement;
  const canvas = document.getElementById('viewport3d');
  const loadingScreenEl = document.getElementById('loading-screen');
  const loadingFillEl = document.getElementById('loadingFill');
  const loadingLabelEl = document.getElementById('loadingLabel');

  const dateMetaEl = document.getElementById('dateMeta');
  const clockCaptionEl = document.getElementById('clockCaption');
  const barHeaderRowEl = document.getElementById('barHeaderRow');
  const barScaleRowEl = document.getElementById('barScaleRow');
  const progressPercentEl = document.getElementById('progressPercent');
  const liveClockInlineEl = document.getElementById('liveClockInline');
  const srTimerReadoutEl = document.getElementById('srTimerReadout');

  const themeDarkBtn = document.getElementById('themeDarkBtn');
  const themeLightBtn = document.getElementById('themeLightBtn');
  const resetCameraBtn = document.getElementById('resetCameraBtn');
  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const soundOnSvg = document.getElementById('soundOnSvg');
  const soundOffSvg = document.getElementById('soundOffSvg');

  const appleCounterTextEl = document.getElementById('appleCounterText');
  const harvestBtnEl = document.getElementById('harvestBtn');

  const comboHudEl = document.getElementById('comboHud');
  const comboBadgeEl = document.getElementById('comboBadge');
  const comboBurstRingEl = document.getElementById('comboBurstRing');
  const comboNumEl = document.getElementById('comboNum');
  const comboLabelEl = document.getElementById('comboLabel');

  // Guard against accidental document text selection during rapid slicing/dragging
  document.addEventListener('selectstart', (e) => {
    e.preventDefault();
  });

  bindInstantPress(resetCameraBtn);
  bindInstantPress(soundToggleBtn);
  bindInstantPress(harvestBtnEl);

  // Restore saved theme before baking so loading screen & chrome match immediately
  let currentTheme = 'dark';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      currentTheme = saved;
    }
  } catch (_) {}

  function applyThemeDOM(mode) {
    const isLight = mode === 'light';
    rootEl.setAttribute('data-theme', isLight ? 'light' : 'dark');
    if (themeDarkBtn) themeDarkBtn.setAttribute('aria-pressed', String(!isLight));
    if (themeLightBtn) themeLightBtn.setAttribute('aria-pressed', String(isLight));
  }
  applyThemeDOM(currentTheme);

  let viewW = Math.max(1, window.innerWidth);
  let viewH = Math.max(1, window.innerHeight);

  let postprocess = null;
  let studio = null;
  let stage3D = null;
  let physics = null;
  let bakedAssets = null;

  // 1. Performance telemetry & 90-frame Dynamic Resolution Scaling
  let cachedFlags = null;
  const perf = createPerfMonitor({
    onScaleChange(nextScale) {
      if (postprocess) {
        postprocess.resize(viewW, viewH, nextScale);
        cachedFlags = postprocess.getFlags();
      }
    },
  });

  // 2. Cupertino Studio WebGL2 Renderer & Lighting Rig
  studio = createStudioRenderer(canvas);
  studio.resize(viewW, viewH);

  // 3. Staged Async Startup Pre-Baking (PMREM, Titanium/Flesh textures, 3D Digits & Apples)
  bakedAssets = await bakeStudioAssets(studio.renderer, (ratio, label) => {
    const pct = clamp(Math.round(ratio * 100), 8, 100);
    if (loadingFillEl) loadingFillEl.style.width = `${pct}%`;
    if (loadingLabelEl && label) loadingLabelEl.textContent = label;
  });

  studio.applyTheme(currentTheme, bakedAssets);

  // 4. 5-Pass Cupertino Optical Glass HDR Post-Processing
  postprocess = createPostProcess(studio.renderer, perf);
  postprocess.setTheme(currentTheme);
  postprocess.resize(viewW, viewH, perf.scale);
  cachedFlags = postprocess.getFlags();

  // 5. Full 3D Stage (Clock, Liquid Glass Capsule, 120 Leftward Particles, 3D Apple Tree)
  stage3D = createStage3D(studio.scene, bakedAssets);
  stage3D.setTheme(currentTheme);

  // 6. Synthesized Web Audio Crystal Engine + 2.2s Studio Reverb
  const audio = createAudioEngine();

  // State tracking for HUD updates
  let hasInteracted = false;
  let lastComboHitSeq = -1;
  let lastShownCombo = 0;
  let comboHideTimer = null;
  let lastDateLabel = '';
  let lastStatusLabel = '';
  let lastClockLabel = '';
  let lastPercentText = '';
  let lastSrReadout = '';
  let cachedCaptionHalfW = 140;
  let lastCountdown = computeCountdown(Date.now());

  function updateFooterUI({ totalDropped, wholeCount, halfCount }) {
    const hasActiveOnStage = wholeCount > 0 || halfCount > 0;
    if (totalDropped > 0 || hasActiveOnStage) {
      hasInteracted = true;
    }

    if (!hasInteracted && totalDropped === 0 && !hasActiveOnStage) {
      if (appleCounterTextEl) appleCounterTextEl.textContent = INITIAL_HINT;
      if (harvestBtnEl) harvestBtnEl.hidden = true;
      return;
    }

    // Cumulative-only counter (never show "进度条上 X 颗")
    if (appleCounterTextEl) {
      appleCounterTextEl.textContent = `累计掉落 ${totalDropped} 颗苹果`;
    }
    if (harvestBtnEl) {
      harvestBtnEl.hidden = !hasActiveOnStage;
    }
  }

  function updateComboHUD(payload) {
    if (!comboHudEl) return;

    if (!payload || !payload.active || payload.combo <= 0) {
      comboHudEl.classList.remove('is-bullet-time');
      if (lastShownCombo > 0) {
        window.clearTimeout(comboHideTimer);
        comboHideTimer = window.setTimeout(() => {
          comboHudEl.classList.remove('is-active');
          lastShownCombo = 0;
        }, 320);
      } else {
        comboHudEl.classList.remove('is-active');
      }
      return;
    }

    if (comboHideTimer !== null) {
      window.clearTimeout(comboHideTimer);
      comboHideTimer = null;
    }

    const { combo, tier, screenX, screenY, isMilestone, hitSeq } = payload;
    lastShownCombo = combo;

    const colorHex = (tier && tier.colorHex) || '#e5f6ff';
    const glowHex = (tier && tier.glowHex) || '#5ac8fa';
    const scaleVal = tier && Number.isFinite(tier.scaleFactor) ? tier.scaleFactor : 1.0;

    const clampedX = clamp(Number.isFinite(screenX) ? screenX : viewW * 0.5, 80, Math.max(80, viewW - 80));
    const clampedY = clamp(Number.isFinite(screenY) ? screenY : viewH * 0.42, 118, Math.max(118, viewH - 96));

    comboHudEl.style.setProperty('--combo-color', colorHex);
    comboHudEl.style.setProperty('--combo-glow', glowHex);
    comboHudEl.style.setProperty('--combo-scale', scaleVal.toFixed(3));
    comboHudEl.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`;

    if (comboNumEl && comboNumEl.textContent !== String(combo)) {
      comboNumEl.textContent = String(combo);
    }
    const nextLabel = isMilestone ? 'COMBO!' : 'COMBO';
    if (comboLabelEl && comboLabelEl.textContent !== nextLabel) {
      comboLabelEl.textContent = nextLabel;
    }

    comboHudEl.classList.add('is-active', 'is-bullet-time');

    if (hitSeq !== lastComboHitSeq) {
      lastComboHitSeq = hitSeq;
      if (comboBadgeEl) {
        comboBadgeEl.classList.remove('is-hit', 'is-milestone');
        void comboBadgeEl.offsetWidth;
        comboBadgeEl.classList.add(isMilestone ? 'is-milestone' : 'is-hit');
      }
      if (isMilestone && comboBurstRingEl) {
        comboBurstRingEl.classList.remove('is-bursting');
        void comboBurstRingEl.offsetWidth;
        comboBurstRingEl.classList.add('is-bursting');
      }
    }
  }

  function handleSfx(event, data) {
    switch (event) {
      case 'treePluck':
        audio.playTreePluck();
        break;
      case 'giantLaunch':
        audio.playGiantLaunch();
        break;
      case 'glassBounce':
        audio.playGlassBounce(
          data && typeof data.intensity === 'number' ? data.intensity : 0.6,
          Boolean(data && data.isGiant)
        );
        break;
      case 'splitPop':
        audio.playSplitPop();
        break;
      case 'bulletTimeEnter':
        audio.playBulletTimeEnter();
        break;
      case 'sliceSlash':
        audio.playSliceSlash(
          data && typeof data.combo === 'number' ? data.combo : 1,
          Boolean(data && data.isMilestone)
        );
        break;
      case 'giantShatter':
        audio.playGiantShatter();
        break;
      case 'clearChord':
        audio.playClearChord();
        break;
      default:
        break;
    }
  }

  // 7. 3D Apple Physics, Direct Manipulation & Giant Apple Bullet-Time Frenzy
  physics = createApplePhysics({
    scene: studio.scene,
    camera: studio.camera,
    domElement: canvas,
    stage3D,
    bakedAssets,
    callbacks: {
      onCountChange: updateFooterUI,
      onComboChange: updateComboHUD,
      onBulletTimeChange({ active, factor, flash }) {
        postprocess.setBulletTime(factor, flash);
        if (!active && comboHudEl) {
          comboHudEl.classList.remove('is-bullet-time');
        }
      },
      onSfx: handleSfx,
    },
  });
  physics.setTheme(currentTheme);

  // Theme Setter (syncs DOM, Renderer, Post-Process, 3D Stage & Physics)
  function setTheme(mode) {
    const normalized = mode === 'light' ? 'light' : 'dark';
    currentTheme = normalized;
    applyThemeDOM(normalized);
    studio.applyTheme(normalized, bakedAssets);
    postprocess.setTheme(normalized);
    stage3D.setTheme(normalized);
    physics.setTheme(normalized);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch (_) {}
  }

  if (themeDarkBtn) themeDarkBtn.addEventListener('click', () => setTheme('dark'));
  if (themeLightBtn) themeLightBtn.addEventListener('click', () => setTheme('light'));

  if (resetCameraBtn) {
    resetCameraBtn.addEventListener('click', () => {
      physics.resetCamera();
    });
  }

  if (soundToggleBtn) {
    soundToggleBtn.addEventListener('click', () => {
      audio.unlock();
      const next = !audio.isEnabled();
      audio.setEnabled(next);
      soundToggleBtn.setAttribute('aria-pressed', String(next));
      if (soundOnSvg) soundOnSvg.hidden = !next;
      if (soundOffSvg) soundOffSvg.hidden = next;
      if (next) audio.playTreePluck();
    });
  }

  function clearStageApples() {
    if (comboHideTimer !== null) {
      window.clearTimeout(comboHideTimer);
      comboHideTimer = null;
    }
    if (comboHudEl) {
      comboHudEl.classList.remove('is-active', 'is-bullet-time');
    }
    lastShownCombo = 0;
    physics.clearAll();
  }

  if (harvestBtnEl) {
    harvestBtnEl.addEventListener('click', () => {
      audio.unlock();
      clearStageApples();
    });
  }

  // Countdown Sync (3D Digits + 3D Capsule + Projected Stage Captions)
  function syncCountdown(nowMs) {
    const state = computeCountdown(nowMs);
    lastCountdown = state;

    stage3D.updateCountdownDigits(state);
    stage3D.updateProgress(state.progressRatio, state.isFinalHour);

    // Move subtle sapphire bar accent point light along with leading meniscus orb
    if (studio.lights && studio.lights.barAccentLight) {
      const meniscusX = BAR_CONFIG.barLeftX + BAR_CONFIG.barWidth * state.progressRatio;
      studio.lights.barAccentLight.position.x = meniscusX;
    }

    if (dateMetaEl && state.dateLabel !== lastDateLabel) {
      lastDateLabel = state.dateLabel;
      dateMetaEl.textContent = state.dateLabel;
    }

    if (clockCaptionEl && state.statusLabel !== lastStatusLabel) {
      lastStatusLabel = state.statusLabel;
      clockCaptionEl.textContent = state.statusLabel;
      cachedCaptionHalfW = Math.min(viewW * 0.46, Math.max(96, (clockCaptionEl.offsetWidth || 220) * 0.5));
    }

    const pctText = `${state.progressPct.toFixed(1)}%`;
    if (progressPercentEl && pctText !== lastPercentText) {
      lastPercentText = pctText;
      progressPercentEl.textContent = pctText;
    }

    if (liveClockInlineEl && state.clockLabel !== lastClockLabel) {
      lastClockLabel = state.clockLabel;
      liveClockInlineEl.textContent = state.clockLabel;
    }

    const srText = `${state.hStr}:${state.mStr}:${state.sStr}`;
    if (srTimerReadoutEl && srText !== lastSrReadout) {
      lastSrReadout = srText;
      srTimerReadoutEl.textContent = srText;
    }
  }

  // Pre-allocated scratch vectors for zero-GC 3D-to-2D HUD stage label projection
  const barCenterX = (BAR_CONFIG.barLeftX + BAR_CONFIG.barRightX) * 0.5;
  const _projBarLeft = new THREE.Vector3();
  const _projBarRight = new THREE.Vector3();
  const _projBarTop = new THREE.Vector3();
  const _projBarBot = new THREE.Vector3();
  const _projClockTop = new THREE.Vector3();
  const _projClockBot = new THREE.Vector3();
  const _projAppleTop = new THREE.Vector3();

  let labelsInitialized = false;
  let lastProjL = -1;
  let lastProjW = -1;
  let lastProjHeadY = -1;
  let lastProjScaleY = -1;
  let lastProjCapX = -1;
  let lastProjCapY = -1;

  function updateProjectedLabels(force = false) {
    const cam = studio.camera;
    cam.updateMatrixWorld();

    _projBarLeft.set(BAR_CONFIG.barLeftX, BAR_CONFIG.centerY, 0).project(cam);
    _projBarRight.set(BAR_CONFIG.barRightX, BAR_CONFIG.centerY, 0).project(cam);
    _projBarTop.set(barCenterX, BAR_CONFIG.surfaceY, 0).project(cam);
    _projBarBot.set(barCenterX, BAR_CONFIG.centerY - BAR_CONFIG.radius, 0).project(cam);
    _projClockTop.set(barCenterX, BAR_CONFIG.clockY + 0.64, 0).project(cam);
    _projClockBot.set(barCenterX, BAR_CONFIG.clockY - 0.64, 0).project(cam);
    _projAppleTop.set(barCenterX, BAR_CONFIG.surfaceY + 0.44, 0).project(cam);

    const rawLeftX = (_projBarLeft.x * 0.5 + 0.5) * viewW;
    const rawRightX = (_projBarRight.x * 0.5 + 0.5) * viewW;
    const barTopPx = (-_projBarTop.y * 0.5 + 0.5) * viewH;
    const barBotPx = (-_projBarBot.y * 0.5 + 0.5) * viewH;
    const clockTopPx = (-_projClockTop.y * 0.5 + 0.5) * viewH;
    const clockBotPx = (-_projClockBot.y * 0.5 + 0.5) * viewH;
    const clockCenterX = (_projClockBot.x * 0.5 + 0.5) * viewW;
    const appleTopPx = (-_projAppleTop.y * 0.5 + 0.5) * viewH;

    const isCompact = viewW <= 640;
    const minMargin = isCompact ? 14 : 20;
    const minBarW = isCompact ? 172 : 220;

    const barLeft = clamp(rawLeftX, minMargin, Math.max(minMargin, viewW - minBarW - minMargin));
    const barRight = clamp(rawRightX, barLeft + minBarW, viewW - minMargin);
    const barWidth = Math.max(minBarW, barRight - barLeft);

    const verticalGap = Math.max(36, barTopPx - clockBotPx);

    let capX;
    let capY;
    let headY;

    if (isCompact) {
      // Mobile (<= 640px): place status subtitle cleanly ABOVE the 3D clock (open studio sky),
      // avoiding the right-side 3D apple tree canopy and freeing the clock-to-bar corridor for #barHeaderRow.
      capX = viewW * 0.5;
      const topSafeY = 92;
      const preferredCapAbove = clockTopPx - 36;
      capY = clamp(preferredCapAbove, topSafeY, Math.max(topSafeY, clockTopPx - 24));

      // Place "今日进程 / %" cleanly in the open gap between clock bottom and resting apple tops
      const minHeadY = clockBotPx + 5;
      const maxHeadY = Math.max(minHeadY, appleTopPx - 22);
      const midCorridorY = (clockBotPx + (appleTopPx - 18)) * 0.5;
      headY = clamp(midCorridorY, minHeadY, maxHeadY);
    } else {
      // Desktop: status subtitle seated cleanly under 3D clock digits
      const capMinX = cachedCaptionHalfW + minMargin;
      const capMaxX = Math.max(capMinX, viewW - cachedCaptionHalfW - minMargin);
      capX = clamp(clockCenterX, capMinX, capMaxX);
      const topSafeY = 66;
      capY = clamp(
        clockBotPx + clamp(verticalGap * 0.11, 8, 18),
        topSafeY,
        Math.max(topSafeY, viewH - 132)
      );

      // "今日进程" / "85.x%" row positioned cleanly above resting apples & below subtitle
      const preferredHeadY = appleTopPx - 28;
      const minHeadY = capY + 28;
      const maxHeadY = Math.max(minHeadY, barTopPx - 28);
      headY = clamp(preferredHeadY, minHeadY, maxHeadY);
    }

    // "00:00" / "当前 HH:MM:SS" / "23:59" row right below 3D glass capsule
    const scaleY = clamp(
      barBotPx + (isCompact ? 12 : 14),
      headY + 34,
      Math.max(headY + 34, viewH - (isCompact ? 62 : 70))
    );

    // Round to 0.5px to avoid pointless style writes at steady state
    const rL = Math.round(barLeft * 2) * 0.5;
    const rW = Math.round(barWidth * 2) * 0.5;
    const rHeadY = Math.round(headY * 2) * 0.5;
    const rScaleY = Math.round(scaleY * 2) * 0.5;
    const rCapX = Math.round(capX * 2) * 0.5;
    const rCapY = Math.round(capY * 2) * 0.5;

    if (
      force ||
      rL !== lastProjL ||
      rW !== lastProjW ||
      rHeadY !== lastProjHeadY ||
      rScaleY !== lastProjScaleY ||
      rCapX !== lastProjCapX ||
      rCapY !== lastProjCapY
    ) {
      lastProjL = rL;
      lastProjW = rW;
      lastProjHeadY = rHeadY;
      lastProjScaleY = rScaleY;
      lastProjCapX = rCapX;
      lastProjCapY = rCapY;

      if (clockCaptionEl) {
        clockCaptionEl.style.transform = `translate3d(${rCapX}px, ${rCapY}px, 0) translateX(-50%)`;
      }
      if (barHeaderRowEl) {
        barHeaderRowEl.style.width = `${rW}px`;
        barHeaderRowEl.style.transform = `translate3d(${rL}px, ${rHeadY}px, 0)`;
      }
      if (barScaleRowEl) {
        barScaleRowEl.style.width = `${rW}px`;
        barScaleRowEl.style.transform = `translate3d(${rL}px, ${rScaleY}px, 0)`;
      }
    }

    if (!labelsInitialized) {
      labelsInitialized = true;
      if (clockCaptionEl) clockCaptionEl.classList.add('is-ready');
      if (barHeaderRowEl) barHeaderRowEl.classList.add('is-ready');
      if (barScaleRowEl) barScaleRowEl.classList.add('is-ready');
    }
  }

  function handleResize() {
    viewW = Math.max(1, window.innerWidth);
    viewH = Math.max(1, window.innerHeight);
    studio.resize(viewW, viewH);
    postprocess.resize(viewW, viewH, perf.scale);
    cachedFlags = postprocess.getFlags();
    if (clockCaptionEl && clockCaptionEl.offsetWidth > 0) {
      cachedCaptionHalfW = Math.min(viewW * 0.46, Math.max(96, clockCaptionEl.offsetWidth * 0.5));
    }
    updateProjectedLabels(true);
  }
  window.addEventListener('resize', handleResize);

  // Initial sync & warm-up projection before revealing stage
  syncCountdown(Date.now());
  physics.update(0.016, performance.now() * 0.001);
  stage3D.update(0.016, performance.now() * 0.001, 1.0);
  updateProjectedLabels(true);
  postprocess.render(studio.scene, studio.camera);

  // Fade out startup pre-bake overlay smoothly
  if (loadingFillEl) loadingFillEl.style.width = '100%';
  if (loadingScreenEl) {
    requestAnimationFrame(() => {
      loadingScreenEl.classList.add('is-hidden');
    });
  }

  // Expose QA & Look-Dev Debug Bridge
  function getCombinedState() {
    const pState = physics.getState();
    return {
      ...pState,
      theme: currentTheme,
      maxApples: MAX_APPLES,
      maxHalves: MAX_HALVES,
      soundEnabled: audio.isEnabled(),
      countdown: lastCountdown,
      scale: perf.scale,
      manualScale: perf.manualScale,
      showOverlay: perf.showOverlay,
      ready: true,
    };
  }

  window.__COUNTDOWN_3D__ = {
    getState: getCombinedState,
    dropApple(opts = {}) {
      return physics.dropFromTree({ forceGiant: false, ...opts });
    },
    dropGiantApple() {
      return physics.dropFromTree({ forceGiant: true });
    },
    sliceGiantApple() {
      return physics.sliceGiantApple();
    },
    clearApples() {
      clearStageApples();
      return getCombinedState();
    },
    setTheme(mode) {
      setTheme(mode);
      return currentTheme;
    },
    resetCamera() {
      physics.resetCamera();
      return getCombinedState();
    },
    getPerf() {
      return perf.getSnapshot();
    },
    getFlags() {
      return postprocess.getFlags();
    },
  };

  // Main RequestAnimationFrame Loop (Zero per-frame allocations)
  let prevRafMs = performance.now();
  let lastCountdownSyncMs = Date.now();

  function animate(nowPerfMs) {
    requestAnimationFrame(animate);

    perf.beginFrame();

    const rawDt = (nowPerfMs - prevRafMs) * 0.001;
    prevRafMs = nowPerfMs;
    const dt = rawDt > 0 ? Math.min(0.05, rawDt) : 0.016;
    const nowSec = nowPerfMs * 0.001;

    const nowWallMs = Date.now();
    if (nowWallMs - lastCountdownSyncMs >= 100) {
      lastCountdownSyncMs = nowWallMs;
      syncCountdown(nowWallMs);
    }

    const timeScale = physics.update(dt, nowSec);
    stage3D.update(dt, nowSec, timeScale);
    updateProjectedLabels(false);

    postprocess.render(studio.scene, studio.camera);
    perf.endFrame(studio.renderer, cachedFlags);
  }

  requestAnimationFrame(animate);
}

boot().catch((err) => {
  console.error('[Countdown3D] Boot failed:', err);
  const label = document.getElementById('loadingLabel');
  if (label) {
    label.textContent = 'WebGL2 初始化失败，请使用现代浏览器刷新重试';
  }
});
