// src/postprocess.js — 5-Pass Cupertino Obsidian Optical Glass WebGL2 HDR Pipeline
// Pass 1: Scene (RGBA16F + probed 4x MSAA + DepthTexture)
// Pass 2: SSAO (half-res 12-tap golden-angle spiral + H/V depth-aware bilateral blur)
// Pass 3: Bloom (4-level progressive downsample w/ Karis average + additive tent upsample)
// Pass 4: Grade (Obsidian Dark AgX Filmic + SSAO + Bloom + Split Toning + Bullet-Time + Impact Flash)
// Pass 5: FXAA (luma FXAA + subtle micro-unsharp + 1/255 triangular dither)
// Locked to Obsidian Dark; zero per-frame allocations; zero WebGL2/D3D11 shader warnings.

import * as THREE from 'three';

const BASE_BLOOM_THRESHOLD = 1.02;
const BASE_BLOOM_INTENSITY = 0.36;

const FULLSCREEN_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec2 uv;
out vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Pass 2a: Half-res 12-tap golden-angle spiral SSAO from linear depth + hoisted dFdx/dFdy view normals
const SSAO_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uRadius;
uniform float uBias;

float linearizeDepth(float rawDepth) {
  float zNdc = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(1e-5, (uFar + uNear - zNdc * (uFar - uNear)));
}

vec3 reconstructViewPos(vec2 uv, float rawDepth) {
  float z = linearizeDepth(rawDepth);
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * uAspect * uTanHalfFov * z, ndc.y * uTanHalfFov * z, -z);
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  float rawDepth = textureLod(tDepth, vUv, 0.0).r;
  vec3 viewPos = reconstructViewPos(vUv, rawDepth);
  vec3 dpdx = dFdx(viewPos);
  vec3 dpdy = dFdy(viewPos);

  if (rawDepth >= 0.9999) {
    fragColor = vec4(1.0, 1.0, 0.0, 1.0);
    return;
  }

  vec3 cr = cross(dpdx, dpdy);
  float cl2 = dot(cr, cr);
  vec3 normal = cl2 > 1e-12 ? cr * inversesqrt(cl2) : vec3(0.0, 0.0, 1.0);

  float z = -viewPos.z;
  float screenRadius = clamp((uRadius / max(0.5, z)) / max(0.1, uTanHalfFov) * 0.5, 0.004, 0.052);
  float baseAngle = 6.2831853 * ign(gl_FragCoord.xy);
  float occ = 0.0;

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 12.0);
    float theta = baseAngle + fi * 2.39996323;
    vec2 offset = vec2(cos(theta) / max(0.25, uAspect), sin(theta)) * (r * screenRadius);
    vec2 sUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

    float sRaw = textureLod(tDepth, sUv, 0.0).r;
    vec3 sPos = reconstructViewPos(sUv, sRaw);
    vec3 diff = sPos - viewPos;
    float dist = length(diff);
    float safeDist = max(dist, 1e-4);
    float valid = step(sRaw, 0.9998) * step(1e-4, dist);

    float rangeCheck = smoothstep(uRadius * 1.65, uRadius * 0.22, dist);
    float ndotd = max(0.0, dot(normal, diff / safeDist) - uBias);
    occ += valid * (ndotd * rangeCheck) / (1.0 + dist * dist * 1.45);
  }

  float ao = clamp(1.0 - (occ / 12.0) * 1.68, 0.16, 1.0);
  fragColor = vec4(ao, rawDepth, 0.0, 1.0);
}
`;

// Pass 2b/2c: Separable H/V depth-aware bilateral blur
const SSAO_BLUR_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tSsao;
uniform sampler2D tDepth;
uniform vec2 uDir;
uniform float uNear;
uniform float uFar;

float linearizeDepth(float rawDepth) {
  float zNdc = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(1e-5, (uFar + uNear - zNdc * (uFar - uNear)));
}

void main() {
  float centerRaw = textureLod(tDepth, vUv, 0.0).r;
  if (centerRaw >= 0.9999) {
    fragColor = vec4(1.0, 1.0, 0.0, 1.0);
    return;
  }

  float centerZ = linearizeDepth(centerRaw);
  float sumAo = textureLod(tSsao, vUv, 0.0).r * 0.227027;
  float sumW = 0.227027;

  float weights[4] = float[4](0.1945946, 0.1216216, 0.054054, 0.016216);

  for (int i = 1; i <= 4; i++) {
    vec2 off = uDir * float(i);
    float gw = weights[i - 1];

    vec2 uvP = clamp(vUv + off, vec2(0.001), vec2(0.999));
    float rawP = textureLod(tDepth, uvP, 0.0).r;
    float zP = linearizeDepth(rawP);
    float wP = gw * step(rawP, 0.9998) * exp(-abs(centerZ - zP) * 4.2);
    sumAo += textureLod(tSsao, uvP, 0.0).r * wP;
    sumW += wP;

    vec2 uvN = clamp(vUv - off, vec2(0.001), vec2(0.999));
    float rawN = textureLod(tDepth, uvN, 0.0).r;
    float zN = linearizeDepth(rawN);
    float wN = gw * step(rawN, 0.9998) * exp(-abs(centerZ - zN) * 4.2);
    sumAo += textureLod(tSsao, uvN, 0.0).r * wN;
    sumW += wN;
  }

  float finalAo = sumAo / max(sumW, 1e-4);
  fragColor = vec4(finalAo, centerRaw, 0.0, 1.0);
}
`;

