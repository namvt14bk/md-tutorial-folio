// MD Tutorial — Single-Volume 3D Interactive Book on Folio Core (Three.js + PDF.js)
import * as THREE from 'three';
import { createMdBookLabBridge } from './md-book-labs.js';
import { chooseLook } from './textures.js';
import { openPdf, renderPageToCanvas, renderQueue } from './pdfdoc.js';

const BOOK_ID = 'md-tutorial-vol';
const DEG = Math.PI / 180;
const SHELF_Z = -18;

const _fitP = new THREE.Vector3();
const _fitT = new THREE.Vector3();
const _fitV = new THREE.Vector3();
const _fitQ = new THREE.Quaternion();
const _fitE = new THREE.Euler();
const _ndc = new THREE.Vector2();
const _ray = new THREE.Raycaster();

let readingMode = localStorage.getItem('md.readingMode') || 'book';
let hideBookCover = localStorage.getItem('md.hideCover') === '1';
let fillScreenCrop = localStorage.getItem('md.fillCrop') === '1';
let lockZoomView = localStorage.getItem('md.lockZoomView') === '1';
let spineCurve = Number(localStorage.getItem('md.spineCurve') ?? '0.35');
if (!Number.isFinite(spineCurve)) spineCurve = 0.35;

function activeBookPitch() {
  if (readingMode === 'flat' || hideBookCover) return 0;
  return -2.5 * DEG;
}

async function waitForFolio(timeoutMs = 15000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const app = window.folio;
    if (app && app.reader && app.shelf && app.lighting && app.camera && app.renderer) return app;
    await new Promise((r) => setTimeout(r, 35));
  }
  throw new Error('Folio core did not initialize in time');
}

function installHybridFramingHooks(reader) {
  if (reader._mdHybridInstalled) return;
  reader._mdHybridInstalled = true;

  const origFullFit = reader.fullFit.bind(reader);
  reader.fullFit = function patchedFullFit() {
    const app = this.app;
    const d = this.d;
    if (!app || !d) return origFullFit();
    const W = app.width || window.innerWidth;
    const H = app.height || window.innerHeight;
    const base = app.cameraBase;
    const isLandscape = W > H * 1.05;
    const reach = this.reach || 0;
    const leaves = Math.max(1, d.leaves || 1);
    const frac = Math.max(0, Math.min(1, (this.s || 0) / leaves));
    const fracBucket = Math.round(frac * 8);
    const key = `mdFit|${W}x${H}|${base.x.toFixed(2)},${base.y.toFixed(2)},${base.z.toFixed(2)}|${readingMode}|${hideBookCover ? 1 : 0}|${fillScreenCrop ? 1 : 0}|${reach.toFixed(3)}|${fracBucket}`;
    if (this.fitCache && this.fitCache.key === key && this.fitCache.d === d) return this.fitCache.fit;

    const tanH = Math.tan((app.camera.fov * DEG) / 2);
    const padSide = isLandscape ? 18 : 8;
    const padTop = 58;
    const padBottom = 16;
    const availH = Math.max(120, H - padTop - padBottom);
    const availW = Math.max(120, W - 2 * padSide);

    const pitch = activeBookPitch();
    const topReach = reach * 0.22;
    const shiftX = readingMode === 'flat' ? 0 : (0.5 - frac) * reach * 0.24;
    const halfW = d.Wp + topReach + (hideBookCover || readingMode === 'flat' ? 0.1 : d.ov * 0.85);
    const halfH = d.Hp * 0.5 + (hideBookCover || readingMode === 'flat' ? 0.1 : d.ov * 0.85);
    const spreadW = 2 * halfW;
    const projH = 2 * halfH * Math.cos(pitch);
    const need = Math.max(
      projH / ((2 * tanH * availH) / H),
      spreadW / ((2 * tanH * (W / H) * availW) / W)
    );
    const dMax = base.z - SHELF_Z + 3;
    const yPx = (padTop + (H - padBottom)) / 2;

    const place = (n) => {
      const dist = Math.min(n, dMax);
      const scale = dist / n;
      const yOff = ((H / 2 - yPx) / H) * 2 * tanH * dist;
      return {
        pos: new THREE.Vector3(base.x, base.y + yOff, base.z - dist),
        scale, dist, openW: spreadW * scale, need: n,
      };
    };

    const projectBox = (fit) => {
      const cam = this._fitCam || (this._fitCam = new THREE.PerspectiveCamera());
      cam.fov = app.camera.fov; cam.aspect = W / H; cam.near = 1; cam.far = 1200;
      cam.position.copy(base); cam.quaternion.identity();
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      _fitQ.setFromEuler(_fitE.set(pitch, 0, 0, 'YXZ'));
      const s = fit.scale;
      const anchor = _fitV.set(0, 0, d.tp * 0.25).sub(d.center).multiplyScalar(s).applyQuaternion(_fitQ);
      const pos = _fitP.copy(fit.pos).sub(anchor);
      const minX = -halfW + shiftX - d.center.x, maxX = halfW + shiftX - d.center.x;
      const minY = -halfH - d.center.y, maxY = halfH - d.center.y;
      const minZ = -d.bt * 0.5 - d.center.z, maxZ = d.tp * 0.65 - d.center.z;
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (let i = 0; i < 8; i++) {
        _fitT.set(i & 1 ? maxX : minX, i & 2 ? maxY : minY, i & 4 ? maxZ : minZ);
        _fitT.multiplyScalar(s).applyQuaternion(_fitQ).add(pos).project(cam);
        const x = ((_fitT.x + 1) / 2) * W;
        const y = ((1 - _fitT.y) / 2) * H;
        if (x < left) left = x; if (x > right) right = x;
        if (y < top) top = y; if (y > bottom) bottom = y;
      }
      return { left, right, top, bottom };
    };

    let fit = place(need);
    for (let i = 0; i < 6; i++) {
      const b = projectBox(fit);
      const k = Math.max((b.right - b.left) / availW, (b.bottom - b.top) / availH);
      if (!Number.isFinite(k) || Math.abs(k - 1) < 0.002) break;
      fit = place(fit.need * k);
    }
    const wpp = (2 * tanH * fit.dist) / H;
    for (let i = 0; i < 3; i++) {
      const b = projectBox(fit);
      const dx = (W / 2 - (b.left + b.right) / 2) * wpp;
      const dy = ((b.top + b.bottom) / 2 - yPx) * wpp;
      if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) break;
      fit.pos.x += dx; fit.pos.y += dy;
    }
    if (fillScreenCrop) { fit.scale *= 1.075; fit.openW *= 1.075; }
    this.fitCache = { key, d, fit };
    return fit;
  };

  const origReadPose = reader.readPose.bind(reader);
  reader.readPose = function patchedReadPose(out) {
    const res = origReadPose(out);
    if (res && res.quat && this.d) res.quat.setFromEuler(_fitE.set(activeBookPitch(), 0, 0, 'YXZ'));
    return res;
  };

  reader._applyMdFraming = () => {
    const r = reader;
    if (!r || !r.isOpen || !r.d || !r.model) return;
    const d = r.d;
    if (d._origDive === undefined) d._origDive = d.dive || 1.0;
    const isFlat = readingMode === 'flat';
    const targetDive = isFlat ? 0 : Math.max(0, Math.min(1, d._origDive * spineCurve));
    if (Math.abs(d.dive - targetDive) > 1e-5) {
      d.dive = targetDive;
      if (r.model.flat) r.model.flat.key = '';
      if (r.model.shape) r.model.shape.key = '';
      r.layStacks && r.layStacks();
      r.model.relight && r.model.relight(true);
    }
    const hideParts = isFlat || hideBookCover;
    const m = r.model;
    m._hideCover = hideParts;
    m._flatMode = isFlat;
    if (m.boards?.mesh) m.boards.mesh.visible = !hideParts;
    if (m.spine?.mesh) m.spine.mesh.visible = !hideParts && r.openness >= 1;
    if (m.hollow?.mesh) m.hollow.mesh.visible = !hideParts && r.openness >= 1;
    if (m.bands?.mesh) m.bands.mesh.visible = !hideParts;
    if (m.edges?.mesh) m.edges.mesh.visible = !isFlat;
    if (m.table?.mesh) m.table.mesh.visible = !hideParts && r.openness > 0.6;
    r.fitCache = null;
    r.measureView && r.measureView();
    if (!r.zoomed) {
      r.home && r.home();
      r.zoom = r.zoomTarget;
      if (r.pan && r.panTarget) r.pan.copy(r.panTarget);
      if (r.poses?.c) { r.readPose(r.poses.c); r.applyPose(r.poses.c); }
    }
    r.app.invalidate();
  };
}

