// Universal 3D Book Lab Bridge for MD Tutorial modules (modules/*.html)
// Executes each module's original MD.lab() scripts verbatim against a
// Canvas2D-backed MD shim (powered by md-canvas-plot.js), composites
// multi-panel stages (canvas + plot + readouts), renders paper-style controls
// (buttons, sliders, checkboxes, select cyclers), quizzes, and code hotspots,
// and uploads sub-rectangles straight to Folio 3D's WebGL page textures.

import { renderPlotlyToCanvas } from './md-canvas-plot.js';

const MODULE_COLORS = {
  s1: '#1d4ed8', s2: '#c2410c', s3: '#0f766e', s4: '#7c3aed',
  s5: '#b45309', s6: '#be123c', s7: '#0369a1', s8: '#475569',
  ink: '#1a1917', 'ink-2': '#334155', 'ink-3': '#64748b',
  accent: '#1b3b5a', grid: 'rgba(40,34,26,0.10)', axis: '#44403c',
  good: '#166534', warn: '#b45309', serious: '#c2410c', critical: '#b91c1c',
  surface: '#ffffff', 'surface-2': '#f8fafc',
  '--s1': '#1d4ed8', '--s2': '#c2410c', '--s3': '#0f766e', '--s4': '#7c3aed',
  '--s5': '#b45309', '--s6': '#be123c', '--s7': '#0369a1', '--s8': '#475569',
  '--ink': '#1a1917', '--ink-2': '#334155', '--ink-3': '#64748b',
  '--accent': '#1b3b5a', '--grid': 'rgba(40,34,26,0.10)', '--axis': '#44403c',
  '--good': '#166534', '--good-ink': '#166534', '--warn': '#b45309',
  '--serious': '#c2410c', '--critical': '#b91c1c',
  '--surface': '#ffffff', '--surface-2': '#f8fafc',
  '--border': '#cbd5e1', '--border-strong': '#94a3b8',
};

const SUB_MAP = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ',
  'n': 'ₙ', 'o': 'ₒ', 'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ', 'v': 'ᵥ', 'x': 'ₓ',
};
const SUP_MAP = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ',
};
const toSub = (s) => ([...s].every((c) => SUB_MAP[c]) ? [...s].map((c) => SUB_MAP[c]).join('') : `_${s}`);
const toSup = (s) => ([...s].every((c) => SUP_MAP[c]) ? [...s].map((c) => SUP_MAP[c]).join('') : `^${s}`);

const LATEX_GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ',
  varepsilon: 'ε', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', Theta: 'Θ',
  kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', Pi: 'Π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ', tau: 'τ',
  phi: 'φ', varphi: 'φ', Phi: 'Φ', chi: 'χ', psi: 'ψ', omega: 'ω', Omega: 'Ω',
  Gamma: 'Γ', hbar: 'ħ', ell: 'ℓ', AA: 'Å',
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftrightarrow: '⇔',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', sim: '∼', propto: '∝', infty: '∞',
  ll: '≪', gg: '≫', gtrsim: '≳', lesssim: '≲', nabla: '∇', partial: '∂', oint: '∮', int: '∫', sum: 'Σ',
  langle: '⟨', rangle: '⟩', cos: 'cos', sin: 'sin', tan: 'tan', ln: 'ln', log: 'log', exp: 'exp',
  min: 'min', max: 'max', round: 'round',
};

function latexToUnicode(raw) {
  if (!raw) return '';
  let s = String(raw);
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, '$1')
       .replace(/\$([^$]+?)\$/g, '$1')
       .replace(/\\\(([\s\S]*?)\\\)/g, '$1')
       .replace(/\\\[([\s\S]*?)\\\]/g, '$1');
  // Unwrap text/font/operator commands (nested up to 3 levels)
  for (let k = 0; k < 3; k++) {
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|mathcal|boldsymbol|textrm|textit)\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\(?:left|right)\s*([()[\]|{}])/g, '$1');
  }
  s = s.replace(/\\left|\\right/g, '');
  // Fractions (braced and single-digit unbraced like \tfrac12)
  const fmtFrac = (a, b) => {
    const key = `${a.trim()}/${b.trim()}`;
    if (key === '1/2') return '½';
    if (key === '1/3') return '⅓';
    if (key === '1/4') return '¼';
    if (key === '3/4') return '¾';
    return `${a.trim()}/${b.trim()}`;
  };
  s = s.replace(/\\d?t?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a, b) => fmtFrac(a, b));
  s = s.replace(/\\d?t?frac([0-9])([0-9])/g, (_, a, b) => fmtFrac(a, b));
  // Square roots & accents
  s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_, a) => `√(${a.trim()})`);
  s = s.replace(/\\(?:bar|overline)\{([^{}]+)\}/g, (_, a) => `${a.trim()}\u0304`);
  s = s.replace(/\\dot\{([^{}]+)\}/g, (_, a) => `${a.trim()}\u0307`);
  s = s.replace(/\\ddot\{([^{}]+)\}/g, (_, a) => `${a.trim()}\u0308`);
  s = s.replace(/\\vec\{([^{}]+)\}/g, (_, a) => `${a.trim()}\u20d7`);
  s = s.replace(/\\hat\{([^{}]+)\}/g, (_, a) => `${a.trim()}\u0302`);
  // Degrees before general superscripts
  s = s.replace(/\^\s*\{\s*\\circ\s*\}/g, '°').replace(/\^\s*\\circ/g, '°').replace(/\\circ/g, '°');
  // Greek letters & math symbols
  s = s.replace(/\\([A-Za-z]+)/g, (m, cmd) => (cmd in LATEX_GREEK ? LATEX_GREEK[cmd] : m));
  // Spacing & escaped punctuation
  s = s.replace(/\\[,;!:\s]+/g, ' ').replace(/\\quad|\\qquad/g, ' ').replace(/\\%/g, '%').replace(/\\_/g, '_');
  // Subscripts & superscripts
  s = s.replace(/_\{([^{}]+)\}/g, (_, g) => toSub(g.trim()));
  s = s.replace(/\^\{([^{}]+)\}/g, (_, g) => toSup(g.trim()));
  s = s.replace(/_([0-9aehijklmnoprstuvx+\-=()])/g, (_, c) => SUB_MAP[c] || `_${c}`);
  s = s.replace(/\^([0-9ni+\-=()])/g, (_, c) => SUP_MAP[c] || `^${c}`);
  s = s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  return s;
}

function stripHtml(s) {
  if (!s) return '';
  const cleaned = String(s)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<sub>(.*?)<\/sub>/gi, (_, g) => toSub(g.replace(/<[^>]+>/g, '')))
    .replace(/<sup>(.*?)<\/sup>/gi, (_, g) => toSup(g.replace(/<[^>]+>/g, '')))
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&minus;/g, '−').replace(/&times;/g, '×')
    .replace(/&deg;/g, '°').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  return latexToUnicode(cleaned);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-md-src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.dataset.mdSrc = src;
    s.onload = () => resolve();
    s.onerror = (e) => reject(e);
    document.head.appendChild(s);
  });
}

