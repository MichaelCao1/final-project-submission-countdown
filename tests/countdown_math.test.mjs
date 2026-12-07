import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_APPLES,
  MAX_HALVES,
  GIANT_APPLE_CHANCE,
  TAP_SPLIT_CHANCE,
  BULLET_TIME_DURATION,
  BULLET_TIME_SCALE,
  GIANT_CHUNK_MIN,
  GIANT_CHUNK_MAX,
  BAR_CONFIG,
  computeCountdown,
  rollTreeDrop,
  computeComboTier,
  planEvictions,
  computeLaunchVelocity,
  clampZoom,
  clampOrbit,
} from '../src/countdown_math.js';

function localMs(year, month1, day, h, m, s, ms = 0) {
  return new Date(year, month1 - 1, day, h, m, s, ms).getTime();
}

test('exported constants and BAR_CONFIG invariants', () => {
  assert.equal(MAX_APPLES, 24);
  assert.equal(MAX_HALVES, 10);
  assert.equal(GIANT_APPLE_CHANCE, 0.08);
  assert.equal(TAP_SPLIT_CHANCE, 0.35);
  assert.equal(BULLET_TIME_DURATION, 2.4);
  assert.equal(BULLET_TIME_SCALE, 0.085);
  assert.equal(GIANT_CHUNK_MIN, 5);
  assert.equal(GIANT_CHUNK_MAX, 6);

  assert.ok(Math.abs(BAR_CONFIG.barRightX - BAR_CONFIG.barLeftX - BAR_CONFIG.barWidth) < 1e-6);
  assert.ok(BAR_CONFIG.treeX > BAR_CONFIG.barRightX);
  assert.ok(BAR_CONFIG.surfaceY > BAR_CONFIG.centerY);
  for (const [k, v] of Object.entries(BAR_CONFIG)) {
    assert.ok(Number.isFinite(v), `BAR_CONFIG.${k} must be finite`);
  }
});

test('computeCountdown: normal daytime', () => {
  const now = localMs(2026, 12, 7, 14, 30, 0, 0);
  const state = computeCountdown(now);

  assert.equal(state.hrs, 9);
  assert.equal(state.mins, 29);
  assert.equal(state.secs, 0);
  assert.equal(state.hStr, '09');
  assert.equal(state.mStr, '29');
  assert.equal(state.sStr, '00');
  assert.equal(state.isFinalHour, false);
  assert.equal(state.isReached, false);
  assert.ok(state.progressRatio > 0.6 && state.progressRatio < 0.62);
  assert.ok(state.progressPct > 60 && state.progressPct < 62);
  assert.equal(state.dateLabel, '2026年12月7日 星期一');
  assert.equal(state.clockLabel, '当前 14:30:00');
  assert.match(state.statusLabel, /距离今日结束还剩 9 小时 29 分钟/);
});

test('computeCountdown: final hour (23:15:00)', () => {
  const now = localMs(2026, 12, 7, 23, 15, 0, 0);
  const state = computeCountdown(now);

  assert.equal(state.hrs, 0);
  assert.equal(state.mins, 44);
  assert.equal(state.secs, 0);
  assert.equal(state.hStr, '00');
  assert.equal(state.mStr, '44');
  assert.equal(state.sStr, '00');
  assert.equal(state.isFinalHour, true);
  assert.equal(state.isReached, false);
  assert.ok(state.progressRatio >= 0.96 && state.progressRatio < 1.0);
  assert.match(state.statusLabel, /今日还剩 44 分钟/);
});

test('computeCountdown: exact 23:59:00 reached and post-target clamping', () => {
  const exact = computeCountdown(localMs(2026, 12, 7, 23, 59, 0, 0));
  assert.equal(exact.isReached, true);
  assert.equal(exact.isFinalHour, false);
  assert.equal(exact.remainingMs, 0);
  assert.equal(exact.hrs, 0);
  assert.equal(exact.mins, 0);
  assert.equal(exact.secs, 0);
  assert.equal(exact.hStr, '00');
  assert.equal(exact.mStr, '00');
  assert.equal(exact.sStr, '00');
  assert.equal(exact.progressRatio, 1);
  assert.equal(exact.progressPct, 100);
  assert.match(exact.statusLabel, /23:59/);

  const after = computeCountdown(localMs(2026, 12, 7, 23, 59, 45, 500));
  assert.equal(after.isReached, true);
  assert.equal(after.remainingMs, 0);
  assert.equal(after.progressRatio, 1);
  assert.equal(after.progressPct, 100);
});

