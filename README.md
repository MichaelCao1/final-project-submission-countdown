# Final Project Submission 倒计时 (3D Cupertino Liquid Glass)

A cinema-grade, zero-bundler **WebGL2 3D Cupertino Liquid Glass** countdown timer built with Three.js `r170` ES Modules and zero external art or audio assets — counting down to **23:59:00** today with sculpted 3D typography, a refractive 3D Liquid Glass progress capsule, an interactive 3D miniature crystal apple tree, and a **Fruit Ninja Giant Apple Bullet-Time Frenzy** mode.

一款零打包、零外部资源的 **WebGL2 3D Cupertino 液态玻璃** 今日 `23:59:00` 倒计时网页，基于 Three.js `r170` CDN ES Modules 实现，融合 3D 雕塑倒计时数字、真实折射液态玻璃进度条、3D 迷你水晶苹果树，以及可触发慢动作狂切的 **「大大苹果」子弹时间连击模式**。

**Live Preview / 在线预览:** [https://michaelcao1.github.io/final-project-submission-countdown/](https://michaelcao1.github.io/final-project-submission-countdown/)

---

## Highlights / 核心特性

- **Cinema-Grade WebGL2 5-Pass HDR Optical Pipeline / 5 通道 WebGL2 HDR 光学管线**
  - Startup async procedural pre-baking (`src/bake.js`) generates dual Obsidian Dark & Gallery Alabaster PMREM studio environments, brushed anodized titanium normal/roughness maps, cut-apple flesh textures with seed pips, smooth beveled 3D SF-Pro-inspired digits, and sculpted Lathe/wedge crystal apple geometries.
  - Real-time `RGBA16F` (+ probed MSAA) rendering with half-res bilateral `SSAO`, 4-level Karis `Bloom`, AgX/ACES filmic `Grade` with Bullet-Time focus grading & milestone impact flashes, and `FXAA` + triangular dither (`src/postprocess.js`).
  - Dual Apple Cupertino Studio themes: **Obsidian Dark（深空黑）** and **Gallery Alabaster Light（星光银）** with zero CSS blur overhead so WebGL2 maintains silky 60fps.
- **Full 3D Stage & Leftward-Flowing Luminous Particles / 3D 舞台与向左流光星尘**
  - Sculpted 3D Liquid Glass countdown digits (`HH:MM:SS`) with micro spring-lift animation on tick.
  - Thick-walled transmissive 3D Liquid Glass progress capsule with an inner glowing liquid core, frosted-white 3D meniscus orb, and 120 pooled 3D starlight particles flowing right-to-left (`←`).
  - Shimmering Agent Harness sweeping-light title (`Final Project Submission 倒计时`) and pixel-projected, non-selectable HUD stage labels aligned directly to the 3D capsule on desktop and `390×844` mobile.
- **Interactive 3D Crystal Apple Tree & Giant Apple Bullet-Time Frenzy / 3D 水晶苹果树与大大苹果子弹时间**
  - **Tree Tap / 点击苹果树**: Always launches a gleaming whole 3D crystal apple (ruby, pearl silver, or jade; up to `24` resting on the bar) with full 3D physics, bounce cushion ripples, and projected bar caustics.
  - **Rare Giant 3D Apple & Long-Press Charge / 稀有「大大苹果」与长按蓄力**: Low `8%` random chance on click — or **long-press the 3D tree (`>= 380ms`)** to charge the golden plinth ring and guarantee a Giant 3D Apple launch in a high hero arc.
  - **Fruit Ninja Bullet-Time Speed-Slicing / 子弹时间狂切连击**: Swipe across an airborne Giant Apple (or rapidly tap/swipe once engaged) with a glowing 3D light-blade ribbon to engage slow-motion Bullet Time (`2.4s`, `0.085×` world speed). Every slash scales up the floating dynamic Combo HUD (`COMBO`), shifts color tiers every `10` hits (`10, 20, 30, 40+`) with a **heavy sub-bass + shockwave milestone punch**, and culminates in a glorious crystal shatter into `5–6` hefty 3D apple wedges (capped cleanly at `10` sliced pieces, never inflating the cumulative drop count).
  - **Quick-Tap Split / 轻点切半**: Quick-tapping a regular resting whole apple has a chance to pop it cleanly into 2 glossy 3D half-apple slices showing creamy apple flesh and amber seeds.
- **Synthesized 3D Studio Web Audio / 合成水晶音效与 2.2s 混响**
  - Lazy gesture-unlocked Web Audio engine (`src/audio.js`) with a master `DynamicsCompressorNode`, synthesized `2.2s` stereo `ConvolverNode` studio reverb, pentatonic crystal bounces, slow-motion dive whoosh, combo-pitched katana/glass slashes, heavy milestone sub-bass impacts, and cascading shatter chimes.

---

## Controls / 交互指南

| Action / 操作 | Desktop / 桌面端 | Mobile / 移动端 |
|---|---|---|
| Drop 3D Crystal Apple / 掉落 3D 苹果 | Click the 3D apple tree on the right | Tap the 3D apple tree |
| Charge Guaranteed Giant Apple / 蓄力召唤大大苹果 | Hold (`>= 380ms`) on the 3D tree, then release | Long-press the 3D tree, then release |
| Bullet-Time Frenzy Slicing / 子弹时间狂切 | Drag/swipe across the airborne Giant Apple (or rapid click/swipe during slow-mo) | Swipe across the Giant Apple (or rapid tap/swipe) |
| Split Regular Apple / 轻点切半 | Quick-click a resting whole apple on the bar | Quick-tap a resting whole apple |
| Drag & Flick Apples / 拖拽轻弹苹果 | Drag any 3D apple or slice and flick | Touch-drag and flick |
| Orbit & Zoom Camera / 旋转与缩放视角 | Drag empty space to orbit; scroll wheel to zoom; click `重置视角` to recenter | Drag empty space to orbit; 2-finger pinch to zoom; tap `重置视角` |

---

## Performance & Diagnostics / 性能监控参数

- **`?perf=1`**: Toggles the lightweight real-time telemetry HUD (FPS, frame ms, per-pass timings, draw calls, triangles, dynamic resolution scale, HDR/MSAA flags).
- **`?scale=0.75`**: Manually locks internal WebGL2 render scale (`0.4`–`1.5`) and disables automatic 90-frame Dynamic Resolution Scaling (DRS).

---

## Project Structure / 项目结构

```text
apple-countdown/
├── index.html                  # Zero-blur Apple HUD, Three.js r170 importmap, loading overlay
├── src/
│   ├── main.js                 # Bootstrap, RAF loop, 3D-to-2D HUD projection, QA debug bridge
│   ├── countdown_math.js       # Pure JS countdown, combo tiers, eviction & launch physics math
│   ├── perf.js                 # 90-frame DRS + ?perf=1 / ?scale= telemetry overlay
│   ├── renderer.js             # WebGL2 studio renderer, responsive camera, Cupertino lighting rig
│   ├── postprocess.js          # 5-pass HDR pipeline (Scene, SSAO, Karis Bloom, Grade, FXAA)
│   ├── bake.js                 # Staged async PMREM, titanium/flesh textures & 3D geometry baking
│   ├── stage_3d.js             # 3D Liquid Glass clock, progress capsule, 120 particles & 3D tree
│   ├── apples_physics.js       # 3D rigid-body apples, Giant Apple Bullet-Time blade & interactions
│   └── audio.js                # Web Audio crystal synth + 2.2s procedural stereo ConvolverNode
├── tests/
│   └── countdown_math.test.mjs # Built-in Node unit tests (`node --test`)
├── README.md
└── LICENSE
```

---

## Local Development & Tests / 本地运行与测试

No bundler or `npm install` is required — serve the directory over any static HTTP server:

```bash
# Serve locally
python -m http.server 8080
# Open http://127.0.0.1:8080/

# Run pure-logic unit tests (Node 18+)
node --test tests/countdown_math.test.mjs
```

---

## License / 开源协议

Released under the [MIT License](./LICENSE).