// Pass 3a: Progressive 13-tap downsample with soft knee prefilter + Karis average on Pass 0
const BLOOM_DOWN_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tInput;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;
uniform float uUseKaris;
uniform float uMaxLuma;

vec3 prefilter(vec3 c) {
  c = min(max(c, vec3(0.0)), vec3(uMaxLuma));
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = (rq * rq) / max(4.0 * uKnee, 1e-4);
  float w = max(rq, br - uThreshold) / max(br, 1e-4);
  return c * max(w, 0.0);
}

float karisWeight(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + luma);
}

vec3 sampleSrc(vec2 uv) {
  vec3 c = textureLod(tInput, clamp(uv, vec2(0.0005), vec2(0.9995)), 0.0).rgb;
  return uUseKaris > 0.5 ? prefilter(c) : max(c, vec3(0.0));
}

void main() {
  vec2 d = uTexelSize;

  vec3 a = sampleSrc(vUv + vec2(-2.0 * d.x,  2.0 * d.y));
  vec3 b = sampleSrc(vUv + vec2( 0.0,        2.0 * d.y));
  vec3 c = sampleSrc(vUv + vec2( 2.0 * d.x,  2.0 * d.y));

  vec3 d0 = sampleSrc(vUv + vec2(-2.0 * d.x, 0.0));
  vec3 e  = sampleSrc(vUv);
  vec3 f  = sampleSrc(vUv + vec2( 2.0 * d.x, 0.0));

  vec3 g = sampleSrc(vUv + vec2(-2.0 * d.x, -2.0 * d.y));
  vec3 h = sampleSrc(vUv + vec2( 0.0,       -2.0 * d.y));
  vec3 i = sampleSrc(vUv + vec2( 2.0 * d.x, -2.0 * d.y));

  vec3 j = sampleSrc(vUv + vec2(-d.x,  d.y));
  vec3 k = sampleSrc(vUv + vec2( d.x,  d.y));
  vec3 l = sampleSrc(vUv + vec2(-d.x, -d.y));
  vec3 m = sampleSrc(vUv + vec2( d.x, -d.y));

  vec3 g0 = (j + k + l + m) * 0.25;
  vec3 g1 = (a + b + d0 + e) * 0.25;
  vec3 g2 = (b + c + e + f) * 0.25;
  vec3 g3 = (d0 + e + g + h) * 0.25;
  vec3 g4 = (e + f + h + i) * 0.25;

  vec3 result;
  if (uUseKaris > 0.5) {
    float w0 = karisWeight(g0) * 0.5;
    float w1 = karisWeight(g1) * 0.125;
    float w2 = karisWeight(g2) * 0.125;
    float w3 = karisWeight(g3) * 0.125;
    float w4 = karisWeight(g4) * 0.125;
    result = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
  } else {
    result = g0 * 0.5 + (g1 + g2 + g3 + g4) * 0.125;
  }

  fragColor = vec4(result, 1.0);
}
`;

// Pass 3b: Additive 9-tap tent upsample
const BLOOM_UP_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tHigher;
uniform sampler2D tLower;
uniform vec2 uTexelSize;
uniform float uWeight;

void main() {
  vec2 d = uTexelSize * 1.15;

  vec3 sum =
    textureLod(tLower, vUv + vec2(-d.x,  d.y), 0.0).rgb * 1.0 +
    textureLod(tLower, vUv + vec2( 0.0,  d.y), 0.0).rgb * 2.0 +
    textureLod(tLower, vUv + vec2( d.x,  d.y), 0.0).rgb * 1.0 +
    textureLod(tLower, vUv + vec2(-d.x,  0.0), 0.0).rgb * 2.0 +
    textureLod(tLower, vUv, 0.0).rgb * 4.0 +
    textureLod(tLower, vUv + vec2( d.x,  0.0), 0.0).rgb * 2.0 +
    textureLod(tLower, vUv + vec2(-d.x, -d.y), 0.0).rgb * 1.0 +
    textureLod(tLower, vUv + vec2( 0.0, -d.y), 0.0).rgb * 2.0 +
    textureLod(tLower, vUv + vec2( d.x, -d.y), 0.0).rgb * 1.0;

  vec3 higher = textureLod(tHigher, vUv, 0.0).rgb;
  fragColor = vec4(higher + (sum / 16.0) * uWeight, 1.0);
}
`;