function highlightPythonHtml(code) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const KW = new Set([
    'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and', 'or',
    'import', 'from', 'as', 'try', 'except', 'finally', 'with', 'pass', 'break', 'continue',
    'lambda', 'yield', 'True', 'False', 'None', 'is', 'raise', 'assert', 'global', 'nonlocal',
  ]);
  const BI = new Set([
    'print', 'range', 'len', 'float', 'int', 'str', 'list', 'dict', 'set', 'tuple', 'zip',
    'enumerate', 'min', 'max', 'sum', 'abs', 'round', 'sorted', 'open', 'type', 'isinstance', 'np', 'plt',
  ]);
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[A-Za-z_]\w*)|(\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|(\b[A-Za-z_]\w*\b)/gi;
  let out = '';
  let last = 0;
  for (const m of code.matchAll(re)) {
    out += esc(code.slice(last, m.index));
    const tok = m[0];
    if (m[1]) out += `<span style="color:#64748b;font-style:italic">${esc(tok)}</span>`;
    else if (m[2]) out += `<span style="color:#0f766e">${esc(tok)}</span>`;
    else if (m[3]) out += `<span style="color:#be123c">${esc(tok)}</span>`;
    else if (m[4]) out += `<span style="color:#b45309">${esc(tok)}</span>`;
    else if (KW.has(tok)) out += `<span style="color:#1d4ed8;font-weight:600">${esc(tok)}</span>`;
    else if (BI.has(tok)) out += `<span style="color:#7c3aed">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(code.slice(last));
}

function setupCodeModal() {
  const modal = document.getElementById('md-code-modal');
  const titleEl = document.getElementById('md-code-title');
  const preEl = document.getElementById('md-code-pre');
  const outEl = document.getElementById('md-code-out');
  const copyBtn = document.getElementById('md-code-copy');
  const closeBtn = document.getElementById('md-code-close');
  if (!modal) return () => {};

  const close = () => { modal.hidden = true; };
  closeBtn?.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  copyBtn?.addEventListener('click', () => {
    const txt = preEl?.textContent || '';
    navigator.clipboard?.writeText(txt).then(() => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => (copyBtn.textContent = 'Copy Python'), 1200);
    }).catch(() => {});
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });

  return (snippet) => {
    if (!snippet) return;
    titleEl.textContent = snippet.title || 'Python Listing';
    preEl.innerHTML = highlightPythonHtml(snippet.code || '');
    if (snippet.output) { outEl.textContent = snippet.output; outEl.hidden = false; }
    else outEl.hidden = true;
    modal.hidden = false;
  };
}

async function bootMdBook() {
  const app = await waitForFolio();
  const reader = app.reader;
  const renderer = app.renderer;
  const gl = renderer.getContext();
  const openCodeModal = setupCodeModal();

  const urlParams = new URLSearchParams(window.location.search);
  const reqCh = urlParams.get('ch');
  const reqLocalPage = parseInt(urlParams.get('p') || '', 10);

  const vmResp = await fetch('assets/md/volumes-meta.json', { cache: 'no-store' });
  if (!vmResp.ok) throw new Error(`Failed to fetch assets/md/volumes-meta.json (${vmResp.status})`);
  const volumesMeta = await vmResp.json();
  const rawVol = volumesMeta.volumes && volumesMeta.volumes.md;
  if (!rawVol || !rawVol.chapters) throw new Error('Single volume "md" not found in volumes-meta.json');

  const volumeChapters = [];
  let cursor = 1;
  const entries = Object.entries(rawVol.chapters).sort((a, b) => (a[1].order ?? 99) - (b[1].order ?? 99));
  for (const [id, ch] of entries) {
    const count = Math.max(1, Number(ch.pages) || 0);
    const pdfFile = ch.pdfFile || '';
    const metaDir = pdfFile ? pdfFile.replace(/\/[^/]+$/, '') : `assets/books/${id}`;
    volumeChapters.push({
      id,
      title: ch.title || id,
      shortTitle: ch.shortTitle || ch.title || id,
      htmlFile: ch.htmlFile || 'modules/index.html',
      pages: count,
      pdfFile,
      metaDir,
      startPage: cursor,
      endPage: cursor + count - 1,
      items: [],
      codeSnippets: [],
    });
    cursor += count;
  }

  const allMetaResults = await Promise.all(
    volumeChapters.map(async (ch) => {
      let bm = null, pm = null;
      try { const r = await fetch(`${ch.metaDir}/book-meta.json`, { cache: 'no-store' }); if (r.ok) bm = await r.json(); } catch {}
      try { const r = await fetch(`${ch.metaDir}/pages-meta.json`, { cache: 'no-store' }); if (r.ok) pm = await r.json(); } catch {}
      return { bm, pm };
    })
  );

  for (let i = 0; i < volumeChapters.length; i++) {
    const ch = volumeChapters[i];
    const { bm } = allMetaResults[i];
    if (bm && Array.isArray(bm.outline)) {
      ch.items = bm.outline
        .slice(1)
        .map((o) => ({
          title: String(o.title || '').trim(),
          page: ch.startPage + Math.max(0, (Number(o.page) || 1) - 1),
          depth: Number(o.depth) || 0,
        }));
    }
    if (bm && Array.isArray(bm.codeSnippets)) ch.codeSnippets = bm.codeSnippets;
  }

  const totalVolumePages = volumeChapters.reduce((s, c) => s + c.pages, 0);
  const volumeOutline = volumeChapters.flatMap((c) => [
    { title: c.shortTitle, page: c.startPage, depth: 0 },
    ...c.items.map((it) => ({ title: it.title, page: it.page, depth: Math.max(1, it.depth + 1) })),
  ]);

  function findChapterForPage(globalPage) {
    for (let i = 0; i < volumeChapters.length; i++) {
      const ch = volumeChapters[i];
      if (globalPage >= ch.startPage && globalPage <= ch.endPage) {
        return { idx: i, ch, localPage: globalPage - ch.startPage + 1 };
      }
    }
    const lastIdx = volumeChapters.length - 1;
    const ch = volumeChapters[lastIdx];
    return { idx: lastIdx, ch, localPage: ch.pages };
  }

  const chapterCache = new Map();
  const chapterLoading = new Map();
  async function ensureChapterLoaded(idx) {
    if (idx < 0 || idx >= volumeChapters.length) return null;
    if (chapterCache.has(idx)) return chapterCache.get(idx);
    if (chapterLoading.has(idx)) return chapterLoading.get(idx);
    const ch = volumeChapters[idx];
    const p = (async () => {
      const chPagesMeta = (allMetaResults[idx] && Array.isArray(allMetaResults[idx].pm)) ? allMetaResults[idx].pm : [];
      const resp = await fetch(ch.pdfFile, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`Failed to fetch ${ch.pdfFile}`);
      const pdfBytes = new Uint8Array(await resp.arrayBuffer());
      const pdfDoc = await openPdf(pdfBytes);
      const rec = { pdfDoc, pagesMeta: chPagesMeta };
      chapterCache.set(idx, rec);
      return rec;
    })().finally(() => chapterLoading.delete(idx));
    chapterLoading.set(idx, p);
    return p;
  }

  const pageStore = new Map();
  const pageMipTimers = new Map();
  const pagesMissingMips = new Set();
  const scissorRectCache = new Map();
  const _scP = new THREE.Vector3();
  let activeDrag = null; // { hit, pointerId, proj }

  function createPageTex(canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = app.maxAniso || 4;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  function flushPage2D(pageNum) {
    const rec = pageStore.get(pageNum);
    if (!rec || !rec.ready || !rec.pending2D || rec.pending2D.size === 0) return;
    for (const e of rec.pending2D.values()) rec.ctx.drawImage(e.canvas, e.x, e.y);
    rec.pending2D.clear();
  }

  function scheduleMipRestore(pageNum, glTex, delayMs = 350) {
    const old = pageMipTimers.get(pageNum);
    if (old) clearTimeout(old);
    pageMipTimers.set(pageNum, setTimeout(() => {
      if (activeDrag && activeDrag.hit && activeDrag.hit.rec && activeDrag.hit.rec.globalPage === pageNum) {
        scheduleMipRestore(pageNum, glTex, 250);
        return;
      }
      pageMipTimers.delete(pageNum);
      if (!gl || !glTex) return;
      pagesMissingMips.delete(pageNum);
      if (renderer.state?.bindTexture) {
        renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        renderer.state.bindTexture(gl.TEXTURE_2D, null);
      } else {
        gl.bindTexture(gl.TEXTURE_2D, glTex);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, null);
        renderer.state?.reset?.();
      }
      app._partialRect = null;
      app.invalidate();
    }, delayMs));
  }

  // Project a page sub-rectangle (in pixels on 2048x2650 page) to a Three.js scissor rect (CSS px, bottom-left origin)
  function projectPageSubRectToScissor(pageNum, pxX, pxY, pxW, pxH, pageW, pageH) {
    if (!reader.isOpen || !reader.leafOf || !reader.d) return null;
    if ((reader.flights && reader.flights.length > 0) || reader.lifted) return null;
    const W = app.w || window.innerWidth;
    const H = app.h || window.innerHeight;
    const cacheKey = `${pageNum}|${pxX},${pxY},${pxW},${pxH}|${reader.s}|${(app.camera.zoom || 1).toFixed(3)}|${app.camera.position.x.toFixed(2)},${app.camera.position.y.toFixed(2)}|${readingMode}|${hideBookCover ? 1 : 0}|${spineCurve.toFixed(2)}|${W}x${H}`;
    if (scissorRectCache.has(cacheKey)) return scissorRectCache.get(cacheKey);
    if (scissorRectCache.size > 64) scissorRectCache.clear();

    let targetLeaf = null;
    for (const leaf of reader.leafOf.values()) {
      if (!leaf.resting || !leaf.mesh || !leaf.mesh.visible) continue;
      const sides = reader.sidesOf ? reader.sidesOf(leaf.k) : null;
      if (!sides) continue;
      if (sides[leaf.side === 0 ? 0 : 1] === pageNum) { targetLeaf = leaf; break; }
    }
    if (!targetLeaf) return null;

    const front = targetLeaf.side === 0;
    const u0 = pxX / pageW, u1 = (pxX + pxW) / pageW;
    const v0 = 1.0 - (pxY + pxH) / pageH, v1 = 1.0 - pxY / pageH;
    const lu0 = front ? u0 : (1.0 - u1);
    const lu1 = front ? u1 : (1.0 - u0);
    const posAttr = targetLeaf.geometry.attributes.position;
    const uvAttr = targetLeaf.geometry.attributes.uv;
    if (!posAttr || !uvAttr) return null;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const mw = targetLeaf.mesh.matrixWorld;
    const padU = 0.04, padV = 0.04;
    for (let i = 0; i < uvAttr.count; i++) {
      const su = uvAttr.getX(i), sv = uvAttr.getY(i);
      if (su < lu0 - padU || su > lu1 + padU || sv < v0 - padV || sv > v1 + padV) continue;
      _scP.fromBufferAttribute(posAttr, i).applyMatrix4(mw).project(app.camera);
      const sx = (_scP.x * 0.5 + 0.5) * W;
      const sy = (_scP.y * 0.5 + 0.5) * H; // Three.js setScissor uses bottom-left Y
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;
    const padPx = 8;
    const x = Math.max(0, Math.floor(minX - padPx));
    const y = Math.max(0, Math.floor(minY - padPx));
    const x2 = Math.min(W, Math.ceil(maxX + padPx));
    const y2 = Math.min(H, Math.ceil(maxY + padPx));
    const rect = { x, y, w: x2 - x, h: y2 - y };
    scissorRectCache.set(cacheKey, rect);
    return rect;
  }

  function uploadSubCanvasToPage(pageNum, pxX, pxY, offCanvas, tag = '') {
    const rec = pageStore.get(pageNum);
    if (!rec || !rec.ready || !offCanvas) return;
    const isInteractive = !tag.startsWith('ctrl:quiz');
    const texProps = renderer.properties.get(rec.tex);
    const glTex = texProps && texProps.__webglTexture;
    const gpuSynced = !!(glTex && gl && !rec.tex.needsUpdate && texProps.__version === rec.tex.version);
    if (gpuSynced) {
      const useStateBind = !!renderer.state?.bindTexture;
      if (useStateBind) renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
      else gl.bindTexture(gl.TEXTURE_2D, glTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      const yGL = rec.h - pxY - offCanvas.height;
      if (yGL >= 0 && yGL + offCanvas.height <= rec.h && pxX >= 0 && pxX + offCanvas.width <= rec.w) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, pxX, yGL, gl.RGBA, gl.UNSIGNED_BYTE, offCanvas);
        if (isInteractive) {
          if (!pagesMissingMips.has(pageNum)) {
            pagesMissingMips.add(pageNum);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          }
          scheduleMipRestore(pageNum, glTex, activeDrag ? 600 : 350);
          rec.pending2D.delete(tag);
          rec.pending2D.set(tag, { canvas: offCanvas, x: pxX, y: pxY });
        } else {
          pagesMissingMips.delete(pageNum);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          rec.ctx.drawImage(offCanvas, pxX, pxY);
        }
      } else {
        rec.pending2D.set(tag, { canvas: offCanvas, x: pxX, y: pxY });
        flushPage2D(pageNum);
        rec.tex.needsUpdate = true;
      }
      if (useStateBind) renderer.state.bindTexture(gl.TEXTURE_2D, null);
      else { gl.bindTexture(gl.TEXTURE_2D, null); renderer.state?.reset?.(); }
    } else {
      flushPage2D(pageNum);
      rec.ctx.drawImage(offCanvas, pxX, pxY);
      pagesMissingMips.delete(pageNum);
      const oldTimer = pageMipTimers.get(pageNum);
      if (oldTimer) { clearTimeout(oldTimer); pageMipTimers.delete(pageNum); }
      rec.tex.needsUpdate = true;
    }

    // Use Scissor-Rect partial WebGL render when the book is static; merge lab + ctrl rects (app.dirty <= 1)
    const scRect = isInteractive ? projectPageSubRectToScissor(pageNum, pxX, pxY, offCanvas.width, offCanvas.height, rec.w, rec.h) : null;
    if (scRect && app.dirty <= 1) {
      if (app._partialRect) {
        const a = app._partialRect;
        const x1 = Math.min(a.x, scRect.x), y1 = Math.min(a.y, scRect.y);
        const x2 = Math.max(a.x + a.w, scRect.x + scRect.w), y2 = Math.max(a.y + a.h, scRect.y + scRect.h);
        app._partialRect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      } else {
        app._partialRect = scRect;
      }
      app.dirty = 1;
    } else {
      app._partialRect = null;
      app.invalidate();
    }
  }

  let labRafId = 0;
  let lastLabT = performance.now();
  const labBridge = createMdBookLabBridge({
    onUploadSubCanvas: uploadSubCanvasToPage,
    onWakeLoop: () => wakeLabLoop(),
    onToast: (msg) => app.ui?.toast?.(msg),
    onOpenCode: openCodeModal,
    onNavigateChapter: (chId) => {
      const ch = volumeChapters.find((c) => c.id === chId);
      if (!ch) return;
      const targetS = ch.startPage <= 1 ? 0 : Math.floor(ch.startPage / 2);
      reader.jumpTo(targetS);
    },
  });

  function getVisiblePages() {
    const vis = new Set();
    if (!reader.isOpen) return vis;
    const s = Math.max(0, Math.round(reader.s || 0));
    if (s === 0) vis.add(1);
    else {
      const l = s * 2;
      if (l <= totalVolumePages) vis.add(l);
      if (l + 1 <= totalVolumePages) vis.add(l + 1);
    }
    return vis;
  }

  function labLoop(now) {
    labRafId = 0;
    if (document.hidden || !reader.isOpen || reader.meta?.id !== BOOK_ID) return;
    const isTurning = (reader.flights?.length > 0) || !!reader.lifted;
    if (isTurning || app._isNavigating) {
      lastLabT = now;
      labRafId = requestAnimationFrame(labLoop);
      return;
    }
    const vis = getVisiblePages();
    if (!labBridge.hasRunningLab(vis)) return;
    const dt = Math.min(0.05, Math.max(0.004, (now - lastLabT) / 1000));
    if (now - lastLabT >= 45) {
      labBridge.stepVisibleLabs(vis, dt);
      lastLabT = now;
    }
    labRafId = requestAnimationFrame(labLoop);
  }

  function wakeLabLoop() {
    if (!labRafId && labBridge.hasRunningLab(getVisiblePages())) {
      lastLabT = performance.now();
      labRafId = requestAnimationFrame(labLoop);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (labRafId) cancelAnimationFrame(labRafId);
      labRafId = 0;
    } else {
      wakeLabLoop();
    }
  });

  const loadingPages = new Map();
  async function loadPage(pageNum) {
    if (pageNum < 1 || pageNum > totalVolumePages) return null;
    const existing = pageStore.get(pageNum);
    if (existing && existing.ready) return existing;
    if (loadingPages.has(pageNum)) return loadingPages.get(pageNum);

    const job = (async () => {
      const hit = findChapterForPage(pageNum);
      const chEntry = await ensureChapterLoaded(hit.idx);
      const pm = chEntry.pagesMeta[hit.localPage - 1];
      if (!pm) return null;

      let rec = pageStore.get(pageNum);
      if (!rec) {
        const canvas = document.createElement('canvas');
        canvas.width = pm.w; canvas.height = pm.h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pm.w, pm.h);
        rec = { canvas, ctx, tex: createPageTex(canvas), w: pm.w, h: pm.h, ready: false, pending2D: new Map() };
        pageStore.set(pageNum, rec);
      }

      if (chEntry.pdfDoc && hit.localPage <= chEntry.pdfDoc.numPages) {
        const rendered = await renderQueue.push({
          key: `md:${hit.idx}:${hit.localPage}:${pm.w}x${pm.h}`,
          priority: 0,
          run: () => renderPageToCanvas(chEntry.pdfDoc, hit.localPage, pm.w, pm.h, { background: '#ffffff' }),
        });
        rec.ctx.drawImage(rendered, 0, 0, pm.w, pm.h);
      }
      rec.ready = true;
      rec.tex.needsUpdate = true;

      await labBridge.stampPage(pageNum, hit.ch.id, hit.ch.htmlFile, hit.ch.codeSnippets, pm)
        .catch((err) => console.warn('[MdBookLabs]', err));
      flushPage2D(pageNum);
      rec.tex.needsUpdate = true;

      if (reader.isOpen && reader.meta?.id === BOOK_ID) {
        reader.refreshLeafTexturesFor(pageNum);
        app.invalidate();
      }
      return rec;
    })().finally(() => loadingPages.delete(pageNum));

    loadingPages.set(pageNum, job);
    return job;
  }

  const origPageTexture = reader.pageTexture.bind(reader);
  reader.pageTexture = function mdPageTexture(n) {
    if (this.meta?.id === BOOK_ID) {
      const rec = pageStore.get(n);
      if (rec && rec.tex) return rec.tex;
      loadPage(n).catch(console.error);
      return this.placeholder;
    }
    return origPageTexture(n);
  };

  const origRequestPage = reader.requestPage.bind(reader);
  reader.requestPage = function mdRequestPage(n, priority = 2, height = this.texH) {
    if (this.meta?.id === BOOK_ID) {
      if (n >= 1 && n <= totalVolumePages) {
        const rec = pageStore.get(n);
        if (!rec || !rec.ready) loadPage(n).catch(console.error);
      }
      return;
    }
    return origRequestPage(n, priority, height);
  };

  installHybridFramingHooks(reader);
  reader.lockZoomView = lockZoomView;
  reader.canPeelSide = function mdCanPeel(side, k) { return k >= 0 && k < this.d.leaves; };

  const origTurnOne = reader.turnOne.bind(reader);
  reader.turnOne = function mdTurnOne(dir) {
    if (this.meta?.id === BOOK_ID && this.d) {
      const n = this.flights ? this.flights.length : 0;
      const k = dir > 0 ? this.s + n : this.s - 1 - n;
      if (k < 0 || k >= this.d.leaves) return false;
      app.setFastNav && app.setFastNav(false);
    }
    const ok = origTurnOne(dir);
    if (ok) syncBar();
    return ok;
  };

  const origJumpTo = reader.jumpTo.bind(reader);
  reader.jumpTo = function mdJumpTo(s, side = 0) {
    if (this.meta?.id === BOOK_ID && this.d) {
      s = Math.max(0, Math.min(this.d.leaves, s));
      app.setFastNav && app.setFastNav(false);
    }
    const res = origJumpTo(s, side);
    syncBar();
    return res;
  };

  function pruneOffscreenPages() {
    if (!reader.isOpen) return;
    const vis = getVisiblePages();
    labBridge.pauseAllOffscreen(vis);
    const s = Math.max(0, Math.round(reader.s || 0));
    const centerPage = s <= 0 ? 1 : s * 2;
    const KEEP_RADIUS = 4;
    for (const [pageNum, rec] of Array.from(pageStore.entries())) {
      if (vis.has(pageNum) || Math.abs(pageNum - centerPage) <= KEEP_RADIUS) continue;
      labBridge.releasePage(pageNum);
      if (rec.tex && typeof rec.tex.dispose === 'function') rec.tex.dispose();
      if (rec.canvas) { rec.canvas.width = 1; rec.canvas.height = 1; }
      const t = pageMipTimers.get(pageNum);
      if (t) { clearTimeout(t); pageMipTimers.delete(pageNum); }
      pagesMissingMips.delete(pageNum);
      pageStore.delete(pageNum);
    }
  }

  const origOnSpreadChanged = reader.onSpreadChanged.bind(reader);
  reader.onSpreadChanged = function mdOnSpreadChanged() {
    origOnSpreadChanged();
    if (this.meta?.id === BOOK_ID) {
      try { localStorage.setItem('md.lastSpread', String(this.s)); } catch {}
      pruneOffscreenPages();
      syncBar();
      wakeLabLoop();
    }
  };

  // Preload initial pages
  const maxSpreads = Math.max(1, Math.ceil(totalVolumePages / 2));
  const reqChObj = reqCh ? volumeChapters.find((c) => c.id === reqCh) : null;
  const reqGlobalPage = reqChObj
    ? (Number.isFinite(reqLocalPage) && reqLocalPage >= 1
      ? Math.min(reqChObj.endPage, reqChObj.startPage + reqLocalPage - 1)
      : reqChObj.startPage)
    : 0;
  const savedSpread = Number(localStorage.getItem('md.lastSpread'));
  const initSpread = reqChObj
    ? (reqGlobalPage <= 1 ? 0 : Math.floor(reqGlobalPage / 2))
    : (Number.isFinite(savedSpread) ? Math.max(0, Math.min(maxSpreads, savedSpread)) : 0);

  const initLeft = Math.max(1, initSpread === 0 ? 1 : initSpread * 2);
  await Promise.all([loadPage(initLeft), loadPage(Math.min(totalVolumePages, initLeft + 1))]);

  const meta = {
    id: BOOK_ID,
    virtualBook: true,
    title: rawVol.title,
    author: 'Suman Saha · MIT License',
    fileName: 'MD_Tutorial_Interactive.pdf',
    pages: totalVolumePages,
    volumePages: totalVolumePages,
    aspect: 2048 / 2650,
    pageW: 2048,
    pageH: 2650,
    coverAspect: 2048 / 2650,
    from: 1,
    spread: initSpread,
    size: 10 * 1024 * 1024,
    addedAt: Date.now(),
    openedAt: Date.now(),
    inner: 0.08,
  };
  meta.look = { ...chooseLook(meta), cloth: '#1b3b5a', coverMode: 'stamped' };

  // Strip any stale virtual books (e.g. from another Folio app sharing the same localhost origin/IndexedDB)
  if (Array.isArray(app.metas)) {
    app.metas = app.metas.filter((m) => m && m.id === BOOK_ID || !/^feynman-/i.test(String(m?.id || '')));
  }
  if (app.shelf?.all) {
    for (const k of Array.from(app.shelf.all.keys())) {
      if (k !== BOOK_ID && /^feynman-/i.test(String(k))) app.shelf.all.delete(k);
    }
  }
  const entry = app.shelf.buildEntry(meta);
  app.shelf.all.set(BOOK_ID, entry);
  if (!app.metas.some((m) => m.id === BOOK_ID)) app.metas.unshift(meta);
  app.shelf.buildModel(entry);

  const emptyEl = document.getElementById('empty');
  if (emptyEl) emptyEl.hidden = true;
  if (app.shelf.group) app.shelf.group.visible = false;
  if (app.titles?.group) app.titles.group.visible = false;
  if (app.stage) { app.stage.strength = 0; if (app.stage.mesh) app.stage.mesh.visible = false; }

  await reader.open(entry, { at: initSpread === 0 ? 1 : initSpread * 2 });
  reader.outline = volumeOutline;
  reader.bookChapters = volumeChapters;
  reader.bookVolTitle = rawVol.title || 'Molecular Dynamics Tutorial';
  if (typeof app.ui?.onOutline === 'function') app.ui.onOutline(volumeOutline);

  reader.phase = 'reading';
  reader.openness = 1;
  reader.s = reader.sTarget;
  reader.layStacks();
  reader.syncLeaves?.();
  reader._applyMdFraming();
  reader.model?.relight?.(true);
  reader.model?.work?.(500);
  reader.updateBar?.();
  app.invalidate();

  document.getElementById('md-loading')?.classList.add('hidden');

  // UI Sync
  const fpPrev = document.getElementById('fp-prev');
  const fpNext = document.getElementById('fp-next');
  const fpPageInput = document.getElementById('fp-page-input');
  const fpTotal = document.getElementById('fp-total');
  const chPillEl = document.getElementById('md-ch-pill');
  const htmlLinkEl = document.getElementById('md-html-link');
  const zoomResetEl = document.getElementById('md-zoom-reset');
  if (fpTotal) fpTotal.textContent = String(totalVolumePages);

  function syncBar() {
    const s = Math.max(0, Math.round(reader.s || 0));
    const maxS = Math.max(1, reader.d?.leaves || maxSpreads);
    const pLeft = s <= 0 ? 1 : Math.min(totalVolumePages, s * 2);
    const pRight = s <= 0 ? 1 : Math.min(totalVolumePages, pLeft + 1);
    if (fpPageInput && document.activeElement !== fpPageInput) {
      fpPageInput.value = pRight > pLeft ? `${pLeft}–${pRight}` : String(pLeft);
    }
    if (fpPrev) fpPrev.disabled = s <= 0;
    if (fpNext) fpNext.disabled = s >= maxS;
    const { ch } = findChapterForPage(pLeft);
    if (ch) {
      if (chPillEl) chPillEl.textContent = ch.shortTitle;
      if (htmlLinkEl) {
        const rel = String(ch.htmlFile || 'modules/index.html').replace(/^modules\//, '');
        htmlLinkEl.href = `https://24ssuman.github.io/md-tutorial/interactive/${rel}`;
      }
      document.title = `${ch.shortTitle} — MD Tutorial 3D`;
    }
    const rz = reader.rest?.z || 1;
    const z = reader.zoomTarget || reader.zoom || rz;
    if (zoomResetEl) zoomResetEl.textContent = `${Math.max(100, Math.round((z / rz) * 100))}%`;
  }
  syncBar();

  fpPrev?.addEventListener('click', () => reader.turnOne(-1));
  fpNext?.addEventListener('click', () => reader.turnOne(1));
  fpPageInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const p = parseInt(fpPageInput.value, 10);
      if (Number.isFinite(p)) reader.jumpTo(p <= 1 ? 0 : Math.floor(Math.min(totalVolumePages, p) / 2));
      fpPageInput.blur();
    }
  });
  chPillEl?.addEventListener('click', () => document.getElementById('now-btn')?.click());

  const restZoom = () => (reader.rest && reader.rest.z) || 1;
  const isZoomed = () => !!reader.zoomed;

  const navState = {
    pending: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    t0: 0,
    dragPanX0: 0,
    dragPanY0: 0,
    lastClickT: 0,
    lastClickX: 0,
    lastClickY: 0,
    settleTimer: 0,
  };

  function clampTargetPan(z, px, py) {
    const rz = restZoom();
    if (z <= rz * 1.01) return [reader.rest ? reader.rest.x : 0, reader.rest ? reader.rest.y : 0];
    const prevZ = reader.zoomTarget;
    const prevX = reader.panTarget.x, prevY = reader.panTarget.y;
    reader.zoomTarget = z;
    reader.panTarget.set(px, py);
    reader.clampPan && reader.clampPan();
    const cx = reader.panTarget.x, cy = reader.panTarget.y;
    reader.zoomTarget = prevZ;
    reader.panTarget.set(prevX, prevY);
    return [cx, cy];
  }

  function scheduleNavSettle(ms = 130) {
    clearTimeout(navState.settleTimer);
    navState.settleTimer = setTimeout(() => {
      if (!navState.dragging) app.setFastNav && app.setFastNav(false);
    }, ms);
  }

  function applyDirectCam(z, px, py, { fast = true } = {}) {
    const rz = restZoom();
    const maxZ = Math.max(3.5, rz * 2.5);
    const clampedZ = z <= rz * 1.015 ? rz : Math.min(maxZ, z);
    const [cx, cy] = clampTargetPan(clampedZ, px, py);
    reader.zoom = reader.zoomTarget = clampedZ;
    if (reader.zoomV) reader.zoomV.v = 0;
    reader.pan.set(cx, cy);
    reader.panTarget.set(cx, cy);
    if (reader.panVX) reader.panVX.v = 0;
    if (reader.panVY) reader.panVY.v = 0;
    app.camera.zoom = clampedZ;
    app.camera.position.set(app.cameraBase.x + cx, app.cameraBase.y + cy, app.cameraBase.z);
    app.camera.updateProjectionMatrix();
    app._partialRect = null;
    if (fast) {
      app.setFastNav && app.setFastNav(true);
      scheduleNavSettle(130);
    } else {
      clearTimeout(navState.settleTimer);
      app.setFastNav && app.setFastNav(false);
    }
    app.invalidate();
    syncBar();
  }

  document.getElementById('md-zoom-in')?.addEventListener('click', () => {
    const rz = restZoom();
    applyDirectCam(Math.min(Math.max(3.5, rz * 2.5), (reader.zoomTarget || reader.zoom || rz) + 0.25), reader.pan.x, reader.pan.y, { fast: true });
  });
  document.getElementById('md-zoom-out')?.addEventListener('click', () => {
    const rz = restZoom();
    applyDirectCam(Math.max(rz, (reader.zoomTarget || reader.zoom || rz) - 0.25), reader.pan.x, reader.pan.y, { fast: true });
  });
  document.getElementById('md-zoom-reset')?.addEventListener('click', () => {
    applyDirectCam(restZoom(), reader.rest ? reader.rest.x : 0, reader.rest ? reader.rest.y : 0, { fast: false });
  });

  // Framing popover
  const frameBtn = document.getElementById('md-frame-btn');
  const framePop = document.getElementById('md-frame-pop');
  frameBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    framePop.hidden = !framePop.hidden;
    frameBtn.setAttribute('aria-expanded', String(!framePop.hidden));
  });
  document.getElementById('md-mode-book')?.addEventListener('click', () => {
    readingMode = 'book'; localStorage.setItem('md.readingMode', readingMode);
    document.getElementById('md-mode-book')?.classList.add('active');
    document.getElementById('md-mode-flat')?.classList.remove('active');
    reader._applyMdFraming();
  });
  document.getElementById('md-mode-flat')?.addEventListener('click', () => {
    readingMode = 'flat'; localStorage.setItem('md.readingMode', readingMode);
    document.getElementById('md-mode-flat')?.classList.add('active');
    document.getElementById('md-mode-book')?.classList.remove('active');
    reader._applyMdFraming();
  });
  const spineSlider = document.getElementById('md-spine-slider');
  const spineVal = document.getElementById('md-spine-val');
  if (spineSlider) {
    spineSlider.value = String(Math.round(spineCurve * 100));
    if (spineVal) spineVal.textContent = `${spineSlider.value}%`;
    spineSlider.addEventListener('input', () => {
      spineCurve = Number(spineSlider.value) / 100;
      localStorage.setItem('md.spineCurve', String(spineCurve));
      if (spineVal) spineVal.textContent = `${spineSlider.value}%`;
      reader._applyMdFraming();
    });
  }
  const hideCb = document.getElementById('md-hide-cover');
  if (hideCb) {
    hideCb.checked = hideBookCover;
    hideCb.addEventListener('change', () => {
      hideBookCover = hideCb.checked;
      localStorage.setItem('md.hideCover', hideBookCover ? '1' : '0');
      reader._applyMdFraming();
    });
  }
  const fillCb = document.getElementById('md-fill-crop');
  if (fillCb) {
    fillCb.checked = fillScreenCrop;
    fillCb.addEventListener('change', () => {
      fillScreenCrop = fillCb.checked;
      localStorage.setItem('md.fillCrop', fillScreenCrop ? '1' : '0');
      reader._applyMdFraming();
    });
  }
  const lockCb = document.getElementById('md-lock-zoom');
  if (lockCb) {
    lockCb.checked = lockZoomView;
    lockCb.addEventListener('change', () => {
      lockZoomView = lockCb.checked;
      localStorage.setItem('md.lockZoomView', lockZoomView ? '1' : '0');
      reader.lockZoomView = lockZoomView;
    });
  }

  // Keys popover
  const keysBtn = document.getElementById('md-keys-btn');
  const keysPop = document.getElementById('md-keys-pop');
  keysBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    keysPop.hidden = !keysPop.hidden;
  });
  document.addEventListener('click', (e) => {
    if (framePop && !framePop.hidden && !framePop.contains(e.target) && e.target !== frameBtn) framePop.hidden = true;
    if (keysPop && !keysPop.hidden && !keysPop.contains(e.target) && e.target !== keysBtn) keysPop.hidden = true;
  });

  // 3D UV Raycasting for interactive labs, controls, quizzes, and code hotspots
  const stage = document.getElementById('stage');
  function raycastPageUV(clientX, clientY) {
    if (!reader.isOpen || reader.meta?.id !== BOOK_ID || reader.tool) return null;
    if ((reader.flights?.length > 0) || reader.lifted) return null;
    const rect = stage.getBoundingClientRect();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _ray.setFromCamera(_ndc, app.camera);
    const meshes = [];
    for (const leaf of reader.leafOf.values()) {
      if (leaf.resting && leaf.mesh && leaf.mesh.visible) meshes.push(leaf.mesh);
    }
    if (!meshes.length) return null;
    const hits = _ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const h = hits[0];
    const leaf = h.object.userData?.leaf;
    if (!leaf || !h.uv) return null;
    const sides = reader.sidesOf?.(leaf.k);
    if (!sides) return null;
    const front = leaf.side === 0;
    const pageNum = sides[front ? 0 : 1];
    if (!pageNum || pageNum < 1 || pageNum > totalVolumePages) return null;
    return { pageNum, u: front ? h.uv.x : 1.0 - h.uv.x, v: 1.0 - h.uv.y, leaf };
  }

  function projectPageUVToClientX(leaf, pageU, pageV) {
    if (!leaf || !leaf.mesh || !leaf.geometry) return null;
    const posAttr = leaf.geometry.attributes.position;
    const uvAttr = leaf.geometry.attributes.uv;
    const idxAttr = leaf.geometry.index;
    if (!posAttr || !uvAttr) return null;
    const front = leaf.side === 0;
    const targetU = front ? pageU : (1.0 - pageU);
    const targetV = 1.0 - pageV;
    const triCount = idxAttr ? (idxAttr.count / 3) : (posAttr.count / 3);
    const mw = leaf.mesh.matrixWorld;
    const rect = stage.getBoundingClientRect();

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      const u0 = uvAttr.getX(i0), v0 = uvAttr.getY(i0);
      const u1 = uvAttr.getX(i1), v1 = uvAttr.getY(i1);
      const u2 = uvAttr.getX(i2), v2 = uvAttr.getY(i2);
      const denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
      if (Math.abs(denom) < 1e-10) continue;
      const a = ((v1 - v2) * (targetU - u2) + (u2 - u1) * (targetV - v2)) / denom;
      const b = ((v2 - v0) * (targetU - u2) + (u0 - u2) * (targetV - v2)) / denom;
      const c = 1 - a - b;
      if (a >= -1e-4 && b >= -1e-4 && c >= -1e-4) {
        const px = a * posAttr.getX(i0) + b * posAttr.getX(i1) + c * posAttr.getX(i2);
        const py = a * posAttr.getY(i0) + b * posAttr.getY(i1) + c * posAttr.getY(i2);
        const pz = a * posAttr.getZ(i0) + b * posAttr.getZ(i1) + c * posAttr.getZ(i2);
        _scP.set(px, py, pz).applyMatrix4(mw).project(app.camera);
        return rect.left + (_scP.x * 0.5 + 0.5) * rect.width;
      }
    }
    return null;
  }

  function buildTrackProjector(leaf, u0, u1, vMid, segments = 8) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const f = i / segments;
      const x = projectPageUVToClientX(leaf, u0 + (u1 - u0) * f, vMid);
      if (x === null || !Number.isFinite(x)) return null;
      pts.push({ f, x });
    }
    if (pts.length < 2 || pts[pts.length - 1].x - pts[0].x < 4) return null;
    return pts;
  }

  function fracFromTrackProjector(pts, clientX) {
    if (clientX <= pts[0].x) return 0;
    const last = pts[pts.length - 1];
    if (clientX >= last.x) return 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      if (clientX >= p0.x && clientX <= p1.x) {
        const span = p1.x - p0.x;
        return span > 1e-4 ? (p0.f + ((clientX - p0.x) / span) * (p1.f - p0.f)) : p0.f;
      }
    }
    return 0;
  }

  function isInteractiveHit(hit) {
    return !!(hit && (
      hit.type === 'btn' ||
      hit.type === 'slider' ||
      hit.type === 'check' ||
      hit.type === 'select' ||
      hit.type === 'quiz' ||
      hit.type === 'code' ||
      hit.type === 'copy' ||
      hit.type === 'nav'
    ));
  }

  let pendingDragPt = null;
  let lastHoverRayT = 0;

  function flushPendingDrag() {
    if (!activeDrag || !pendingDragPt) return;
    const { x, y } = pendingDragPt;
    pendingDragPt = null;
    if (activeDrag.proj) {
      // O(1) pre-projected curved-page drag (zero 3D raycasting)
      labBridge.applySliderFrac(activeDrag.hit, fracFromTrackProjector(activeDrag.proj, x));
      return;
    }
    const ph = raycastPageUV(x, y);
    if (ph && ph.pageNum === activeDrag.hit.rec.globalPage) {
      labBridge.handlePointerMove(activeDrag.hit, ph.u);
    }
  }
  // Flush pending drag inside main.js frame() right BEFORE WebGL render (eliminates +1 frame latency)
  app.onBeforeFrameRender = flushPendingDrag;

  // Direct WebGL Fast-Nav for Ctrl+Wheel zoom & wheel pan while zoomed
  stage.addEventListener('wheel', (e) => {
    if (!reader.isOpen || reader.meta?.id !== BOOK_ID) return;
    if ((reader.flights && reader.flights.length > 0) || reader.lifted) return;
    const rz = restZoom();
    const curZ = reader.zoom || rz;
    const isZoomWheel = e.ctrlKey || e.metaKey;
    const isPanWheel = !isZoomWheel && isZoomed();
    if (!isZoomWheel && !isPanWheel) return;

    e.stopImmediatePropagation();
    e.preventDefault();

    if (isZoomWheel) {
      const z0 = curZ;
      const step = Math.exp(-Math.max(-0.35, Math.min(0.35, (e.deltaY * (e.deltaMode === 1 ? 32 : 1)) * 0.0022)));
      const maxZ = Math.max(3.5, rz * 2.5);
      const z1 = Math.max(rz, Math.min(maxZ, z0 * step));
      const rect = stage.getBoundingClientRect();
      const ax = e.clientX - (rect.left + rect.width * 0.5);
      const ay = e.clientY - (rect.top + rect.height * 0.5);
      const w0 = reader.worldPerPx(z0), w1 = reader.worldPerPx(z1);
      applyDirectCam(z1, reader.pan.x + ax * (w0 - w1), reader.pan.y - ay * (w0 - w1), { fast: true });
    } else {
      const wpp = reader.worldPerPx(curZ) * (e.deltaMode === 1 ? 36 : 1);
      applyDirectCam(curZ, reader.pan.x + e.deltaX * wpp, reader.pan.y - e.deltaY * wpp, { fast: true });
    }
  }, { capture: true, passive: false });

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const ph = raycastPageUV(e.clientX, e.clientY);
    const hit = ph ? labBridge.hitLabAt(ph.pageNum, ph.u, ph.v) : null;
    if (!hit && e.pointerType === 'mouse' && isZoomed() && !reader.tool) {
      e.stopImmediatePropagation();
      e.preventDefault();
      navState.pending = true;
      navState.dragging = false;
      navState.pointerId = e.pointerId;
      navState.startX = e.clientX;
      navState.startY = e.clientY;
      navState.t0 = performance.now();
      navState.dragPanX0 = reader.pan.x;
      navState.dragPanY0 = reader.pan.y;
      return;
    }
    if (!hit) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch {}
    if (hit.type === 'slider' && hit.rec && hit.rec.ctrlRect && hit.box) {
      const cr = hit.rec.ctrlRect;
      const u0 = cr.x + hit.box.x0 * cr.w;
      const u1 = cr.x + hit.box.x1 * cr.w;
      const vMid = cr.y + ((hit.box.y0 + hit.box.y1) * 0.5) * cr.h;
      const proj = buildTrackProjector(ph.leaf, u0, u1, vMid, 8);
      activeDrag = { hit, pointerId: e.pointerId, proj };
      stage.classList.add('md-interactive-grabbing');
      if (proj) labBridge.applySliderFrac(hit, fracFromTrackProjector(proj, e.clientX));
      else labBridge.handlePointerDown(hit, ph.u);
    } else {
      activeDrag = null;
      labBridge.handlePointerDown(hit, ph.u);
    }
    wakeLabLoop();
  }, { capture: true });

  stage.addEventListener('pointermove', (e) => {
    if (navState.pending && e.pointerId === navState.pointerId) {
      const dist = Math.hypot(e.clientX - navState.startX, e.clientY - navState.startY);
      if (dist > 5) {
        navState.pending = false;
        navState.dragging = true;
        clearTimeout(navState.settleTimer);
        app.setFastNav && app.setFastNav(true);
        try { stage.setPointerCapture(e.pointerId); } catch {}
        stage.classList.add('md-interactive-grabbing');
      } else {
        e.stopImmediatePropagation();
        return;
      }
    }
    if (navState.dragging && e.pointerId === navState.pointerId) {
      e.stopImmediatePropagation();
      e.preventDefault();
      const curZ = reader.zoom || restZoom();
      const wpp = reader.worldPerPx(curZ);
      applyDirectCam(
        curZ,
        navState.dragPanX0 - (e.clientX - navState.startX) * wpp,
        navState.dragPanY0 + (e.clientY - navState.startY) * wpp,
        { fast: true }
      );
      return;
    }
    if (activeDrag && e.pointerId === activeDrag.pointerId) {
      e.stopImmediatePropagation();
      e.preventDefault();
      pendingDragPt = { x: e.clientX, y: e.clientY };
      return;
    }
    // Throttle hover raycasting to ~15fps so mouse movement doesn't burn CPU/GPU
    const now = performance.now();
    if (now - lastHoverRayT < 65) return;
    lastHoverRayT = now;
    const ph = raycastPageUV(e.clientX, e.clientY);
    const hit = ph ? labBridge.hitLabAt(ph.pageNum, ph.u, ph.v) : null;
    stage.classList.toggle('md-interactive-hover', isInteractiveHit(hit));
  }, { capture: true });

  const endDrag = (e) => {
    if (navState.pending && e && e.pointerId === navState.pointerId) {
      e.stopImmediatePropagation();
      navState.pending = false;
      if (e.type === 'pointerup' && (performance.now() - navState.t0) < (app.tapMs || 450)) {
        const now = performance.now();
        const x = e.clientX, y = e.clientY;
        const isDbl = (now - navState.lastClickT) < 340 && Math.hypot(x - navState.lastClickX, y - navState.lastClickY) < 40;
        if (isDbl && (!reader.inMargin || !reader.inMargin(x, y))) {
          navState.lastClickT = 0;
          applyDirectCam(restZoom(), reader.rest ? reader.rest.x : 0, reader.rest ? reader.rest.y : 0, { fast: false });
        } else {
          navState.lastClickT = now;
          navState.lastClickX = x;
          navState.lastClickY = y;
          const dir = reader.turnAt ? reader.turnAt(x, y) : 0;
          if (dir > 0) reader.turnOne(1);
          else if (dir < 0) reader.turnOne(-1);
        }
      }
      return;
    }
    if (navState.dragging && e && e.pointerId === navState.pointerId) {
      e.stopImmediatePropagation();
      try { stage.releasePointerCapture(e.pointerId); } catch {}
      navState.dragging = false;
      stage.classList.remove('md-interactive-grabbing');
      scheduleNavSettle(80);
      return;
    }
    if (!activeDrag || (e && e.pointerId !== activeDrag.pointerId)) {
      stage.classList.remove('md-interactive-grabbing');
      return;
    }
    e && e.stopImmediatePropagation();
    flushPendingDrag();
    try { e && stage.releasePointerCapture(e.pointerId); } catch {}
    const pageNum = activeDrag.hit?.rec?.globalPage || 0;
    activeDrag = null;
    stage.classList.remove('md-interactive-grabbing');
    if (pageNum) {
      flushPage2D(pageNum);
      if (pagesMissingMips.has(pageNum)) {
        const rec = pageStore.get(pageNum);
        const glTex = rec && renderer.properties.get(rec.tex)?.__webglTexture;
        if (glTex) scheduleMipRestore(pageNum, glTex, 180);
      }
    }
  };
  stage.addEventListener('pointerup', endDrag, { capture: true });
  stage.addEventListener('pointercancel', endDrag, { capture: true });
  stage.addEventListener('pointerleave', () => {
    stage.classList.remove('md-interactive-hover', 'md-interactive-grabbing');
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'f' || e.key === 'F') { framePop.hidden = !framePop.hidden; }
    else if (e.key === 'l' || e.key === 'L') { document.getElementById('light-btn')?.click(); }
    else if (e.key === 'ArrowRight') { reader.turnOne(1); }
    else if (e.key === 'ArrowLeft') { reader.turnOne(-1); }
    else if (e.key === '0') { reader.home(); syncBar(); }
  });

  wakeLabLoop();
}

bootMdBook().catch((err) => {
  console.error('[MD Folio 3D]', err);
  const sub = document.getElementById('md-loading-sub');
  if (sub) sub.textContent = `Error: ${err.message}`;
});
