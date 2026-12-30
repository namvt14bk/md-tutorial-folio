#!/usr/bin/env node
/**
 * MD Tutorial HTML Module -> Folio 3D Book Converter
 * Zero-dependency: Node 24 + headless Chrome/Edge via CDP.
 *
 * Usage:
 *   node tools/md-to-3d-book.mjs modules/01-intro.html
 *   node tools/md-to-3d-book.mjs --all
 *
 * Output per module (assets/books/md-<id>/):
 *   - book.pdf         (1024x1325 vector PDF, crisp at any zoom)
 *   - pages-meta.json  (normalized [0..1] rects for labs, controls, quizzes, code hotspots)
 *   - book-meta.json   (title, outline, page count)
 * And updates assets/md/volumes-meta.json as ONE unified single-volume book ("md").
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VOLUMES_META_PATH = path.join(ROOT, 'assets', 'md', 'volumes-meta.json');
const VOLUME_ID = 'md';
const VOLUME_TITLE = 'Molecular Dynamics Tutorial';
const VOLUME_SUBTITLE = 'A Concept-First Interactive Edition · Core, Water & Supplements';

const MODULE_ORDER = [
  { file: 'index.html', chId: 'md-00', num: '0', label: 'Course Home' },
  { file: '01-intro.html', chId: 'md-01', num: '1', label: 'Module 1' },
  { file: '02-physics.html', chId: 'md-02', num: '2', label: 'Module 2' },
  { file: '03-nonbonded.html', chId: 'md-03', num: '3', label: 'Module 3' },
  { file: '04-1d-simulations.html', chId: 'md-04', num: '4', label: 'Module 4' },
  { file: '05-sampling.html', chId: 'md-05', num: '5', label: 'Module 5' },
  { file: '06-umbrella.html', chId: 'md-06', num: '6', label: 'Module 6' },
  { file: '07-metadynamics.html', chId: 'md-07', num: '7', label: 'Module 7' },
  { file: '08-lj-fluid.html', chId: 'md-08', num: '8', label: 'Module 8' },
  { file: '09-water-model.html', chId: 'md-09', num: '9', label: 'Module 9' },
  { file: '10-water-models.html', chId: 'md-10', num: '10', label: 'Module 10' },
  { file: '11-mb-pol.html', chId: 'md-11', num: '11', label: 'Module 11' },
  { file: '12-water-properties.html', chId: 'md-12', num: '12', label: 'Module 12' },
  { file: 's1-choosing-cvs.html', chId: 'md-s1', num: 'S1', label: 'Supplement S1' },
  { file: 's2-wham.html', chId: 'md-s2', num: 'S2', label: 'Supplement S2' },
  { file: 's3-pme.html', chId: 'md-s3', num: 'S3', label: 'Supplement S3' },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not find Chrome or Edge. Set CHROME_PATH environment variable.');
}

function rewriteModuleHtmlForOfflinePdf(html) {
  // Replace CDN KaTeX with local vendor/katex, stub Plotly & highlight.js so PDF build is 100% offline & instant.
  return html
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[^/]+\/dist\/katex\.min\.css/g,
      '/vendor/katex/katex.min.css'
    )
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[^/]+\/dist\/katex\.min\.js/g,
      '/vendor/katex/katex.min.js'
    )
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[^/]+\/dist\/contrib\/auto-render\.min\.js/g,
      '/vendor/katex/contrib/auto-render.min.js'
    )
    .replace(
      /<script[^>]*plotly[^>]*><\/script>/gi,
      '<script>window.Plotly={react:()=>Promise.resolve(),newPlot:()=>Promise.resolve(),Plots:{resize:()=>{}}};</script>'
    )
    .replace(
      /<script[^>]*highlight\.js[^>]*><\/script>/gi,
      '<script>window.hljs={highlightElement:()=>{}};</script>'
    )
    // Escape bare "<" inside display math (e.g. \sum_{i<j} -> \sum_{i&lt;j}) so HTML parser never eats following tables!
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, eq) => `$$${eq.replace(/<(?=[a-zA-Z])/g, '&lt;')}$$`);
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        return res.end();
      }
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.resolve(ROOT, rel);
      if (!full.startsWith(ROOT)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      fs.readFile(full, (err, data) => {
        if (err) {
          res.writeHead(404);
          return res.end('Not found');
        }
        const ext = path.extname(full).toLowerCase();
        if (ext === '.html' && rel.startsWith('modules/')) {
          const rewritten = rewriteModuleHtmlForOfflinePdf(data.toString('utf8'));
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
          return res.end(rewritten);
        }
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function launchBrowser(browserPath) {
  const port = 9300 + Math.floor(Math.random() * 400);
  const userDataDir = path.join(ROOT, '.tmp-chrome-md-profile');
  fs.rmSync(userDataDir, { recursive: true, force: true });

  const proc = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--hide-scrollbars',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await resp.json();
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) {
        wsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error('Timed out waiting for Chrome DevTools Protocol.');
  }
  return { proc, wsUrl, userDataDir };
}

function connectCDP(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej, method });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        on(event, fn) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event).add(fn);
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener('error', (err) => reject(err));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej, method } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(`CDP ${method}: ${msg.error.message}`));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });
  });
}

function updateVolumeRegistry(chEntry) {
  fs.mkdirSync(path.dirname(VOLUMES_META_PATH), { recursive: true });
  let registry = { volumes: {} };
  if (fs.existsSync(VOLUMES_META_PATH)) {
    try {
      registry = JSON.parse(fs.readFileSync(VOLUMES_META_PATH, 'utf8')) || { volumes: {} };
    } catch {}
  }
  registry.volumes = registry.volumes || {};
  const vol =
    registry.volumes[VOLUME_ID] ||
    (registry.volumes[VOLUME_ID] = {
      title: VOLUME_TITLE,
      subtitle: VOLUME_SUBTITLE,
      chapters: {},
      totalPages: 0,
    });
  vol.title = VOLUME_TITLE;
  vol.subtitle = VOLUME_SUBTITLE;
  vol.chapters = vol.chapters || {};
  vol.chapters[chEntry.chId] = {
    title: chEntry.chTitle,
    shortTitle: chEntry.shortTitle,
    order: chEntry.order,
    htmlFile: chEntry.htmlFile,
    pages: chEntry.pageCount,
    pdfFile: chEntry.pdfFile,
  };
  // Keep ordered by MODULE_ORDER
  const ordered = {};
  for (let i = 0; i < MODULE_ORDER.length; i++) {
    const id = MODULE_ORDER[i].chId;
    if (vol.chapters[id]) ordered[id] = vol.chapters[id];
  }
  vol.chapters = ordered;
  vol.totalPages = Object.values(vol.chapters).reduce((s, c) => s + (Number(c.pages) || 0), 0);
  fs.writeFileSync(VOLUMES_META_PATH, JSON.stringify(registry, null, 2), 'utf8');
  return vol.totalPages;
}

// Executed inside headless Chrome to typeset and paginate an MD Tutorial module HTML
function buildMdBookLayoutInPage(outRelDir, modMeta, opts = {}) {
  const inlineAllCode = !!opts.inlineCode;
  return (async () => {
    // 1. Wait for KaTeX + fonts
    for (let i = 0; i < 40; i++) {
      if (document.querySelector('.katex') || !document.body.textContent.includes('$')) break;
      await new Promise((r) => setTimeout(r, 80));
    }
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    // 2. Metadata
    const eyebrowText = (document.querySelector('.hero .eyebrow')?.textContent || modMeta.label).trim();
    const titleText = (document.querySelector('.hero h1')?.textContent || document.title).trim();
    const ledeEl = document.querySelector('.hero .lede');
    const ledeHtml = ledeEl ? ledeEl.innerHTML.trim() : '';
    const headerLeft = 'MOLECULAR DYNAMICS TUTORIAL · 24SSUMAN';
    const headerRight = `${modMeta.label.toUpperCase()} · ${titleText.toUpperCase()}`;

    // 3. Inject LaTeX Book CSS (1024x1325 @ 2x DPR = 2048x2650 vector PDF)
    const style = document.createElement('style');
    style.id = 'md-folio-book-style';
    style.textContent = `
      @font-face {
        font-family: 'FolioSerif';
        src: url('/fonts/folio-serif.woff2') format('woff2');
        font-weight: 400; font-style: normal;
      }
      @font-face {
        font-family: 'FolioSerif';
        src: url('/fonts/folio-serif-italic.woff2') format('woff2');
        font-weight: 400; font-style: italic;
      }
      @font-face {
        font-family: 'FolioDisplay';
        src: url('/fonts/folio-display.woff2') format('woff2');
        font-weight: 400; font-style: normal;
      }
      @font-face {
        font-family: 'FolioCaps';
        src: url('/fonts/folio-caps.woff2') format('woff2');
        font-weight: 400; font-style: normal;
      }
      @page { size: 1024px 1325px; margin: 0; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0 !important; padding: 0 !important;
        background: #ffffff !important; color: #1a1917 !important;
        font-family: 'FolioSerif', Georgia, serif !important;
        -webkit-font-smoothing: antialiased;
      }
      @media print {
        .book-page { break-after: page; page-break-after: always; break-inside: avoid; }
        .book-page:last-child { break-after: auto; page-break-after: auto; }
      }
      #book-pages-root { display: block; margin: 0; padding: 0; }
      .book-page {
        position: relative; width: 1024px; height: 1325px;
        background: #ffffff; color: #1a1917; overflow: hidden;
      }
      .book-running-head {
        position: absolute; top: 34px; left: 72px; right: 72px;
        display: flex; justify-content: space-between; align-items: baseline; gap: 18px;
        padding-bottom: 6px; border-bottom: 0.7px solid rgba(27,59,90,0.22);
        font-family: 'FolioCaps', Georgia, serif; font-size: 12px;
        letter-spacing: 0.055em; color: #64748b; white-space: nowrap;
      }
      .book-running-head > span:first-child { flex-shrink: 0; }
      .book-running-head > span:last-child {
        min-width: 0; overflow: hidden; text-overflow: ellipsis;
      }
      .book-content {
        position: absolute; top: 78px; left: 72px; width: 880px; height: 1174px;
        overflow: hidden;
      }
      .book-page.is-first .book-content { top: 56px; height: 1196px; }
      .book-page-num {
        position: absolute; bottom: 32px; left: 0; right: 0; text-align: center;
        font-family: 'FolioSerif', Georgia, serif; font-size: 16px; color: #475569;
      }

      /* Title block */
      .bk-title-block {
        padding-bottom: 12px; margin-bottom: 14px;
        border-bottom: 2px solid #1b3b5a;
      }
      .bk-kicker {
        font-family: 'FolioCaps', Georgia, serif; font-size: 14px;
        letter-spacing: 0.14em; color: #1b3b5a; text-transform: uppercase; margin-bottom: 4px;
      }
      .bk-h1 {
        font-family: 'FolioDisplay', Georgia, serif; font-size: 38px; font-weight: 400;
        line-height: 1.14; margin: 0 0 8px; color: #0f172a;
      }
      .bk-lede {
        font-size: 18.5px; line-height: 1.44; font-style: italic;
        color: #334155; margin: 0 0 6px;
      }
      .bk-subtitle { font-size: 14px; line-height: 1.4; color: #64748b; margin: 0; }

      /* Headings & prose */
      .bk-h2 {
        font-family: 'FolioSerif', Georgia, serif; font-size: 25px; font-weight: 700;
        line-height: 1.26; color: #0f172a; margin: 18px 0 9px;
        padding-bottom: 4px; border-bottom: 0.7px solid rgba(27,59,90,0.2);
      }
      .bk-h2 .lesson-num {
        font-family: 'FolioCaps', Georgia, serif; font-size: 14px;
        font-weight: 600; color: #1b3b5a; letter-spacing: 0.08em;
        margin-right: 10px; text-transform: uppercase;
      }
      .book-content > .bk-h2:first-child { margin-top: 0; }
      .bk-h3 {
        font-family: 'FolioSerif', Georgia, serif; font-size: 20.5px; font-weight: 700;
        margin: 15px 0 6px; color: #1e293b;
      }
      .bk-h4 {
        font-family: 'FolioCaps', Georgia, serif; font-size: 15px; font-weight: 700;
        margin: 11px 0 5px; color: #1b3b5a; letter-spacing: 0.04em;
      }
      .bk-p {
        font-family: 'FolioSerif', Georgia, serif; font-size: 19.5px;
        line-height: 1.48; text-align: justify; hyphens: auto;
        margin: 0 0 10px; color: #1a1917;
      }
      .bk-p code, .bk-list code, .bk-callout code, .bk-table code, .bk-card code {
        font-family: ui-monospace, Menlo, Consolas, monospace;
        font-size: 15.5px; background: #f1f5f9; padding: 1px 4px; border-radius: 3px;
        color: #1b3b5a;
      }
      .bk-list {
        margin: 5px 0 11px; padding-left: 36px;
        font-size: 19px; line-height: 1.46; text-align: justify; color: #1e293b;
      }
      .bk-list li { margin-bottom: 6px; }
      .bk-math {
        margin: 10px 0 13px; text-align: center; font-size: 19px; overflow: hidden;
      }
      .katex-display { margin: 0.45em 0 !important; }
      .katex { font-size: 1.04em !important; }

      /* Callouts & Objectives */
      .bk-callout {
        margin: 10px 0 12px; padding: 10px 15px;
        background: #f8fafc; border: 0.8px solid #cbd5e1;
        border-left: 3.5px solid #1b3b5a; font-size: 17.5px; line-height: 1.44;
      }
      .bk-callout.tip { background: #f4f9f7; border-left-color: #0f766e; }
      .bk-callout.warn { background: #fef8f4; border-left-color: #c2410c; }
      .bk-callout.key { background: #f4f6fb; border-left-color: #1d4ed8; }
      .bk-callout-title {
        font-family: 'FolioCaps', Georgia, serif; font-size: 13.5px; font-weight: 700;
        letter-spacing: 0.08em; text-transform: uppercase; color: #1b3b5a; margin-bottom: 4px;
      }
      .bk-callout.tip .bk-callout-title { color: #0f766e; }
      .bk-callout.warn .bk-callout-title { color: #c2410c; }
      .bk-callout p { margin: 0 0 6px; font-size: 17.5px; line-height: 1.44; text-align: justify; }
      .bk-callout p:last-child, .bk-callout ul:last-child { margin-bottom: 0; }
      .bk-callout > :first-child { margin-top: 0 !important; }
      .bk-callout h2 { margin: 0 0 6px; font-size: 20px; line-height: 1.25; }
      .bk-callout ul { margin: 4px 0 0; padding-left: 22px; font-size: 17.2px; }
      .bk-callout li { margin-bottom: 4px; }

      /* 2-col cards */
      .bk-cards {
        display: grid; grid-template-columns: 1fr 1fr; gap: 11px;
        margin: 10px 0 13px;
      }
      .bk-card {
        padding: 10px 13px; background: #fbfcfd;
        border: 0.8px solid #cbd5e1; font-size: 17px; line-height: 1.4;
      }
      .bk-card h4 { margin: 0 0 5px; font-size: 16.5px; color: #1b3b5a; }
      .bk-card p { margin: 0 0 5px; font-size: 16.5px; }
      .bk-card p:last-child { margin-bottom: 0; }
      .bk-card .card-num {
        display: inline-block; width: 22px; height: 22px; line-height: 22px;
        text-align: center; border-radius: 50%; background: #1b3b5a; color: #fff;
        font-size: 12.5px; font-weight: 700; margin-right: 6px; font-family: system-ui, sans-serif;
      }

      /* Booktabs tables */
      .bk-table {
        width: 100%; border-collapse: collapse; margin: 11px 0 14px;
        font-size: 16px; line-height: 1.38;
        border-top: 1.6px solid #1e293b; border-bottom: 1.6px solid #1e293b;
      }
      .bk-table thead th {
        text-align: left; font-weight: 700; color: #0f172a;
        padding: 7px 9px; border-bottom: 1px solid #475569;
        background: #f8fafc;
      }
      .bk-table td {
        padding: 6px 9px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top;
      }
      .bk-table tr:last-child td { border-bottom: none; }

      /* Code blocks (short inline & compact listing card for long scripts) */
      .bk-code {
        margin: 9px 0 12px; border: 0.8px solid #cbd5e1; background: #f8fafc;
      }
      .bk-code-head {
        display: flex; justify-content: space-between; align-items: center; gap: 10px;
        padding: 4px 8px 4px 11px; background: #eef2f6; border-bottom: 0.6px solid #cbd5e1;
        font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; color: #334155;
      }
      .bk-code-head-right {
        display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0;
      }
      .bk-copy-slot {
        display: inline-block; width: 78px; height: 22px; flex-shrink: 0;
        border-radius: 4px; background: transparent;
      }
      .bk-code pre {
        margin: 0; padding: 8px 11px;
        font-family: ui-monospace, Menlo, Consolas, monospace;
        font-size: 14.5px; line-height: 1.4; white-space: pre-wrap; word-break: break-word;
        color: #1e293b;
      }
      .bk-code pre.bk-code-out {
        background: #f1f5f9; border-top: 0.6px dashed #94a3b8;
        color: #334155; font-size: 13.5px;
      }
      .bk-code-listing {
        margin: 9px 0 12px; border: 0.85px solid #94a3b8;
        border-left: 3.5px solid #1b3b5a; background: #f8fafc;
      }
      .bk-code-listing .bk-code-foot {
        padding: 6px 11px; background: #e8eef5; border-top: 0.6px solid #cbd5e1;
        font-family: system-ui, sans-serif; font-size: 13px; font-weight: 600;
        color: #1b3b5a; display: flex; justify-content: space-between; align-items: center;
      }

      /* Interactive Lab Slot */
      .bk-lab-block { margin: 13px 0 15px; }
      .bk-lab-frame { border: 1px solid #94a3b8; background: #ffffff; }
      .bk-lab-canvas-slot {
        width: 100%; background: #ffffff;
        display: flex; align-items: center; justify-content: center;
        font-family: 'FolioCaps', Georgia, serif; font-size: 12.5px;
        letter-spacing: 0.05em; color: #94a3b8;
      }
      .bk-lab-ctrl-slot {
        width: 100%; background: #f4f1ea; border-top: 0.9px solid #cbd5e1;
        display: flex; align-items: center; justify-content: center;
        font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; color: #64748b;
      }
      .bk-lab-cap {
        margin-top: 7px; font-size: 17px; line-height: 1.4; color: #334155; text-align: justify;
      }
      .bk-lab-cap strong { color: #1b3b5a; }
      .bk-lab-cap .katex { font-size: 0.98em !important; }

      /* Micro-Quiz Box */
      .bk-quiz-block {
        margin: 12px 0 14px; padding: 12px 16px 10px;
        background: #f8f7f3; border: 1px solid #c8c2b8;
      }
      .bk-quiz-head {
        font-family: 'FolioCaps', Georgia, serif; font-size: 14.5px; font-weight: 700;
        letter-spacing: 0.08em; color: #1b3b5a; margin-bottom: 5px;
      }
      .bk-quiz-q {
        font-size: 18.5px; font-weight: 600; line-height: 1.4; color: #0f172a; margin-bottom: 7px;
      }
      .bk-quiz-opts {
        display: flex; flex-direction: column; gap: 5px;
        font-size: 17.5px; line-height: 1.4; color: #1e293b; margin-bottom: 9px;
      }
      .bk-quiz-stamp-slot { width: 100%; height: 108px; background: #f8f7f3; }

      /* References / footnotes */
      .bk-fig { margin: 10px 0; text-align: center; }
      .bk-fig svg { max-width: 96%; max-height: 520px; height: auto; display: block; margin: 0 auto; }
      .bk-fig figcaption { font-size: 14.5px; color: #475569; margin-top: 5px; }

      /* Interactive Course Home module button grid */
      .bk-nav-grid {
        display: grid; grid-template-columns: repeat(2, 1fr); gap: 9px;
        margin: 8px 0 12px;
      }
      .bk-nav-slot {
        height: 62px; border-radius: 6px; background: #f8f6f0;
      }
    `;
    document.head.appendChild(style);

    if (document.fonts && document.fonts.load) {
      await Promise.all([
        document.fonts.load("17.5px 'FolioSerif'"),
        document.fonts.load("italic 16.5px 'FolioSerif'"),
        document.fonts.load("33px 'FolioDisplay'"),
        document.fonts.load("13px 'FolioCaps'"),
      ]).catch(() => {});
      await document.fonts.ready;
    }

    // 4. Parse article.content into atomic blocks
    const content = document.querySelector('article.content') || document.querySelector('main');
    const blocks = [];
    const codeSnippets = [];

    // Title block
    const titleEl = document.createElement('div');
    titleEl.className = 'bk-title-block';
    const metaChips = modMeta.chId === 'md-00'
      ? ''
      : Array.from(content.querySelectorAll('.hero .meta-row .chip'))
      .map((s) => {
        const cl = s.cloneNode(true);
        cl.querySelectorAll('.katex-mathml, annotation').forEach((n) => n.remove());
        cl.querySelectorAll('a').forEach((a) => a.replaceWith(document.createTextNode(a.textContent)));
        return cl.innerHTML.trim();
      })
      .join('  ·  ');
    titleEl.innerHTML = `
      <div class="bk-kicker">${eyebrowText}</div>
      <h1 class="bk-h1">${titleText}</h1>
      ${ledeHtml ? `<p class="bk-lede">${ledeHtml}</p>` : ''}
      ${metaChips ? `<p class="bk-subtitle">${metaChips}</p>` : ''}
    `;
    blocks.push({ el: titleEl, kind: 'title', outlineTitle: `${modMeta.label}: ${titleText}` });

    // Pull objectives & hero callouts right after title
    const hero = content.querySelector('header.hero');
    if (hero) {
      for (const ch of Array.from(hero.children)) {
        if (ch.classList.contains('objectives') || ch.classList.contains('callout')) {
          pushElement(ch);
        }
      }
    }

    let labIdx = 0;
    let quizIdx = 0;
    let codeIdx = 0;

    function cleanCloned(node) {
      const cl = node.cloneNode(true);
      cl.querySelectorAll('.anchor, .copy-btn').forEach((n) => n.remove());
      return cl;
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

    function pushCodeNode(node) {
      codeIdx++;
      const codeId = `code${codeIdx}`;
      const sumEl = node.querySelector(':scope > summary');
      const title = sumEl ? sumEl.textContent.replace(/python$/i, '').trim() : `Python code ${codeIdx}`;
      const pre = node.querySelector('pre:not(.output)');
      const outPre = node.querySelector('pre.output');
      const codeText = pre ? (pre.querySelector('code')?.textContent || pre.textContent).replace(/^\n+|\s+$/g, '') : '';
      const outText = outPre ? outPre.textContent.replace(/^\n+|\s+$/g, '') : '';
      if (!codeText && !outText) return;
      const lines = codeText ? codeText.split('\n') : [];
      codeSnippets.push({ id: codeId, title, code: codeText, output: outText });

      if (inlineAllCode) {
        const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const el = document.createElement('div');
        el.className = 'bk-code';
        el.innerHTML = `
          <div class="bk-code-head"><span>${esc(title)}</span><span>${lines.length} lines · python</span></div>
          ${codeText ? `<pre>${highlightPythonHtml(codeText)}</pre>` : ''}
          ${outText ? `<pre class="bk-code-out">${esc(outText)}</pre>` : ''}
        `;
        blocks.push({ el, kind: 'code', codeMeta: { codeId, title, lines, outText } });
      } else if (lines.length <= 16 && outText.split('\n').length <= 8) {
        const el = document.createElement('div');
        el.className = 'bk-code';
        const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        el.innerHTML = `
          <div class="bk-code-head"><span>${esc(title)}</span><span>python</span></div>
          ${codeText ? `<pre>${highlightPythonHtml(codeText)}</pre>` : ''}
          ${outText ? `<pre class="bk-code-out">${esc(outText)}</pre>` : ''}
        `;
        blocks.push({ el, kind: 'code' });
      } else {
        const el = document.createElement('div');
        el.className = 'bk-code-listing';
        el.dataset.bookCodeId = codeId;
        const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const preview = lines.slice(0, 5).join('\n') + (lines.length > 5 ? `\n# ... (${lines.length - 5} more lines)` : '');
        el.innerHTML = `
          <div class="bk-code-head"><span>${esc(title)}</span><span>${lines.length} lines</span></div>
          <pre>${highlightPythonHtml(preview)}</pre>
          <div class="bk-code-foot"><span>Click to view &amp; copy full Python listing</span><span>⤢ Open Listing</span></div>
        `;
        blocks.push({ el, kind: 'code-listing' });
      }
    }

    function pushLabNode(node) {
      labIdx++;
      const labId = node.id || node.parentElement?.id || `lab-${labIdx}`;
      const titleEl = node.querySelector('.lab-title');
      const labTitle = titleEl ? titleEl.textContent.trim() : `Interactive Lab ${labIdx}`;
      const introEl = node.querySelector('.lab-intro');
      let introHtml = '';
      if (introEl) {
        const cl = cleanCloned(introEl);
        const firstP = cl.querySelector('p');
        if (firstP) {
          // Keep full KaTeX HTML intact inside the first paragraph (never slice HTML tags!)
          introHtml = firstP.innerHTML.trim();
        } else {
          introHtml = cl.innerHTML.trim();
        }
      }

      const stage = node.querySelector('.lab-stage');
      const nPanels = stage ? stage.children.length : 1;
      const hasReadouts = !!(stage && stage.querySelector('.readouts'));
      const visualEls = stage
        ? Array.from(stage.children).filter((c) => c.classList.contains('sim') || c.classList.contains('plot') || c.tagName === 'CANVAS')
        : [];
      const nVisual = Math.max(1, visualEls.length);
      const explicitCols = stage
        ? (stage.classList.contains('cols-3') ? 3 : stage.classList.contains('cols-2') ? 2 : 0)
        : 0;
      const gridCols = explicitCols > 0
        ? Math.min(nVisual, explicitCols)
        : (nVisual === 1 ? 1 : nVisual === 2 ? 2 : nVisual === 4 ? 2 : 3);

      // Count EXACT rows matching compositeStage() (respecting .span-all!)
      let rows = 0;
      let colUsed = 0;
      for (const el of visualEls) {
        if (el.classList.contains('span-all') && gridCols > 1) {
          if (colUsed > 0) { rows++; colUsed = 0; }
          rows++;
        } else {
          colUsed++;
          if (colUsed >= gridCols) { rows++; colUsed = 0; }
        }
      }
      if (colUsed > 0) rows++;
      rows = Math.max(1, rows);

      // Balanced plot-area heights (on 880px book column width) so NO graph is squished/flat!
      let plotAreaH;
      if (labId === 'lab-mic' || labId === 'lab-pbc') {
        plotAreaH = 440;
      } else if (labId === 'lab-md-vs-mc') {
        plotAreaH = 310;
      } else if (rows === 1) {
        plotAreaH = nVisual === 1 ? 350 : 320;
      } else if (rows === 2) {
        plotAreaH = 510;
      } else {
        plotAreaH = Math.min(680, rows * 220);
      }
      // Reserve extra vertical space for the readout bar so it NEVER steals height from the plots
      const roReserve = hasReadouts ? 56 : 0;
      const canvasH = plotAreaH + roReserve;

      const ctlBox = node.querySelector('.lab-controls');
      const nSliders = ctlBox ? ctlBox.querySelectorAll('input[type="range"]').length : 0;
      const nSelects = ctlBox ? ctlBox.querySelectorAll('select').length : 0;
      const nChecks = ctlBox ? ctlBox.querySelectorAll('input[type="checkbox"]').length : 0;
      const nBtns = ctlBox ? ctlBox.querySelectorAll('button.btn').length : 0;
      const nActionRows = nBtns > 0 || nChecks > 0 ? 1 : 0;
      const nSelectRows = nSelects > 0 ? 1 : 0;
      const slPerRow = nSliders <= 2 ? Math.max(1, nSliders) : 3;
      const nSliderRows = nSliders > 0 ? Math.ceil(nSliders / slPerRow) : 0;
      const totalRows = nActionRows + nSelectRows + nSliderRows;
      const ctrlH = totalRows === 0 ? 0 : totalRows * 44 + 16;

      const spec = `panels=${nPanels};ro=${hasReadouts ? 1 : 0};s=${nSliders};sel=${nSelects};chk=${nChecks};b=${nBtns}`;

      const el = document.createElement('div');
      el.className = 'bk-lab-block';
      el.innerHTML = `
        <div class="bk-lab-frame">
          <div class="bk-lab-canvas-slot" style="height:${canvasH}px" data-book-lab-id="${labId}">INTERACTIVE LAB ${modMeta.num}-${labIdx}</div>
          ${ctrlH > 0 ? `<div class="bk-lab-ctrl-slot" style="height:${ctrlH}px" data-book-ctrl-id="${labId}" data-book-ctrl-spec="${spec}">[controls: ${labId}]</div>` : ''}
        </div>
        <div class="bk-lab-cap"><strong>Interactive Lab ${modMeta.num}.${labIdx}: ${labTitle}.</strong>${introHtml ? ' ' + introHtml : ''}</div>
      `;
      blocks.push({ el, kind: 'lab', isFloat: true, outlineTitle: `Lab ${modMeta.num}.${labIdx}: ${labTitle}` });
    }

    function pushQuizNode(node) {
      quizIdx++;
      const qid = node.id || `q${quizIdx}`;
      const qText = node.querySelector('.q')?.innerHTML || '';
      const opts = Array.from(node.querySelectorAll('ol.choices > li')).map((li, idx) => {
        const key = String.fromCharCode(65 + idx);
        const btn = li.querySelector('button');
        const txt = btn ? btn.innerHTML : li.innerHTML;
        return `<span><strong>${key}.</strong> ${txt}</span>`;
      });
      const el = document.createElement('div');
      el.className = 'bk-quiz-block';
      el.innerHTML = `
        <div class="bk-quiz-head">CHECK YOUR UNDERSTANDING · Q${quizIdx}</div>
        <div class="bk-quiz-q">${qText}</div>
        <div class="bk-quiz-opts">${opts.join('')}</div>
        <div class="bk-quiz-stamp-slot" data-book-quiz-id="${qid}"></div>
      `;
      blocks.push({ el, kind: 'quiz' });
    }

    function pushElement(node) {
      if (!node || node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (node.classList.contains('complete-box') || node.classList.contains('pager') || tag === 'footer') return;
      if (tag === 'script' || tag === 'style') return;

      if (tag === 'section') {
        for (const child of Array.from(node.children)) pushElement(child);
        return;
      }

      if (node.classList.contains('lab')) {
        pushLabNode(node);
        return;
      }
      if (node.querySelector(':scope > .lab')) {
        pushLabNode(node.querySelector(':scope > .lab'));
        return;
      }
      if (node.classList.contains('quiz')) {
        pushQuizNode(node);
        return;
      }
      if (node.classList.contains('tabset')) {
        const panels = Array.from(node.querySelectorAll(':scope > .tab-panel'));
        for (const pan of panels) {
          const lbl = pan.dataset.label || 'Tab';
          const h4 = document.createElement('div');
          h4.className = 'bk-h4';
          h4.textContent = lbl;
          blocks.push({ el: h4, kind: 'heading', keepWithNext: true });
          for (const ch of Array.from(pan.children)) pushElement(ch);
        }
        return;
      }
      if (node.classList.contains('code-static') || (tag === 'details' && node.classList.contains('code-cell'))) {
        pushCodeNode(node);
        return;
      }
      if (tag === 'details') {
        const sum = node.querySelector(':scope > summary');
        if (sum) {
          const h4 = document.createElement('div');
          h4.className = 'bk-h4';
          h4.textContent = sum.textContent.trim();
          blocks.push({ el: h4, kind: 'heading', keepWithNext: true });
        }
        for (const ch of Array.from(node.children)) {
          if (ch.tagName.toLowerCase() !== 'summary') pushElement(ch);
        }
        return;
      }
      if (node.classList.contains('table-wrap')) {
        const tbl = node.querySelector('table');
        if (tbl) pushElement(tbl);
        return;
      }
      if (tag === 'table') {
        const el = cleanCloned(node);
        el.className = 'bk-table';
        blocks.push({ el, kind: 'table' });
        return;
      }
      if (node.classList.contains('objectives') || node.classList.contains('callout') || node.classList.contains('takeaways')) {
        const cl = cleanCloned(node);
        const el = document.createElement('div');
        const extra = node.classList.contains('tip')
          ? ' tip'
          : node.classList.contains('warn')
            ? ' warn'
            : node.classList.contains('key')
              ? ' key'
              : '';
        el.className = `bk-callout${extra}`;
        const hHead = cl.querySelector('h2, h3, .callout-title');
        const titleHtml = hHead ? `<div class="bk-callout-title">${hHead.innerHTML.trim()}</div>` : '';
        if (hHead) hHead.remove();
        el.innerHTML = `${titleHtml}${cl.innerHTML}`;
        blocks.push({ el, kind: 'callout' });
        return;
      }
      if (node.classList.contains('cards')) {
        const el = document.createElement('div');
        el.className = 'bk-cards';
        for (const c of Array.from(node.children)) {
          const cl = cleanCloned(c);
          cl.className = 'bk-card';
          el.appendChild(cl);
        }
        blocks.push({ el, kind: 'cards' });
        return;
      }
      if (tag === 'figure') {
        const el = cleanCloned(node);
        el.className = 'bk-fig';
        blocks.push({ el, kind: 'fig', isFloat: true });
        return;
      }
      if (tag === 'h2') {
        const cl = cleanCloned(node);
        const el = document.createElement('h2');
        el.className = 'bk-h2';
        el.innerHTML = cl.innerHTML;
        const cleanTitle = (node.dataset.toc || cl.textContent).replace(/^Lesson\s+\d+\s*/i, '').trim();
        const lessonBadge = node.querySelector('.lesson-num');
        const lessonMatch = lessonBadge ? lessonBadge.textContent.trim().match(/^Lesson\s+(\d+)$/i) : null;
        const lessonNum = lessonMatch ? parseInt(lessonMatch[1], 10) : 0;
        blocks.push({ el, kind: 'heading', keepWithNext: true, outlineTitle: cleanTitle, lessonNum });
        return;
      }
      if (tag === 'h3') {
        const cl = cleanCloned(node);
        const el = document.createElement('h3');
        el.className = 'bk-h3';
        el.innerHTML = cl.innerHTML;
        blocks.push({ el, kind: 'heading', keepWithNext: true });
        return;
      }
      if (tag === 'h4') {
        const cl = cleanCloned(node);
        const el = document.createElement('div');
        el.className = 'bk-h4';
        el.innerHTML = cl.innerHTML;
        blocks.push({ el, kind: 'heading', keepWithNext: true });
        return;
      }
      if (tag === 'p') {
        const el = document.createElement('p');
        el.className = 'bk-p';
        el.innerHTML = cleanCloned(node).innerHTML;
        blocks.push({ el, kind: 'p' });
        return;
      }
      if (tag === 'ul' || tag === 'ol') {
        const el = document.createElement(tag);
        el.className = 'bk-list';
        el.innerHTML = cleanCloned(node).innerHTML;
        const startAttr = tag === 'ol' ? (parseInt(node.getAttribute('start') || '1', 10) || 1) : 1;
        blocks.push({ el, kind: 'list', listMeta: { tag, start: startAttr } });
        return;
      }
      if (node.classList.contains('katex-display') || node.classList.contains('math')) {
        const el = document.createElement('div');
        el.className = 'bk-math';
        el.appendChild(cleanCloned(node));
        blocks.push({ el, kind: 'math' });
        return;
      }
      // Fallback for wrapper divs
      if (tag === 'div' && node.children.length > 0) {
        for (const ch of Array.from(node.children)) pushElement(ch);
      } else if (node.textContent.trim().length > 0) {
        const el = document.createElement('p');
        el.className = 'bk-p';
        el.innerHTML = cleanCloned(node).innerHTML;
        blocks.push({ el, kind: 'p' });
      }
    }

    for (const child of Array.from(content.children)) {
      if (child.tagName.toLowerCase() === 'header' && child.classList.contains('hero')) continue;
      if (modMeta.chId === 'md-00' && child.id === 'core-grid') {
        const coreMods = [
          { id: 'md-01', badge: 'MODULE 1', title: 'Introduction to Molecular Dynamics' },
          { id: 'md-02', badge: 'MODULE 2', title: 'Physics of Molecular Dynamics' },
          { id: 'md-03', badge: 'MODULE 3', title: 'Non-Bonded Interactions & Electrostatics' },
          { id: 'md-04', badge: 'MODULE 4', title: 'Simulating One-Dimensional Systems' },
          { id: 'md-05', badge: 'MODULE 5', title: 'The Sampling Challenge' },
          { id: 'md-06', badge: 'MODULE 6', title: 'Umbrella Sampling & PMF Reconstruction' },
          { id: 'md-07', badge: 'MODULE 7', title: 'Metadynamics' },
          { id: 'md-08', badge: 'MODULE 8', title: 'Multi-Particle LJ Fluid Simulation' },
        ];
        const grid = document.createElement('div');
        grid.className = 'bk-nav-grid';
        for (const m of coreMods) {
          const s = document.createElement('div');
          s.className = 'bk-nav-slot';
          s.dataset.bookNavId = m.id;
          s.dataset.bookNavBadge = m.badge;
          s.dataset.bookNavTitle = m.title;
          grid.appendChild(s);
        }
        blocks.push({ el: grid, kind: 'nav-grid' });
        const waterH = document.createElement('h3');
        waterH.className = 'bk-h3';
        waterH.textContent = '💧 Water track';
        blocks.push({ el: waterH, kind: 'heading', keepWithNext: true });
        const waterMods = [
          { id: 'md-09', badge: 'MODULE 9', title: 'Building a Water Model (SPC / SPC/E)' },
          { id: 'md-10', badge: 'MODULE 10', title: 'A Survey of Water Models' },
          { id: 'md-11', badge: 'MODULE 11', title: 'MB-pol: Many-Body Quantum Chemistry' },
          { id: 'md-12', badge: 'MODULE 12', title: 'Liquid Water: Simulation vs Experiment' },
        ];
        const wGrid = document.createElement('div');
        wGrid.className = 'bk-nav-grid';
        for (const m of waterMods) {
          const s = document.createElement('div');
          s.className = 'bk-nav-slot';
          s.dataset.bookNavId = m.id;
          s.dataset.bookNavBadge = m.badge;
          s.dataset.bookNavTitle = m.title;
          wGrid.appendChild(s);
        }
        blocks.push({ el: wGrid, kind: 'nav-grid' });
        continue;
      }
      if (modMeta.chId === 'md-00' && child.id === 'supp-grid') {
        const suppMods = [
          { id: 'md-s1', badge: 'SUPPLEMENT S1', title: 'Choosing Good Collective Variables' },
          { id: 'md-s2', badge: 'SUPPLEMENT S2', title: 'WHAM Walkthrough' },
          { id: 'md-s3', badge: 'SUPPLEMENT S3', title: 'Particle Mesh Ewald in Detail' },
        ];
        const sGrid = document.createElement('div');
        sGrid.className = 'bk-nav-grid';
        for (const m of suppMods) {
          const s = document.createElement('div');
          s.className = 'bk-nav-slot';
          s.dataset.bookNavId = m.id;
          s.dataset.bookNavBadge = m.badge;
          s.dataset.bookNavTitle = m.title;
          sGrid.appendChild(s);
        }
        blocks.push({ el: sGrid, kind: 'nav-grid' });
        continue;
      }
      pushElement(child);
    }

    // 5. Paginate into 1024x1325 pages
    document.body.innerHTML = '<div id="book-pages-root"></div>';
    const root = document.getElementById('book-pages-root');
    const pages = [];

    function createPage() {
      const pageNum = pages.length + 1;
      const pageEl = document.createElement('div');
      pageEl.className = `book-page${pageNum === 1 ? ' is-first' : ''}`;
      pageEl.dataset.pageNum = String(pageNum);
      if (pageNum > 1) {
        const head = document.createElement('div');
        head.className = 'book-running-head';
        head.innerHTML = `<span>${headerLeft}</span><span>${headerRight}</span>`;
        pageEl.appendChild(head);
      }
      const contentEl = document.createElement('div');
      contentEl.className = 'book-content';
      pageEl.appendChild(contentEl);
      const foot = document.createElement('div');
      foot.className = 'book-page-num';
      foot.textContent = String(pageNum);
      pageEl.appendChild(foot);
      root.appendChild(pageEl);
      const rec = { pageEl, contentEl, pageNum, items: [] };
      pages.push(rec);
      return rec;
    }

    let cur = createPage();
    const floatQueue = [];

    function tryAppend(pageRec, blk) {
      pageRec.contentEl.appendChild(blk.el);
      pageRec.items.push(blk);
      const cRect = pageRec.contentEl.getBoundingClientRect();
      const bRect = blk.el.getBoundingClientRect();
      if (pageRec.contentEl.scrollHeight <= pageRec.contentEl.clientHeight + 1 && bRect.bottom <= cRect.bottom - 4) {
        return true;
      }
      pageRec.contentEl.removeChild(blk.el);
      pageRec.items.pop();
      return false;
    }

    function startNextPage(carry = []) {
      cur = createPage();
      while (floatQueue.length > 0) {
        const fl = floatQueue[0];
        if (tryAppend(cur, fl) || cur.items.length === 0) {
          if (cur.items[cur.items.length - 1] !== fl) {
            cur.contentEl.appendChild(fl.el);
            cur.items.push(fl);
          }
          floatQueue.shift();
        } else {
          break;
        }
      }
      for (const c of carry) {
        if (!tryAppend(cur, c)) {
          cur = createPage();
          cur.contentEl.appendChild(c.el);
          cur.items.push(c);
        }
      }
    }

    const escCode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    function makeCodeChunkEl(codeId, title, chunkLines, startLine1, totalLines, outText, cont) {
      const el = document.createElement('div');
      el.className = 'bk-code';
      const endLine1 = startLine1 + chunkLines.length - 1;
      const headLabel = cont ? `${title} (cont.)` : title;
      const rangeLabel = chunkLines.length < totalLines ? `lines ${startLine1}–${endLine1} / ${totalLines}` : `${totalLines} lines · python`;
      const copySlot = !cont && codeId ? `<span class="bk-copy-slot" data-book-copy-id="${codeId}"></span>` : '';
      el.innerHTML = `
        <div class="bk-code-head"><span>${escCode(headLabel)}</span><span class="bk-code-head-right"><span>${rangeLabel}</span>${copySlot}</span></div>
        <pre>${highlightPythonHtml(chunkLines.join('\n'))}</pre>
        ${outText ? `<pre class="bk-code-out">${escCode(outText)}</pre>` : ''}
      `;
      return el;
    }

    function placeCodeWithFlow(blk) {
      const meta = blk.codeMeta;
      const MIN_HEAD_LINES = 8;
      const MIN_TAIL_LINES = 4;
      let startIdx = 0;
      let isCont = false;
      const total = meta.lines.length;

      while (startIdx < total) {
        const remLines = meta.lines.slice(startIdx);
        const fullEl = makeCodeChunkEl(meta.codeId, meta.title, remLines, startIdx + 1, total, meta.outText, isCont);
        const fullBlk = { el: fullEl, kind: 'code' };
        if (tryAppend(cur, fullBlk)) return;

        // Binary search the max number of lines from remLines that fit on the current page
        // (allow testing ALL remLines when outText is present, so only outText overflows if the full code fits!)
        const maxTry = remLines.length;
        let lo = 1, hi = meta.outText ? maxTry : maxTry - 1, best = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const candEl = makeCodeChunkEl(meta.codeId, meta.title, remLines.slice(0, mid), startIdx + 1, total, '', isCont);
          const candBlk = { el: candEl, kind: 'code' };
          if (tryAppend(cur, candBlk)) {
            cur.contentEl.removeChild(candEl);
            cur.items.pop();
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }

        const tailCount = remLines.length - best;
        const outLineCount = meta.outText ? meta.outText.split('\n').length + 1 : 0;
        // Only split across pages if current page holds a meaningful chunk (>= 8 lines)
        // AND avoids stranding a tiny tail (< 4 lines, counting any output block that flows with the tail).
        const canSplit = best >= MIN_HEAD_LINES && (tailCount + outLineCount >= MIN_TAIL_LINES || cur.items.length === 0);
        if (canSplit) {
          const chunkEl = makeCodeChunkEl(meta.codeId, meta.title, remLines.slice(0, best), startIdx + 1, total, '', isCont);
          cur.contentEl.appendChild(chunkEl);
          cur.items.push({ el: chunkEl, kind: 'code' });
          startIdx += best;
          isCont = true;
          startNextPage();
          if (startIdx >= total && meta.outText) {
            const outEl = document.createElement('div');
            outEl.className = 'bk-code';
            outEl.innerHTML = `<div class="bk-code-head"><span>${escCode(meta.title)} (output)</span><span>output</span></div><pre class="bk-code-out">${escCode(meta.outText)}</pre>`;
            if (!tryAppend(cur, { el: outEl, kind: 'code' })) {
              startNextPage();
              cur.contentEl.appendChild(outEl);
              cur.items.push({ el: outEl, kind: 'code' });
            }
          }
        } else if (cur.items.length > 0) {
          startNextPage();
        } else {
          // Empty page can't even fit 8 lines (extremely long wrapped lines) — force at least 1 chunk
          const take = Math.max(1, best || remLines.length);
          const chunkEl = makeCodeChunkEl(meta.codeId, meta.title, remLines.slice(0, take), startIdx + 1, total, take === remLines.length ? meta.outText : '', isCont);
          cur.contentEl.appendChild(chunkEl);
          cur.items.push({ el: chunkEl, kind: 'code' });
          startIdx += take;
          isCont = true;
          if (startIdx < total) startNextPage();
        }
      }
    }

    function placeListWithFlow(blk) {
      const items = Array.from(blk.el.children).filter((c) => c.tagName && c.tagName.toLowerCase() === 'li');
      const tag = blk.listMeta.tag;
      let startNum = blk.listMeta.start || 1;
      let idx = 0;

      while (idx < items.length) {
        const listEl = document.createElement(tag);
        listEl.className = 'bk-list';
        if (tag === 'ol' && startNum !== 1) listEl.setAttribute('start', String(startNum));
        cur.contentEl.appendChild(listEl);
        const rec = { el: listEl, kind: 'list' };
        cur.items.push(rec);

        let added = 0;
        while (idx < items.length) {
          const li = items[idx].cloneNode(true);
          listEl.appendChild(li);
          const cRect = cur.contentEl.getBoundingClientRect();
          const bRect = listEl.getBoundingClientRect();
          if (cur.contentEl.scrollHeight <= cur.contentEl.clientHeight + 1 && bRect.bottom <= cRect.bottom - 4) {
            added++;
            idx++;
          } else {
            listEl.removeChild(li);
            break;
          }
        }

        if (added === 0) {
          // Remove empty list wrapper
          cur.contentEl.removeChild(listEl);
          cur.items.pop();
          if (cur.items.length > 0) {
            startNextPage();
          } else {
            // Empty page fallback: force at least 1 <li> so we never loop infinitely
            const single = document.createElement(tag);
            single.className = 'bk-list';
            if (tag === 'ol' && startNum !== 1) single.setAttribute('start', String(startNum));
            single.appendChild(items[idx].cloneNode(true));
            cur.contentEl.appendChild(single);
            cur.items.push({ el: single, kind: 'list' });
            idx++;
            startNum++;
            if (idx < items.length) startNextPage();
          }
        } else {
          startNum += added;
          if (idx < items.length) startNextPage();
        }
      }
    }

    for (let i = 0; i < blocks.length; i++) {
      const blk = blocks[i];
      const usedH = cur.items.length > 0
        ? (cur.items[cur.items.length - 1].el.getBoundingClientRect().bottom - cur.contentEl.getBoundingClientRect().top)
        : 0;
      const wantLessonBreak = blk.lessonNum >= 2 || (
        blk.lessonNum === 1 && usedH > cur.contentEl.clientHeight * 0.5
      );
      if (wantLessonBreak && cur.items.length > 0) {
        while (floatQueue.length > 0) {
          const fl = floatQueue.shift();
          if (!tryAppend(cur, fl)) {
            cur = createPage();
            cur.contentEl.appendChild(fl.el);
            cur.items.push(fl);
          }
        }
        startNextPage();
      }
      if (blk.isFloat) {
        if (floatQueue.length === 0 && tryAppend(cur, blk)) continue;
        const freeH = cur.contentEl.clientHeight - cur.contentEl.scrollHeight;
        const hasMoreText = blocks.slice(i + 1, i + 3).some((b) => !b.isFloat);
        if (freeH >= 120 && hasMoreText && cur.items.length > 0) {
          floatQueue.push(blk);
          continue;
        }
        floatQueue.push(blk);
        startNextPage();
        continue;
      }

      if (blk.codeMeta) {
        placeCodeWithFlow(blk);
        continue;
      }

      if (blk.listMeta && blk.el.children.length > 3) {
        // Only split lists if they don't fit whole (and avoid orphan heading right before a split)
        if (tryAppend(cur, blk)) continue;
        placeListWithFlow(blk);
        continue;
      }

      if (tryAppend(cur, blk)) continue;

      const carry = [];
      while (cur.items.length > 1 && cur.items[cur.items.length - 1].keepWithNext) {
        const prev = cur.items.pop();
        cur.contentEl.removeChild(prev.el);
        carry.unshift(prev);
      }
      startNextPage(carry);
      if (!tryAppend(cur, blk)) {
        cur = createPage();
        cur.contentEl.appendChild(blk.el);
        cur.items.push(blk);
      }
    }

    while (floatQueue.length > 0) {
      const fl = floatQueue.shift();
      if (!tryAppend(cur, fl)) {
        cur = createPage();
        cur.contentEl.appendChild(fl.el);
        cur.items.push(fl);
      }
    }

    // 6. Measure exact normalized coordinates
    const pagesMeta = [];
    const outline = [];
    const seenOutline = new Set();

    for (const p of pages) {
      const pRect = p.pageEl.getBoundingClientRect();
      const norm = (r) => ({
        x: Number(((r.left - pRect.left) / pRect.width).toFixed(5)),
        y: Number(((r.top - pRect.top) / pRect.height).toFixed(5)),
        w: Number((r.width / pRect.width).toFixed(5)),
        h: Number((r.height / pRect.height).toFixed(5)),
      });

      const labs = Array.from(p.pageEl.querySelectorAll('[data-book-lab-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        id: el.dataset.bookLabId,
      }));
      const ctrls = Array.from(p.pageEl.querySelectorAll('[data-book-ctrl-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        id: el.dataset.bookCtrlId,
        spec: el.dataset.bookCtrlSpec || '',
      }));
      const quizzes = Array.from(p.pageEl.querySelectorAll('[data-book-quiz-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        id: el.dataset.bookQuizId,
      }));
      const codes = Array.from(p.pageEl.querySelectorAll('[data-book-code-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        id: el.dataset.bookCodeId,
      }));
      const copies = Array.from(p.pageEl.querySelectorAll('[data-book-copy-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        id: el.dataset.bookCopyId,
      }));
      const navs = Array.from(p.pageEl.querySelectorAll('[data-book-nav-id]')).map((el) => ({
        ...norm(el.getBoundingClientRect()),
        targetId: el.dataset.bookNavId,
        badge: el.dataset.bookNavBadge || '',
        title: el.dataset.bookNavTitle || el.dataset.bookNavId,
      }));

      for (const item of p.items) {
        if (item.outlineTitle && !seenOutline.has(item.outlineTitle)) {
          seenOutline.add(item.outlineTitle);
          outline.push({
            title: item.outlineTitle,
            page: p.pageNum,
            depth: item.kind === 'lab' ? 1 : 0,
          });
        }
      }

      pagesMeta.push({
        page: p.pageNum,
        w: 2048,
        h: 2650,
        pdfFile: `${outRelDir}/book.pdf`,
        labs,
        ctrls,
        quizzes,
        codes,
        copies,
        navs,
      });
    }

    return {
      title: 'Molecular Dynamics Tutorial',
      shortTitle: `${modMeta.label} · ${titleText}`,
      subtitle: `${modMeta.label} · ${titleText}`,
      author: 'Suman Saha · MIT License',
      pageCount: pages.length,
      pagesMeta,
      outline,
      codeSnippets,
      labCount: labIdx,
      quizCount: quizIdx,
    };
  })();
}

async function convertOne(cdp, port, modMeta, orderIdx, opts = {}) {
  const relInput = `modules/${modMeta.file}`;
  const outRel = `assets/books/${modMeta.chId}`;
  const outAbs = path.join(ROOT, outRel);
  fs.mkdirSync(outAbs, { recursive: true });

  const url = `http://127.0.0.1:${port}/${relInput}`;
  console.log(`\nConverting ${relInput} -> ${outRel}/ ...`);

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1024,
    height: 1325,
    deviceScaleFactor: 2,
    mobile: false,
  });

  const loaded = new Promise((resolve) => {
    const handler = () => {
      resolve();
    };
    cdp.on('Page.loadEventFired', handler);
  });
  await cdp.send('Page.navigate', { url });
  await loaded;
  await new Promise((r) => setTimeout(r, 350));

  const expr = `(${buildMdBookLayoutInPage.toString()})(${JSON.stringify(outRel)}, ${JSON.stringify(modMeta)}, ${JSON.stringify(opts)})`;
  const evalRes = await cdp.send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (evalRes.exceptionDetails) {
    throw new Error(`Page evaluation error on ${modMeta.file}: ${JSON.stringify(evalRes.exceptionDetails)}`);
  }

  const result = evalRes.result.value;
  console.log(`  Paginated: ${result.pageCount} pages, ${result.labCount} labs, ${result.quizCount} quizzes, ${result.codeSnippets.length} code blocks.`);

  const pdfRes = await cdp.send('Page.printToPDF', {
    printBackground: true,
    preferCSSPageSize: true,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
    scale: 1,
    displayHeaderFooter: false,
    transferMode: 'ReturnAsBase64',
  });
  const pdfBuf = Buffer.from(pdfRes.data, 'base64');
  fs.writeFileSync(path.join(outAbs, 'book.pdf'), pdfBuf);

  const pdfRel = `${outRel}/book.pdf`;
  const volumePages = updateVolumeRegistry({
    chId: modMeta.chId,
    chTitle: result.subtitle,
    shortTitle: result.shortTitle,
    order: orderIdx,
    htmlFile: relInput,
    pageCount: result.pageCount,
    pdfFile: pdfRel,
  });

  fs.writeFileSync(path.join(outAbs, 'pages-meta.json'), JSON.stringify(result.pagesMeta, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(outAbs, 'book-meta.json'),
    JSON.stringify(
      {
        title: result.title,
        subtitle: result.subtitle,
        author: result.author,
        volume: VOLUME_ID,
        chapterId: modMeta.chId,
        htmlFile: relInput,
        pages: result.pageCount,
        volumePages,
        pdfFile: pdfRel,
        outline: result.outline,
        codeSnippets: result.codeSnippets,
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`  Wrote ${outRel}/book.pdf (${(pdfBuf.length / 1024).toFixed(1)} KB) | Single volume totalPages=${volumePages}`);
}

async function main() {
  const args = process.argv.slice(2);
  const inlineCode = args.includes('--inline-code');
  const posArgs = args.filter((a) => a !== '--inline-code');
  const doAll = posArgs.includes('--all');
  let targets = [];
  if (doAll) {
    targets = MODULE_ORDER.map((m, i) => ({ mod: m, idx: i }));
  } else if (posArgs.length > 0) {
    for (const a of posArgs) {
      const base = path.basename(a);
      const idx = MODULE_ORDER.findIndex((m) => m.file === base || m.chId === a);
      if (idx >= 0) targets.push({ mod: MODULE_ORDER[idx], idx });
      else throw new Error(`Unknown module: ${a}`);
    }
  } else {
    targets = [{ mod: MODULE_ORDER[0], idx: 0 }];
  }

  const browserPath = findBrowser();
  const { server, port } = await startStaticServer();
  let browser;
  let cdp;
  try {
    browser = await launchBrowser(browserPath);
    cdp = await connectCDP(browser.wsUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    for (const t of targets) {
      await convertOne(cdp, port, t.mod, t.idx, { inlineCode });
    }
  } finally {
    if (cdp) cdp.close();
    if (browser) {
      browser.proc.kill();
      setTimeout(() => fs.rmSync(browser.userDataDir, { recursive: true, force: true }), 400);
    }
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
