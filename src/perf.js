// src/perf.js — Performance telemetry & 90-frame Dynamic Resolution Scaling (DRS)
// Zero per-frame allocations; zero CSS blur filters in #perf-overlay.

const MIN_MANUAL_SCALE = 0.4;
const MAX_MANUAL_SCALE = 1.5;
const MIN_DRS_SCALE = 0.55;
const DRS_WINDOW_FRAMES = 90;
const DRS_SLOW_THRESHOLD_MS = 20.5;
const DRS_SLOW_FRAME_TRIGGER = 40;
const DRS_STEP = 0.1;
const OVERLAY_UPDATE_INTERVAL_MS = 250;
const MAX_PASS_SLOTS = 12;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function parseQueryParams() {
  let scale = 1.0;
  let manualScale = false;
  let showOverlay = false;

  if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
    const params = new URLSearchParams(window.location.search);
    const rawScale = params.get('scale');
    if (rawScale !== null && rawScale !== '') {
      const parsed = Number(rawScale);
      if (Number.isFinite(parsed)) {
        scale = +clamp(parsed, MIN_MANUAL_SCALE, MAX_MANUAL_SCALE).toFixed(2);
        manualScale = true;
      }
    }
    const rawPerf = params.get('perf');
    if (rawPerf === '1' || rawPerf === 'true') {
      showOverlay = true;
    }
  }

  return { scale, manualScale, showOverlay };
}

function createOverlayElement() {
  if (typeof document === 'undefined' || !document.body) return null;

  const existing = document.getElementById('perf-overlay');
  if (existing) existing.remove();

  const el = document.createElement('div');
  el.id = 'perf-overlay';
  el.setAttribute('aria-hidden', 'true');
  el.style.position = 'fixed';
  el.style.bottom = '56px';
  el.style.left = '16px';
  el.style.top = 'auto';
  el.style.transform = 'none';
  el.style.zIndex = '9999';
  el.style.pointerEvents = 'none';
  el.style.userSelect = 'none';
  el.style.webkitUserSelect = 'none';
  el.style.maxWidth = 'calc(100vw - 32px)';
  el.style.padding = '6px 10px';
  el.style.borderRadius = '10px';
  el.style.background = 'rgba(10, 12, 18, 0.78)';
  el.style.border = '1px solid rgba(255, 255, 255, 0.14)';
  el.style.color = '#e8eef8';
  el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  el.style.fontSize = '11px';
  el.style.lineHeight = '1.38';
  el.style.letterSpacing = '0.01em';
  el.style.whiteSpace = 'pre-wrap';
  el.style.boxShadow = '0 4px 16px rgba(0, 0, 0, 0.35)';
  el.textContent = 'PERF init...';

  document.body.appendChild(el);
  return el;
}