function alphaColor(c, a) {
  const col = MODULE_COLORS[c] || c;
  const m = /^#([0-9a-f]{6})$/i.exec(col);
  if (!m) return col;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function createMdBookLabBridge({ onUploadSubCanvas, onWakeLoop, onToast, onOpenCode, onNavigateChapter }) {
  const chapterLoads = new Map();
  const chapters = new Map(); // chId -> { labsById, quizzesById, codeSnippetsById }
  const pageLabs = new Map(); // globalPage -> Array<rec>
  const pageQuizzes = new Map(); // globalPage -> Array<qRec>
  const pageCodes = new Map(); // globalPage -> Array<{ rect, snippet, pageW, pageH }>
  const pageCopies = new Map(); // globalPage -> Array<cRec>
  const pageNavs = new Map(); // globalPage -> Array<nRec>
  const uploadBufs = new Map(); // tag -> reusable offscreen canvas
  let engineReady = null;

  async function ensureEngine() {
    if (!engineReady) {
      engineReady = (async () => {
        window.MD = window.MD || {};
        await loadScriptOnce('modules/assets/js/physics.js');
        await loadScriptOnce('modules/assets/js/water.js');
      })();
    }
    return engineReady;
  }

  function releaseUploadBuf(tag) {
    const buf = uploadBufs.get(tag);
    if (buf) {
      buf.width = 1;
      buf.height = 1;
      uploadBufs.delete(tag);
    }
  }

  function uploadScaled(globalPage, pageW, pageH, rect, srcCanvas, tag, keepAspect = false) {
    if (!globalPage || !rect || !srcCanvas || !pageW || !pageH) return;
    const pxX = Math.round(rect.x * pageW);
    const pxY = Math.round(rect.y * pageH);
    const pxW = Math.max(1, Math.round(rect.w * pageW));
    const pxH = Math.max(1, Math.round(rect.h * pageH));
    let buf = uploadBufs.get(tag);
    if (!buf) {
      buf = document.createElement('canvas');
      uploadBufs.set(tag, buf);
    }
    if (buf.width !== pxW || buf.height !== pxH) {
      buf.width = pxW;
      buf.height = pxH;
    }
    const bctx = buf.getContext('2d');
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(0, 0, pxW, pxH);
    if (keepAspect) {
      const s = Math.min(pxW / (srcCanvas.width || 1), pxH / (srcCanvas.height || 1));
      const dw = Math.round(srcCanvas.width * s);
      const dh = Math.round(srcCanvas.height * s);
      bctx.drawImage(srcCanvas, Math.round((pxW - dw) / 2), Math.round((pxH - dh) / 2), dw, dh);
    } else {
      bctx.drawImage(srcCanvas, 0, 0, pxW, pxH);
    }
    onUploadSubCanvas(globalPage, pxX, pxY, buf, tag);
  }

  function compositeStage(rec) {
    if (!rec.stageCanvas) return;
    const w = rec.stageCanvas.width;
    const h = rec.stageCanvas.height;
    const ctx = rec.stageCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const visualPanels = rec.panelOrder.filter((pn) => pn.kind === 'canvas' || pn.kind === 'plot');
    const readoutPanels = rec.panelOrder.filter((pn) => pn.kind === 'readouts');
    const roItemsAll = [];
    for (const pn of readoutPanels) {
      for (const it of (rec.readoutData.get(pn.id) || [])) roItemsAll.push(it);
    }
    const roShown = roItemsAll.slice(0, 6);
    const roLongVal = roShown.some((it) => stripHtml(it.v).length > 22);
    const roTwoRows = roShown.length >= 6 || (roShown.length >= 4 && roLongVal);
    const roCols = roTwoRows ? Math.ceil(roShown.length / 2) : Math.max(1, roShown.length);
    const roRows = roTwoRows ? 2 : 1;
    const roH = readoutPanels.length ? (roTwoRows ? 106 : 68) : 0;
    const areaH = h - roH;

    if (visualPanels.length > 0) {
      const nV = visualPanels.length;
      const cols = rec.cols > 0 ? Math.min(nV, rec.cols) : (nV === 1 ? 1 : nV === 2 ? 2 : nV === 4 ? 2 : 3);
      // Build explicit rows honoring pn.span === true (so MD09-L2 & MD08-L2 keep exact 2-row original layout!)
      const gridRows = [];
      let curRow = [];
      for (const pn of visualPanels) {
        if (pn.span && cols > 1) {
          if (curRow.length) { gridRows.push(curRow); curRow = []; }
          gridRows.push([{ pn, span: cols }]);
        } else {
          curRow.push({ pn, span: 1 });
          if (curRow.length >= cols) { gridRows.push(curRow); curRow = []; }
        }
      }
      if (curRow.length) gridRows.push(curRow);

      const cellW = w / cols;
      const cellH = areaH / Math.max(1, gridRows.length);

      gridRows.forEach((rowItems, r) => {
        // Center partial rows horizontally instead of stretching awkwardly (fixes MD05-L3!)
        const usedCols = rowItems.reduce((s, it) => s + it.span, 0);
        const startOffsetX = usedCols < cols ? ((cols - usedCols) * cellW) / 2 : 0;
        let colCursor = 0;

        rowItems.forEach((item) => {
          const pn = item.pn;
          const x0 = Math.round(startOffsetX + colCursor * cellW);
          const y0 = Math.round(r * cellH);
          const cw = Math.round(cellW * item.span);
          const ch = Math.round(cellH);
          colCursor += item.span;

          if (pn.kind === 'canvas') {
            const src = rec.subCanvases.get(pn.id);
            if (src && src.width && src.height) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(x0, y0, cw, ch);
              let crop = rec.cropBoxes.get(pn.id);
              if (!crop) {
                let sx = 0, sy = 0, sw = src.width, sh = src.height;
                // Keep symmetric multi-column drawings (like MD vs MC) uncropped so the center divider stays dead-center!
                if (rec.labId !== 'lab-md-vs-mc') {
                  try {
                    const sctx = src.getContext('2d', { willReadFrequently: true });
                    const data = sctx.getImageData(0, 0, src.width, src.height).data;
                    let minX = src.width, minY = src.height, maxX = -1, maxY = -1;
                    for (let yy = 0; yy < src.height; yy += 2) {
                      for (let xx = 0; xx < src.width; xx += 2) {
                        const i = (yy * src.width + xx) * 4;
                        if (data[i + 3] > 20 && (data[i] < 246 || data[i + 1] < 246 || data[i + 2] < 246)) {
                          if (xx < minX) minX = xx;
                          if (xx > maxX) maxX = xx;
                          if (yy < minY) minY = yy;
                          if (yy > maxY) maxY = yy;
                        }
                      }
                    }
                    if (maxX > minX + 16 && maxY > minY + 16) {
                      const m = 20;
                      sx = Math.max(0, minX - m);
                      sy = Math.max(0, minY - m);
                      sw = Math.min(src.width - sx, maxX - minX + m * 2);
                      sh = Math.min(src.height - sy, maxY - minY + m * 2);
                    }
                  } catch {}
                }
                crop = { sx, sy, sw, sh };
                rec.cropBoxes.set(pn.id, crop);
              }
              const pad = rec.labId === 'lab-md-vs-mc' ? 6 : 10;
              const s = Math.min((cw - pad * 2) / crop.sw, (ch - pad * 2) / crop.sh);
              const dw = Math.round(crop.sw * s);
              const dh = Math.round(crop.sh * s);
              ctx.drawImage(
                src,
                crop.sx, crop.sy, crop.sw, crop.sh,
                x0 + Math.round((cw - dw) / 2), y0 + Math.round((ch - dh) / 2), dw, dh
              );
            }
          } else if (pn.kind === 'plot') {
            const pData = rec.plotData.get(pn.id);
            if (pData) {
              let pCache = rec.plotCanvases.get(pn.id);
              const needRedraw = rec.dirtyPlots.has(pn.id) || !pCache || pCache.w !== cw || pCache.h !== ch;
              if (needRedraw) {
                if (!pCache) {
                  pCache = { canvas: document.createElement('canvas'), w: 0, h: 0 };
                  rec.plotCanvases.set(pn.id, pCache);
                }
                if (pCache.w !== cw || pCache.h !== ch) {
                  pCache.canvas.width = cw;
                  pCache.canvas.height = ch;
                  pCache.w = cw;
                  pCache.h = ch;
                }
                try {
                  renderPlotlyToCanvas(pCache.canvas.getContext('2d'), 0, 0, cw, ch, pData.traces, pData.layout);
                } catch (err) {
                  console.warn('[MdPlot]', rec.labId, pn.id, err);
                }
                rec.dirtyPlots.delete(pn.id);
              }
              ctx.drawImage(pCache.canvas, x0, y0);
            }
          }

          if (colCursor - item.span > 0) {
            ctx.strokeStyle = '#d6d3cb';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(x0, y0 + 8);
            ctx.lineTo(x0, y0 + ch - 8);
            ctx.stroke();
          }
          if (r > 0) {
            ctx.strokeStyle = '#d6d3cb';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(x0 + 8, y0);
            ctx.lineTo(x0 + cw - 8, y0);
            ctx.stroke();
          }
        });
      });
    }

    if (roH > 0) {
      const needRoRedraw = rec.dirtyReadouts || !rec.readoutCanvas || rec.readoutCanvas.width !== w || rec.readoutCanvas.height !== roH;
      if (needRoRedraw) {
        if (!rec.readoutCanvas) rec.readoutCanvas = document.createElement('canvas');
        if (rec.readoutCanvas.width !== w || rec.readoutCanvas.height !== roH) {
          rec.readoutCanvas.width = w;
          rec.readoutCanvas.height = roH;
        }
        const rctx = rec.readoutCanvas.getContext('2d');
        rctx.fillStyle = '#f4f1ea';
        rctx.fillRect(0, 0, w, roH);
        rctx.strokeStyle = '#cbd5e1';
        rctx.lineWidth = 1.5;
        rctx.beginPath();
        rctx.moveTo(0, 0.75);
        rctx.lineTo(w, 0.75);
        rctx.stroke();

        if (roShown.length) {
          const padX = 18;
          const innerW = w - padX * 2;
          const colW = innerW / roCols;
          const rowH = roH / roRows;
          const kFont = roTwoRows ? '600 14.5px system-ui, sans-serif' : '600 16px system-ui, sans-serif';
          const vFont = roTwoRows ? '700 20px ui-monospace, Menlo, Consolas, monospace' : '700 22px ui-monospace, Menlo, Consolas, monospace';

          // Subtle horizontal divider between readout rows when 2-row grid is active
          if (roRows === 2) {
            rctx.strokeStyle = 'rgba(148,163,184,0.38)';
            rctx.lineWidth = 1;
            rctx.beginPath();
            rctx.moveTo(padX, rowH);
            rctx.lineTo(w - padX, rowH);
            rctx.stroke();
          }

          roShown.forEach((it, idx) => {
            const c = idx % roCols;
            const r = Math.floor(idx / roCols);
            const sx = padX + c * colW;
            const sy = r * rowH;

            // Subtle vertical column divider for clean scanning
            if (c > 0) {
              rctx.strokeStyle = 'rgba(148,163,184,0.35)';
              rctx.lineWidth = 1;
              rctx.beginPath();
              rctx.moveTo(sx - 4, sy + 8);
              rctx.lineTo(sx - 4, sy + rowH - 8);
              rctx.stroke();
            }

            const kText = stripHtml(it.k);
            const vText = stripHtml(it.v);
            rctx.fillStyle = '#475569';
            rctx.font = kFont;
            rctx.textAlign = 'left';
            rctx.textBaseline = 'top';
            rctx.fillText(kText, sx + 8, sy + (roTwoRows ? 6 : 10), colW - 18);

            rctx.fillStyle = it.cls === 'bad' ? '#b91c1c' : it.cls === 'good' ? '#166534' : '#1b3b5a';
            rctx.font = vFont;
            rctx.fillText(vText, sx + 8, sy + (roTwoRows ? 26 : 33), colW - 18);
          });
        }
        rec.dirtyReadouts = false;
      }
      ctx.drawImage(rec.readoutCanvas, 0, areaH);
    }

    if (rec.globalPage && rec.labRect) {
      // Strictly preserve aspect ratio so plots, circles, and text are NEVER distorted!
      uploadScaled(rec.globalPage, rec.pageW, rec.pageH, rec.labRect, rec.stageCanvas, `${rec.labId}:${rec.chId}`, true);
    }
  }

  function renderCtrlStrip(rec) {
    if (!rec.globalPage || !rec.ctrlRect) return;
    const w = 1200;
    const pixelAspect = (rec.ctrlRect.h * rec.pageH) / Math.max(1e-4, rec.ctrlRect.w * rec.pageW);
    const h = Math.max(60, Math.round(w * pixelAspect));
    if (!rec.ctrlCanvas) rec.ctrlCanvas = document.createElement('canvas');
    if (rec.ctrlCanvas.width !== w || rec.ctrlCanvas.height !== h) {
      rec.ctrlCanvas.width = w;
      rec.ctrlCanvas.height = h;
    }
    const ctx = rec.ctrlCanvas.getContext('2d');
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.lineTo(w, 1);
    ctx.stroke();

    rec.btnBoxes = [];
    rec.sliderBoxes = [];
    rec.checkBoxes = [];
    rec.selectBoxes = [];

    const controls = (rec.spec.controls || []).filter((c) => c && c.type !== 'html');
    const btns = [];
    const checks = [];
    const selects = [];
    const sliders = [];
    for (const c of controls) {
      if (c.type === 'buttons') (c.items || []).forEach((b) => btns.push(b));
      else if (c.type === 'check') checks.push(c);
      else if (c.type === 'select') selects.push(c);
      else sliders.push(c);
    }

    const rows = [];
    if (btns.length || checks.length) rows.push({ kind: 'actions', btns, checks });
    if (selects.length) rows.push({ kind: 'selects', items: selects });
    // Pack sliders 2-3 per row
    const slPerRow = sliders.length <= 2 ? Math.max(1, sliders.length) : 3;
    for (let i = 0; i < sliders.length; i += slPerRow) {
      rows.push({ kind: 'sliders', items: sliders.slice(i, i + slPerRow) });
    }
    if (!rows.length) return;

    const padX = 18;
    const padY = 10;
    const gapY = 8;
    const rowH = Math.max(30, (h - padY * 2 - gapY * (rows.length - 1)) / rows.length);

    rows.forEach((row, rIdx) => {
      const ry = padY + rIdx * (rowH + gapY);

      if (row.kind === 'actions') {
        const gap = 10;
        const fSz = Math.min(23, Math.max(16, Math.round(rowH * 0.44)));
        ctx.font = `600 ${fSz}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const entries = [
          ...row.btns.map((b) => ({
            kind: 'btn', obj: b,
            lbl: b.id === 'play' ? (rec.loops.some((l) => l.running) ? '⏸ Pause' : '▶ Play') : stripHtml(b.label),
          })),
          ...row.checks.map((c) => ({
            kind: 'check', obj: c,
            lbl: `${rec.p[c.id] ? '☑' : '☐'} ${stripHtml(c.label)}`,
          })),
        ];
        const rawW = entries.map((e) => Math.max(110, ctx.measureText(e.lbl).width + 32));
        const availW = w - padX * 2 - gap * Math.max(0, entries.length - 1);
        const sumW = rawW.reduce((a, b) => a + b, 0);
        const widths = sumW > availW
          ? rawW.map((rw) => (rw / sumW) * availW)
          : rawW.map((rw) => Math.min(Math.max(rw, 150), Math.max(260, availW / entries.length)));

        let bx = padX;
        entries.forEach((e, i) => {
          const itemW = widths[i];
          if (e.kind === 'btn') {
            const b = e.obj;
            const isPlay = b.id === 'play';
            const isRunning = isPlay && rec.loops.some((l) => l.running);
            roundRectPath(ctx, bx, ry, itemW, rowH, 7);
            ctx.fillStyle = isRunning ? '#7c1d25' : isPlay ? '#1b3b5a' : '#e8e2d5';
            ctx.fill();
            ctx.strokeStyle = isRunning || isPlay ? 'rgba(0,0,0,0.18)' : '#b4aca0';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.fillStyle = isRunning || isPlay ? '#ffffff' : '#1f1a17';
            ctx.fillText(e.lbl, bx + itemW / 2, ry + rowH / 2 + 1, itemW - 14);
            rec.btnBoxes.push({ id: b.id, x0: bx / w, y0: ry / h, x1: (bx + itemW) / w, y1: (ry + rowH) / h });
          } else {
            const c = e.obj;
            const val = !!rec.p[c.id];
            roundRectPath(ctx, bx, ry, itemW, rowH, 7);
            ctx.fillStyle = val ? '#1d4f91' : '#ebe5d8';
            ctx.fill();
            ctx.strokeStyle = val ? '#1d4f91' : '#b4aca0';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.fillStyle = val ? '#ffffff' : '#241f1c';
            ctx.fillText(e.lbl, bx + itemW / 2, ry + rowH / 2 + 1, itemW - 14);
            rec.checkBoxes.push({ id: c.id, x0: bx / w, y0: ry / h, x1: (bx + itemW) / w, y1: (ry + rowH) / h });
          }
          bx += itemW + gap;
        });
      } else if (row.kind === 'selects') {
        const gap = 14;
        const colW = (w - padX * 2 - gap * (row.items.length - 1)) / row.items.length;
        const fSz = Math.min(21, Math.max(15, Math.round(rowH * 0.42)));
        row.items.forEach((c, i) => {
          const sx = padX + i * (colW + gap);
          const opts = (c.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
          const curIdx = Math.max(0, opts.findIndex((o) => String(o.value) === String(rec.p[c.id])));
          const curLbl = stripHtml(opts[curIdx]?.label ?? rec.p[c.id]);
          roundRectPath(ctx, sx, ry, colW, rowH, 6);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = '#475569';
          ctx.font = `600 ${Math.max(12, fSz - 2)}px system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${stripHtml(c.label)}:`, sx + 10, ry + rowH / 2, colW * 0.46);
          ctx.fillStyle = '#1b3b5a';
          ctx.font = `700 ${fSz}px system-ui, sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillText(`◀ ${curLbl} ▶`, sx + colW - 10, ry + rowH / 2, colW * 0.56);
          rec.selectBoxes.push({ id: c.id, opts, curIdx, x0: sx / w, y0: ry / h, x1: (sx + colW) / w, y1: (ry + rowH) / h });
        });
      } else if (row.kind === 'sliders') {
        const gap = 22;
        const colW = (w - padX * 2 - gap * (row.items.length - 1)) / row.items.length;
        const fSz = Math.min(21, Math.max(15, Math.round(rowH * 0.38)));
        row.items.forEach((c, i) => {
          const sx = padX + i * (colW + gap);
          const min = Number(c.min ?? 0);
          const max = Number(c.max ?? 1);
          const step = Number(c.step ?? 0.01);
          const val = Number(rec.p[c.id] ?? c.value ?? min);
          const fmt = c.fmt || ((v) => {
            const dec = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step) - 1e-9));
            return Number(v).toFixed(dec);
          });
          ctx.font = `600 ${fSz}px system-ui, sans-serif`;
          ctx.fillStyle = '#334155';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(stripHtml(c.label), sx, ry + 1, colW * 0.7);
          ctx.textAlign = 'right';
          ctx.fillStyle = '#1b3b5a';
          ctx.font = `700 ${fSz}px ui-monospace, Menlo, Consolas, monospace`;
          ctx.fillText(String(fmt(val)), sx + colW, ry + 1, colW * 0.32);

          const trackY = ry + rowH - 12;
          const frac = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
          roundRectPath(ctx, sx, trackY - 4.5, colW, 9, 4.5);
          ctx.fillStyle = '#cbd5e1';
          ctx.fill();
          if (frac > 0) {
            roundRectPath(ctx, sx, trackY - 4.5, Math.max(8, colW * frac), 9, 4.5);
            ctx.fillStyle = '#1b3b5a';
            ctx.fill();
          }
          const kx = sx + colW * frac;
          ctx.beginPath();
          ctx.arc(kx, trackY, 12, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#1b3b5a';
          ctx.lineWidth = 3;
          ctx.stroke();

          rec.sliderBoxes.push({ id: c.id, min, max, step, x0: sx / w, x1: (sx + colW) / w, y0: ry / h, y1: (ry + rowH) / h });
        });
      }
    });

    uploadScaled(rec.globalPage, rec.pageW, rec.pageH, rec.ctrlRect, rec.ctrlCanvas, `ctrl:${rec.chId}:${rec.labId}`, false);
  }

  function renderQuizStrip(qRec) {
    if (!qRec.globalPage || !qRec.rect) return;
    const w = 1200;
    const pixelAspect = (qRec.rect.h * qRec.pageH) / Math.max(1e-4, qRec.rect.w * qRec.pageW);
    const h = Math.max(110, Math.round(w * pixelAspect));
    if (!qRec.canvas) qRec.canvas = document.createElement('canvas');
    if (qRec.canvas.width !== w || qRec.canvas.height !== h) {
      qRec.canvas.width = w;
      qRec.canvas.height = h;
    }
    const ctx = qRec.canvas.getContext('2d');
    ctx.fillStyle = '#f8f7f3';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c8c2b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);

    const padX = 20;
    const rowY = 10;
    const btnH = Math.min(44, Math.round(h * 0.36));
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const label = 'CHECK ANSWER:';
    ctx.fillText(label, padX, rowY + btnH / 2);

    let bx = padX + ctx.measureText(label).width + 18;
    const btnW = 66;
    const gap = 12;
    qRec.optBoxes = [];
    for (const k of qRec.keys) {
      const isSel = qRec.selected === k;
      const isRight = qRec.solved && k === qRec.answer;
      const isWrong = isSel && !qRec.solved;
      roundRectPath(ctx, bx, rowY, btnW, btnH, 7);
      ctx.fillStyle = isRight ? '#166534' : isWrong ? '#b91c1c' : '#e8e2d5';
      ctx.fill();
      ctx.strokeStyle = isRight || isWrong ? 'rgba(0,0,0,0.18)' : '#b4aca0';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = isRight || isWrong ? '#ffffff' : '#1e293b';
      ctx.textAlign = 'center';
      ctx.fillText(k, bx + btnW / 2, rowY + btnH / 2 + 1);
      qRec.optBoxes.push({ opt: k, x0: bx / w, y0: rowY / h, x1: (bx + btnW) / w, y1: (rowY + btnH) / h });
      bx += btnW + gap;
    }

    const fbY = rowY + btnH + 8;
    const msg = qRec.solved
      ? `Correct! ${qRec.explain}`
      : qRec.selected
        ? `Not quite — try again. ${qRec.explain}`
        : 'Click an option above to check your answer.';
    ctx.fillStyle = qRec.solved ? '#166534' : qRec.selected ? '#991b1b' : '#475569';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const maxW = w - padX * 2;
    const availH = Math.max(28, h - fbY - 6);
    const wrapLines = (text, fontSize) => {
      ctx.font = `${qRec.selected ? '600' : '500'} ${fontSize}px system-ui, sans-serif`;
      const words = text.split(/\s+/).filter(Boolean);
      const out = [];
      let cur = '';
      for (const wd of words) {
        const t = cur ? `${cur} ${wd}` : wd;
        if (ctx.measureText(t).width <= maxW) cur = t;
        else {
          if (cur) out.push(cur);
          cur = wd;
        }
      }
      if (cur) out.push(cur);
      return out;
    };
    let fontSize = h >= 140 ? 22 : 20;
    let lines = wrapLines(msg, fontSize);
    let lineH = Math.round(fontSize * 1.24);
    while (lines.length * lineH > availH && fontSize > 15) {
      fontSize -= 1;
      lineH = Math.round(fontSize * 1.20);
      lines = wrapLines(msg, fontSize);
    }
    const maxLines = Math.max(1, Math.floor(availH / lineH));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      let last = lines[maxLines - 1];
      while (last.length > 3 && ctx.measureText(last + '…').width > maxW) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = last + '…';
    }
    ctx.font = `${qRec.selected ? '600' : '500'} ${fontSize}px system-ui, sans-serif`;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, padX, fbY + idx * lineH, maxW);
    });

    uploadScaled(qRec.globalPage, qRec.pageW, qRec.pageH, qRec.rect, qRec.canvas, `ctrl:quiz:${qRec.chId}:${qRec.id}`, false);
  }

  async function ensureChapter(chId, htmlFile, codeSnippets) {
    if (chapters.has(chId)) return chapters.get(chId);
    if (chapterLoads.has(chId)) return chapterLoads.get(chId);

    const p = (async () => {
      await ensureEngine();
      const resp = await fetch(htmlFile);
      if (!resp.ok) throw new Error(`Failed to fetch ${htmlFile} (${resp.status})`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');

      const labsById = new Map();
      const quizzesById = new Map();
      const codeSnippetsById = new Map();
      for (const s of codeSnippets || []) codeSnippetsById.set(s.id, s);

      // Parse quizzes
      doc.querySelectorAll('.quiz').forEach((qz, idx) => {
        const qid = qz.id || `q${idx + 1}`;
        const ansIdx = Math.max(0, (parseInt(qz.dataset.answer, 10) || 1) - 1);
        const items = qz.querySelectorAll('ol.choices > li');
        const keys = Array.from(items).map((_, i) => String.fromCharCode(65 + i));
        let saved = false;
        try { saved = localStorage.getItem(`md.quiz.${chId}.${qid}`) === '1'; } catch {}
        quizzesById.set(qid, {
          chId, id: qid,
          keys: keys.length ? keys : ['A', 'B', 'C'],
          answer: keys[ansIdx] || 'A',
          explain: stripHtml(qz.querySelector('.explain')?.innerHTML || ''),
          solved: saved,
          selected: saved ? (keys[ansIdx] || 'A') : null,
          optBoxes: [],
        });
      });

      // Build isolated MD shim for this module's inline lab scripts
      const shimMD = {
        MODULES: [],
        phys: window.MD.phys,
        water: window.MD.water,
        store: {
          get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
          set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
        },
        h: (tag) => document.createElement(tag),
        isDark: () => false,
        css: (name) => MODULE_COLORS[name] || '#1a1917',
        color: (c) => MODULE_COLORS[c] || c,
        alpha: alphaColor,
        fmt: (v, d = 3) => (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? Number(v).toExponential(Math.max(0, d - 1)) : Number(v).toFixed(d)),
        renderMath: () => {},
        resizePlotsIn: () => {},
        plot: () => {},
        lab(mount, spec) {
          const labId = typeof mount === 'string' ? mount.replace(/^#/, '') : (mount?.id || `lab-${labsById.size + 1}`);
          const p = {};
          for (const c of spec.controls || []) {
            if (!c || c.type === 'buttons' || c.type === 'html') continue;
            if (c.type === 'check') p[c.id] = !!c.value;
            else if (c.type === 'select') {
              const first = (c.options || [])[0];
              const raw = c.value !== undefined ? c.value : (typeof first === 'object' ? first.value : first);
              p[c.id] = raw !== undefined && raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw;
            } else {
              p[c.id] = Number(c.value ?? c.min ?? 0);
            }
          }

          const rec = {
            chId, labId, spec, p,
            cols: spec.cols || 0,
            panelOrder: spec.panels || [],
            subCanvases: new Map(),
            panelEls: new Map(),
            cropBoxes: new Map(),
            plotData: new Map(),
            plotCanvases: new Map(),
            dirtyPlots: new Set(),
            readoutData: new Map(),
            readoutCanvas: null,
            dirtyReadouts: true,
            loops: [],
            inited: false,
            root: document.createElement('div'),
            stageCanvas: document.createElement('canvas'),
            ctrlCanvas: null,
            btnBoxes: [], sliderBoxes: [], checkBoxes: [], selectBoxes: [],
            globalPage: 0, pageW: 2048, pageH: 2650, labRect: null, ctrlRect: null,
            dirty: false,
          };
          rec.stageCanvas.width = 1200;
          rec.stageCanvas.height = 420;
          // Populate root with any inline html controls (e.g. [data-role="src"] in Module 6)
          for (const c of spec.controls || []) {
            if (c && c.type === 'html' && c.html) {
              const d = document.createElement('div');
              d.innerHTML = c.html;
              rec.root.appendChild(d);
            }
          }

          const getOrCreatePanelEl = (id) => {
            if (rec.panelEls.has(id)) return rec.panelEls.get(id);
            const pn = rec.panelOrder.find((x) => x.id === id);
            let el;
            if (pn && pn.kind === 'canvas') {
              el = rec.subCanvases.get(id);
              if (!el) {
                el = document.createElement('canvas');
                const nVis = rec.panelOrder.filter((x) => x.kind === 'canvas' || x.kind === 'plot').length;
                if (rec.labId === 'lab-md-vs-mc') {
                  el.width = 680; el.height = 220;
                } else if (rec.labId === 'lab-mic' || rec.labId === 'lab-pbc') {
                  el.width = 480; el.height = 410;
                } else if (nVis <= 1) {
                  el.width = 760; el.height = 290;
                } else {
                  el.width = 400; el.height = 250;
                }
                rec.subCanvases.set(id, el);
              }
            } else {
              el = document.createElement('div');
              if (pn && pn.html) el.innerHTML = pn.html;
            }
            el.dataset.panel = id;
            rec.panelEls.set(id, el);
            return el;
          };

          const btnEls = new Map();
          const getOrCreateBtnEl = (id) => {
            if (!btnEls.has(id)) {
              const b = document.createElement('button');
              b.type = 'button';
              b.dataset.id = id;
              btnEls.set(id, b);
            }
            return btnEls.get(id);
          };

          const labApi = {
            p, spec, root: rec.root,
            panel: (id) => getOrCreatePanelEl(id),
            button: (id) => getOrCreateBtnEl(id),
            plot(id, traces, layout) {
              rec.plotData.set(id, { traces: traces || [], layout: layout || {} });
              rec.dirtyPlots.add(id);
              rec.dirty = true;
            },
            readouts(id, items) {
              rec.readoutData.set(id, Array.isArray(items) ? items : []);
              rec.dirtyReadouts = true;
              rec.dirty = true;
            },
            canvas(id) {
              let cv = rec.subCanvases.get(id);
              if (!cv) {
                cv = getOrCreatePanelEl(id);
              }
              const ctx = cv.getContext('2d');
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              return { ctx, w: cv.width, h: cv.height, cv };
            },
            set(id, v) {
              p[id] = v;
              if (rec.globalPage) renderCtrlStrip(rec);
            },
            rerun() {
              if (!rec.inited) return;
              try { spec.run && spec.run(p, labApi); } catch (e) { console.warn('[MdLab rerun]', labId, e); }
              compositeStage(rec);
            },
            loop(fn) {
              const ctl = { running: false, fn };
              ctl.start = () => {
                ctl.running = true;
                if (rec.globalPage) renderCtrlStrip(rec);
                onWakeLoop && onWakeLoop();
              };
              ctl.stop = () => {
                ctl.running = false;
                if (rec.globalPage) renderCtrlStrip(rec);
              };
              rec.loops.push(ctl);
              return ctl;
            },
          };
          rec.labApi = labApi;
          rec.ensureInit = () => {
            if (rec.inited) return;
            rec.inited = true;
            try { spec.init && spec.init(labApi); } catch (e) { console.warn('[MdLab init]', labId, e); }
            try { spec.run && spec.run(p, labApi); } catch (e) { console.warn('[MdLab run]', labId, e); }
            rec.dirty = false;
          };
          rec.triggerButton = (btnId) => {
            rec.ensureInit();
            try { spec.onButton && spec.onButton(btnId, p, labApi); } catch (e) { console.warn('[MdLab btn]', labId, btnId, e); }
            compositeStage(rec);
            if (rec.globalPage) renderCtrlStrip(rec);
          };
          labsById.set(labId, rec);
          return labApi;
        },
      };

      // Execute inline scripts with isolated MD reference
      const inlineScripts = Array.from(doc.querySelectorAll('script')).filter((s) => !s.src && s.textContent.trim().length > 20);
      const safeIO = class { observe() {} unobserve() {} disconnect() {} };
      const safeDoc = chId === 'md-00'
        ? new Proxy(document, {
            get(target, prop) {
              if (prop === 'getElementById') {
                return (id) => target.getElementById(id) || { innerHTML: '', textContent: '', addEventListener() {} };
              }
              const v = target[prop];
              return typeof v === 'function' ? v.bind(target) : v;
            },
          })
        : document;
      for (const s of inlineScripts) {
        const src = s.textContent;
        if (!src.includes('MD.lab') && !src.includes('MD.phys') && !src.includes('MD.water')) continue;
        try {
          const fn = new Function('MD', 'Plotly', 'IntersectionObserver', 'document', src);
          fn(shimMD, { react: () => {}, newPlot: () => {}, Plots: { resize: () => {} } }, safeIO, safeDoc);
        } catch (err) {
          console.warn(`[MdBookLabs] Script error in ${chId}:`, err);
        }
      }

      const entry = { chId, labsById, quizzesById, codeSnippetsById };
      chapters.set(chId, entry);
      return entry;
    })().finally(() => chapterLoads.delete(chId));

    chapterLoads.set(chId, p);
    return p;
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {}
  }

  function renderCopyBtn(cRec) {
    if (!cRec.globalPage || !cRec.rect) return;
    const w = 156;
    const h = 44;
    if (!cRec.canvas) {
      cRec.canvas = document.createElement('canvas');
      cRec.canvas.width = w;
      cRec.canvas.height = h;
    }
    const ctx = cRec.canvas.getContext('2d');
    // Match .bk-code-head background so the rounded button sits cleanly inside the header bar
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(0, 0, w, h);

    const copied = cRec.state === 'copied';
    const inset = copied ? 2 : 1;
    roundRectPath(ctx, inset, inset + (copied ? 1.5 : 0), w - inset * 2, h - inset * 2 - (copied ? 1 : 0), 8);
    ctx.fillStyle = copied ? '#166534' : '#e8e2d5';
    ctx.fill();
    ctx.strokeStyle = copied ? 'rgba(0,0,0,0.2)' : '#b4aca0';
    ctx.lineWidth = copied ? 2.4 : 1.8;
    ctx.stroke();

    ctx.fillStyle = copied ? '#ffffff' : '#1f1a17';
    ctx.font = '600 21px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(copied ? '✓ Copied' : 'Copy', w / 2, h / 2 + (copied ? 1.5 : 0.5));

    uploadScaled(cRec.globalPage, cRec.pageW, cRec.pageH, cRec.rect, cRec.canvas, `copy:${cRec.chId}:${cRec.id}`, false);
  }

  function renderNavBtn(nRec) {
    if (!nRec.globalPage || !nRec.rect) return;
    const w = 840;
    const h = 122;
    if (!nRec.canvas) {
      nRec.canvas = document.createElement('canvas');
      nRec.canvas.width = w;
      nRec.canvas.height = h;
    }
    const ctx = nRec.canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const active = nRec.state === 'pressed';
    const inset = active ? 5 : 2;
    const yShift = active ? 2 : 0;
    roundRectPath(ctx, inset, inset + yShift, w - inset * 2, h - inset * 2 - (active ? 1 : 0), 12);
    ctx.fillStyle = active ? '#1b3b5a' : '#f4f0e6';
    ctx.fill();
    ctx.strokeStyle = active ? '#132a42' : '#c8c0b4';
    ctx.lineWidth = active ? 3.5 : 2.5;
    ctx.stroke();

    // Left accent bar (classic hardcover module marker)
    if (!active) {
      ctx.save();
      roundRectPath(ctx, inset, inset + yShift, w - inset * 2, h - inset * 2, 12);
      ctx.clip();
      ctx.fillStyle = /^md-s/i.test(nRec.targetId) ? '#475569' : Number(nRec.targetId.replace(/\D+/g, '')) >= 9 ? '#0369a1' : '#1b3b5a';
      ctx.fillRect(inset, inset + yShift, 10, h - inset * 2);
      ctx.restore();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = active ? 'rgba(255,255,255,0.85)' : '#1b3b5a';
    ctx.fillText(String(nRec.badge || '').toUpperCase(), 30, 18 + yShift);

    ctx.font = '700 30px Georgia, serif';
    ctx.fillStyle = active ? '#ffffff' : '#1c1917';
    ctx.fillText(String(nRec.title || ''), 30, 52 + yShift, w - 104);

    // Right jump chevron
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '700 36px system-ui, sans-serif';
    ctx.fillStyle = active ? '#ffffff' : '#64748b';
    ctx.fillText('›', w - 28, h / 2 + yShift);

    uploadScaled(nRec.globalPage, nRec.pageW, nRec.pageH, nRec.rect, nRec.canvas, `nav:${nRec.chId}:${nRec.targetId}`, false);
  }

  async function stampPage(globalPage, chId, htmlFile, codeSnippets, pm) {
    if (!pm) return;
    const hasAnything = (pm.labs?.length || 0) + (pm.quizzes?.length || 0) + (pm.codes?.length || 0) + (pm.copies?.length || 0) + (pm.navs?.length || 0) > 0;
    if (!hasAnything) return;
    const entry = await ensureChapter(chId, htmlFile, codeSnippets);
    if (!entry) return;

    const lList = [];
    for (const lr of pm.labs || []) {
      const rec = entry.labsById.get(lr.id);
      if (!rec) continue;
      rec.globalPage = globalPage;
      rec.pageW = pm.w || 2048;
      rec.pageH = pm.h || 2650;
      rec.labRect = lr;
      const ctrl = (pm.ctrls || []).find((c) => c.id === lr.id) || null;
      rec.ctrlRect = ctrl;
      rec.stageCanvas.width = 1200;
      const labPixelAspect = (lr.h * rec.pageH) / Math.max(1e-4, lr.w * rec.pageW);
      rec.stageCanvas.height = Math.max(240, Math.round(1200 * labPixelAspect));
      rec.ensureInit();
      // Default to PAUSED: user must explicitly click Play to run any animated lab!
      for (const l of rec.loops) l.running = false;
      compositeStage(rec);
      if (ctrl) renderCtrlStrip(rec);
      lList.push(rec);
    }
    if (lList.length) pageLabs.set(globalPage, lList);

    const qList = [];
    for (const qr of pm.quizzes || []) {
      const qRec = entry.quizzesById.get(qr.id);
      if (!qRec) continue;
      qRec.globalPage = globalPage;
      qRec.pageW = pm.w || 2048;
      qRec.pageH = pm.h || 2650;
      qRec.rect = qr;
      renderQuizStrip(qRec);
      qList.push(qRec);
    }
    if (qList.length) pageQuizzes.set(globalPage, qList);

    const cList = [];
    for (const cr of pm.codes || []) {
      const snippet = entry.codeSnippetsById.get(cr.id);
      if (snippet) cList.push({ rect: cr, snippet });
    }
    if (cList.length) pageCodes.set(globalPage, cList);

    const cpList = [];
    for (const cr of pm.copies || []) {
      const snippet = entry.codeSnippetsById.get(cr.id);
      if (!snippet) continue;
      const cRec = {
        chId,
        id: cr.id,
        code: snippet.code || '',
        rect: cr,
        globalPage,
        pageW: pm.w || 2048,
        pageH: pm.h || 2650,
        canvas: null,
        state: 'idle',
        timer: 0,
      };
      renderCopyBtn(cRec);
      cpList.push(cRec);
    }
    if (cpList.length) pageCopies.set(globalPage, cpList);

    const nList = [];
    for (const nr of pm.navs || []) {
      const nRec = {
        chId,
        targetId: nr.targetId,
        badge: nr.badge || '',
        title: nr.title || nr.targetId,
        rect: nr,
        globalPage,
        pageW: pm.w || 2048,
        pageH: pm.h || 2650,
        canvas: null,
        state: 'idle',
        timer: 0,
      };
      renderNavBtn(nRec);
      nList.push(nRec);
    }
    if (nList.length) pageNavs.set(globalPage, nList);
  }

  function hasRunningLab(visPages) {
    for (const [p, list] of pageLabs.entries()) {
      if (visPages && !visPages.has(p)) continue;
      for (const rec of list) {
        if (rec.loops.some((l) => l.running)) return true;
      }
    }
    return false;
  }

  function stepVisibleLabs(visPages, dt) {
    const now = performance.now();
    for (const [p, list] of pageLabs.entries()) {
      if (visPages && !visPages.has(p)) continue;
      for (const rec of list) {
        let ran = false;
        for (const l of rec.loops) {
          if (!l.running) continue;
          try {
            const res = l.fn(now);
            ran = true;
            if (res === false) {
              l.running = false;
              if (rec.globalPage && rec.ctrlRect) renderCtrlStrip(rec);
            }
          } catch (e) {
            l.running = false;
            if (rec.globalPage && rec.ctrlRect) renderCtrlStrip(rec);
          }
        }
        if (ran || rec.dirty) {
          rec.dirty = false;
          compositeStage(rec);
        }
      }
    }
  }

  function renderVisibleLabs(visPages) {
    for (const [p, list] of pageLabs.entries()) {
      if (visPages && !visPages.has(p)) continue;
      for (const rec of list) {
        if (rec.dirty) { rec.dirty = false; compositeStage(rec); }
      }
    }
  }

  function hitBox(u, v, rect) {
    return u >= rect.x && u <= rect.x + rect.w && v >= rect.y && v <= rect.y + rect.h;
  }

  function hitLabAt(pageNum, u, v) {
    // Check interactive Course Home chapter jump buttons
    for (const nRec of pageNavs.get(pageNum) || []) {
      if (nRec.rect && hitBox(u, v, nRec.rect)) return { type: 'nav', nRec };
    }
    // Check inline Copy Code buttons (paper-textured, rendered right in .bk-code-head)
    for (const cRec of pageCopies.get(pageNum) || []) {
      if (cRec.rect && hitBox(u, v, cRec.rect)) return { type: 'copy', cRec };
    }
    // Check code listing hotspots
    for (const c of pageCodes.get(pageNum) || []) {
      if (hitBox(u, v, c.rect)) return { type: 'code', snippet: c.snippet };
    }
    // Check quizzes
    for (const q of pageQuizzes.get(pageNum) || []) {
      if (q.rect && hitBox(u, v, q.rect)) {
        const lu = (u - q.rect.x) / q.rect.w;
        const lv = (v - q.rect.y) / q.rect.h;
        for (const ob of q.optBoxes || []) {
          if (lu >= ob.x0 && lu <= ob.x1 && lv >= ob.y0 && lv <= ob.y1) {
            return { type: 'quiz', qRec: q, opt: ob.opt };
          }
        }
        return { type: 'quiz-bg', qRec: q };
      }
    }
    // Check controls
    for (const rec of pageLabs.get(pageNum) || []) {
      if (rec.ctrlRect && hitBox(u, v, rec.ctrlRect)) {
        const lu = (u - rec.ctrlRect.x) / rec.ctrlRect.w;
        const lv = (v - rec.ctrlRect.y) / rec.ctrlRect.h;
        for (const b of rec.btnBoxes) {
          if (lu >= b.x0 && lu <= b.x1 && lv >= b.y0 && lv <= b.y1) return { type: 'btn', rec, btnId: b.id };
        }
        for (const c of rec.checkBoxes) {
          if (lu >= c.x0 && lu <= c.x1 && lv >= c.y0 && lv <= c.y1) return { type: 'check', rec, id: c.id };
        }
        for (const s of rec.selectBoxes) {
          if (lu >= s.x0 && lu <= s.x1 && lv >= s.y0 && lv <= s.y1) return { type: 'select', rec, box: s };
        }
        for (const sl of rec.sliderBoxes) {
          if (lu >= sl.x0 && lu <= sl.x1 && lv >= sl.y0 && lv <= sl.y1) return { type: 'slider', rec, box: sl };
        }
        return { type: 'ctrl-bg', rec };
      }
    }
    return null;
  }

  function applySliderFrac(hit, rawFrac) {
    if (!hit || !hit.rec || !hit.box) return false;
    const { rec, box } = hit;
    const frac = Math.max(0, Math.min(1, rawFrac));
    const raw = box.min + frac * (box.max - box.min);
    const step = box.step > 0 ? box.step : 0.01;
    const stepped = Math.round((raw - box.min) / step) * step + box.min;
    const dec = step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(step) - 1e-9));
    const clamped = Number(Math.max(box.min, Math.min(box.max, stepped)).toFixed(dec));
    if (rec.p[box.id] === clamped) return false;
    rec.p[box.id] = clamped;
    rec.labApi.rerun();
    renderCtrlStrip(rec);
    return true;
  }

  function applySlider(hit, u) {
    const { rec, box } = hit;
    const lu = (u - rec.ctrlRect.x) / rec.ctrlRect.w;
    const frac = (lu - box.x0) / Math.max(1e-4, box.x1 - box.x0);
    return applySliderFrac(hit, frac);
  }

  function handlePointerDown(hit, u) {
    if (!hit) return false;
    if (hit.type === 'nav') {
      const nRec = hit.nRec;
      nRec.state = 'pressed';
      renderNavBtn(nRec);
      if (nRec.timer) window.clearTimeout(nRec.timer);
      nRec.timer = window.setTimeout(() => {
        nRec.timer = 0;
        if (nRec.globalPage) {
          nRec.state = 'idle';
          renderNavBtn(nRec);
        }
        onNavigateChapter && onNavigateChapter(nRec.targetId);
      }, 210);
      return true;
    }
    if (hit.type === 'copy') {
      const cRec = hit.cRec;
      copyTextToClipboard(cRec.code);
      cRec.state = 'copied';
      renderCopyBtn(cRec);
      if (cRec.timer) window.clearTimeout(cRec.timer);
      cRec.timer = window.setTimeout(() => {
        cRec.timer = 0;
        if (!cRec.globalPage) return;
        cRec.state = 'idle';
        renderCopyBtn(cRec);
      }, 1150);
      return true;
    }
    if (hit.type === 'code') {
      onOpenCode && onOpenCode(hit.snippet);
      return true;
    }
    if (hit.type === 'quiz') {
      const q = hit.qRec;
      q.selected = hit.opt;
      q.solved = hit.opt === q.answer;
      try { if (q.solved) localStorage.setItem(`md.quiz.${q.chId}.${q.id}`, '1'); } catch {}
      renderQuizStrip(q);
      return true;
    }
    if (hit.type === 'btn') {
      hit.rec.triggerButton(hit.btnId);
      return true;
    }
    if (hit.type === 'check') {
      hit.rec.p[hit.id] = !hit.rec.p[hit.id];
      hit.rec.labApi.rerun();
      renderCtrlStrip(hit.rec);
      return true;
    }
    if (hit.type === 'select') {
      const { rec, box } = hit;
      const nextIdx = (box.curIdx + 1) % Math.max(1, box.opts.length);
      const val = box.opts[nextIdx]?.value;
      rec.p[box.id] = val !== undefined && val !== '' && !isNaN(Number(val)) ? Number(val) : val;
      rec.labApi.rerun();
      renderCtrlStrip(rec);
      return true;
    }
    if (hit.type === 'slider') {
      applySlider(hit, u);
      return true;
    }
    return false;
  }

  function handlePointerMove(activeHit, u) {
    if (activeHit && activeHit.type === 'slider') {
      applySlider(activeHit, u);
      return true;
    }
    return false;
  }

  function pauseAllOffscreen(visPages) {
    for (const [p, list] of pageLabs.entries()) {
      if (visPages && visPages.has(p)) continue;
      for (const rec of list) {
        let changed = false;
        for (const l of rec.loops) {
          if (l.running) { l.running = false; changed = true; }
        }
        if (changed && rec.globalPage && rec.ctrlRect) {
          renderCtrlStrip(rec);
        }
      }
    }
  }

  function releasePage(pageNum) {
    const list = pageLabs.get(pageNum);
    if (list) {
      for (const rec of list) {
        for (const l of rec.loops) l.running = false;
        rec.globalPage = 0;
        if (rec.ctrlCanvas) { rec.ctrlCanvas.width = 1; rec.ctrlCanvas.height = 1; rec.ctrlCanvas = null; }
        if (rec.readoutCanvas) { rec.readoutCanvas.width = 1; rec.readoutCanvas.height = 1; rec.readoutCanvas = null; }
        rec.dirtyReadouts = true;
        for (const pc of rec.plotCanvases.values()) {
          if (pc.canvas) { pc.canvas.width = 1; pc.canvas.height = 1; }
        }
        rec.plotCanvases.clear();
        rec.dirtyPlots.clear();
        rec.stageCanvas.width = 1; rec.stageCanvas.height = 1;
        rec.cropBoxes.clear();
        releaseUploadBuf(`${rec.labId}:${rec.chId}`);
        releaseUploadBuf(`ctrl:${rec.chId}:${rec.labId}`);
      }
      pageLabs.delete(pageNum);
    }
    const qList = pageQuizzes.get(pageNum);
    if (qList) {
      for (const q of qList) {
        q.globalPage = 0;
        if (q.canvas) { q.canvas.width = 1; q.canvas.height = 1; q.canvas = null; }
        releaseUploadBuf(`ctrl:quiz:${q.chId}:${q.id}`);
      }
      pageQuizzes.delete(pageNum);
    }
    const cpList = pageCopies.get(pageNum);
    if (cpList) {
      for (const cRec of cpList) {
        if (cRec.timer) { window.clearTimeout(cRec.timer); cRec.timer = 0; }
        cRec.globalPage = 0;
        if (cRec.canvas) { cRec.canvas.width = 1; cRec.canvas.height = 1; cRec.canvas = null; }
        releaseUploadBuf(`copy:${cRec.chId}:${cRec.id}`);
      }
      pageCopies.delete(pageNum);
    }
    const nList = pageNavs.get(pageNum);
    if (nList) {
      for (const nRec of nList) {
        if (nRec.timer) { window.clearTimeout(nRec.timer); nRec.timer = 0; }
        nRec.globalPage = 0;
        if (nRec.canvas) { nRec.canvas.width = 1; nRec.canvas.height = 1; nRec.canvas = null; }
        releaseUploadBuf(`nav:${nRec.chId}:${nRec.targetId}`);
      }
      pageNavs.delete(pageNum);
    }
    pageCodes.delete(pageNum);
  }

  return {
    stampPage,
    hasRunningLab,
    stepVisibleLabs,
    renderVisibleLabs,
    pauseAllOffscreen,
    releasePage,
    hitLabAt,
    applySliderFrac,
    handlePointerDown,
    handlePointerMove,
    ensureChapter,
  };
}
