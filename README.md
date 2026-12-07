# Final Project Submission 倒计时 (3D Cupertino Obsidian Christmas)

A cinema-grade, zero-bundler **WebGL2 3D Obsidian Dark Liquid Glass** countdown timer built with Three.js `r170` ES Modules and zero external art or audio assets — counting down to **23:59:00** today with monumental 3D sculpted typography, a high-visibility transmissive 3D Liquid Glass progress tube over a nocturnal frosted grass meadow, a glowing **3D Christmas Apple Tree**, festive **3D Christmas Gift Boxes** with confetti bursts, low-air fireworks, and a cheeky **`+1:00` → 10-second `"That's a scam. 加油继续干吧！"`** prank, plus the **Fruit Ninja Giant Apple Bullet-Time Frenzy** mode.

一款零打包、零外部资源的 **WebGL2 3D 深空黑（Obsidian Dark）液态玻璃** 今日 `23:59:00` 倒计时网页，基于 Three.js `r170` CDN ES Modules 实现，融合居中 3D 雕塑倒计时数字、高对比度折射液态玻璃进度管、夜色霜雾草坪、**3D 圣诞苹果树**、可点击/划切爆开的 **3D 圣诞礼盒（彩条 + 低空烟花 + `+1:00` 延长后 10 秒“整蛊回退”彩蛋）**，以及慢动作狂切 **「大大苹果」子弹时间连击模式**。

