# Molecular Dynamics Tutorial — 3D Folio Edition

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Content: MIT](https://img.shields.io/badge/MD%20Tutorial%20Content-MIT-yellow.svg)](https://github.com/24ssuman/md-tutorial/blob/main/LICENSE)

**[Open the 3D book](https://namvt14bk.github.io/md-tutorial-folio/book-3d.html)** ·
[Module hub](https://namvt14bk.github.io/md-tutorial-folio/)

An interactive 3D book edition of
[Molecular Dynamics Tutorial for Beginners](https://github.com/24ssuman/md-tutorial)
by Suman Saha, rendered with the [Folio](https://github.com/proclus381/folio)
WebGL book engine. All 15 modules (Core Track, Water Track, and Supplements)
are typeset into a single 287-page volume. Simulations, plots, sliders,
quizzes, and Python listings run live on the 3D pages; the original HTML
modules remain available from the hub.

The application is entirely client-side. It requires a browser with WebGL2.

## Upstream projects

This repository integrates two existing open-source projects. The course
content and the book engine are the work of their respective authors.

### Course content

- Repository: [24ssuman/md-tutorial](https://github.com/24ssuman/md-tutorial)
- Author: Suman Saha
- License: MIT (`Copyright (c) 2026 Suman Saha`)
- Used here: all 15 interactive modules, derivations, figures, quizzes,
  Python listings, and the browser physics engines
  (`modules/assets/js/physics.js`, `water.js`).

### Book engine

- Repository: [proclus381/folio](https://github.com/proclus381/folio)
- Author: proclus381
- License: GPL-3.0
- Used here: the WebGL reader core (`js/`, `css/app.css`), page-turn
  geometry, paper and lighting shaders, ink annotations, loupe, and the
  PDF.js rendering pipeline.

### Bundled libraries and fonts

Three.js (MIT), PDF.js (Apache-2.0), pdf-lib (MIT), KaTeX (MIT), and the
FolioDisplay/FolioSerif fonts are vendored under `vendor/` and `fonts/`.
See [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) for the full texts.

## Integration

The original modules were written as standalone HTML pages with Plotly
charts. Making them work inside a WebGL book required an integration layer,
which is the part written for this project:

1. **HTML to PDF pipeline** (`tools/md-to-3d-book.mjs`). Node.js with
   headless Chrome/Edge over CDP typesets the 15 modules into one vector
   PDF volume. Each lesson starts on a fresh page; labs, quizzes, and
   tables are kept atomic. The tool also records normalized page
   coordinates for every lab, control strip, quiz, and code listing
   (`pages-meta.json`), which the reader uses to place live overlays.

2. **Live lab bridge** (`js/md-book-labs.js`). Each module's original
   `MD.lab()` scripts run unmodified against a Canvas2D implementation of
   the `MD` interface. Controls, quizzes, and code listings are drawn in
   the book's typesetting style and composited onto the page textures.
   No iframes or screenshots are used, and the physics code is unchanged
   from upstream.

3. **Canvas2D plot engine** (`js/md-canvas-plot.js`). A replacement for
   the subset of `Plotly.react()` the modules use: line/scatter plots,
   bar charts, heatmaps, 2.5D surfaces, annotations, and legends. Plots
   that do not change between simulation ticks are cached and blitted.

4. **Reader interaction** (`js/md-app.js`). Raycasting against the curved
   page geometry maps pointer input to controls; slider dragging is
   projected onto the page surface. Rendering is partial where possible:
   when the book is static, only the changed region of the page texture
   is redrawn. Labs outside the visible page window are paused and their
   textures released.

## Use of AI

The integration code in this repository was written with AI assistance
(Antigravity and Muse), including the conversion pipeline, the lab bridge,
the plot engine, and subsequent bug fixes. The course content, physics
simulations, and book engine come from the upstream repositories above.
Changes to upstream material are limited to typesetting and presentation;
the scientific content is unmodified.

## Running locally

No `npm install` is needed, only Node.js:

```bash
node server.js
# Module hub:  http://127.0.0.1:8766/index.html
# 3D book:     http://127.0.0.1:8766/book-3d.html
```

Rebuilding the PDF volume requires Chrome or Edge:

```bash
# All 15 modules
node tools/md-to-3d-book.mjs --all

# A single module
node tools/md-to-3d-book.mjs modules/01-intro.html
```

## License

Because this project incorporates Folio under the GNU General Public
License v3.0, the combined distribution is licensed under **GPL-3.0**
(see [`LICENSE`](LICENSE)).

Component licenses remain as upstream:

- Course modules and simulations (`modules/`): MIT, Copyright (c) 2026
  Suman Saha. See [`modules/LICENSE`](modules/LICENSE).
- Folio book engine (`js/` core, `css/app.css`, book assets): GPL-3.0.
- Bundled libraries and fonts: see
  [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
- Integration code (`tools/md-to-3d-book.mjs`, `js/md-app.js`,
  `js/md-book-labs.js`, `js/md-canvas-plot.js`): MIT-licensed on its own,
  distributed under GPL-3.0 as part of this combined work.
