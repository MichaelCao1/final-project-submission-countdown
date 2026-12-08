/**
 * Pure Countdown, Drop Probability, Combo Tier, Eviction & Trajectory Math.
 * ZERO 'three' imports, ZERO browser globals — directly testable under `node --test`.
 */

export const MAX_APPLES = 24;
export const MAX_HALVES = 10;
export const MAX_GIFTS = 6;
export const GIANT_APPLE_CHANCE = 0.05;
export const GIFT_DROP_CHANCE = 0.08;
export const GIFT_POP_CHANCE = 0.72;
export const GIFT_BONUS_MS = 60000;
export const GIFT_SCAM_DELAY_MS = 10000;
export const TAP_SPLIT_CHANCE = 0.35;
export const BULLET_TIME_DURATION = 2.4;
export const BULLET_TIME_SCALE = 0.085;
export const GIANT_CHUNK_MIN = 5;
export const GIANT_CHUNK_MAX = 6;
export const TREE_IDLE_DELAY_SEC = 30.0;
export const TREE_IDLE_REPEAT_SEC = 15.0;
export const TREE_IDLE_PULSE_DUR_SEC = 0.60;

export const TARGET_MONTH_INDEX = 11; // December (0-indexed)
export const TARGET_DAY = 11;
export const TARGET_HOUR = 10;
export const TARGET_MINUTE = 0;

export const WINDOW_START_MONTH_INDEX = 11; // December (0-indexed)
export const WINDOW_START_DAY = 8;

export const OFFWORK_START_HOUR = 9;
export const OFFWORK_START_MINUTE = 0;
export const OFFWORK_TARGET_HOUR = 19;
export const OFFWORK_TARGET_MINUTE = 30;

export const BAR_CONFIG = Object.freeze({
  centerY: -0.78,
  radius: 0.24,
  barLeftX: -3.55,
  barRightX: 2.75,
  barWidth: 6.30,
  treeX: 3.78,
  treeBaseY: -1.04,
  surfaceY: -0.54,
  clockY: 1.86,
  clockYPortrait: 5.15,
});

const WEEKDAYS_SHORT = Object.freeze([
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
]);

const MONTHS_SHORT = Object.freeze([
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]);

const COMBO_TIERS = Object.freeze([
  Object.freeze({ colorHex: '#e5f6ff', glowHex: '#5ac8fa' }), // 0..9   Ice Pearl
  Object.freeze({ colorHex: '#ffd60a', glowHex: '#ff9f0a' }), // 10..19 Apple Gold
  Object.freeze({ colorHex: '#ff6961', glowHex: '#ff375f' }), // 20..29 Solar Coral
  Object.freeze({ colorHex: '#bf5af2', glowHex: '#da8fff' }), // 30..39 Prism Violet
  Object.freeze({ colorHex: '#5ac8fa', glowHex: '#ffd60a' }), // 40+    Aurora Cyan-Gold
]);

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Computes countdown to Dec 11, 10:00:00.000 local time + optional bonusTimeMs
 * (e.g. +60_000 ms from a popped Christmas Gift Box, which adds +1 full minute
 * cleanly to hrs/mins/secs AND shifts progressRatio/progressPct accordingly).
 * Progress spans Dec 8 00:00:00 -> Dec 11 10:00:00 (+ bonusTimeMs), an 82-hour window.
 * @param {number|Date} [nowMs=Date.now()]
 * @param {number} [bonusTimeMs=0]
 */
