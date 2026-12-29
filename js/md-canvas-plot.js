// Lightweight Canvas2D Plot Engine for MD Tutorial Folio 3D
// Drop-in replacement for Plotly.react() inside 3D Book Mode (sub-2ms/frame).
// Supports: scatter/scattergl (lines, markers, fills, dashes, log axes),
//           bar, heatmap, contour, 2.5D surface, shapes, annotations, legend.

const PALETTE = [
  '#1d4ed8', // s1 blue
  '#c2410c', // s2 orange
  '#0f766e', // s3 teal
  '#7c3aed', // s4 violet
  '#b45309', // s5 amber
  '#be123c', // s6 crimson
  '#0369a1', // s7 sky
  '#475569', // s8 slate
];

const VIRIDIS = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];

const RDBU = [
  [178, 24, 43],
  [239, 138, 98],
  [247, 247, 247],
  [103, 169, 207],
  [33, 102, 172],
];

function stripHtml(s) {
  if (!s) return '';
  return String(s)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<sub>(.*?)<\/sub>/gi, (_, g) => toSub(g))
    .replace(/<sup>(.*?)<\/sup>/gi, (_, g) => toSup(g))
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&minus;/g, '−')
    .replace(/&times;/g, '×')
    .replace(/&deg;/g, '°')
    .replace(/&ang;/g, '∠')
    .replace(/&Aring;/g, 'Å')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

const SUB_MAP = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', 'B': 'ʙ', 'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ', 'n': 'ₙ', 'm': 'ₘ', 'r': 'ᵣ', 't': 'ₜ',
  'x': 'ₓ', 'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'p': 'ₚ', 's': 'ₛ', 'u': 'ᵤ', 'v': 'ᵥ',
};
const SUP_MAP = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', 'n': 'ⁿ', 'i': 'ⁱ',
};
const toSub = (s) => [...s].map((c) => SUB_MAP[c] || c).join('');
const toSup = (s) => [...s].map((c) => SUP_MAP[c] || c).join('');

const _rgbOut = [0, 0, 0];
let _hmCanvas = null;
let _hmCtx = null;
let _hmImg = null;

function sampleRampRGB(ramp, t, out = _rgbOut) {
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(u));
  const f = u - i;
  const a = ramp[i], b = ramp[i + 1];
  out[0] = (a[0] + (b[0] - a[0]) * f + 0.5) | 0;
  out[1] = (a[1] + (b[1] - a[1]) * f + 0.5) | 0;
  out[2] = (a[2] + (b[2] - a[2]) * f + 0.5) | 0;
  return out;
}

function rampForScale(name) {
  const n = String(name || 'Viridis').toLowerCase();
  if (n.includes('rdbu')) return RDBU;
  return VIRIDIS;
}

function sampleRamp(ramp, t) {
  const rgb = sampleRampRGB(ramp, t, _rgbOut);
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

function colorForScale(name, t) {
  return sampleRamp(rampForScale(name), t);
}

function niceTicks(lo, hi, count = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (hi <= lo) return [lo - 0.5, lo, lo + 0.5];
  const span = hi - lo;
  const raw = span / Math.max(2, count - 1);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const step = norm <= 1.2 ? 1 * pow : norm <= 2.5 ? 2 * pow : norm <= 5.5 ? 5 * pow : 10 * pow;
  const start = Math.ceil((lo - 1e-12 * span) / step) * step;
  const out = [];
  for (let v = start; v <= hi + 1e-9 * span; v += step) {
    out.push(Math.abs(v) < 1e-12 * step ? 0 : v);
    if (out.length > 12) break;
  }
  return out.length ? out : [lo, hi];
}

function fmtTick(v, span) {
  if (Math.abs(v) < 1e-12) return '0';
  if (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0)) return v.toExponential(1);
  if (span >= 50) return String(Math.round(v));
  if (span >= 10) return Number(v.toFixed(1)).toString();
  if (span >= 1) return Number(v.toFixed(2)).toString();
  return Number(v.toFixed(3)).toString();
}