export function createPerfMonitor({ onScaleChange } = {}) {
  const initial = parseQueryParams();
  let scale = initial.scale;
  const manualScale = initial.manualScale;
  const showOverlay = initial.showOverlay;

  // Pre-allocated 90-frame circular buffer for DRS evaluation
  const frameTimes = new Float32Array(DRS_WINDOW_FRAMES);
  let frameIndex = 0;
  let filledCount = 0;

  let frameStartMs = 0;
  let prevFrameStartMs = 0;
  let smoothedFrameMs = 16.67;
  let smoothedCpuMs = 0;
  let smoothedFps = 60;
  let lastCalls = 0;
  let lastTriangles = 0;
  let lastOverlayUpdateMs = -OVERLAY_UPDATE_INTERVAL_MS;

  // Pre-allocated pass tracking slots (zero per-frame allocations)
  const passNames = new Array(MAX_PASS_SLOTS);
  const passStartMs = new Float64Array(MAX_PASS_SLOTS);
  const passLastMs = new Float32Array(MAX_PASS_SLOTS);
  const passEmaMs = new Float32Array(MAX_PASS_SLOTS);
  let passCount = 0;

  // Pre-allocated flags mirror to avoid holding stale or undefined references
  const lastFlags = {
    webgl2: true,
    hdr: false,
    format: 'RGBA8',
    msaa: false,
    samples: 0,
    depthTexture: false,
    width: 0,
    height: 0,
    scale,
  };

  let overlayEl = showOverlay ? createOverlayElement() : null;

  function findOrAddPassSlot(name) {
    for (let i = 0; i < passCount; i++) {
      if (passNames[i] === name) return i;
    }
    if (passCount >= MAX_PASS_SLOTS) return -1;
    const idx = passCount++;
    passNames[idx] = name;
    passStartMs[idx] = 0;
    passLastMs[idx] = 0;
    passEmaMs[idx] = 0;
    return idx;
  }

  function nowMs() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  function beginFrame() {
    const t = nowMs();
    if (prevFrameStartMs > 0) {
      const dt = t - prevFrameStartMs;
      // Ignore tab-switch pauses (> 250ms) so DRS does not drop falsely
      if (dt > 0 && dt < 250) {
        smoothedFrameMs = smoothedFrameMs * 0.9 + dt * 0.1;
        smoothedFps = smoothedFrameMs > 0.001 ? 1000 / smoothedFrameMs : 60;

        frameTimes[frameIndex] = dt;
        frameIndex = (frameIndex + 1) % DRS_WINDOW_FRAMES;
        if (filledCount < DRS_WINDOW_FRAMES) {
          filledCount++;
        }

        if (!manualScale && filledCount >= DRS_WINDOW_FRAMES && scale > MIN_DRS_SCALE) {
          let slowFrames = 0;
          for (let i = 0; i < DRS_WINDOW_FRAMES; i++) {
            if (frameTimes[i] > DRS_SLOW_THRESHOLD_MS) {
              slowFrames++;
            }
          }
          if (slowFrames > DRS_SLOW_FRAME_TRIGGER) {
            const nextScale = Math.max(MIN_DRS_SCALE, +(scale - DRS_STEP).toFixed(2));
            if (nextScale !== scale) {
              scale = nextScale;
              lastFlags.scale = scale;
              filledCount = 0;
              frameIndex = 0;
              if (typeof onScaleChange === 'function') {
                onScaleChange(scale);
              }
            }
          }
        }
      }
    }
    prevFrameStartMs = t;
    frameStartMs = t;
  }

  function beginPass(name) {
    const idx = findOrAddPassSlot(name);
    if (idx !== -1) {
      passStartMs[idx] = nowMs();
    }
  }

  function endPass(name) {
    const t = nowMs();
    for (let i = 0; i < passCount; i++) {
      if (passNames[i] === name) {
        const elapsed = t - passStartMs[i];
        passLastMs[i] = elapsed;
        passEmaMs[i] = passEmaMs[i] === 0 ? elapsed : passEmaMs[i] * 0.88 + elapsed * 0.12;
        return;
      }
    }
  }

  function formatOverlay() {
    if (!overlayEl) return;
    const modeTag = manualScale ? 'manual' : 'DRS';
    const hdrTag = lastFlags.hdr ? lastFlags.format : 'LDR';
    const msaaTag = lastFlags.msaa ? `${lastFlags.samples}x` : 'off';

    let passLine = '';
    for (let i = 0; i < passCount; i++) {
      if (i > 0) passLine += ' | ';
      passLine += `${passNames[i]} ${passEmaMs[i].toFixed(2)}ms`;
    }

    const line1 =
      `FPS ${smoothedFps.toFixed(1)} | Frame ${smoothedFrameMs.toFixed(1)}ms (CPU ${smoothedCpuMs.toFixed(1)}ms) | Scale ${scale.toFixed(2)} [${modeTag}]`;
    const line2 =
      `Draws ${lastCalls} | Tris ${lastTriangles} | HDR ${hdrTag} | MSAA ${msaaTag}`;
    overlayEl.textContent = passCount > 0 ? `${line1}\n${line2}\n${passLine}` : `${line1}\n${line2}`;
  }

  function endFrame(renderer, flags) {
    const t = nowMs();
    const cpu = t - frameStartMs;
    smoothedCpuMs = smoothedCpuMs === 0 ? cpu : smoothedCpuMs * 0.88 + cpu * 0.12;

    if (renderer && renderer.info && renderer.info.render) {
      lastCalls = renderer.info.render.calls;
      lastTriangles = renderer.info.render.triangles;
    }

    if (flags) {
      lastFlags.webgl2 = !!flags.webgl2;
      lastFlags.hdr = !!flags.hdr;
      lastFlags.format = flags.format || (flags.hdr ? 'RGBA16F' : 'RGBA8');
      lastFlags.msaa = !!flags.msaa;
      lastFlags.samples = flags.samples || 0;
      lastFlags.depthTexture = !!flags.depthTexture;
      lastFlags.width = flags.width || 0;
      lastFlags.height = flags.height || 0;
      lastFlags.scale = typeof flags.scale === 'number' ? flags.scale : scale;
    } else {
      lastFlags.scale = scale;
    }

    if (showOverlay) {
      if (!overlayEl && typeof document !== 'undefined' && document.body) {
        overlayEl = createOverlayElement();
      }
      if (overlayEl && t - lastOverlayUpdateMs >= OVERLAY_UPDATE_INTERVAL_MS) {
        lastOverlayUpdateMs = t;
        formatOverlay();
      }
    }
  }

  function getSnapshot() {
    const passes = {};
    for (let i = 0; i < passCount; i++) {
      passes[passNames[i]] = +passEmaMs[i].toFixed(3);
    }
    return {
      fps: +smoothedFps.toFixed(1),
      frameMs: +smoothedFrameMs.toFixed(2),
      cpuMs: +smoothedCpuMs.toFixed(2),
      scale,
      manualScale,
      showOverlay,
      calls: lastCalls,
      triangles: lastTriangles,
      passes,
      flags: { ...lastFlags },
    };
  }

  function dispose() {
    if (overlayEl && overlayEl.parentNode) {
      overlayEl.parentNode.removeChild(overlayEl);
    }
    overlayEl = null;
  }

  return {
    get scale() {
      return scale;
    },
    get manualScale() {
      return manualScale;
    },
    get showOverlay() {
      return showOverlay;
    },
    beginFrame,
    beginPass,
    endPass,
    endFrame,
    getSnapshot,
    dispose,
  };
}
