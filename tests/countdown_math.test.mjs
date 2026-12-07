import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_APPLES,
  MAX_HALVES,
  MAX_GIFTS,
  GIANT_APPLE_CHANCE,
  GIFT_DROP_CHANCE,
  GIFT_POP_CHANCE,
  GIFT_BONUS_MS,
  GIFT_SCAM_DELAY_MS,
  TAP_SPLIT_CHANCE,
  BULLET_TIME_DURATION,
  BULLET_TIME_SCALE,
  GIANT_CHUNK_MIN,
  GIANT_CHUNK_MAX,
  TREE_IDLE_DELAY_SEC,
  TREE_IDLE_REPEAT_SEC,
  TREE_IDLE_PULSE_DUR_SEC,
  BAR_CONFIG,
  computeCountdown,
  rollTreeDrop,
  computeComboTier,
  planEvictions,
  computeLaunchVelocity,
  clampZoom,
  clampOrbit,
  evaluateTreeIdlePulse,
} from '../src/countdown_math.js';

function localMs(year, month1, day, h, m, s, ms = 0) {
  return new Date(year, month1 - 1, day, h, m, s, ms).getTime();
}

test('exported constants and BAR_CONFIG invariants', () => {
  assert.equal(MAX_APPLES, 24);
  assert.equal(MAX_HALVES, 10);
  assert.equal(MAX_GIFTS, 6);
  assert.equal(GIANT_APPLE_CHANCE, 0.08);
  assert.equal(GIFT_DROP_CHANCE, 0.16);
  assert.equal(GIFT_POP_CHANCE, 0.72);
  assert.equal(GIFT_BONUS_MS, 60000);
  assert.equal(GIFT_SCAM_DELAY_MS, 10000);
  assert.equal(TAP_SPLIT_CHANCE, 0.35);
  assert.equal(BULLET_TIME_DURATION, 2.4);
  assert.equal(BULLET_TIME_SCALE, 0.085);
  assert.equal(GIANT_CHUNK_MIN, 5);
  assert.equal(GIANT_CHUNK_MAX, 6);

  assert.ok(Math.abs(BAR_CONFIG.barRightX - BAR_CONFIG.barLeftX - BAR_CONFIG.barWidth) < 1e-6);
  assert.ok(BAR_CONFIG.treeX > BAR_CONFIG.barRightX);
  assert.ok(BAR_CONFIG.surfaceY > BAR_CONFIG.centerY);
  assert.ok(BAR_CONFIG.clockYPortrait > BAR_CONFIG.clockY, 'Portrait clock Y must sit higher than desktop');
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
  assert.equal(state.bonusTimeMs, 0);
  assert.equal(state.isFinalHour, false);
  assert.equal(state.isReached, false);
  assert.ok(state.progressRatio > 0.6 && state.progressRatio < 0.62);
  assert.ok(state.progressPct > 60 && state.progressPct < 62);
  assert.equal(state.dateLabel, '2026年12月7日 星期一');
  assert.equal(state.clockLabel, '当前 14:30:00');
  assert.match(state.statusLabel, /距离今日结束还剩 9 小时 29 分钟/);
});