**Live Preview / 在线预览:** [https://michaelcao1.github.io/final-project-submission-countdown/](https://michaelcao1.github.io/final-project-submission-countdown/)

---

## Highlights / 核心特性

- **Obsidian Dark WebGL2 5-Pass HDR Optical Pipeline / 深空黑 5 通道 WebGL2 HDR 光学管线**
  - Dedicated **Obsidian Dark (`#000000`)** Cupertino studio look with startup async procedural pre-baking (`src/bake.js`): warm holiday-accented studio PMREM HDR environment, brushed anodized titanium & cut-apple flesh textures, seamless nocturnal emerald-pine meadow ground, beveled 3D SF-Pro digits, crystal apples, 3D Christmas gift boxes with satin ribbons/bows, 5-point crystal star topper, and instanced swaying grass tufts.
  - Real-time `RGBA16F` (+ probed `4× MSAA`) rendering with half-res bilateral `SSAO`, tuned 4-level Karis `Bloom` (`threshold: 1.02`, boosting dynamically for fireworks & Bullet Time), AgX filmic `Grade`, and `FXAA` + triangular dither (`src/postprocess.js`) — with zero CSS blur overhead.
- **Monumental 3D Countdown, High-Visibility Glass Tube & Nocturnal Frosted Meadow / 居中 3D 数字、高辨识玻璃进度条与夜色霜草坪**
  - Pure, clutter-free sculpted 3D Liquid Glass countdown digits (`HH:MM:SS`) floating center-stage (automatically elevated higher on portrait mobile viewports for spacious clearance above the bar, apples, tree, and fireworks).
  - High-visibility 3D Liquid Glass progress capsule (`00:00` → `23:59`): clearly defined smoked frosted sapphire-slate unfilled chamber with metallic-glass end rings & quarter ticks, deep electric-cobalt-to-cyan saturated liquid core, luminous frosted-white meniscus orb, and `120` pooled leftward-flowing (`←`) 3D starlight particles.
  - Stylized **nocturnal frosted grass meadow** fading radially into pure obsidian `#000000` with `320` GPU-instanced wind-swaying frosted grass tufts (1 draw call).
  - Sweeping light shimmer title (`Final Project Submission 倒计时`), streamlined top-right controls (`重置视角` & `音效开关`), and non-selectable pixel-projected progress labels.
- **3D Christmas Apple Tree & Christmas Gift Box Prank / 3D 圣诞苹果树与圣诞礼盒整蛊烟花**
  - **3D Christmas Apple Tree**: Three sculpted layered emerald-pine Liquid Glass canopy tiers topped with a glowing golden 3D crystal star, twinkling ruby/gold fairy-light ornaments, spiral golden garland, and 6 detachable 3D crystal apples perched on a brushed-titanium trunk & frosted plinth.
  - **Christmas Gift Box (`~16%` drop chance on tree click)**: Launches a glossy 3D gift box with bevelled lid, golden cross-ribbons, and bow onto the progress bar (up to `6` active gift boxes; never inflates the cumulative apple drop counter).
  - **Pop, Confetti, Low-Air Firework & `+1:00` `"That's a scam"` Prank**: Clicking or slicing a 3D gift box has a `72%` chance to pop open (or gives a cute rattle wiggle if it resists!):
    1. Blasts `36` colorful fluttering 3D confetti ribbons into the air.
    2. Launches a glowing mini 3D firework comet straight up into low air that bursts into a dazzling `54`-particle spherical HDR firework blossom!
    3. Instantly grants **`+1:00`** (`+60,000 ms`) to BOTH the monumental 3D countdown digits and the 3D progress bar percentage with a golden floating `+1:00` pop pill.
    4. **10 seconds later**: snaps the minute right back (`-01:00`) with a cheeky descending crystalline sting and displays the crimson-gold toast **`That's a scam. 加油继续干吧！`**!
- **Interactive Crystal Apples & Giant Apple Bullet-Time Frenzy / 3D 水晶苹果与大大苹果子弹时间**
  - **Tree Tap / 点击圣诞苹果树**: Launches whole 3D crystal apples (ruby, pearl silver, jade; capped at `24` resting on the bar) — never pre-split on drop.
  - **Rare Giant 3D Apple (`~8%`) & Long-Press Charge (`>= 380ms`)**: Hold the 3D Christmas tree to charge the golden plinth ring and launch a hero-arc Giant 3D Apple.
  - **Fruit Ninja Bullet-Time Slicing**: Swipe across an airborne Giant Apple with a glowing 3D blade ribbon to engage `0.085×` slow-motion Bullet Time (`2.4s`), rack up scaling dynamic `COMBO` hits with `10×` milestone color shifts and sub-bass shockwaves, and shatter it into `5–6` solid 3D wedges (capped cleanly at `10` sliced pieces).
  - **Quick-Tap Split**: Quick-tapping a regular resting whole apple has a chance to pop it into 2 glossy 3D half-apple slices.
- **Procedural Studio Web Audio / 合成水晶音效与 2.2s 混响**
  - Zero-asset lazy gesture-unlocked Web Audio engine (`src/audio.js`) with a master `DynamicsCompressorNode`, `2.2s` stereo `ConvolverNode` reverb, glass bounces, katana/glass slashes, milestone sub-bass punches, gift box rattle & champagne-pop chimes, rising firework whistle & crackling burst, joyful `+1:00` fanfare, and cheeky descending `"wah-wah"` scam reveal sting.

---

## Controls / 交互指南

| Action / 操作 | Desktop / 桌面端 | Mobile / 移动端 |
|---|---|---|
| Drop 3D Apple or Christmas Gift Box / 掉落苹果或圣诞礼盒 | Click the 3D Christmas apple tree on the right | Tap the 3D Christmas apple tree |
| Pop 3D Christmas Gift Box / 点开或划开圣诞礼盒 | Click or swipe across any 3D gift box | Tap or swipe across any 3D gift box |
| Charge Guaranteed Giant Apple / 蓄力召唤大大苹果 | Hold (`>= 380ms`) on the 3D tree, then release | Long-press the 3D tree, then release |
| Bullet-Time Frenzy Slicing / 子弹时间狂切 | Swipe across the airborne Giant Apple (or rapid click/swipe during slow-mo) | Swipe across the Giant Apple (or rapid tap/swipe) |
| Split Regular Apple / 轻点切半 | Quick-click a resting whole apple on the bar | Quick-tap a resting whole apple |
| Drag & Flick Apples / Gifts / 拖拽轻弹 | Drag any 3D apple, slice, or gift box and flick | Touch-drag and flick |
| Orbit & Zoom Camera / 旋转与缩放视角 | Drag empty space to orbit; scroll wheel to zoom; click `重置视角` | Drag empty space to orbit; 2-finger pinch to zoom; tap `重置视角` |

---

## Performance & Diagnostics / 性能监控参数

- **`?perf=1`**: Toggles the lightweight real-time telemetry HUD (FPS, frame ms, per-pass timings, draw calls, triangles, dynamic resolution scale, HDR/MSAA flags).
- **`?scale=0.75`**: Manually locks internal WebGL2 render scale (`0.4`–`1.5`) and disables automatic 90-frame Dynamic Resolution Scaling (DRS).

---

## Project Structure / 项目结构

```text
apple-countdown/
├── index.html                  # Zero-blur Obsidian Dark Apple HUD, toasts, Three.js r170 importmap
├── src/
│   ├── main.js                 # Bootstrap, RAF loop, +1:00/scam sync, 3D-to-2D projection, QA bridge
│   ├── countdown_math.js       # Pure JS countdown (+bonusTimeMs), gift/giant rolls, combo & physics math
│   ├── perf.js                 # 90-frame DRS + ?perf=1 / ?scale= telemetry overlay
│   ├── renderer.js             # Obsidian Dark WebGL2 studio renderer, portrait camera & lighting rig
│   ├── postprocess.js          # 5-pass HDR pipeline (Scene, SSAO, Karis Bloom, AgX Grade, FXAA)
│   ├── bake.js                 # Staged async PMREM, meadow/titanium textures & 3D gift/star/grass baking
│   ├── stage_3d.js             # Elevated 3D clock, high-vis glass bar, frosted meadow & Christmas apple tree
│   ├── apples_physics.js       # 3D apples, Giant Apple Bullet Time, gift boxes, confetti & low-air fireworks
│   └── audio.js                # Procedural Web Audio synth (apples, gifts, fireworks, +1:00 & scam sting)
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