// Pass 4: Obsidian Dark Cupertino Studio Grade — SSAO + Karis Bloom + AgX Filmic + Bullet Time + Impact Flash
const GRADE_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tSsao;
uniform sampler2D tBloom;

uniform float uSsaoStrength;
uniform vec3 uSsaoTint;
uniform float uBloomIntensity;
uniform float uBulletTime;
uniform float uImpactFlash;

const mat3 AGX_INSET = mat3(
  0.856627153315983, 0.137318972929847, 0.11189821299995,
  0.0951212405381588, 0.761241990602591, 0.0767994186031903,
  0.0482516061458583, 0.101439036467562, 0.811302368396859
);

const mat3 AGX_OUTSET = mat3(
  1.1271005818144368, -0.1413297634984383, -0.1413297634984383,
  -0.11060664309660323, 1.157823702216272, -0.11060664309660323,
  -0.016493938717834573, -0.016493938717834573, 1.2519364065950405
);

vec3 agxContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5 * x4 * x2
         - 40.14 * x4 * x
         + 31.96 * x4
         - 6.868 * x2 * x
         + 0.4298 * x2
         + 0.1191 * x
         - 0.00232;
}

vec3 agxToneMap(vec3 col) {
  vec3 v = max(col, vec3(0.0));
  v = AGX_INSET * v;
  v = clamp(log2(max(v, vec3(1e-10))), -12.47393, 4.026069);
  v = (v + 12.47393) / 16.5;
  v = max(agxContrastApprox(v), vec3(0.0));
  v = max(AGX_OUTSET * v, vec3(0.0));
  return pow(max(v, vec3(1e-6)), vec3(2.2)) * step(vec3(1e-5), v);
}