test('computeCountdown: progress bounds [0, 1] across entire day & Date/invalid inputs', () => {
  const startOfDay = computeCountdown(localMs(2026, 12, 7, 0, 0, 0, 0));
  assert.equal(startOfDay.progressRatio, 0);
  assert.equal(startOfDay.progressPct, 0);
  assert.equal(startOfDay.hrs, 23);
  assert.equal(startOfDay.mins, 59);
  assert.equal(startOfDay.secs, 0);
  assert.equal(startOfDay.isReached, false);
  assert.equal(startOfDay.isFinalHour, false);

  for (let hour = 0; hour < 24; hour++) {
    for (const min of [0, 15, 30, 58, 59]) {
      const s = computeCountdown(localMs(2026, 12, 7, hour, min, 30, 0));
      assert.ok(Number.isFinite(s.progressRatio), 'progressRatio finite');
      assert.ok(s.progressRatio >= 0 && s.progressRatio <= 1, 'progressRatio in [0, 1]');
      assert.ok(s.progressPct >= 0 && s.progressPct <= 100, 'progressPct in [0, 100]');
      assert.ok(s.remainingMs >= 0, 'remainingMs non-negative');
    }
  }

  const fromDate = computeCountdown(new Date(2026, 11, 7, 12, 0, 0, 0));
  assert.equal(fromDate.clockLabel, '当前 12:00:00');
  const fromNaN = computeCountdown(Number.NaN);
  assert.ok(Number.isFinite(fromNaN.progressRatio));
  assert.ok(fromNaN.progressRatio >= 0 && fromNaN.progressRatio <= 1);
});

test('rollTreeDrop: NEVER returns pre-split halves, respects ~8% Giant probability and forceGiant', () => {
  // Deterministic sweep across [0, 1)
  let giantCount = 0;
  const counts = { ruby: 0, silver: 0, jade: 0, giant: 0 };
  const samples = 10000;

  for (let i = 0; i < samples; i++) {
    const r = i / samples;
    const drop = rollTreeDrop({ rng: () => r });
    assert.equal(drop.isSplit, false, 'Tree drops must NEVER be pre-split halves');
    if (drop.isGiant) {
      giantCount++;
      assert.equal(drop.variant, 'giant');
    } else {
      assert.ok(['ruby', 'silver', 'jade'].includes(drop.variant), `valid variant ${drop.variant}`);
    }
    counts[drop.variant]++;
  }

  const giantRatio = giantCount / samples;
  assert.ok(
    Math.abs(giantRatio - GIANT_APPLE_CHANCE) < 0.005,
    `Expected giant ratio near ${GIANT_APPLE_CHANCE}, got ${giantRatio}`
  );
  assert.ok(counts.ruby > counts.silver && counts.silver > counts.jade);

  // Boundary check right below and at GIANT_APPLE_CHANCE
  const below = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE - 1e-6 });
  assert.equal(below.isGiant, true);
  assert.equal(below.isSplit, false);
  assert.equal(below.variant, 'giant');

  const atThreshold = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE });
  assert.equal(atThreshold.isGiant, false);
  assert.equal(atThreshold.isSplit, false);
  assert.equal(atThreshold.variant, 'ruby');

  // forceGiant always produces whole giant apple regardless of rng
  for (const val of [0, 0.5, 0.999, Number.NaN]) {
    const forced = rollTreeDrop({ forceGiant: true, rng: () => val });
    assert.equal(forced.isGiant, true);
    assert.equal(forced.isSplit, false);
    assert.equal(forced.variant, 'giant');
  }
});

