# Molecular Dynamics Tutorial — 3D Folio Interactive Book

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Content: MIT](https://img.shields.io/badge/MD%20Tutorial%20Content-MIT-yellow.svg)](https://github.com/24ssuman/md-tutorial/blob/main/LICENSE)
[![Live 3D Book](https://img.shields.io/badge/Live%20Demo-Open%203D%20Book-1b3b5a.svg)](https://namvt14bk.github.io/md-tutorial-folio/book-3d.html)

**[▶ Open the Live 3D Book](https://namvt14bk.github.io/md-tutorial-folio/book-3d.html)** · [Course Module Hub](https://namvt14bk.github.io/md-tutorial-folio/)

An interactive 3D hardcover book edition of **[Molecular Dynamics Tutorial for Beginners](https://github.com/24ssuman/md-tutorial)** powered by the **[Folio](https://github.com/proclus381/folio)** WebGL 3D book engine. All 15 course modules (Core Track, Water Track, and Supplements) are typeset into a single unified 3D volume where simulations, plots, sliders, quizzes, and Python listings run live directly on the curved 3D pages in your browser.

---

## 🎯 Project Goal

- **Tactile reading meets live simulation:** Deliver the feel of a physical hardcover textbook (3D curved page turns, room lighting, paper textures, pen/highlighter annotations, reading loupe) while keeping every interactive simulation, plot, slider, and quiz fully alive directly on the printed page.
- **Faithful to the original course:** Preserve the complete scientific narrative, derivations, physics engines, quizzes, and Python code from the original tutorial (with the original HTML modules still accessible side by side).
- **100% client-side & zero-dependency runtime:** Runs locally in any modern browser with no backend required.

---

## 🔗 Upstream Repositories & Attribution

This repository is an integration of **two independent open-source projects**. Full credit for the course content and the 3D book engine belongs to their original authors:

### 1. Course Content & Physics Simulations
- **Repository:** [24ssuman/md-tutorial](https://github.com/24ssuman/md-tutorial) ([Course Website](https://24ssuman.github.io/md-tutorial/interactive/01-intro.html))
- **Author:** **Suman Saha**
- **License:** **MIT License** (`Copyright (c) 2026 Suman Saha`)
- **What is used:** All 15 interactive modules (Core Track Modules 1–8, Water Track Modules 9–12, Supplements S1–S3), mathematical derivations, figures, quizzes, Python listings, and browser physics/water engines (`modules/assets/js/physics.js`, `water.js`).

### 2. 3D WebGL Book Engine
- **Repository:** [proclus381/folio](https://github.com/proclus381/folio) ([Live App](https://proclus381.github.io/folio))
- **Author:** **proclus381**
- **License:** **GNU General Public License v3.0 (GPL-3.0)**
- **What is used:** The WebGL 3D book reader core (`js/` engine modules, `css/app.css`, binding/paper/lighting shaders, curved page-turn physics, ink annotations, magnifying loupe, and PDF.js rendering pipeline).

### 3. Third-Party Libraries & Fonts (`vendor/`, `fonts/`)
- **Three.js** — MIT License (`vendor/three/LICENSE`)
- **PDF.js** — Apache-2.0 License (`vendor/pdfjs/LICENSE`)
- **pdf-lib** — MIT License (`vendor/pdf-lib/LICENSE.md`)
- **KaTeX** — MIT License (`vendor/katex/LICENSE`)
- **FolioDisplay / FolioSerif fonts** — `fonts/LICENSE-FolioDisplay.txt`, `fonts/LICENSE-FolioSerif.txt`

Full copyright notices and license texts are collected in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).

---

## 🧩 What Was Combined from Both Repositories

Rather than embedding iframes or static screenshots, this project builds a **two-way integration layer** bridging `md-tutorial` and `folio`:

1. **Offline HTML → 3D Vector PDF Pipeline (`tools/md-to-3d-book.mjs`):**
   - Uses Node.js + headless Chrome/Edge via CDP (100% offline, replacing CDN KaTeX with local `vendor/katex`).
   - Typesets all 15 modules into **one unified 241-page vector volume** (`1024×1325` @ 2× DPR), starting each Lesson (Lesson 2+) on a fresh page while keeping labs, quizzes, and tables atomic.
   - Measures and exports normalized `[0..1]` page coordinates (`pages-meta.json`) for every lab stage, control strip, quiz box, and Python listing hotspot, along with hierarchical outlines (`book-meta.json`, `assets/md/volumes-meta.json`).

2. **Live Lab Bridge on 3D Page Textures (`js/md-book-labs.js`):**
   - Executes each module's original `MD.lab()` scripts verbatim against a Canvas2D-backed `MD` shim — no rewriting of individual physics labs.
   - Renders printed-paper-style controls (Play/Pause/Reset buttons, sliders, checkboxes, select cyclers), interactive quiz strips (with LaTeX-to-Unicode conversion), and a syntax-highlighted modal for viewing/copying Python listings.
   - Streams live updates straight to Folio's WebGL page textures via `gl.texSubImage2D` using pooled offscreen upload buffers to avoid per-frame GC churn.

3. **Lightweight Canvas2D Plot Engine (`js/md-canvas-plot.js`):**
   - Drop-in replacement for `Plotly.react()` inside 3D Book Mode (~sub-2ms/frame), supporting scatter/line plots, bar charts, `ImageData`-accelerated heatmaps/contours, 2.5D surfaces, shapes, annotations, and legends.
   - Combined with **per-panel plot & readout caching** so unchanged plots are blitted from cache rather than redrawn on every simulation tick.

4. **3D Interaction & WebGL Performance Layer (`js/md-app.js`):**
   - **Curved-page 3D UV raycasting** for buttons, quizzes, and code hotspots, plus **O(1) pre-projected slider dragging** (`buildTrackProjector`) coalesced per animation frame via `app.onBeforeFrameRender`.
   - **Scissor-Rect Partial WebGL Rendering (`app._partialRect`):** Redraws only the updated lab/control bounding box when the book is static instead of full-scene redraws.
   - **Direct WebGL Fast-Nav:** Smooth Ctrl+Wheel zoom and drag-pan with dynamic DPR while pausing simulation ticks during camera navigation.
   - **VRAM/RAM Management (`pruneOffscreenPages`):** Automatically pauses offscreen labs and disposes WebGL textures/canvases outside the active page window.

---

## 🤖 Role of AI

**Antigravity (Google DeepMind)** and **Muse (Meta)** were used throughout the integration work — helping write and refine the HTML-to-PDF conversion pipeline (`tools/md-to-3d-book.mjs`), the Canvas2D lab bridge and plotting shim (`js/md-book-labs.js`, `js/md-canvas-plot.js`), WebGL performance optimizations (`js/md-app.js`), and bug fixes along the way.

All underlying course content, physics simulations, and the 3D book engine come from their respective upstream repositories ([`24ssuman/md-tutorial`](https://github.com/24ssuman/md-tutorial) and [`proclus381/folio`](https://github.com/proclus381/folio)).

---

## 🚀 Running Locally & Rebuilding PDFs

No `npm install` needed — only Node.js:

```bash
# Start local static server (default: http://127.0.0.1:8766)
node server.js
```

Then open in your browser:
- Module hub: `http://127.0.0.1:8766/index.html`
- Unified 3D book: `http://127.0.0.1:8766/book-3d.html`

### Rebuild PDFs from HTML modules (requires Chrome or Edge)

```bash
# Rebuild all 15 modules
node tools/md-to-3d-book.mjs --all

# Or rebuild a single module
node tools/md-to-3d-book.mjs modules/01-intro.html
```

---

## 📄 License

Because this combined project incorporates **[proclus381/folio](https://github.com/proclus381/folio)** under the **GNU General Public License v3.0 (GPL-3.0)**, the combined distribution as a whole is licensed under **GPL-3.0**.

Original licenses and copyright notices of all incorporated components remain intact:
- **Course modules & MD simulations (`modules/`):** MIT License — Copyright (c) 2026 Suman Saha ([24ssuman/md-tutorial](https://github.com/24ssuman/md-tutorial)), [`modules/LICENSE`](modules/LICENSE), GPL-3.0 compatible.
- **Folio 3D book engine (`js/` Folio core, `css/app.css`, book assets):** GNU General Public License v3.0 — [proclus381/folio](https://github.com/proclus381/folio), [`LICENSE`](LICENSE).
- **Vendor libraries & fonts (`vendor/`, `fonts/`):** Three.js (MIT), PDF.js (Apache-2.0, GPL-3.0 compatible), pdf-lib (MIT), KaTeX (MIT), FolioDisplay & FolioSerif (see [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)).
- **Integration code written for this project (`tools/md-to-3d-book.mjs`, `js/md-app.js`, `js/md-book-labs.js`, `js/md-canvas-plot.js`):** MIT-licensed standalone and distributed under GPL-3.0 as part of this combined work.