vec3 linearToSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  float rawDepth = textureLod(tDepth, vUv, 0.0).r;
  float isFg = 1.0 - step(0.9999, rawDepth);

  vec2 centered = vUv - 0.5;
  float radDist = length(centered * vec2(1.18, 1.0));

  // Subtle radial optical focus pull during Bullet Time (center stays razor-sharp)
  vec3 sceneCol = textureLod(tScene, vUv, 0.0).rgb;
  if (uBulletTime > 0.002) {
    float pull = smoothstep(0.24, 0.88, radDist) * uBulletTime * 0.0075;
    if (pull > 0.0001) {
      vec2 dir = centered * pull;
      vec3 s1 = textureLod(tScene, clamp(vUv - dir, vec2(0.001), vec2(0.999)), 0.0).rgb;
      vec3 s2 = textureLod(tScene, clamp(vUv + dir, vec2(0.001), vec2(0.999)), 0.0).rgb;
      sceneCol = sceneCol * 0.52 + (s1 + s2) * 0.24;
    }
  }

  // Apply cool nocturnal graphite-sapphire SSAO strictly to foreground 3D geometry
  float aoSample = textureLod(tSsao, vUv, 0.0).r;
  float ao = mix(1.0, aoSample, isFg * uSsaoStrength);
  vec3 aoFactor = mix(uSsaoTint, vec3(1.0), ao);
  vec3 hdr = sceneCol * aoFactor;

  // Add Karis-filtered HDR Bloom before AgX roll-off so stars, fairy lights & fireworks gleam cleanly
  vec3 bloom = textureLod(tBloom, vUv, 0.0).rgb * uBloomIntensity;
  hdr += bloom;

  // Obsidian Studio: rich AgX filmic tone map, pure #000000 stays strictly 0.0 (zero fog lift)
  vec3 mapped = agxToneMap(hdr * 1.15);

  // Subtle Cupertino nocturnal split-toning preserving pine-emerald grass & warm holiday gold
  float lum = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  float nonBlack = smoothstep(0.0015, 0.025, lum);
  float shadowMask = (1.0 - smoothstep(0.04, 0.34, lum)) * nonBlack;
  float highMask = smoothstep(0.42, 0.95, lum);
  vec3 splitTint = mix(vec3(1.0), vec3(0.945, 0.99, 1.045), shadowMask * 0.65);
  splitTint = mix(splitTint, vec3(1.03, 1.012, 0.988), highMask * 0.48);
  mapped *= splitTint;

  // Clean jewel-like chroma refinement on Obsidian Dark (protects progress tube & firework contrast)
  vec3 lumaVec = vec3(lum);
  mapped = clamp(mix(lumaVec, mapped, 1.07), 0.0, 1.0);

  // Bullet-Time cinematic slow-mo grading (golden-cool contrast + dramatic vignette)
  if (uBulletTime > 0.001) {
    float bt = uBulletTime;
    float btLum = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
    float btNonBlack = smoothstep(0.002, 0.03, btLum);
    vec3 contrasted = smoothstep(0.0, 1.0, mapped);
    mapped = mix(mapped, contrasted, bt * 0.15);
    vec3 btSplit = mix(
      vec3(0.89, 0.95, 1.07),
      vec3(1.08, 1.02, 0.91),
      smoothstep(0.18, 0.78, btLum)
    );
    mapped *= mix(vec3(1.0), btSplit, bt * 0.38 * btNonBlack);
  }

  // Obsidian studio + Bullet-Time vignette
  float vigAmount = clamp(0.14 + uBulletTime * 0.44, 0.0, 0.65);
  float vigFactor = 1.0 - vigAmount * smoothstep(0.25, 1.05, radDist * radDist * 1.45);
  mapped *= vigFactor;

  // Milestone 10x / Firework Burst Impact Flash gleam (crisp radial gold-pearl pulse, never whitewash)
  if (uImpactFlash > 0.001) {
    float fl = uImpactFlash;
    float centerGlow = 1.0 - smoothstep(0.0, 0.82, radDist);
    vec3 gleamTint = vec3(1.0, 0.96, 0.86);
    float edgeHighlight = dot(mapped, vec3(0.299, 0.587, 0.114));
    mapped += gleamTint * fl * (0.045 + 0.11 * centerGlow + 0.14 * edgeHighlight);
  }

  vec3 srgb = linearToSRGB(mapped);
  float luma = dot(srgb, vec3(0.299, 0.587, 0.114));
  fragColor = vec4(srgb, luma);
}
`;

// Pass 5: Luma FXAA + subtle micro-unsharp + 1/255 triangular noise dither to screen
const FXAA_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tInput;
uniform vec2 uTexelSize;
uniform float uSharpness;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec4 cM = textureLod(tInput, vUv, 0.0);
  float lumaM = cM.a;

  vec4 cN = textureLod(tInput, vUv + vec2(0.0, uTexelSize.y), 0.0);
  vec4 cS = textureLod(tInput, vUv - vec2(0.0, uTexelSize.y), 0.0);
  vec4 cE = textureLod(tInput, vUv + vec2(uTexelSize.x, 0.0), 0.0);
  vec4 cW = textureLod(tInput, vUv - vec2(uTexelSize.x, 0.0), 0.0);

  float lumaN = cN.a;
  float lumaS = cS.a;
  float lumaE = cE.a;
  float lumaW = cW.a;

  float lumaMin = min(lumaM, min(min(lumaN, lumaS), min(lumaE, lumaW)));
  float lumaMax = max(lumaM, max(max(lumaN, lumaS), max(lumaE, lumaW)));
  float lumaRange = lumaMax - lumaMin;

  vec3 color = cM.rgb;

  if (lumaRange >= max(0.0312, lumaMax * 0.125)) {
    float lumaNW = textureLod(tInput, vUv + vec2(-uTexelSize.x,  uTexelSize.y), 0.0).a;
    float lumaNE = textureLod(tInput, vUv + vec2( uTexelSize.x,  uTexelSize.y), 0.0).a;
    float lumaSW = textureLod(tInput, vUv + vec2(-uTexelSize.x, -uTexelSize.y), 0.0).a;
    float lumaSE = textureLod(tInput, vUv + vec2( uTexelSize.x, -uTexelSize.y), 0.0).a;

    float lumaNS = lumaN + lumaS;
    float lumaWE = lumaW + lumaE;
    float subpixRcpRange = 1.0 / max(lumaRange, 1e-5);
    float subpixNSWE = lumaNS + lumaWE;
    float edgeHorz = abs(-2.0 * lumaW + lumaNW + lumaSW) +
                     abs(-2.0 * lumaM + lumaNS) * 2.0 +
                     abs(-2.0 * lumaE + lumaNE + lumaSE);
    float edgeVert = abs(-2.0 * lumaN + lumaNW + lumaNE) +
                     abs(-2.0 * lumaM + lumaWE) * 2.0 +
                     abs(-2.0 * lumaS + lumaSW + lumaSE);
    bool isHorz = edgeHorz >= edgeVert;

    float luma1 = isHorz ? lumaS : lumaW;
    float luma2 = isHorz ? lumaN : lumaE;
    float grad1 = abs(luma1 - lumaM);
    float grad2 = abs(luma2 - lumaM);
    bool is1Steepest = grad1 >= grad2;
    float gradScaled = 0.25 * max(grad1, grad2);

    float stepLen = isHorz ? uTexelSize.y : uTexelSize.x;
    float lumaLocalAvg = 0.5 * (is1Steepest ? (luma1 + lumaM) : (luma2 + lumaM));
    if (is1Steepest) stepLen = -stepLen;

    vec2 curUv = vUv;
    if (isHorz) {
      curUv.y += stepLen * 0.5;
    } else {
      curUv.x += stepLen * 0.5;
    }

    vec2 offset = isHorz ? vec2(uTexelSize.x, 0.0) : vec2(0.0, uTexelSize.y);
    vec2 uv1 = curUv - offset;
    vec2 uv2 = curUv + offset;

    float lumaEnd1 = textureLod(tInput, uv1, 0.0).a - lumaLocalAvg;
    float lumaEnd2 = textureLod(tInput, uv2, 0.0).a - lumaLocalAvg;
    bool reached1 = abs(lumaEnd1) >= gradScaled;
    bool reached2 = abs(lumaEnd2) >= gradScaled;

    for (int iter = 0; iter < 4; iter++) {
      if (reached1 && reached2) break;
      if (!reached1) {
        uv1 -= offset * 1.5;
        lumaEnd1 = textureLod(tInput, uv1, 0.0).a - lumaLocalAvg;
        reached1 = abs(lumaEnd1) >= gradScaled;
      }
      if (!reached2) {
        uv2 += offset * 1.5;
        lumaEnd2 = textureLod(tInput, uv2, 0.0).a - lumaLocalAvg;
        reached2 = abs(lumaEnd2) >= gradScaled;
      }
    }

    float dist1 = isHorz ? (vUv.x - uv1.x) : (vUv.y - uv1.y);
    float dist2 = isHorz ? (uv2.x - vUv.x) : (uv2.y - vUv.y);
    bool isDir1 = dist1 < dist2;
    float distFinal = min(dist1, dist2);
    float edgeLen = max(dist1 + dist2, 1e-5);
    float pixelOffset = -distFinal / edgeLen + 0.5;

    bool isLumaMLtZero = lumaM < lumaLocalAvg;
    bool correctVar = ((isDir1 ? lumaEnd1 : lumaEnd2) < 0.0) != isLumaMLtZero;
    float finalOffset = correctVar ? pixelOffset : 0.0;

    float lumaAvg = (1.0 / 12.0) * (2.0 * subpixNSWE + lumaNW + lumaNE + lumaSW + lumaSE);
    float subpixOff1 = clamp(abs(lumaAvg - lumaM) * subpixRcpRange, 0.0, 1.0);
    float subpixOff2 = (-2.0 * subpixOff1 + 3.0) * subpixOff1 * subpixOff1;
    float subpixFinal = subpixOff2 * subpixOff2 * 0.75;

    finalOffset = max(finalOffset, subpixFinal);

    vec2 finalUv = vUv;
    if (isHorz) {
      finalUv.y += finalOffset * stepLen;
    } else {
      finalUv.x += finalOffset * stepLen;
    }
    color = textureLod(tInput, finalUv, 0.0).rgb;
  }

  // Subtle micro-unsharp restoring optical glass & 3D digit edge crispness without ringing
  vec3 blur4 = 0.25 * (cN.rgb + cS.rgb + cE.rgb + cW.rgb);
  vec3 detail = clamp((color - blur4) * uSharpness, -0.042, 0.042);
  color = clamp(color + detail, 0.0, 1.0);

  // 1/255 triangular PDF dither (zero speckle on pure black #000000 obsidian backdrop)
  float n1 = ign(gl_FragCoord.xy);
  float n2 = ign(gl_FragCoord.xy + vec2(17.0, 31.0));
  float triNoise = (n1 - n2) / 255.0;
  float ditherMask = smoothstep(0.002, 0.015, lumaM);
  color = clamp(color + triNoise * ditherMask, 0.0, 1.0);

  fragColor = vec4(color, 1.0);
}
`;

