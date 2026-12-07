import * as THREE from 'three';
import {
  BAR_CONFIG,
  MAX_APPLES,
  MAX_HALVES,
  MAX_GIFTS,
  computeCountdown,
} from './countdown_math.js';
import { createPerfMonitor } from './perf.js';
import { createStudioRenderer } from './renderer.js';
import { bakeStudioAssets } from './bake.js';
import { createPostProcess } from './postprocess.js';
import { createStage3D } from './stage_3d.js';
import { createAudioEngine } from './audio.js';
import { createApplePhysics } from './apples_physics.js';

const INITIAL_HINT = '点/长按圣诞苹果树掉苹果或礼盒 · 划切大大苹果触发子弹时间';
const DEFAULT_SCAM_MESSAGE = "That's a scam. 加油继续干吧！";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function computeIsPortrait(width, height) {
  const safeH = Math.max(1, height);
  return (width < safeH && width <= 640) || width / safeH < 0.85;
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
  const canvas = document.getElementById('viewport3d');
  const loadingScreenEl = document.getElementById('loading-screen');
  const loadingFillEl = document.getElementById('loadingFill');
  const loadingLabelEl = document.getElementById('loadingLabel');

  const dateMetaEl = document.getElementById('dateMeta');
  const barHeaderRowEl = document.getElementById('barHeaderRow');
  const barScaleRowEl = document.getElementById('barScaleRow');
  const progressPercentEl = document.getElementById('progressPercent');
  const liveClockInlineEl = document.getElementById('liveClockInline');
  const srTimerReadoutEl = document.getElementById('srTimerReadout');

  const resetCameraBtn = document.getElementById('resetCameraBtn');
  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const soundOnSvg = document.getElementById('soundOnSvg');
  const soundOffSvg = document.getElementById('soundOffSvg');

  const appleCounterTextEl = document.getElementById('appleCounterText');
  const harvestBtnEl = document.getElementById('harvestBtn');

  const bonusToastLayerEl = document.getElementById('bonusToastLayer');
  const scamBannerEl = document.getElementById('scamBanner');
  const scamDeltaTagEl = document.getElementById('scamDeltaTag');
  const scamBannerTextEl = document.getElementById('scamBannerText');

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

  let viewW = Math.max(1, window.innerWidth);
  let viewH = Math.max(1, window.innerHeight);
  let isPortrait = computeIsPortrait(viewW, viewH);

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

  // 2. Obsidian Dark Studio WebGL2 Renderer & Lighting Rig
  studio = createStudioRenderer(canvas);
  studio.resize(viewW, viewH);

  // 3. Staged Async Startup Pre-Baking (Obsidian PMREM, Meadow/Titanium/Flesh, 3D Digits, Apples, Gifts & Grass)
  bakedAssets = await bakeStudioAssets(studio.renderer, (ratio, label) => {
    const pct = clamp(Math.round(ratio * 100), 8, 100);
    if (loadingFillEl) loadingFillEl.style.width = `${pct}%`;
    if (loadingLabelEl && label) loadingLabelEl.textContent = label;
  });

  studio.applyTheme(bakedAssets);

  // 4. 5-Pass Obsidian Dark HDR Optical Post-Processing
  postprocess = createPostProcess(studio.renderer, perf);
  postprocess.resize(viewW, viewH, perf.scale);
  cachedFlags = postprocess.getFlags();

  // 5. Full 3D Stage (Elevated Clock, High-Vis Glass Bar, Frosted Meadow, 3D Christmas Apple Tree)
  stage3D = createStage3D(studio.scene, bakedAssets);
  stage3D.setPortraitMode(isPortrait);

  // 6. Synthesized Web Audio Crystal & Holiday Engine + 2.2s Studio Reverb
  const audio = createAudioEngine();

  // State tracking for HUD, Gift Bonus & Scam Prank
  let bonusTimeMs = 0;
  let scamBannerVisible = false;
  let scamBannerText = '';
  let scamBannerHideTimer = null;

  let hasInteracted = false;
  let lastComboHitSeq = -1;
  let lastShownCombo = 0;
  let comboHideTimer = null;
  let lastDateLabel = '';
  let lastClockLabel = '';
  let lastPercentText = '';
  let lastSrReadout = '';
  let lastCountdown = computeCountdown(Date.now(), bonusTimeMs);
  let lastCountdownSyncMs = Date.now();

  function updateFooterUI({ totalDropped = 0, wholeCount = 0, halfCount = 0, giftCount = 0 } = {}) {
    const hasActiveOnStage = wholeCount > 0 || halfCount > 0 || giftCount > 0;
    if (totalDropped > 0 || hasActiveOnStage) {
      hasInteracted = true;
    }

    if (!hasInteracted && totalDropped === 0 && !hasActiveOnStage) {
      if (appleCounterTextEl) appleCounterTextEl.textContent = INITIAL_HINT;
      if (harvestBtnEl) harvestBtnEl.hidden = true;
      return;
    }

    // Cumulative-only counter (never show active count on the bar)
    if (appleCounterTextEl) {
      appleCounterTextEl.textContent = `累计掉落 ${totalDropped} 颗苹果`;
    }
    if (harvestBtnEl) {
      harvestBtnEl.hidden = !hasActiveOnStage;
    }
  }

  function showBonusToast(deltaMs, screenX, screenY) {
    if (!bonusToastLayerEl) return;
    const addMin = Math.max(1, Math.round(Math.abs(deltaMs || 60000) / 60000));
    const clampedX = clamp(Number.isFinite(screenX) ? screenX : viewW * 0.5, 68, Math.max(68, viewW - 68));
    const clampedY = clamp(Number.isFinite(screenY) ? screenY : viewH * 0.54, 108, Math.max(108, viewH - 96));

    const pill = document.createElement('div');
    pill.className = 'bonus-pop-pill';
    pill.style.setProperty('--bx', `${clampedX.toFixed(1)}px`);
    pill.style.setProperty('--by', `${clampedY.toFixed(1)}px`);

    const iconSpan = document.createElement('span');
    iconSpan.className = 'bonus-pop-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = '✦';

    const valueSpan = document.createElement('span');
    valueSpan.className = 'bonus-pop-value';
    valueSpan.textContent = `+${addMin}:00`;

    pill.appendChild(iconSpan);
    pill.appendChild(valueSpan);
    bonusToastLayerEl.appendChild(pill);

    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      if (pill.parentNode) pill.parentNode.removeChild(pill);
    };
    pill.addEventListener('animationend', cleanup, { once: true });
    window.setTimeout(cleanup, 2400);
  }

  function showScamBanner(deltaMs, message) {
    const resolvedMsg = typeof message === 'string' && message.trim() ? message.trim() : DEFAULT_SCAM_MESSAGE;
    const subMin = Math.max(1, Math.round(Math.abs(deltaMs || 60000) / 60000));
    const deltaLabel = `-${String(subMin).padStart(2, '0')}:00`;

    scamBannerVisible = true;
    scamBannerText = resolvedMsg;

    if (scamDeltaTagEl) scamDeltaTagEl.textContent = deltaLabel;
    if (scamBannerTextEl) scamBannerTextEl.textContent = resolvedMsg;

    if (scamBannerEl) {
      scamBannerEl.classList.remove('is-jolt');
      void scamBannerEl.offsetWidth;
      scamBannerEl.classList.add('is-visible', 'is-jolt');
    }

    if (scamBannerHideTimer !== null) {
      window.clearTimeout(scamBannerHideTimer);
    }
    scamBannerHideTimer = window.setTimeout(() => {
      scamBannerVisible = false;
      if (scamBannerEl) {
        scamBannerEl.classList.remove('is-visible', 'is-jolt');
      }
      scamBannerHideTimer = null;
    }, 4500);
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
      case 'giftRattle':
        audio.playGiftRattle();
        break;
      case 'giftPop':
        audio.playGiftPop();
        break;
      case 'fireworkLaunch':
        audio.playFireworkLaunch();
        break;
      case 'fireworkBurst':
        audio.playFireworkBurst();
        break;
      case 'timeBonus':
        audio.playTimeBonus();
        break;
      case 'scamReveal':
        audio.playScamReveal();
        break;
      default:
        break;
    }
  }

  // Countdown Sync (3D Digits + 3D Capsule + Projected Stage Labels + Bonus Offset)
  function syncCountdown(nowMs) {
    const state = computeCountdown(nowMs, bonusTimeMs);
    lastCountdown = state;

    stage3D.updateCountdownDigits(state);
    stage3D.updateProgress(state.progressRatio, state.isFinalHour);

    // Move sapphire bar accent point light along with leading meniscus orb
    if (studio.lights && studio.lights.barAccentLight) {
      const meniscusX = BAR_CONFIG.barLeftX + BAR_CONFIG.barWidth * state.progressRatio;
      studio.lights.barAccentLight.position.x = meniscusX;
    }

    if (dateMetaEl && state.dateLabel !== lastDateLabel) {
      lastDateLabel = state.dateLabel;
      dateMetaEl.textContent = state.dateLabel;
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

  // 7. 3D Apple & Christmas Gift Physics, Confetti, Low-Air Fireworks & Giant Apple Bullet-Time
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
      onFireworkBloom(intensity) {
        if (postprocess && typeof postprocess.setFireworkBloom === 'function') {
          postprocess.setFireworkBloom(intensity);
        }
      },
      onTimeBonus({ deltaMs, screenX, screenY } = {}) {
        const addMs = Number.isFinite(deltaMs) ? deltaMs : 60000;
        bonusTimeMs = Math.max(0, bonusTimeMs + addMs);
        const nowWallMs = Date.now();
        lastCountdownSyncMs = nowWallMs;
        syncCountdown(nowWallMs);
        showBonusToast(addMs, screenX, screenY);
      },
      onTimeScam({ deltaMs, message } = {}) {
        const subMs = Number.isFinite(deltaMs) ? deltaMs : -60000;
        bonusTimeMs = Math.max(0, bonusTimeMs + subMs);
        const nowWallMs = Date.now();
        lastCountdownSyncMs = nowWallMs;
        syncCountdown(nowWallMs);
        showScamBanner(subMs, message);
      },
      onSfx: handleSfx,
    },
  });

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

  // Pre-allocated scratch vectors for zero-GC 3D-to-2D HUD stage label projection
  const barCenterX = (BAR_CONFIG.barLeftX + BAR_CONFIG.barRightX) * 0.5;
  const _projBarLeft = new THREE.Vector3();
  const _projBarRight = new THREE.Vector3();
  const _projBarTop = new THREE.Vector3();
  const _projBarBot = new THREE.Vector3();
  const _projClockBot = new THREE.Vector3();
  const _projAppleTop = new THREE.Vector3();

  let labelsInitialized = false;
  let lastProjL = -1;
  let lastProjW = -1;
  let lastProjHeadY = -1;
  let lastProjScaleY = -1;
  let lastProjScamY = -1;

  function updateProjectedLabels(force = false) {
    const cam = studio.camera;
    cam.updateMatrixWorld();

    const currentClockY = typeof stage3D.getClockY === 'function' ? stage3D.getClockY() : BAR_CONFIG.clockY;

    _projBarLeft.set(BAR_CONFIG.barLeftX, BAR_CONFIG.centerY, 0).project(cam);
    _projBarRight.set(BAR_CONFIG.barRightX, BAR_CONFIG.centerY, 0).project(cam);
    _projBarTop.set(barCenterX, BAR_CONFIG.surfaceY, 0).project(cam);
    _projBarBot.set(barCenterX, BAR_CONFIG.centerY - BAR_CONFIG.radius, 0).project(cam);
    _projClockBot.set(barCenterX, currentClockY - 0.64, 0).project(cam);
    _projAppleTop.set(barCenterX, BAR_CONFIG.surfaceY + 0.48, 0).project(cam);

    const rawLeftX = (_projBarLeft.x * 0.5 + 0.5) * viewW;
    const rawRightX = (_projBarRight.x * 0.5 + 0.5) * viewW;
    const barTopPx = (-_projBarTop.y * 0.5 + 0.5) * viewH;
    const barBotPx = (-_projBarBot.y * 0.5 + 0.5) * viewH;
    const clockBotPx = (-_projClockBot.y * 0.5 + 0.5) * viewH;
    const appleTopPx = (-_projAppleTop.y * 0.5 + 0.5) * viewH;

    const isCompact = viewW <= 640;
    const minMargin = isCompact ? 14 : 20;
    const minBarW = isCompact ? 172 : 220;

    const barLeft = clamp(rawLeftX, minMargin, Math.max(minMargin, viewW - minBarW - minMargin));
    const barRight = clamp(rawRightX, barLeft + minBarW, viewW - minMargin);
    const barWidth = Math.max(minBarW, barRight - barLeft);

    // Position "今日进程 / %" cleanly above resting apples/gifts and strictly below the 3D clock
    const minHeadY = clockBotPx + (isCompact ? 18 : 22);
    const maxHeadY = Math.max(minHeadY, barTopPx - (isCompact ? 24 : 26));
    const preferredHeadY = appleTopPx - (isCompact ? 24 : 28);
    const headY = clamp(preferredHeadY, minHeadY, maxHeadY);

    // Position "00:00 / 当前 HH:MM:SS / 23:59" cleanly beneath the 3D glass capsule
    const scaleY = clamp(
      barBotPx + (isCompact ? 12 : 14),
      headY + 34,
      Math.max(headY + 34, viewH - (isCompact ? 60 : 68))
    );

    // Position the crimson-gold scam banner cleanly in the open clear zone right below the 3D clock
    const scamBannerH = isCompact ? 34 : 38;
    const corridorGap = headY - clockBotPx;
    let scamY;
    if (corridorGap >= scamBannerH + 18) {
      const belowClock = clockBotPx + Math.min(20, (corridorGap - scamBannerH) * 0.38);
      scamY = clamp(belowClock, isCompact ? 82 : 68, headY - scamBannerH - 10);
    } else {
      scamY = isCompact ? 84 : 70;
    }

    // Round to 0.5px to avoid pointless style writes at steady state
    const rL = Math.round(barLeft * 2) * 0.5;
    const rW = Math.round(barWidth * 2) * 0.5;
    const rHeadY = Math.round(headY * 2) * 0.5;
    const rScaleY = Math.round(scaleY * 2) * 0.5;
    const rScamY = Math.round(scamY * 2) * 0.5;

    if (
      force ||
      rL !== lastProjL ||
      rW !== lastProjW ||
      rHeadY !== lastProjHeadY ||
      rScaleY !== lastProjScaleY ||
      rScamY !== lastProjScamY
    ) {
      lastProjL = rL;
      lastProjW = rW;
      lastProjHeadY = rHeadY;
      lastProjScaleY = rScaleY;
      lastProjScamY = rScamY;

      if (barHeaderRowEl) {
        barHeaderRowEl.style.width = `${rW}px`;
        barHeaderRowEl.style.transform = `translate3d(${rL}px, ${rHeadY}px, 0)`;
      }
      if (barScaleRowEl) {
        barScaleRowEl.style.width = `${rW}px`;
        barScaleRowEl.style.transform = `translate3d(${rL}px, ${rScaleY}px, 0)`;
      }
      if (scamBannerEl) {
        scamBannerEl.style.setProperty('--scam-y', `${rScamY}px`);
      }
    }

    if (!labelsInitialized) {
      labelsInitialized = true;
      if (barHeaderRowEl) barHeaderRowEl.classList.add('is-ready');
      if (barScaleRowEl) barScaleRowEl.classList.add('is-ready');
    }
  }

  function handleResize() {
    viewW = Math.max(1, window.innerWidth);
    viewH = Math.max(1, window.innerHeight);
    isPortrait = computeIsPortrait(viewW, viewH);
    studio.resize(viewW, viewH);
    stage3D.setPortraitMode(isPortrait);
    postprocess.resize(viewW, viewH, perf.scale);
    cachedFlags = postprocess.getFlags();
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
    const idleState = typeof stage3D.getTreeIdleState === 'function' ? stage3D.getTreeIdleState() : null;
    return {
      ...pState,
      theme: 'dark',
      maxApples: MAX_APPLES,
      maxHalves: MAX_HALVES,
      maxGifts: MAX_GIFTS,
      bonusTimeMs,
      scamBannerVisible,
      scamBannerText,
      isPortrait,
      clockY: typeof stage3D.getClockY === 'function' ? stage3D.getClockY() : BAR_CONFIG.clockY,
      treeIdleSec: idleState ? idleState.treeIdleSec : 0,
      treeIdlePulseActive: idleState ? idleState.active : false,
      treeIdleScaleY: idleState ? idleState.scaleY : 1.0,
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
      return physics.dropFromTree({ forceGiant: false, forceGift: false, forceApple: true, ...opts });
    },
    dropGiantApple() {
      return physics.dropFromTree({ forceGiant: true });
    },
    sliceGiantApple() {
      return physics.sliceGiantApple();
    },
    dropGiftBox(opts = {}) {
      return physics.dropGiftBox(opts);
    },
    popGiftBox(opts = {}) {
      return physics.popGiftBox({ force: true, ...opts });
    },
    triggerScamNow() {
      const res = physics.triggerScamNow();
      return {
        ...res,
        bonusTimeMs,
        scamBannerVisible,
        scamBannerText,
      };
    },
    clearApples() {
      clearStageApples();
      return getCombinedState();
    },
    resetCamera() {
      physics.resetCamera();
      return getCombinedState();
    },
    triggerTreeIdlePulse(idleSec = 10.16) {
      if (typeof stage3D.setTreeIdleSeconds === 'function') {
        stage3D.setTreeIdleSeconds(idleSec);
      }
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
