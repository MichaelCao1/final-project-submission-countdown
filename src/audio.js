// Cupertino Crystal Web Audio Engine (Zero External Assets)
// Lazy gesture unlock, master DynamicsCompressorNode, and 2.2s procedural stereo studio ConvolverNode.

const PENTATONIC_D = [
  587.33,  // D5
  659.25,  // E5
  739.99,  // F#5
  880.00,  // A5
  987.77,  // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
  1760.00, // A6
  1975.53, // B6
  2349.32  // D7
];

const BOUNCE_NOTES = [587.33, 659.25, 783.99, 880.00, 987.77, 1174.66, 1318.51];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildStudioImpulse(ctx, durationSec = 2.2) {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.round(rate * durationSec));
  const impulse = ctx.createBuffer(2, length, rate);

  // Deterministic PRNG for clean, repeatable studio reverb tail
  let seed = 0x51a7c3d9;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  // Early architectural reflections (glass studio walls, in seconds)
  const earlyTaps = [
    { t: 0.017, gL: 0.42, gR: 0.28 },
    { t: 0.031, gL: 0.24, gR: 0.38 },
    { t: 0.049, gL: 0.30, gR: 0.22 },
    { t: 0.071, gL: 0.18, gR: 0.26 },
    { t: 0.098, gL: 0.15, gR: 0.14 }
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lpState = 0;
    const lpAlpha = ch === 0 ? 0.26 : 0.24; // Subtle stereo air absorption

    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const norm = i / length;
      // Dual-slope studio decay: quick clear onset + lush glass shimmer tail
      const env = 0.65 * Math.exp(-t * 2.6) + 0.35 * Math.exp(-t * 1.15);
      const fadeEnd = norm > 0.9 ? (1 - norm) / 0.1 : 1;
      const white = nextRand();
      // Gently darken tail over time for warm Cupertino studio acoustics
      const damp = lpAlpha * (1 - norm * 0.68);
      lpState += damp * (white - lpState);
      data[i] = lpState * env * fadeEnd * 0.42;
    }

    for (let k = 0; k < earlyTaps.length; k++) {
      const tap = earlyTaps[k];
      const idx = Math.floor(tap.t * rate);
      if (idx > 0 && idx < length) {
        data[idx] += (ch === 0 ? tap.gL : tap.gR) * 0.55;
      }
    }
  }

  return impulse;
}

function buildNoiseBuffer(ctx, durationSec = 1.4) {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.round(rate * durationSec));
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 0x2f6e2b1;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      out[i] = nextRand();
    }
  }
  return buffer;
}