function resolveColor(c, idx, fallback) {
  if (!c) return fallback || PALETTE[idx % PALETTE.length];
  if (/^s[1-8]$/.test(c)) return PALETTE[Number(c[1]) - 1];
  return c;
}

function hexToRgba(col, alpha) {
  if (!col || typeof col !== 'string') return `rgba(29,78,216,${alpha})`;
  if (col.startsWith('rgba') || col.startsWith('rgb')) return col;
  const m = /^#([0-9a-f]{6})$/i.exec(col);
  if (!m) return col;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function applyDash(ctx, dash) {
  if (dash === 'dash') ctx.setLineDash([7, 5]);
  else if (dash === 'dot') ctx.setLineDash([2.5, 4]);
  else if (dash === 'dashdot') ctx.setLineDash([7, 4, 2, 4]);
  else ctx.setLineDash([]);
}

function drawMarker(ctx, x, y, r, sym, fill, stroke) {
  ctx.beginPath();
  if (sym === 'square') {
    ctx.rect(x - r, y - r, r * 2, r * 2);
  } else if (sym === 'diamond') {
    ctx.moveTo(x, y - r * 1.15);
    ctx.lineTo(x + r * 1.15, y);
    ctx.lineTo(x, y + r * 1.15);
    ctx.lineTo(x - r * 1.15, y);
    ctx.closePath();
  } else if (sym === 'triangle-up') {
    ctx.moveTo(x, y - r * 1.15);
    ctx.lineTo(x + r * 1.1, y + r * 0.9);
    ctx.lineTo(x - r * 1.1, y + r * 0.9);
    ctx.closePath();
  } else if (sym === 'x' || sym === 'cross') {
    ctx.strokeStyle = fill;
    ctx.lineWidth = Math.max(1.8, r * 0.42);
    ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
    ctx.stroke();
    return;
  } else {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function drawSurface25D(ctx, x0, y0, w, h, trace, layout) {
  const Z = trace.z;
  if (!Array.isArray(Z) || !Z.length) return;
  const rows = Z.length;
  const cols = (Z[0] || []).length;
  if (!cols) return;

  let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const v = Z[i][j];
      if (Number.isFinite(v)) {
        if (v < zmin) zmin = v;
        if (v > zmax) zmax = v;
      }
    }
  }
  if (!Number.isFinite(zmin) || zmax <= zmin) { zmin = 0; zmax = 1; }
  const zSpan = zmax - zmin;

  const title = stripHtml(layout?.title?.text || '');
  if (title) {
    ctx.fillStyle = '#1c1917';
    ctx.font = '700 17px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, x0 + w / 2, y0 + 6, w - 16);
  }

  const cx = x0 + w * 0.5;
  const cy = y0 + h * 0.60;
  const sx = w * 0.34;
  const sy = h * 0.16;
  const sz = h * 0.34;

  const proj = (u, v, zn) => {
    const px = cx + (u - v) * sx;
    const py = cy + (u + v) * sy - (zn - 0.5) * sz;
    return [px, py];
  };

  const stepR = Math.max(1, Math.floor(rows / 22));
  const stepC = Math.max(1, Math.floor(cols / 22));

  for (let i = 0; i + stepR < rows; i += stepR) {
    for (let j = 0; j + stepC < cols; j += stepC) {
      const u0 = i / (rows - 1) - 0.5;
      const u1 = Math.min(rows - 1, i + stepR) / (rows - 1) - 0.5;
      const v0 = j / (cols - 1) - 0.5;
      const v1 = Math.min(cols - 1, j + stepC) / (cols - 1) - 0.5;
      const z00 = Math.max(0, Math.min(1, ((Z[i][j] ?? zmin) - zmin) / zSpan));
      const z10 = Math.max(0, Math.min(1, ((Z[Math.min(rows - 1, i + stepR)][j] ?? zmin) - zmin) / zSpan));
      const z11 = Math.max(0, Math.min(1, ((Z[Math.min(rows - 1, i + stepR)][Math.min(cols - 1, j + stepC)] ?? zmin) - zmin) / zSpan));
      const z01 = Math.max(0, Math.min(1, ((Z[i][Math.min(cols - 1, j + stepC)] ?? zmin) - zmin) / zSpan));
      const p00 = proj(u0, v0, z00);
      const p10 = proj(u1, v0, z10);
      const p11 = proj(u1, v1, z11);
      const p01 = proj(u0, v1, z01);
      ctx.beginPath();
      ctx.moveTo(p00[0], p00[1]);
      ctx.lineTo(p10[0], p10[1]);
      ctx.lineTo(p11[0], p11[1]);
      ctx.lineTo(p01[0], p01[1]);
      ctx.closePath();
      ctx.fillStyle = colorForScale(trace.colorscale, (z00 + z10 + z11 + z01) * 0.25);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#57534e';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('2.5D Surface Projection', x0 + w - 8, y0 + h - 4);
}

/**
 * Render a Plotly-shaped spec (traces, layout) into a sub-rectangle of a Canvas2D context.
 */
export function renderPlotlyToCanvas(ctx, x0, y0, w, h, tracesRaw, layout = {}) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, y0, w, h);

  const traces = Array.isArray(tracesRaw) ? tracesRaw : [];

  // Handle single 3D surface trace
  if (traces.some((t) => t && t.type === 'surface')) {
    const s = traces.find((t) => t.type === 'surface');
    drawSurface25D(ctx, x0, y0, w, h, s, layout);
    ctx.restore();
    return;
  }

  const compact = h < 230;
  const fTitle = compact ? 15.5 : 21;
  const fAxis = compact ? 13 : 17.5;
  const fTick = compact ? 12 : 16;
  const fLeg = compact ? 11.5 : 14;

  const title = stripHtml(layout?.title?.text || '');
  const xLog = layout?.xaxis?.type === 'log';
  const yLog = layout?.yaxis?.type === 'log';
  const xShowTicks = layout?.xaxis?.showticklabels !== false;
  const yShowTicks = layout?.yaxis?.showticklabels !== false;
  const xTitle = stripHtml(layout?.xaxis?.title?.text || layout?.xaxis?.title || '');
  const yTitle = stripHtml(layout?.yaxis?.title?.text || layout?.yaxis?.title || '');

  // Pre-collect legend items so we can reserve exact space ABOVE the plot area (zero overlap!)
  const preLegend = [];
  if (layout?.showlegend !== false) {
    traces.forEach((t, ti) => {
      if (!t || t.visible === false || t.showlegend === false) return;
      if (t.type === 'heatmap' || t.type === 'contour' || t.type === 'surface') return;
      if (t.name) {
        const col = resolveColor(t.line?.color || t.marker?.color || t.color, ti);
        preLegend.push({ label: stripHtml(t.name), color: col, dash: t.line?.dash });
      }
    });
  }

  // Wrap horizontal legend rows cleanly to measure height
  const legMaxW = Math.max(120, w - 36);
  ctx.font = `600 ${fLeg}px system-ui, sans-serif`;
  const legRows = [];
  if (preLegend.length > 0 && preLegend.length <= 8) {
    let curRow = [], curW = 0;
    for (const it of preLegend) {
      const iw = Math.min(legMaxW * 0.65, ctx.measureText(it.label).width + 26);
      if (curRow.length > 0 && curW + iw + 10 > legMaxW) {
        legRows.push(curRow);
        curRow = [];
        curW = 0;
      }
      curRow.push({ ...it, w: iw });
      curW += iw + 10;
    }
    if (curRow.length) legRows.push(curRow);
  }
  const legRowH = compact ? 16 : 20;
  const legBlockH = legRows.length ? legRows.length * legRowH + 6 : 0;

  const xf = (v) => (xLog ? (v > 0 ? Math.log10(v) : NaN) : v);
  const yf = (v) => (yLog ? (v > 0 ? Math.log10(v) : NaN) : v);

  // Determine bounds first so we can measure actual tick label width for padL
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  const hasExplicitX = Array.isArray(layout?.xaxis?.range) && layout.xaxis.range.length === 2;
  const hasExplicitY = Array.isArray(layout?.yaxis?.range) && layout.yaxis.range.length === 2;

  if (hasExplicitX) {
    xMin = Number(layout.xaxis.range[0]);
    xMax = Number(layout.xaxis.range[1]);
  }
  if (hasExplicitY) {
    yMin = Number(layout.yaxis.range[0]);
    yMax = Number(layout.yaxis.range[1]);
  }

  // Detect categorical (string) X axis for bar charts
  let xCategories = null;
  for (const t of traces) {
    if (t && t.type === 'bar' && Array.isArray(t.x) && t.x.some((v) => typeof v === 'string' && isNaN(Number(v)))) {
      xCategories = [];
      for (const tr of traces) {
        if (tr && Array.isArray(tr.x)) {
          for (const lbl of tr.x) {
            const s = String(lbl);
            if (!xCategories.includes(s)) xCategories.push(s);
          }
        }
      }
      break;
    }
  }

  for (const t of traces) {
    if (!t) continue;
    const xs = t.x;
    const ys = t.y;
    if (!hasExplicitX && xCategories) {
      xMin = -0.55;
      xMax = xCategories.length - 0.45;
    } else if (!hasExplicitX && Array.isArray(xs)) {
      for (const raw of xs) {
        const v = xf(Number(raw));
        if (Number.isFinite(v)) { if (v < xMin) xMin = v; if (v > xMax) xMax = v; }
      }
    }
    if (!hasExplicitY && Array.isArray(ys)) {
      for (const raw of ys) {
        const v = yf(Number(raw));
        if (Number.isFinite(v)) { if (v < yMin) yMin = v; if (v > yMax) yMax = v; }
      }
    }
    if (t.type === 'bar' && !hasExplicitY) {
      yMin = Math.min(yMin, 0);
    }
  }

  if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) { xMin = 0; xMax = 1; }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) { yMin = 0; yMax = 1; }
  if (layout?.yaxis?.rangemode === 'tozero' && !hasExplicitY) {
    if (yMin > 0) yMin = 0;
    if (yMax < 0) yMax = 0;
  }
  if (Math.abs(xMax - xMin) < 1e-12) { xMin -= 1; xMax += 1; }
  if (Math.abs(yMax - yMin) < 1e-12) { yMin -= 1; yMax += 1; }

  if (!hasExplicitX && !traces.some((t) => t.type === 'heatmap' || t.type === 'contour')) {
    const hasMarkers = traces.some((t) => (t.mode || '').includes('markers') || t.type === 'bar');
    if (hasMarkers) {
      const xpad = (xMax - xMin) * 0.04;
      xMin -= xpad;
      xMax += xpad;
    }
  }
  if (!hasExplicitY && !traces.some((t) => t.type === 'heatmap' || t.type === 'contour')) {
    const pad = (yMax - yMin) * 0.07;
    if (!(layout?.yaxis?.rangemode === 'tozero' && yMin === 0)) yMin -= pad;
    yMax += pad;
  }

  const xSpan = xMax - xMin;
  const ySpan = yMax - yMin;
  const xTicks = niceTicks(xMin, xMax, compact ? 4 : 5);
  const yTicks = niceTicks(yMin, yMax, compact ? 4 : 5);

  ctx.font = `600 ${fTick}px ui-monospace, Menlo, Consolas, monospace`;
  let maxYTickW = 0;
  if (yShowTicks) {
    for (const yv of yTicks) {
      const lbl = yLog ? `10${toSup(String(Math.round(yv)))}` : fmtTick(yv, ySpan);
      const tw = ctx.measureText(lbl).width;
      if (tw > maxYTickW) maxYTickW = tw;
    }
  }

  const padL = Math.max(compact ? 42 : 52, Math.ceil(maxYTickW + (yTitle ? fAxis + 22 : 16)));
  const padR = 16;
  const titleBlockH = title ? (compact ? 22 : 30) : 6;
  const padT = titleBlockH + legBlockH + (legBlockH ? 4 : 6);
  const padB = xTitle ? (compact ? 38 : 54) : xShowTicks ? (compact ? 22 : 30) : 12;

  const px0 = x0 + padL;
  const py0 = y0 + padT;
  const pw = Math.max(40, w - padL - padR);
  const ph = Math.max(40, h - padT - padB);

  const mapX = (v) => px0 + ((v - xMin) / (xMax - xMin)) * pw;
  const mapY = (v) => py0 + ph - ((v - yMin) / (yMax - yMin)) * ph;

  // Title
  if (title) {
    ctx.fillStyle = '#1c1917';
    ctx.font = `700 ${fTitle}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, x0 + w / 2, y0 + 5, w - 16);
  }

  // Horizontal Legend ABOVE plot area (outside axes, zero overlap!)
  if (legRows.length > 0) {
    ctx.font = `600 ${fLeg}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    legRows.forEach((row, rIdx) => {
      const rowTotalW = row.reduce((s, it) => s + it.w, 0) + Math.max(0, row.length - 1) * 10;
      let lx = x0 + (w - rowTotalW) / 2;
      const ly = y0 + titleBlockH + 2 + rIdx * legRowH + legRowH / 2;
      for (const it of row) {
        ctx.strokeStyle = it.color;
        ctx.lineWidth = compact ? 2.6 : 3.2;
        applyDash(ctx, it.dash);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 16, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#1e293b';
        ctx.fillText(it.label, lx + 20, ly, it.w - 22);
        lx += it.w + 10;
      }
    });
  }

  ctx.strokeStyle = 'rgba(40,34,26,0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const xv of xTicks) {
    const sx = mapX(xv);
    ctx.moveTo(sx, py0);
    ctx.lineTo(sx, py0 + ph);
  }
  for (const yv of yTicks) {
    const sy = mapY(yv);
    ctx.moveTo(px0, sy);
    ctx.lineTo(px0 + pw, sy);
  }
  ctx.stroke();

  // Clip plot area
  ctx.save();
  ctx.beginPath();
  ctx.rect(px0, py0, pw, ph);
  ctx.clip();

  // Shapes (behind data)
  for (const s of layout?.shapes || []) {
    if (!s) continue;
    const isXP = s.xref === 'paper';
    const isYP = s.yref === 'paper';
    const sx0 = isXP ? px0 + s.x0 * pw : mapX(xf(s.x0));
    const sx1 = isXP ? px0 + s.x1 * pw : mapX(xf(s.x1));
    const sy0 = isYP ? py0 + ph - s.y0 * ph : mapY(yf(s.y0));
    const sy1 = isYP ? py0 + ph - s.y1 * ph : mapY(yf(s.y1));
    if (s.type === 'rect') {
      ctx.fillStyle = s.fillcolor ? hexToRgba(resolveColor(s.fillcolor, 0), 0.14) : 'rgba(29,78,216,0.08)';
      ctx.fillRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      if (s.line && s.line.width !== 0) {
        ctx.strokeStyle = resolveColor(s.line.color, 0, '#64748b');
        ctx.lineWidth = s.line.width || 1.2;
        applyDash(ctx, s.line.dash);
        ctx.strokeRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
        ctx.setLineDash([]);
      }
    } else if (s.type === 'line') {
      ctx.strokeStyle = resolveColor(s.line?.color, 0, '#64748b');
      ctx.lineWidth = s.line?.width || 1.5;
      applyDash(ctx, s.line?.dash || 'dash');
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Traces
  let barCount = traces.filter((t) => t && t.type === 'bar').length;
  let barIdx = 0;
  let catIndexMap = null;
  if (xCategories) {
    catIndexMap = new Map();
    for (let i = 0; i < xCategories.length; i++) catIndexMap.set(xCategories[i], i);
  }

  traces.forEach((t, ti) => {
    if (!t || t.visible === false) return;
    const type = t.type || 'scatter';
    const col = resolveColor(t.line?.color || t.marker?.color || t.color, ti);

    if (type === 'heatmap' || type === 'contour') {
      const Z = t.z;
      if (Array.isArray(Z) && Z.length && Array.isArray(Z[0])) {
        const rows = Z.length, cols = Z[0].length;
        let zmin = Number.isFinite(t.zmin) ? t.zmin : Infinity;
        let zmax = Number.isFinite(t.zmax) ? t.zmax : -Infinity;
        if (!Number.isFinite(zmin) || !Number.isFinite(zmax)) {
          for (let r = 0; r < rows; r++) {
            const row = Z[r];
            for (let c = 0; c < cols; c++) {
              const v = row[c];
              if (Number.isFinite(v)) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
            }
          }
        }
        const invSpan = 1 / Math.max(1e-12, zmax - zmin);
        const ramp = rampForScale(t.colorscale);
        if (!_hmCanvas) {
          _hmCanvas = document.createElement('canvas');
          _hmCtx = _hmCanvas.getContext('2d');
        }
        if (_hmCanvas.width !== cols || _hmCanvas.height !== rows) {
          _hmCanvas.width = cols;
          _hmCanvas.height = rows;
          _hmImg = _hmCtx.createImageData(cols, rows);
        }
        const data = _hmImg.data;
        const rgb = _rgbOut;
        for (let r = 0; r < rows; r++) {
          const row = Z[r];
          const py = rows - 1 - r;
          let off = py * cols * 4;
          for (let c = 0; c < cols; c++, off += 4) {
            const v = row[c];
            if (!Number.isFinite(v)) {
              data[off + 3] = 0;
              continue;
            }
            sampleRampRGB(ramp, (v - zmin) * invSpan, rgb);
            data[off] = rgb[0];
            data[off + 1] = rgb[1];
            data[off + 2] = rgb[2];
            data[off + 3] = 255;
          }
        }
        _hmCtx.putImageData(_hmImg, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = (type === 'contour');
        ctx.drawImage(_hmCanvas, 0, 0, cols, rows, px0, py0, pw, ph);
        ctx.imageSmoothingEnabled = prevSmooth;
      }
      return;
    }

    if (type === 'bar') {
      const xs = t.x || [];
      const ys = t.y || [];
      const bw = Math.max(4, Math.min(48, (pw / Math.max(2, xCategories ? xCategories.length : xs.length)) * (0.72 / Math.max(1, barCount))));
      const offset = (barIdx - (barCount - 1) / 2) * bw;
      barIdx++;
      const y0Px = mapY(0);
      const colArr = Array.isArray(t.marker?.color) ? t.marker.color : null;
      for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
        const xv = catIndexMap ? (catIndexMap.get(String(xs[i])) ?? -1) : xf(Number(xs[i]));
        const yv = yf(Number(ys[i]));
        if (!Number.isFinite(xv) || (catIndexMap && xv < 0) || !Number.isFinite(yv)) continue;
        const barCol = colArr ? resolveColor(colArr[i], i, col) : col;
        ctx.fillStyle = hexToRgba(barCol, t.opacity ?? 0.85);
        const bx = mapX(xv) + offset - bw / 2;
        const by = mapY(yv);
        ctx.fillRect(bx, Math.min(y0Px, by), bw, Math.abs(y0Px - by));
      }
      return;
    }

    // scatter / scattergl / line
    const xs = t.x || [];
    const ys = t.y || [];
    const mode = t.mode || (xs.length <= 2 ? 'markers' : 'lines');
    const drawLines = mode.includes('lines');
    const drawMarkers = mode.includes('markers');
    const lw = Math.max(3.2, t.line?.width || 3.4);

    if (drawLines && xs.length > 0 && ys.length > 0) {
      if (t.fill === 'tozeroy') {
        ctx.beginPath();
        let started = false;
        let firstX = px0, lastX = px0;
        for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
          const sx = mapX(xf(Number(xs[i])));
          const sy = mapY(yf(Number(ys[i])));
          if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
          if (!started) { ctx.moveTo(sx, sy); firstX = sx; started = true; }
          else ctx.lineTo(sx, sy);
          lastX = sx;
        }
        if (started) {
          const yZero = Math.max(py0, Math.min(py0 + ph, mapY(0)));
          ctx.lineTo(lastX, yZero);
          ctx.lineTo(firstX, yZero);
          ctx.closePath();
          ctx.fillStyle = t.fillcolor || hexToRgba(col, 0.16);
          ctx.fill();
        }
      }

      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      applyDash(ctx, t.line?.dash);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
        const sx = mapX(xf(Number(xs[i])));
        const sy = mapY(yf(Number(ys[i])));
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) { started = false; continue; }
        if (!started) { ctx.moveTo(sx, sy); started = true; }
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (drawMarkers) {
      const mSize = Math.max(4, Math.min(11, (t.marker?.size || 8) * 0.8));
      const sym = t.marker?.symbol || 'circle';
      const stride = Math.max(1, Math.floor(xs.length / 400));
      for (let i = 0; i < Math.min(xs.length, ys.length); i += stride) {
        const sx = mapX(xf(Number(xs[i])));
        const sy = mapY(yf(Number(ys[i])));
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        drawMarker(ctx, sx, sy, mSize, sym, col, mSize >= 4 ? '#ffffff' : null);
      }
    }
  });

  // Annotations
  for (const a of layout?.annotations || []) {
    if (!a || !a.text) continue;
    const ax = a.xref === 'paper' ? px0 + a.x * pw : mapX(xf(a.x));
    const ay = a.yref === 'paper' ? py0 + ph - a.y * ph : mapY(yf(a.y));
    ctx.fillStyle = resolveColor(a.font?.color, 0, '#334155');
    ctx.font = `600 ${Math.max(15, Math.min(19, a.font?.size || 16))}px system-ui, sans-serif`;
    ctx.textAlign = a.xanchor || 'center';
    ctx.textBaseline = a.yanchor || 'bottom';
    ctx.fillText(stripHtml(a.text), ax, ay);
  }

  ctx.restore();

  // Axes box
  ctx.strokeStyle = '#44403c';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(px0, py0);
  ctx.lineTo(px0, py0 + ph);
  ctx.lineTo(px0 + pw, py0 + ph);
  ctx.stroke();

  // Tick labels
  ctx.fillStyle = '#475569';
  ctx.font = `600 ${fTick}px ui-monospace, Menlo, Consolas, monospace`;
  if (xShowTicks) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    if (xCategories) {
      xCategories.forEach((lbl, idx) => {
        ctx.fillText(stripHtml(lbl), mapX(idx), py0 + ph + 4, Math.max(40, pw / xCategories.length - 6));
      });
    } else {
      for (const xv of xTicks) {
        const label = xLog ? `10${toSup(String(Math.round(xv)))}` : fmtTick(xv, xSpan);
        ctx.fillText(label, mapX(xv), py0 + ph + 4);
      }
    }
  }
  if (yShowTicks) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const yv of yTicks) {
      const label = yLog ? `10${toSup(String(Math.round(yv)))}` : fmtTick(yv, ySpan);
      ctx.fillText(label, px0 - 6, mapY(yv));
    }
  }

  // Axis titles
  ctx.fillStyle = '#1c1917';
  ctx.font = `600 ${fAxis}px Georgia, serif`;
  if (xTitle) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(xTitle, px0 + pw / 2, y0 + h - 3, pw);
  }
  if (yTitle) {
    ctx.save();
    ctx.translate(x0 + 6, py0 + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(yTitle, 0, 0, ph);
    ctx.restore();
  }

  // Legend is now drawn horizontally above the plot area for zero overlap.

  ctx.restore();
}
