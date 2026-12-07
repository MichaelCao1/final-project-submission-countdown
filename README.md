# Final Project Submission 倒计时

A zero-dependency, single-file Cupertino Liquid Glass countdown experience counting down to **23:59** today — complete with a shimmering Agent Harness title, leftward-flowing luminous progress bar particles, and an interactive crystal apple tree with 2D physics and split half-apple slices.

一款零依赖、单文件实现的 Cupertino 液态玻璃（Liquid Glass）风格今日 **23:59** 倒计时网页，融合流光扫掠标题、进度条反向流光粒子与可互动 2D 物理水晶苹果树（含随机切半苹果与真实碰撞弹射）。

---

## Features / 核心特性

- **Cupertino Liquid Glass Aesthetics / 液态玻璃双主题**
  - Switch seamlessly between **Obsidian Dark（深空黑）** and **Gallery Alabaster Light（星光银）** with SVG optical rim refraction, procedural horizon light ribbons, and specular Fresnel borders.
- **Agent Harness Sweeping Shimmer Title / 流光扫掠标题**
  - Directional light-sweep shimmer across `Final Project Submission`, tuned for both dark and light themes with automatic `prefers-reduced-motion` static fallback.
- **Leftward-Flowing Luminous Progress Bar / 向左流动的星尘光粒进度条**
  - Glowing star/light particles stream continuously right-to-left (`←`) out of a frosted-white leading meniscus orb inside the filled capsule, smoothly dissolving near the left edge.
- **Interactive Crystal Apple Tree & 2D Physics / 互动水晶苹果树与物理碰撞**
  - Click the bonsai glass tree to drop crystal apples (ruby, pearl silver, mint jade) onto the Liquid Glass progress bar.
  - **Random Half-Apple Splits / 随机分裂为两瓣半颗苹果**: Apples randomly split cleanly into two glossy half-apple slices (with luminous cream-frost flesh and dark-amber seed pips) either on launch or when quick-clicking a whole apple on the bar.
  - **Full Collision & 1:1 Direct Manipulation / 完整碰撞与跟手轻弹**: Whole apples (up to `45` resting) and half-apples (up to `150`, never auto-fading and never counting toward the cumulative whole-apple total) collide with the bar and with one another, and support 1:1 pointer dragging, velocity-handoff flicking, and zero accidental text selection.
  - **Synthesized Web Audio Chimes / 合成水晶音效**: Crisp Web Audio API pluck, glass tap, split snap, and clear chord tones (mutable from the top bar).

---

## Quick Start / 本地运行

Because the entire app lives in a single self-contained `index.html` with no build step or external assets:

1. **Direct Open / 直接打开**
   Open `index.html` directly in any modern Chromium, Safari, or Firefox browser.

2. **Local Static Server / 本地静态服务器**
   ```bash
   # Using Python 3
   python -m http.server 8080
   # Then visit http://127.0.0.1:8080/
   ```

3. **GitHub Pages Deployment / GitHub Pages 部署**
   Push `index.html`, `README.md`, and `LICENSE` to your repository's `main` branch and enable **Settings → Pages → Deploy from a branch (`main` / `root`)**.

---

## License / 开源协议

Released under the [MIT License](./LICENSE).