test('computeCountdown: bonusTimeMs (+60_000 ms) adds +1 min, lowers progressRatio, and reverts cleanly at 0', () => {
  const now = localMs(2026, 12, 7, 14, 30, 0, 0);
  const base = computeCountdown(now, 0);
  const boosted = computeCountdown(now, GIFT_BONUS_MS);
  const reverted = computeCountdown(now, 0);

  // Exact +60_000 ms (+1 minute)
  assert.equal(boosted.bonusTimeMs, 60000);
  assert.equal(boosted.remainingMs - base.remainingMs, 60000);
  assert.equal(boosted.hrs, 9);
  assert.equal(boosted.mins, 30);
  assert.equal(boosted.secs, 0);
  assert.equal(boosted.hStr, '09');
  assert.equal(boosted.mStr, '30');
  assert.equal(boosted.sStr, '00');

  // Effective day span grew from 1439 min to 1440 min -> progressRatio & progressPct drop cleanly
  assert.ok(boosted.progressRatio < base.progressRatio, 'progressRatio must decrease when +1:00 bonus is active');
  assert.ok(boosted.progressPct < base.progressPct, 'progressPct must decrease when +1:00 bonus is active');
  const expectedBoostedRatio = (14.5 * 60) / (23 * 60 + 60);
  assert.ok(Math.abs(boosted.progressRatio - expectedBoostedRatio) < 1e-9);

  // Reverting bonusTimeMs = 0 restores exact real countdown
  assert.deepEqual(reverted, base);

  // Minute-to-hour rollover: 22:59:30 -> base remaining 00:59:30 (final hour); +60s -> 01:00:30 (leaves final hour)
  const rolloverMs = localMs(2026, 12, 7, 22, 59, 30, 0);
  const rollBase = computeCountdown(rolloverMs, 0);
  const rollBoost = computeCountdown(rolloverMs, GIFT_BONUS_MS);
  assert.equal(rollBase.hStr, '00');
  assert.equal(rollBase.mStr, '59');
  assert.equal(rollBase.sStr, '30');
  assert.equal(rollBase.isFinalHour, true);
  assert.equal(rollBoost.hStr, '01');
  assert.equal(rollBoost.mStr, '00');
  assert.equal(rollBoost.sStr, '30');
  assert.equal(rollBoost.isFinalHour, false);
  assert.ok(rollBoost.progressRatio < rollBase.progressRatio);

  // Bonus at 23:59:00 temporarily adds +01:00 and drops progressRatio below 1, then snaps back to reached at 0
  const atDeadline = localMs(2026, 12, 7, 23, 59, 0, 0);
  const deadBoost = computeCountdown(atDeadline, GIFT_BONUS_MS);
  assert.equal(deadBoost.isReached, false);
  assert.equal(deadBoost.remainingMs, 60000);
  assert.equal(deadBoost.hStr, '00');
  assert.equal(deadBoost.mStr, '01');
  assert.equal(deadBoost.sStr, '00');
  assert.ok(deadBoost.progressRatio < 1 && deadBoost.progressRatio > 0.99);
  const deadRevert = computeCountdown(atDeadline, 0);
  assert.equal(deadRevert.isReached, true);
  assert.equal(deadRevert.remainingMs, 0);
  assert.equal(deadRevert.progressRatio, 1);

  // Stacking multiple bonuses (+120_000 ms) and sanitizing negative/NaN bonus inputs
  const doubleBoost = computeCountdown(now, GIFT_BONUS_MS * 2);
  assert.equal(doubleBoost.remainingMs - base.remainingMs, 120000);
  assert.equal(doubleBoost.mStr, '31');
  assert.ok(doubleBoost.progressRatio < boosted.progressRatio);

  assert.deepEqual(computeCountdown(now, -60000), base);
  assert.deepEqual(computeCountdown(now, Number.NaN), base);
  assert.deepEqual(computeCountdown(now, Number.POSITIVE_INFINITY), base);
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

test('rollTreeDrop: ALWAYS isSplit === false, ~8% Giant, ~16% Gift Box, weighted normal apples, forceGiant & forceGift', () => {
  let giantCount = 0;
  let giftCount = 0;
  const counts = { ruby: 0, silver: 0, jade: 0, giant: 0, gift: 0 };
  const samples = 10000;

  for (let i = 0; i < samples; i++) {
    const r = i / samples;
    const drop = rollTreeDrop({ rng: () => r });
    assert.equal(drop.isSplit, false, 'Tree drops must NEVER be pre-split halves');
    assert.ok(!(drop.isGiant && drop.isGift), 'Drop cannot be both Giant Apple and Gift Box');

    if (drop.isGiant) {
      giantCount++;
      assert.equal(drop.isGift, false);
      assert.equal(drop.variant, 'giant');
    } else if (drop.isGift) {
      giftCount++;
      assert.equal(drop.isGiant, false);
      assert.equal(drop.variant, 'gift');
    } else {
      assert.equal(drop.isGift, false);
      assert.equal(drop.isGiant, false);
      assert.ok(['ruby', 'silver', 'jade'].includes(drop.variant), `valid variant ${drop.variant}`);
    }
    counts[drop.variant]++;
  }

  const giantRatio = giantCount / samples;
  const giftRatio = giftCount / samples;
  assert.ok(
    Math.abs(giantRatio - GIANT_APPLE_CHANCE) < 0.005,
    `Expected giant ratio near ${GIANT_APPLE_CHANCE}, got ${giantRatio}`
  );
  assert.ok(
    Math.abs(giftRatio - GIFT_DROP_CHANCE) < 0.005,
    `Expected gift ratio near ${GIFT_DROP_CHANCE}, got ${giftRatio}`
  );
  assert.ok(counts.ruby > counts.silver && counts.silver > counts.jade);

  // Boundary checks at GIANT_APPLE_CHANCE (0.08) and GIANT_APPLE_CHANCE + GIFT_DROP_CHANCE (0.24)
  const belowGiant = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE - 1e-6 });
  assert.deepEqual(belowGiant, { isGift: false, isGiant: true, isSplit: false, variant: 'giant' });

  const atGiftStart = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE });
  assert.deepEqual(atGiftStart, { isGift: true, isGiant: false, isSplit: false, variant: 'gift' });

  const belowGiftEnd = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE + GIFT_DROP_CHANCE - 1e-6 });
  assert.deepEqual(belowGiftEnd, { isGift: true, isGiant: false, isSplit: false, variant: 'gift' });

  const atNormalStart = rollTreeDrop({ rng: () => GIANT_APPLE_CHANCE + GIFT_DROP_CHANCE });
  assert.deepEqual(atNormalStart, { isGift: false, isGiant: false, isSplit: false, variant: 'ruby' });

  // forceGiant always produces whole giant apple regardless of rng
  for (const val of [0, 0.15, 0.5, 0.999, Number.NaN]) {
    const forced = rollTreeDrop({ forceGiant: true, rng: () => val });
    assert.deepEqual(forced, { isGift: false, isGiant: true, isSplit: false, variant: 'giant' });
  }

  // forceGift always produces 3D Christmas Gift Box regardless of rng (and takes priority)
  for (const val of [0, 0.01, 0.5, 0.999, Number.NaN]) {
    const forced = rollTreeDrop({ forceGift: true, rng: () => val });
    assert.deepEqual(forced, { isGift: true, isGiant: false, isSplit: false, variant: 'gift' });
  }
  assert.deepEqual(
    rollTreeDrop({ forceGift: true, forceGiant: true, rng: () => 0.01 }),
    { isGift: true, isGiant: false, isSplit: false, variant: 'gift' }
  );
});