test('computeComboTier: milestones strictly at positive multiples of 10, color shifts per 10-tier, monotonic scale', () => {
  // Check milestone flag across 0..55
  for (let c = 0; c <= 55; c++) {
    const tier = computeComboTier(c);
    const expectedMilestone = c > 0 && c % 10 === 0;
    assert.equal(tier.isMilestone, expectedMilestone, `combo=${c} milestone mismatch`);
    assert.equal(tier.combo, c);
    assert.ok(Number.isFinite(tier.scaleFactor) && tier.scaleFactor >= 1.0);
    assert.match(tier.colorHex, /^#[0-9a-fA-F]{6}$/);
    assert.match(tier.glowHex, /^#[0-9a-fA-F]{6}$/);
  }

  // Distinct colors across every 10-hit tier: 0..9, 10..19, 20..29, 30..39, 40+
  const tierColors = [1, 10, 20, 30, 40].map((c) => computeComboTier(c).colorHex);
  const uniqueColors = new Set(tierColors);
  assert.equal(uniqueColors.size, 5, `Expected 5 distinct tier colors, got ${tierColors.join(', ')}`);

  // Colors stay consistent within a 10-hit tier and change right at each 10-hit boundary
  assert.equal(computeComboTier(0).colorHex, computeComboTier(9).colorHex);
  assert.notEqual(computeComboTier(9).colorHex, computeComboTier(10).colorHex);
  assert.equal(computeComboTier(10).colorHex, computeComboTier(19).colorHex);
  assert.notEqual(computeComboTier(19).colorHex, computeComboTier(20).colorHex);
  assert.notEqual(computeComboTier(29).colorHex, computeComboTier(30).colorHex);
  assert.notEqual(computeComboTier(39).colorHex, computeComboTier(40).colorHex);

  // Monotonic baseline scale growth across non-milestone tiers & within a tier
  let prevBaseScale = 0;
  for (const c of [1, 5, 9, 11, 15, 19, 21, 25, 29, 31, 39, 41, 51]) {
    const t = computeComboTier(c);
    assert.ok(
      t.scaleFactor >= prevBaseScale,
      `scaleFactor should grow monotonically: combo=${c} (${t.scaleFactor}) < prev (${prevBaseScale})`
    );
    prevBaseScale = t.scaleFactor;
  }

  // Strictly increasing tier baselines across 0 -> 1 -> 2 -> 3 -> 4
  const tierMidScales = [5, 15, 25, 35, 45].map((c) => computeComboTier(c).scaleFactor);
  for (let i = 1; i < tierMidScales.length; i++) {
    assert.ok(tierMidScales[i] > tierMidScales[i - 1], `tier ${i} scale must exceed tier ${i - 1}`);
  }

  // Milestone punch boost exceeds immediate neighbors
  for (const m of [10, 20, 30, 40]) {
    const before = computeComboTier(m - 1);
    const at = computeComboTier(m);
    const after = computeComboTier(m + 1);
    assert.ok(at.scaleFactor > before.scaleFactor, `milestone ${m} should punch above ${m - 1}`);
    assert.ok(at.scaleFactor > after.scaleFactor, `milestone ${m} should punch above ${m + 1}`);
  }

  // Invalid / negative inputs never produce NaN
  for (const bad of [-5, Number.NaN, undefined, Number.POSITIVE_INFINITY]) {
    const t = computeComboTier(bad);
    assert.equal(t.combo, 0);
    assert.equal(t.isMilestone, false);
    assert.ok(Number.isFinite(t.scaleFactor));
  }
});

test('planEvictions: enforces MAX_APPLES = 24 and MAX_HALVES = 10', () => {
  // Whole apple cap (24)
  assert.equal(planEvictions(0, 1, MAX_APPLES), 0);
  assert.equal(planEvictions(23, 1, MAX_APPLES), 0);
  assert.equal(planEvictions(24, 1, MAX_APPLES), 1);
  assert.equal(planEvictions(24, 3, MAX_APPLES), 3);

  // Halves / chunks cap (10)
  assert.equal(planEvictions(4, 2, MAX_HALVES), 0);
  assert.equal(planEvictions(8, 2, MAX_HALVES), 0);
  assert.equal(planEvictions(9, 2, MAX_HALVES), 1);
  // 6 giant apple chunks landing when 8 halves already exist -> evict 4 so 8 - 4 + 6 = 10
  assert.equal(planEvictions(8, 6, MAX_HALVES), 4);
  // Cannot evict more than activeCount
  assert.equal(planEvictions(3, 12, MAX_HALVES), 3);

  // Guard against negative / NaN inputs
  assert.equal(planEvictions(-2, 5, MAX_HALVES), 0);
  assert.equal(planEvictions(Number.NaN, 1, MAX_APPLES), 0);
  assert.equal(planEvictions(10, Number.NaN, MAX_HALVES), 0);
});

test('computeLaunchVelocity, clampZoom, clampOrbit invariants (zero NaN)', () => {
  // Exact parabolic solution verification: x(t) = sx + vx*t, y(t) = sy + vy*t - 0.5*|g|*t^2
  const sx = BAR_CONFIG.treeX;
  const sy = 1.2;
  const tx = -1.5;
  const ty = BAR_CONFIG.surfaceY;
  const vy = 4.4;
  const g = -13.5;

  const res = computeLaunchVelocity(sx, sy, tx, ty, vy, g);
  assert.ok(Number.isFinite(res.vx));
  assert.ok(Number.isFinite(res.vy));
  assert.ok(Number.isFinite(res.flightTime) && res.flightTime > 0);

  const landedX = sx + res.vx * res.flightTime;
  const landedY = sy + res.vy * res.flightTime - 0.5 * Math.abs(g) * res.flightTime * res.flightTime;
  assert.ok(Math.abs(landedX - tx) < 1e-6, `landedX=${landedX} expected ${tx}`);
  assert.ok(Math.abs(landedY - ty) < 1e-6, `landedY=${landedY} expected ${ty}`);

  // Negative discriminant case (target much higher than apex) — still finite & positive flightTime
  const highTarget = computeLaunchVelocity(0, 0, 2, 100, 1.0, -13.5);
  assert.ok(Number.isFinite(highTarget.vx));
  assert.ok(Number.isFinite(highTarget.flightTime) && highTarget.flightTime >= 0.15);

  // Degenerate / NaN / zero-gravity inputs — never produce NaN
  for (const args of [
    [Number.NaN, 0, 1, 0, 4, -13.5],
    [0, Number.POSITIVE_INFINITY, 1, 0, Number.NaN, 0],
    [1, 2, 3, 4, 0, Number.NaN],
  ]) {
    const out = computeLaunchVelocity(...args);
    assert.ok(Number.isFinite(out.vx), 'vx finite');
    assert.ok(Number.isFinite(out.vy), 'vy finite');
    assert.ok(Number.isFinite(out.flightTime) && out.flightTime > 0, 'flightTime finite > 0');
  }

  // clampZoom invariants: [0.72, 1.45]
  assert.equal(clampZoom(0.1), 0.72);
  assert.equal(clampZoom(0.72), 0.72);
  assert.equal(clampZoom(1.0), 1.0);
  assert.equal(clampZoom(1.45), 1.45);
  assert.equal(clampZoom(99), 1.45);
  assert.equal(clampZoom(Number.NaN), 1.0);
  assert.equal(clampZoom(Number.POSITIVE_INFINITY), 1.0);

  // clampOrbit invariants: yaw in [-0.55, 0.55], pitch in [-0.24, 0.36]
  assert.deepEqual(clampOrbit(0, 0), { yaw: 0, pitch: 0 });
  assert.deepEqual(clampOrbit(-10, -10), { yaw: -0.55, pitch: -0.24 });
  assert.deepEqual(clampOrbit(10, 10), { yaw: 0.55, pitch: 0.36 });
  assert.deepEqual(clampOrbit(0.25, -0.1), { yaw: 0.25, pitch: -0.1 });
  const nanOrbit = clampOrbit(Number.NaN, Number.NEGATIVE_INFINITY);
  assert.ok(Number.isFinite(nanOrbit.yaw) && nanOrbit.yaw === 0);
  assert.ok(Number.isFinite(nanOrbit.pitch) && nanOrbit.pitch === 0);
});