export function createAudioEngine() {
  let enabled = true;
  let audioCtx = null;
  let masterGain = null;
  let compressor = null;
  let dryBus = null;
  let wetBus = null;
  let convolver = null;
  let wetGain = null;
  let noiseBuffer = null;
  let listenersBound = false;
  let lastBounceMs = 0;
  let noteCursor = 0;

  function ensureGraph() {
    if (audioCtx) return audioCtx;
    const AudioCtor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtor) return null;

    try {
      audioCtx = new AudioCtor();
    } catch (_) {
      return null;
    }

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, audioCtx.currentTime);
    compressor.knee.setValueAtTime(18, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(4.2, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.004, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.16, audioCtx.currentTime);

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(enabled ? 0.92 : 0.0001, audioCtx.currentTime);

    dryBus = audioCtx.createGain();
    dryBus.gain.setValueAtTime(0.88, audioCtx.currentTime);

    wetBus = audioCtx.createGain();
    wetBus.gain.setValueAtTime(1.0, audioCtx.currentTime);

    convolver = audioCtx.createConvolver();
    convolver.buffer = buildStudioImpulse(audioCtx, 2.2);

    wetGain = audioCtx.createGain();
    wetGain.gain.setValueAtTime(0.30, audioCtx.currentTime);

    noiseBuffer = buildNoiseBuffer(audioCtx, 1.4);

    dryBus.connect(masterGain);
    wetBus.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(masterGain);
    masterGain.connect(compressor);
    compressor.connect(audioCtx.destination);

    return audioCtx;
  }

  function unlock() {
    const ctx = ensureGraph();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx.state === 'running' && listenersBound && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', handleFirstGesture, true);
      window.removeEventListener('keydown', handleFirstGesture, true);
      listenersBound = false;
    }
    return true;
  }

  function handleFirstGesture() {
    unlock();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });
    listenersBound = true;
  }

  function getReadyContext() {
    if (!enabled) return null;
    if (!audioCtx) {
      // Avoid autoplay warnings when triggered programmatically without user gesture
      const hasActivation =
        typeof navigator !== 'undefined' &&
        navigator.userActivation &&
        navigator.userActivation.hasBeenActive;
      if (!hasActivation) return null;
      ensureGraph();
    }
    if (!audioCtx) return null;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function connectVoice(node, dryLevel = 1.0, wetLevel = 0.25) {
    if (dryLevel > 0) {
      const dg = audioCtx.createGain();
      dg.gain.value = dryLevel;
      node.connect(dg);
      dg.connect(dryBus);
    }
    if (wetLevel > 0) {
      const wg = audioCtx.createGain();
      wg.gain.value = wetLevel;
      node.connect(wg);
      wg.connect(wetBus);
    }
  }

  function playTreePluck() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Warm organic glass-wood pop
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(330, now);
    osc.frequency.exponentialRampToValueAtTime(610, now + 0.048);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);

    osc.connect(g);
    connectVoice(g, 0.9, 0.24);
    osc.start(now);
    osc.stop(now + 0.14);

    // Subtle crystal stem overtone
    const hi = ctx.createOscillator();
    const hg = ctx.createGain();
    hi.type = 'triangle';
    hi.frequency.setValueAtTime(1174.66, now + 0.004);
    hg.gain.setValueAtTime(0.0001, now + 0.004);
    hg.gain.linearRampToValueAtTime(0.032, now + 0.01);
    hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    hi.connect(hg);
    connectVoice(hg, 0.7, 0.38);
    hi.start(now + 0.004);
    hi.stop(now + 0.11);
  }

  function playGiantLaunch() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft rising low whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(1.8, now);
    bp.frequency.setValueAtTime(180, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.42);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.09, now + 0.12);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);

    noise.connect(bp);
    bp.connect(ng);
    connectVoice(ng, 0.75, 0.45);
    noise.start(now);
    noise.stop(now + 0.56);

    // Warm sub swell
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(164.81, now + 0.34);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.14, now + 0.05);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    sub.connect(sg);
    connectVoice(sg, 0.95, 0.20);
    sub.start(now);
    sub.stop(now + 0.52);

    // Ascending golden crystal harmonic shimmer
    const chord = [587.33, 739.99, 880.0, 1318.51];
    for (let i = 0; i < chord.length; i++) {
      const t = now + i * 0.048;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(chord[i], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
      osc.connect(g);
      connectVoice(g, 0.75, 0.65);
      osc.start(t);
      osc.stop(t + 0.48);
    }
  }

  function playGlassBounce(intensity = 0.6, isGiant = false) {
    const ctx = getReadyContext();
    if (!ctx) return;

    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!isGiant && perfNow - lastBounceMs < 24 && intensity < 0.75) return;
    lastBounceMs = perfNow;

    const now = ctx.currentTime;
    const amp = clamp(intensity, 0.14, 1.0);

    if (isGiant) {
      // Deep resonant sub-glass thud + warm glass bowl chord
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(108, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.19);
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.linearRampToValueAtTime(0.24 * amp, now + 0.006);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      sub.connect(sg);
      connectVoice(sg, 1.0, 0.25);
      sub.start(now);
      sub.stop(now + 0.30);

      const bowlNotes = [293.66, 440.0, 587.33];
      for (let i = 0; i < bowlNotes.length; i++) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(bowlNotes[i], now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime((0.068 / (i + 1)) * amp, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42 - i * 0.06);
        osc.connect(g);
        connectVoice(g, 0.8, 0.55);
        osc.start(now);
        osc.stop(now + 0.46);
      }
      return;
    }

    // Crisp pentatonic crystalline ping
    const baseFreq = BOUNCE_NOTES[(noteCursor++ + Math.floor(amp * 3)) % BOUNCE_NOTES.length];
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 2.756, now); // Crystalline bell mode

    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.072 * amp, now + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(0.022 * amp, now + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc1.connect(g1);
    osc2.connect(g2);
    connectVoice(g1, 0.85, 0.36);
    connectVoice(g2, 0.75, 0.44);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.27);
    osc2.stop(now + 0.10);
  }

  function playSplitPop() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp filtered glass snap transient
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200, now);
    bp.Q.setValueAtTime(2.6, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.08, now + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    noise.connect(bp);
    bp.connect(ng);
    connectVoice(ng, 0.9, 0.28);
    noise.start(now);
    noise.stop(now + 0.05);

    // Dual crystalline chirp
    const freqs = [783.99, 1174.66];
    for (let i = 0; i < freqs.length; i++) {
      const t = now + i * 0.02;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.24, t + 0.052);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.062, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      osc.connect(g);
      connectVoice(g, 0.85, 0.38);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  }

  function playBulletTimeEnter() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Cinematic low-pass slow-motion dive whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(3.6, now);
    lp.frequency.setValueAtTime(2600, now);
    lp.frequency.exponentialRampToValueAtTime(165, now + 0.56);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.16, now + 0.035);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

    noise.connect(lp);
    lp.connect(ng);
    connectVoice(ng, 0.85, 0.55);
    noise.start(now);
    noise.stop(now + 0.66);

    // Sub-bass gravity drop
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(148, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.54);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.22, now + 0.025);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    sub.connect(sg);
    connectVoice(sg, 1.0, 0.22);
    sub.start(now);
    sub.stop(now + 0.62);

    // Suspended crystalline focus shimmer
    const halo = [587.33, 880.0];
    for (let i = 0; i < halo.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(halo[i], now);
      osc.frequency.exponentialRampToValueAtTime(halo[i] * 0.96, now + 0.65);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.04, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
      osc.connect(g);
      connectVoice(g, 0.55, 0.75);
      osc.start(now);
      osc.stop(now + 0.76);
    }
  }

  function playSliceSlash(combo = 1, isMilestone = false) {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hitNum = Math.max(1, Math.floor(combo || 1));

    // 1. Crisp filtered-noise katana/glass swish
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.3, now);
    const sweepLift = 1 + Math.min(0.65, hitNum * 0.024);
    bp.frequency.setValueAtTime(1350 * sweepLift, now);
    bp.frequency.exponentialRampToValueAtTime(4600 * Math.min(1.35, sweepLift), now + 0.045);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.115);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(isMilestone ? 0.18 : 0.125, now + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    noise.connect(bp);
    bp.connect(ng);
    connectVoice(ng, 0.95, 0.34);
    noise.start(now);
    noise.stop(now + 0.15);

    // 2. Rising pentatonic crystal pitch with combo
    const tier = Math.floor((hitNum - 1) / 10);
    const stepInTier = (hitNum - 1) % 10;
    const scaleIdx = Math.min(PENTATONIC_D.length - 1, stepInTier + Math.min(2, tier));
    const basePitch = PENTATONIC_D[scaleIdx];

    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(basePitch * 0.985, now);
    ping.frequency.exponentialRampToValueAtTime(basePitch * 1.015, now + 0.04);

    pg.gain.setValueAtTime(0.0001, now);
    pg.gain.linearRampToValueAtTime(0.088, now + 0.005);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    ping.connect(pg);
    connectVoice(pg, 0.85, 0.45);
    ping.start(now);
    ping.stop(now + 0.25);

    // Crisp metallic sheen partial
    const sheen = ctx.createOscillator();
    const shg = ctx.createGain();
    sheen.type = 'triangle';
    sheen.frequency.setValueAtTime(Math.min(4800, basePitch * 2.0), now);
    shg.gain.setValueAtTime(0.0001, now);
    shg.gain.linearRampToValueAtTime(0.032, now + 0.003);
    shg.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    sheen.connect(shg);
    connectVoice(shg, 0.8, 0.4);
    sheen.start(now);
    sheen.stop(now + 0.09);

    // 3. Milestone (10, 20, 30...): HEAVY IMPACT deep sub-bass punch + gleaming harmonic fifth chord!
    if (isMilestone) {
      // Deep sub-bass punch
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(124, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.24);
      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.linearRampToValueAtTime(0.32, now + 0.006);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      sub.connect(subGain);
      connectVoice(subGain, 1.0, 0.22);
      sub.start(now);
      sub.stop(now + 0.36);

      // Mid-bass chest punch
      const punch = ctx.createOscillator();
      const punchGain = ctx.createGain();
      punch.type = 'triangle';
      punch.frequency.setValueAtTime(220, now);
      punch.frequency.exponentialRampToValueAtTime(72, now + 0.11);
      punchGain.gain.setValueAtTime(0.0001, now);
      punchGain.gain.linearRampToValueAtTime(0.16, now + 0.004);
      punchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      punch.connect(punchGain);
      connectVoice(punchGain, 0.95, 0.18);
      punch.start(now);
      punch.stop(now + 0.16);

      // Gleaming harmonic fifth + octave chord rising by milestone tier
      const milestoneRoot = [587.33, 659.25, 739.99, 880.0][Math.min(3, Math.max(0, Math.floor(hitNum / 10) - 1))];
      const chordFreqs = [milestoneRoot, milestoneRoot * 1.498, milestoneRoot * 2.0];
      for (let i = 0; i < chordFreqs.length; i++) {
        const osc = ctx.createOscillator();
        const cg = ctx.createGain();
        osc.type = i === 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(chordFreqs[i], now + i * 0.012);
        cg.gain.setValueAtTime(0.0001, now + i * 0.012);
        cg.gain.linearRampToValueAtTime(0.095 - i * 0.015, now + i * 0.012 + 0.008);
        cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
        osc.connect(cg);
        connectVoice(cg, 0.85, 0.72);
        osc.start(now + i * 0.012);
        osc.stop(now + 0.60);
      }
    }
  }

  function playGiantShatter() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy low fracture thump
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(132, now);
    sub.frequency.exponentialRampToValueAtTime(40, now + 0.28);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.28, now + 0.006);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    sub.connect(sg);
    connectVoice(sg, 1.0, 0.25);
    sub.start(now);
    sub.stop(now + 0.38);

    // Sparkling crystal crack burst
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.14, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    noise.connect(hp);
    hp.connect(ng);
    connectVoice(ng, 0.8, 0.6);
    noise.start(now);
    noise.stop(now + 0.26);

    // Glorious cascading crystal burst chord (D major 9 cascade)
    const cascade = [587.33, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1760.0];
    for (let i = 0; i < cascade.length; i++) {
      const t = now + i * 0.036;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(cascade[i], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.068 - i * 0.004, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      osc.connect(g);
      connectVoice(g, 0.72, 0.78);
      osc.start(t);
      osc.stop(t + 0.66);
    }
  }

  function playClearChord() {
    const ctx = getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Gentle 3-note Apple chime
    const notes = [587.33, 880.0, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.044;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.056, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g);
      connectVoice(g, 0.8, 0.45);
      osc.start(t);
      osc.stop(t + 0.32);
    }
  }

  function setEnabled(bool) {
    enabled = Boolean(bool);
    if (audioCtx && masterGain) {
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(enabled ? 0.92 : 0.0001, now, 0.02);
    }
  }

  function isEnabled() {
    return enabled;
  }

  return {
    playTreePluck,
    playGiantLaunch,
    playGlassBounce,
    playSplitPop,
    playBulletTimeEnter,
    playSliceSlash,
    playGiantShatter,
    playClearChord,
    setEnabled,
    isEnabled,
    unlock
  };
}