test('computeComboTier: milestones strictly at positive multiples of 10, color shifts per 10-tier, monotonic scale', () => {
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

test('planEvictions: enforces MAX_APPLES = 24, MAX_HALVES = 10, and MAX_GIFTS = 6', () => {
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

  // Christmas Gift Box cap (6)
  assert.equal(planEvictions(5, 1, MAX_GIFTS), 0);
  assert.equal(planEvictions(6, 1, MAX_GIFTS), 1);
  assert.equal(planEvictions(6, 2, MAX_GIFTS), 2);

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

test('evaluateTreeIdlePulse: inactive before 10s, pops bigger then shrinks back, repeats periodically', () => {
  assert.equal(TREE_IDLE_DELAY_SEC, 10.0);
  assert.ok(TREE_IDLE_REPEAT_SEC > TREE_IDLE_PULSE_DUR_SEC);

  // Silent before 10 seconds and for invalid/negative values
  for (const t of [-5, 0, 5.0, 9.99, Number.NaN]) {
    const s = evaluateTreeIdlePulse(t);
    assert.equal(s.active, false);
    assert.equal(s.scaleXZ, 1.0);
    assert.equal(s.scaleY, 1.0);
    assert.equal(s.starBoost, 0.0);
  }

  // Phase 1 (~10.17s): suddenly pops noticeably larger than 1.0
  const pop = evaluateTreeIdlePulse(TREE_IDLE_DELAY_SEC + TREE_IDLE_PULSE_DUR_SEC * 0.27);
  assert.equal(pop.active, true);
  assert.ok(pop.scaleXZ > 1.11, `expected scaleXZ > 1.11, got ${pop.scaleXZ}`);
  assert.ok(pop.scaleY > 1.14, `expected scaleY > 1.14, got ${pop.scaleY}`);
  assert.ok(pop.starBoost > 0.8);

  // Phase 2 (~10.38s): shrinks cleanly below 1.0
  const shrink = evaluateTreeIdlePulse(TREE_IDLE_DELAY_SEC + TREE_IDLE_PULSE_DUR_SEC * 0.59);
  assert.equal(shrink.active, true);
  assert.ok(shrink.scaleXZ < 0.94, `expected scaleXZ < 0.94, got ${shrink.scaleXZ}`);
  assert.ok(shrink.scaleY < 0.92, `expected scaleY < 0.92, got ${shrink.scaleY}`);

  // Quiet rest interval after pulse ends
  const rest = evaluateTreeIdlePulse(TREE_IDLE_DELAY_SEC + TREE_IDLE_PULSE_DUR_SEC + 0.1);
  assert.equal(rest.active, false);
  assert.equal(rest.scaleXZ, 1.0);
  assert.equal(rest.scaleY, 1.0);

  // Repeats cleanly on next cycle and supports zero-allocation reuse of `out`
  const reusable = { active: false, scaleXZ: 1, scaleY: 1, starBoost: 0, swayOffset: 0 };
  const repeatPop = evaluateTreeIdlePulse(
    TREE_IDLE_DELAY_SEC + TREE_IDLE_REPEAT_SEC + TREE_IDLE_PULSE_DUR_SEC * 0.27,
    reusable
  );
  assert.equal(repeatPop, reusable);
  assert.equal(repeatPop.active, true);
  assert.ok(repeatPop.scaleY > 1.14);
});