export function computeCountdown(nowMs = Date.now(), bonusTimeMs = 0) {
  const ms =
    nowMs instanceof Date
      ? nowMs.getTime()
      : Number.isFinite(nowMs)
        ? nowMs
        : Date.now();

  const bonus = Number.isFinite(bonusTimeMs) ? Math.max(0, bonusTimeMs) : 0;

  const now = new Date(ms);
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  const startOfWindowMs = new Date(
    year,
    WINDOW_START_MONTH_INDEX,
    WINDOW_START_DAY,
    0,
    0,
    0,
    0
  ).getTime();
  const baseTargetMs = new Date(
    year,
    TARGET_MONTH_INDEX,
    TARGET_DAY,
    TARGET_HOUR,
    TARGET_MINUTE,
    0,
    0
  ).getTime();
  const effectiveTargetMs = baseTargetMs + bonus;

  const totalWindowMs = Math.max(1, effectiveTargetMs - startOfWindowMs);
  const rawRemainingMs = effectiveTargetMs - ms;
  const isReached = rawRemainingMs <= 0;
  const remainingMs = Math.max(0, rawRemainingMs);
  const elapsedMs = clamp(ms - startOfWindowMs, 0, totalWindowMs);

  const progressRatio = clamp((ms - startOfWindowMs) / totalWindowMs, 0, 1);
  const progressPct = progressRatio * 100;

  const totalSec = isReached ? 0 : Math.ceil(remainingMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const hStr = pad2(Math.min(99, hrs));
  const mStr = pad2(mins);
  const sStr = pad2(secs);

  const isFinalHour = !isReached && remainingMs <= 3600 * 1000;

  const dateLabel = `${MONTHS_SHORT[month]} ${day}, ${year} · ${WEEKDAYS_SHORT[now.getDay()]}`;
  const clockLabel = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

  let statusLabel;
  if (isReached) {
    statusLabel = 'Final Submission time reached';
  } else if (hrs === 0 && mins < 10) {
    statusLabel = `${mins > 0 ? mins + 'm ' : ''}${secs}s remaining`;
  } else if (hrs === 0) {
    statusLabel = `${mins}m remaining · ${progressPct.toFixed(1)}%`;
  } else {
    statusLabel = `${hrs}h ${mins}m remaining · ${progressPct.toFixed(1)}%`;
  }

  return {
    hrs,
    mins,
    secs,
    hStr,
    mStr,
    sStr,
    remainingMs,
    elapsedMs,
    bonusTimeMs: bonus,
    progressRatio,
    progressPct,
    isFinalHour,
    isReached,
    dateLabel,
    clockLabel,
    statusLabel,
  };
}

/**
 * Computes daily countdown to today's 19:30:00.000 local time + optional bonusTimeMs
 * (e.g. +60_000 ms from a popped Christmas Gift Box, which adds +1 full minute
 * cleanly to hrs/mins/secs AND shifts progressRatio/progressPct accordingly).
 * Progress spans today's 09:00:00 -> 19:30:00 (+ bonusTimeMs), a 10.5-hour workday window.
 * @param {number|Date} [nowMs=Date.now()]
 * @param {number} [bonusTimeMs=0]
 */
export function computeOffworkCountdown(nowMs = Date.now(), bonusTimeMs = 0) {
  const ms =
    nowMs instanceof Date
      ? nowMs.getTime()
      : Number.isFinite(nowMs)
        ? nowMs
        : Date.now();

  const bonus = Number.isFinite(bonusTimeMs) ? Math.max(0, bonusTimeMs) : 0;

  const now = new Date(ms);
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  const startOfWindowMs = new Date(
    year,
    month,
    day,
    OFFWORK_START_HOUR,
    OFFWORK_START_MINUTE,
    0,
    0
  ).getTime();
  const baseTargetMs = new Date(
    year,
    month,
    day,
    OFFWORK_TARGET_HOUR,
    OFFWORK_TARGET_MINUTE,
    0,
    0
  ).getTime();
  const effectiveTargetMs = baseTargetMs + bonus;

  const totalWindowMs = Math.max(1, effectiveTargetMs - startOfWindowMs);
  const rawRemainingMs = effectiveTargetMs - ms;
  const isReached = rawRemainingMs <= 0;
  const remainingMs = Math.max(0, rawRemainingMs);
  const elapsedMs = clamp(ms - startOfWindowMs, 0, totalWindowMs);

  const progressRatio = clamp((ms - startOfWindowMs) / totalWindowMs, 0, 1);
  const progressPct = progressRatio * 100;

  const totalSec = isReached ? 0 : Math.ceil(remainingMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const hStr = pad2(Math.min(99, hrs));
  const mStr = pad2(mins);
  const sStr = pad2(secs);

  const isFinalHour = !isReached && remainingMs <= 3600 * 1000;

  const dateLabel = `${MONTHS_SHORT[month]} ${day}, ${year} · ${WEEKDAYS_SHORT[now.getDay()]}`;
  const clockLabel = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

  let statusLabel;
  if (isReached) {
    statusLabel = 'Off work!';
  } else if (hrs === 0 && mins < 10) {
    statusLabel = `${mins > 0 ? mins + 'm ' : ''}${secs}s remaining`;
  } else if (hrs === 0) {
    statusLabel = `${mins}m remaining · ${progressPct.toFixed(1)}%`;
  } else {
    statusLabel = `${hrs}h ${mins}m remaining · ${progressPct.toFixed(1)}%`;
  }

  return {
    hrs,
    mins,
    secs,
    hStr,
    mStr,
    sStr,
    remainingMs,
    elapsedMs,
    bonusTimeMs: bonus,
    progressRatio,
    progressPct,
    isFinalHour,
    isReached,
    dateLabel,
    clockLabel,
    statusLabel,
  };
}

/**
 * Rolls what drops from the Christmas Apple Tree.
 * ALWAYS returns `isSplit: false` (whole items only off the tree!).
 * Priority:
 *  - forceGift  -> 3D Christmas Gift Box (`{ isGift: true, isGiant: false, isSplit: false, variant: 'gift' }`)
 *  - forceGiant -> Giant Apple (`{ isGift: false, isGiant: true, isSplit: false, variant: 'giant' }`)
 *  - Otherwise:
 *      r < GIANT_APPLE_CHANCE (0.08)                         -> Giant Apple
 *      r < GIANT_APPLE_CHANCE + GIFT_DROP_CHANCE (0.24)      -> 3D Christmas Gift Box
 *      else                                                  -> Regular crystal apple (62% ruby, 22% silver, 16% jade)
 */
export function rollTreeDrop({
  forceGiant = false,
  forceGift = false,
  rng = Math.random,
} = {}) {
  if (forceGift) {
    return {
      isGift: true,
      isGiant: false,
      isSplit: false,
      variant: 'gift',
    };
  }

  if (forceGiant) {
    return {
      isGift: false,
      isGiant: true,
      isSplit: false,
      variant: 'giant',
    };
  }

  const sample = typeof rng === 'function' ? rng() : Math.random();
  const r = clamp(Number.isFinite(sample) ? sample : 0.5, 0, 0.999999999);

  if (r < GIANT_APPLE_CHANCE) {
    return {
      isGift: false,
      isGiant: true,
      isSplit: false,
      variant: 'giant',
    };
  }

  const giftCutoff = GIANT_APPLE_CHANCE + GIFT_DROP_CHANCE;
  if (r < giftCutoff) {
    return {
      isGift: true,
      isGiant: false,
      isSplit: false,
      variant: 'gift',
    };
  }

  const normalized = clamp((r - giftCutoff) / (1 - giftCutoff), 0, 1);

  let variant;
  if (normalized < 0.62) {
    variant = 'ruby';
  } else if (normalized < 0.84) {
    variant = 'silver';
  } else {
    variant = 'jade';
  }

  return {
    isGift: false,
    isGiant: false,
    isSplit: false,
    variant,
  };
}

/**
 * Computes Fruit Ninja Giant Apple Bullet-Time combo tier, colors & milestone punch.
 * Color shifts every 10 hits; milestone triggers strictly on positive multiples of 10.
 */
export function computeComboTier(combo) {
  const c = Math.max(0, Math.floor(Number.isFinite(combo) ? combo : 0));
  const rawTier = Math.floor(c / 10);
  const tierIndex = Math.min(COMBO_TIERS.length - 1, rawTier);
  const isMilestone = c > 0 && c % 10 === 0;
  const palette = COMBO_TIERS[tierIndex];

  const baseGrowth = Math.min(0.45, rawTier * 0.09 + (c % 10) * 0.008);
  const scaleFactor = 1.0 + baseGrowth + (isMilestone ? 0.16 : 0);

  return {
    combo: c,
    tierIndex,
    isMilestone,
    colorHex: palette.colorHex,
    glowHex: palette.glowHex,
    scaleFactor,
  };
}

/**
 * Returns how many oldest active items must be retired so activeCount + incomingCount <= maxCap.
 */
export function planEvictions(activeCount, incomingCount, maxCap) {
  const active = Math.max(0, Math.floor(Number.isFinite(activeCount) ? activeCount : 0));
  const incoming = Math.max(0, Math.floor(Number.isFinite(incomingCount) ? incomingCount : 0));
  const cap = Math.max(0, Math.floor(Number.isFinite(maxCap) ? maxCap : 0));
  const overflow = active + incoming - cap;
  return Math.max(0, Math.min(active, overflow));
}

/**
 * Solves exact parabolic horizontal velocity `vx` and `flightTime` to travel
 * from (spawnX, spawnY) to (targetX, targetY) under downward acceleration `|gravity|`
 * given `initialVy` (+Y up). Guarded against negative discriminants & non-finite inputs.
 */
export function computeLaunchVelocity(
  spawnX,
  spawnY,
  targetX,
  targetY,
  initialVy = 4.2,
  gravity = -13.5
) {
  const sx = Number.isFinite(spawnX) ? spawnX : 0;
  const sy = Number.isFinite(spawnY) ? spawnY : 0;
  const tx = Number.isFinite(targetX) ? targetX : 0;
  const ty = Number.isFinite(targetY) ? targetY : 0;
  const vy = Number.isFinite(initialVy) ? initialVy : 4.2;
  const g = Math.max(0.01, Math.abs(Number.isFinite(gravity) && gravity !== 0 ? gravity : 13.5));

  const dy = ty - sy;
  const disc = vy * vy - 2 * g * dy;

  let flightTime;
  if (disc >= 0) {
    flightTime = (vy + Math.sqrt(disc)) / g;
  } else {
    // Target is higher than apex for given initialVy; fall back smoothly to apex + vertical travel estimate
    flightTime = Math.max(Math.abs(vy) / g, Math.sqrt((2 * Math.abs(dy)) / g));
  }

  flightTime = Math.max(0.15, Number.isFinite(flightTime) ? flightTime : 0.6);
  const vx = (tx - sx) / flightTime;

  return {
    vx: Number.isFinite(vx) ? vx : 0,
    vy,
    flightTime,
  };
}

/**
 * Clamps camera zoom factor to [0.72, 1.45].
 */
export function clampZoom(z) {
  if (!Number.isFinite(z)) return 1.0;
  return clamp(z, 0.72, 1.45);
}

/**
 * Clamps bounded studio orbit angles: yaw in [-0.55, 0.55], pitch in [-0.24, 0.36].
 */
export function clampOrbit(yaw, pitch) {
  return {
    yaw: clamp(Number.isFinite(yaw) ? yaw : 0, -0.55, 0.55),
    pitch: clamp(Number.isFinite(pitch) ? pitch : 0, -0.24, 0.36),
  };
}

/**
 * Evaluates the subtle Christmas tree idle nudge animation after 30s of
 * inactivity / not clicking the tree (repeating every 15s): gentle pop bigger,
 * subtle shrink dip, and smooth damped settle back to 1.0.
 * Writes into optional pre-allocated `out` object for zero per-frame GC.
 */
export function evaluateTreeIdlePulse(idleSec, out) {
  const res = out || {
    active: false,
    scaleXZ: 1.0,
    scaleY: 1.0,
    starBoost: 0.0,
    swayOffset: 0.0,
  };

  if (!Number.isFinite(idleSec) || idleSec < TREE_IDLE_DELAY_SEC) {
    res.active = false;
    res.scaleXZ = 1.0;
    res.scaleY = 1.0;
    res.starBoost = 0.0;
    res.swayOffset = 0.0;
    return res;
  }

  const sinceStart = idleSec - TREE_IDLE_DELAY_SEC;
  const cyclePos = sinceStart % TREE_IDLE_REPEAT_SEC;

  if (cyclePos >= TREE_IDLE_PULSE_DUR_SEC) {
    res.active = false;
    res.scaleXZ = 1.0;
    res.scaleY = 1.0;
    res.starBoost = 0.0;
    res.swayOffset = 0.0;
    return res;
  }

  const u = clamp(cyclePos / TREE_IDLE_PULSE_DUR_SEC, 0, 1);
  res.active = true;

  if (u <= 0.28) {
    // Phase 1: subtle pop bigger (1.0 -> 1.055 XZ / 1.07 Y)
    const t = u / 0.28;
    const p = 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t);
    res.scaleXZ = 1.0 + 0.055 * p;
    res.scaleY = 1.0 + 0.07 * p;
    res.starBoost = 0.45 * p;
    res.swayOffset = 0.022 * p;
  } else if (u <= 0.60) {
    // Phase 2: gentle shrink dip below rest (1.055/1.07 -> 0.96/0.95)
    const t = (u - 0.28) / 0.32;
    const s = t * t * (3.0 - 2.0 * t);
    res.scaleXZ = 1.055 + (0.96 - 1.055) * s;
    res.scaleY = 1.07 + (0.95 - 1.07) * s;
    res.starBoost = 0.45 * (1.0 - s * 0.72);
    res.swayOffset = 0.022 + (-0.015 - 0.022) * s;
  } else {
    // Phase 3: smooth elastic settle back to 1.0
    const t = (u - 0.60) / 0.40;
    const s = 1.0 - (1.0 - t) * (1.0 - t);
    const microRebound = Math.sin(t * Math.PI) * 0.01;
    res.scaleXZ = 0.96 + (1.0 - 0.96) * s + microRebound;
    res.scaleY = 0.95 + (1.0 - 0.95) * s + microRebound * 1.1;
    res.starBoost = 0.126 * (1.0 - t);
    res.swayOffset = -0.015 * (1.0 - s);
  }

  return res;
}