function createFullscreenMaterial(fragmentShader, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

function createTarget(w, h, opts) {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), opts);
}

export function createPostProcess(renderer, perf) {
  const gl = renderer.getContext();
  const isWebGL2 = renderer.capabilities.isWebGL2;

  // Probe RGBA16F + 4x MSAA support gracefully
  const hasColorBufferFloat = isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');
  const hasColorBufferHalfFloat =
    hasColorBufferFloat || (isWebGL2 && !!gl.getExtension('EXT_color_buffer_half_float'));
  const hdrEnabled = isWebGL2 && hasColorBufferHalfFloat;
  const hdrType = hdrEnabled ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = isWebGL2 ? renderer.capabilities.maxSamples || 0 : 0;
  // Multisampled RGBA16F renderbuffers require EXT_color_buffer_float in WebGL2
  const msaaSamples =
    isWebGL2 && (!hdrEnabled || hasColorBufferFloat)
      ? maxSamples >= 4
        ? 4
        : maxSamples >= 2
          ? 2
          : 0
      : 0;

  // Determine initial dimensions
  const _initSize = new THREE.Vector2();
  renderer.getSize(_initSize);
  let cssW = Math.max(1, Math.floor(_initSize.x || 1280));
  let cssH = Math.max(1, Math.floor(_initSize.y || 800));
  let currentScale = perf && typeof perf.scale === 'number' ? perf.scale : 1.0;
  let fullW = Math.max(1, Math.round(cssW * currentScale));
  let fullH = Math.max(1, Math.round(cssH * currentScale));
  let halfW = Math.max(1, Math.round(fullW * 0.5));
  let halfH = Math.max(1, Math.round(fullH * 0.5));

  // Fullscreen triangle geometry (pre-allocated once)
  const fsGeo = new THREE.BufferGeometry();
  fsGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  );
  fsGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));

  const fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsScene = new THREE.Scene();
  const fsMesh = new THREE.Mesh(fsGeo, null);
  fsMesh.frustumCulled = false;
  fsScene.add(fsMesh);

  // Pass 1: HDR Scene RT + DepthTexture (matching DEPTH_COMPONENT24 format for clean MSAA resolve)
  const depthTexture = new THREE.DepthTexture(fullW, fullH, THREE.UnsignedIntType);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;
  depthTexture.generateMipmaps = false;

  const sceneRT = createTarget(fullW, fullH, {
    type: hdrType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: true,
    stencilBuffer: false,
    samples: msaaSamples,
    depthTexture,
  });

  // Pass 2: Half-res SSAO targets
  const ssaoOpts = {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const ssaoRT = createTarget(halfW, halfH, ssaoOpts);
  const ssaoBlurTempRT = createTarget(halfW, halfH, ssaoOpts);
  const ssaoBlurOutRT = createTarget(halfW, halfH, ssaoOpts);

  // Pass 3: 4-level progressive Bloom targets
  const bloomOpts = {
    type: hdrType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const bloomMips = [];
  const bloomUpMips = [];
  for (let i = 0; i < 4; i++) {
    const mw = Math.max(1, fullW >> (i + 1));
    const mh = Math.max(1, fullH >> (i + 1));
    bloomMips.push(createTarget(mw, mh, bloomOpts));
    if (i < 3) {
      bloomUpMips.push(createTarget(mw, mh, bloomOpts));
    }
  }

  // Pass 4: Graded sRGB + alpha-luma RT
  const gradeRT = createTarget(fullW, fullH, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
    stencilBuffer: false,
  });

  // --- Materials (all uniforms pre-allocated, zero per-frame allocations) ---
  const obsidianSsaoTint = new THREE.Vector3(0.4, 0.5, 0.64);

  const ssaoMat = createFullscreenMaterial(SSAO_FRAG, {
    tDepth: { value: sceneRT.depthTexture },
    uNear: { value: 0.1 },
    uFar: { value: 80.0 },
    uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(18)) },
    uAspect: { value: fullW / fullH },
    uRadius: { value: 0.44 },
    uBias: { value: 0.022 },
  });

  const ssaoBlurMat = createFullscreenMaterial(SSAO_BLUR_FRAG, {
    tSsao: { value: ssaoRT.texture },
    tDepth: { value: sceneRT.depthTexture },
    uDir: { value: new THREE.Vector2(1 / halfW, 0) },
    uNear: { value: 0.1 },
    uFar: { value: 80.0 },
  });

  const bloomDownMat = createFullscreenMaterial(BLOOM_DOWN_FRAG, {
    tInput: { value: sceneRT.texture },
    uTexelSize: { value: new THREE.Vector2(1 / fullW, 1 / fullH) },
    uThreshold: { value: BASE_BLOOM_THRESHOLD },
    uKnee: { value: 0.46 },
    uUseKaris: { value: 1.0 },
    uMaxLuma: { value: 14.0 },
  });

  const bloomUpMat = createFullscreenMaterial(BLOOM_UP_FRAG, {
    tHigher: { value: bloomMips[2].texture },
    tLower: { value: bloomMips[3].texture },
    uTexelSize: { value: new THREE.Vector2(1 / bloomMips[3].width, 1 / bloomMips[3].height) },
    uWeight: { value: 0.88 },
  });

  const gradeMat = createFullscreenMaterial(GRADE_FRAG, {
    tScene: { value: sceneRT.texture },
    tDepth: { value: sceneRT.depthTexture },
    tSsao: { value: ssaoBlurOutRT.texture },
    tBloom: { value: bloomUpMips[0].texture },
    uSsaoStrength: { value: 0.48 },
    uSsaoTint: { value: obsidianSsaoTint.clone() },
    uBloomIntensity: { value: BASE_BLOOM_INTENSITY },
    uBulletTime: { value: 0.0 },
    uImpactFlash: { value: 0.0 },
  });

  const fxaaMat = createFullscreenMaterial(FXAA_FRAG, {
    tInput: { value: gradeRT.texture },
    uTexelSize: { value: new THREE.Vector2(1 / fullW, 1 / fullH) },
    uSharpness: { value: 0.17 },
  });

  // Cinematic grading state (Obsidian Dark HDR only)
  let bulletTimeFactor = 0.0;
  let impactFlashIntensity = 0.0;
  let fireworkBloomBoost = 0.0;

  const flagsObj = {
    webgl2: isWebGL2,
    hdr: hdrEnabled,
    format: hdrEnabled ? 'RGBA16F' : 'RGBA8',
    msaa: msaaSamples > 0,
    samples: msaaSamples,
    depthTexture: true,
    width: fullW,
    height: fullH,
    scale: currentScale,
  };

  function syncGradingParams() {
    const bt = bulletTimeFactor;
    const fl = impactFlashIntensity;
    const fw = fireworkBloomBoost;

    bloomDownMat.uniforms.uThreshold.value = Math.max(
      0.68,
      BASE_BLOOM_THRESHOLD - bt * 0.14 - fw * 0.12
    );
    gradeMat.uniforms.uBloomIntensity.value =
      BASE_BLOOM_INTENSITY + bt * 0.16 + fl * 0.18 + fw * 0.2;
    gradeMat.uniforms.uBulletTime.value = bt;
    gradeMat.uniforms.uImpactFlash.value = fl;
  }

  function resize(w, h, scale = currentScale) {
    if (!w || !h || w <= 0 || h <= 0) return;

    cssW = Math.max(1, Math.floor(w));
    cssH = Math.max(1, Math.floor(h));
    currentScale = Number.isFinite(scale) ? THREE.MathUtils.clamp(scale, 0.4, 1.5) : currentScale;

    fullW = Math.max(1, Math.round(cssW * currentScale));
    fullH = Math.max(1, Math.round(cssH * currentScale));
    halfW = Math.max(1, Math.round(fullW * 0.5));
    halfH = Math.max(1, Math.round(fullH * 0.5));

    sceneRT.setSize(fullW, fullH);
    ssaoRT.setSize(halfW, halfH);
    ssaoBlurTempRT.setSize(halfW, halfH);
    ssaoBlurOutRT.setSize(halfW, halfH);

    for (let i = 0; i < 4; i++) {
      const mw = Math.max(1, fullW >> (i + 1));
      const mh = Math.max(1, fullH >> (i + 1));
      bloomMips[i].setSize(mw, mh);
      if (i < 3) {
        bloomUpMips[i].setSize(mw, mh);
      }
    }

    gradeRT.setSize(fullW, fullH);

    ssaoMat.uniforms.uAspect.value = fullW / fullH;
    fxaaMat.uniforms.uTexelSize.value.set(1 / fullW, 1 / fullH);

    flagsObj.width = fullW;
    flagsObj.height = fullH;
    flagsObj.scale = currentScale;
  }

  // Harmless no-op for backward compatibility (pipeline is locked to Obsidian Dark HDR)
  function setTheme() {}

  function setBulletTime(factor = 0, flashIntensity = 0) {
    bulletTimeFactor = THREE.MathUtils.clamp(Number.isFinite(factor) ? factor : 0, 0, 1);
    impactFlashIntensity = THREE.MathUtils.clamp(
      Number.isFinite(flashIntensity) ? flashIntensity : 0,
      0,
      1
    );
    syncGradingParams();
  }

  // Optional smooth bloom lift during low-air firework blossoms (0..1)
  function setFireworkBloom(intensity = 0) {
    fireworkBloomBoost = THREE.MathUtils.clamp(Number.isFinite(intensity) ? intensity : 0, 0, 1);
    syncGradingParams();
  }

  function renderFullscreen(material, target) {
    fsMesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(fsScene, fsCamera);
  }

  function render(scene, camera) {
    // Update camera-dependent depth uniforms (zero allocation)
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    ssaoMat.uniforms.uNear.value = camera.near;
    ssaoMat.uniforms.uFar.value = camera.far;
    ssaoMat.uniforms.uTanHalfFov.value = tanHalfFov;
    ssaoMat.uniforms.uAspect.value = camera.aspect;
    ssaoBlurMat.uniforms.uNear.value = camera.near;
    ssaoBlurMat.uniforms.uFar.value = camera.far;

    const prevAutoClear = renderer.autoClear;
    const prevAutoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();

    // --- Pass 1: Scene to HDR RT + DepthTexture ---
    if (perf) perf.beginPass('Scene');
    renderer.autoClear = true;
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    if (perf) perf.endPass('Scene');

    renderer.autoClear = false;

    // --- Pass 2: Half-res SSAO + H/V Bilateral Blur ---
    if (perf) perf.beginPass('SSAO');
    renderFullscreen(ssaoMat, ssaoRT);

    ssaoBlurMat.uniforms.tSsao.value = ssaoRT.texture;
    ssaoBlurMat.uniforms.uDir.value.set(1 / halfW, 0);
    renderFullscreen(ssaoBlurMat, ssaoBlurTempRT);

    ssaoBlurMat.uniforms.tSsao.value = ssaoBlurTempRT.texture;
    ssaoBlurMat.uniforms.uDir.value.set(0, 1 / halfH);
    renderFullscreen(ssaoBlurMat, ssaoBlurOutRT);
    if (perf) perf.endPass('SSAO');

    // --- Pass 3: 4-Level Progressive Karis Bloom ---
    if (perf) perf.beginPass('Bloom');
    // Downsample 0 (HDR -> mip 0 with Karis average & threshold)
    bloomDownMat.uniforms.tInput.value = sceneRT.texture;
    bloomDownMat.uniforms.uTexelSize.value.set(1 / fullW, 1 / fullH);
    bloomDownMat.uniforms.uUseKaris.value = 1.0;
    renderFullscreen(bloomDownMat, bloomMips[0]);

    // Downsamples 1..3
    bloomDownMat.uniforms.uUseKaris.value = 0.0;
    for (let i = 1; i < 4; i++) {
      const prev = bloomMips[i - 1];
      bloomDownMat.uniforms.tInput.value = prev.texture;
      bloomDownMat.uniforms.uTexelSize.value.set(1 / prev.width, 1 / prev.height);
      renderFullscreen(bloomDownMat, bloomMips[i]);
    }

    // Upsample 3 -> 2 -> 1 -> 0
    bloomUpMat.uniforms.tHigher.value = bloomMips[2].texture;
    bloomUpMat.uniforms.tLower.value = bloomMips[3].texture;
    bloomUpMat.uniforms.uTexelSize.value.set(1 / bloomMips[3].width, 1 / bloomMips[3].height);
    renderFullscreen(bloomUpMat, bloomUpMips[2]);

    bloomUpMat.uniforms.tHigher.value = bloomMips[1].texture;
    bloomUpMat.uniforms.tLower.value = bloomUpMips[2].texture;
    bloomUpMat.uniforms.uTexelSize.value.set(1 / bloomUpMips[2].width, 1 / bloomUpMips[2].height);
    renderFullscreen(bloomUpMat, bloomUpMips[1]);

    bloomUpMat.uniforms.tHigher.value = bloomMips[0].texture;
    bloomUpMat.uniforms.tLower.value = bloomUpMips[1].texture;
    bloomUpMat.uniforms.uTexelSize.value.set(1 / bloomUpMips[1].width, 1 / bloomUpMips[1].height);
    renderFullscreen(bloomUpMat, bloomUpMips[0]);
    if (perf) perf.endPass('Bloom');

    // --- Pass 4: Obsidian Dark Cupertino Studio Grade ---
    if (perf) perf.beginPass('Grade');
    renderFullscreen(gradeMat, gradeRT);
    if (perf) perf.endPass('Grade');

    // --- Pass 5: Luma FXAA + Micro-Unsharp + 1/255 Dither to Screen ---
    if (perf) perf.beginPass('FXAA');
    renderFullscreen(fxaaMat, null);
    if (perf) perf.endPass('FXAA');

    renderer.autoClear = prevAutoClear;
    renderer.info.autoReset = prevAutoReset;
  }

  function getFlags() {
    return { ...flagsObj };
  }

  function dispose() {
    sceneRT.dispose();
    depthTexture.dispose();
    ssaoRT.dispose();
    ssaoBlurTempRT.dispose();
    ssaoBlurOutRT.dispose();
    for (let i = 0; i < bloomMips.length; i++) bloomMips[i].dispose();
    for (let i = 0; i < bloomUpMips.length; i++) bloomUpMips[i].dispose();
    gradeRT.dispose();
    ssaoMat.dispose();
    ssaoBlurMat.dispose();
    bloomDownMat.dispose();
    bloomUpMat.dispose();
    gradeMat.dispose();
    fxaaMat.dispose();
    fsGeo.dispose();
  }

  syncGradingParams();

  return {
    resize,
    setTheme,
    setBulletTime,
    setFireworkBloom,
    render,
    getFlags,
    dispose,
  };
}
