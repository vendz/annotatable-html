#!/usr/bin/env node
// check-doc.mjs: the check every doc gets before it is handed over.
//   node check-doc.mjs <doc address> [out folder]
//   e.g. node check-doc.mjs http://127.0.0.1:4318/perception /tmp/perception-check
// Opens the doc headless in four views (laptop light, laptop dark, phone light, phone dark), at every
// depth, opens every folded layer, drives every figure (each step, each choice, each toggle, every
// slider to both ends, every drag handle) and saves a picture of each state. It also makes a PDF.
// It fails on:
//   a doc that could not be built · console errors · sideways scroll on a phone · raw math, Markdown
//   marks or placeholders left as text · code that could not be read · find('text') that matches no
//   line · a step whose lit lines are out of view · blocks not closed or unknown · figures that do not
//   run or throw while driven · labels that overlap each other, sit across a bar, a box edge, a line, a
//   dot or a pose, or are cut by the figure's edge · box labels that spill out of their box · figure text
//   under 9px on a phone · text anywhere that is cut by its box, runs past its card or the screen, or is
//   covered (each named with its figure and words) · raw TeX in the page chrome or comment layer · a
//   figure mostly empty even at its busiest state · a stage whose step 1 is a thin picture next to its
//   busiest step · a formula wider than a phone · a diagram drawn as a speck · a check whose trap can
//   equal its answer or an accept · [[words]] with no glossary entry · ideas with no gist · a stage that
//   starts below a phone's first screen · print that still shows controls · a stage whose step N does not
//   light box N (one step per numbered idea) · a first step with unnamed colors or thin empty tracks · two ideas whose stage pictures differ only in what is lit ·
//   a stage copy with no words when the stage has them · a number check whose answer already shows above
//   it (a readout, a label, "= value" in the text, or the example in its answer box) · code panels and the tutor reading different folders ·
//   a tap on a saved comment mark that shows no card (1440) or sheet (phone) on screen · an arrow in a drawing
//   of boxes that does not start and end at a box · a phone first screen without 16px to spare, on a first
//   visit and for a returning reader · text in the pinned rail copy under 11px or overlapping · print that
//   lights a box or whose captions name marks not on paper · an idea over 1.5 × the length budget, ideas that average
//   over 1.2 × it, or a rewrite (rewrites:) longer than the doc it rewrites (doc-length.mjs; it also prints the words
//   per idea at each depth and warns on a value or a run of words said twice in one idea).
// A figure with steps and a choice or toggle is also pictured at its last step for every option.
// For each figure and view it writes one contact sheet (sheet-<view>-<figure>.png) with every state on
// it. Look at every sheet after it passes. The checker cannot judge taste.
// It never saves reading state: the doc opens fresh for the user afterwards.
// Playwright: it uses PLAYWRIGHT_DIR if set, else the first copy it can find that has a browser.
import path from 'path';
import fs from 'fs';
import os from 'os';
import { createRequire } from 'module';
import { MOTION_AUDIT } from './motion-audit.mjs';
import { LENGTH_PROBE, lengthVerdict, BUDGET } from './doc-length.mjs';
import { execFileSync } from 'child_process';

// --self-test: break the loaded page in known ways (hide the lit lines, shrink a diagram, put raw marks
// in a caption, show the bar on paper) and expect each rule to fire. It proves the rules, not the doc.
const SELF = process.argv.includes('--self-test');
const [url, outArg] = process.argv.slice(2).filter(a => a !== '--self-test');
if (!url) { console.error('usage: check-doc.mjs <doc address> [out folder]'); process.exit(2); }
const out = outArg || path.join(process.env.TMPDIR || '/tmp', 'doc-check-' + Date.now());
fs.mkdirSync(out, { recursive: true });

// Find a Playwright that can start a browser: PLAYWRIGHT_DIR, a normal install, then every copy npx keeps.
async function findBrowser() {
  const req = createRequire(import.meta.url), tried = [];
  const places = [];
  if (process.env.PLAYWRIGHT_DIR) places.push(process.env.PLAYWRIGHT_DIR);
  places.push('playwright');
  const npx = path.join(os.homedir(), '.npm', '_npx');
  try { for (const d of fs.readdirSync(npx)) { const p = path.join(npx, d, 'node_modules', 'playwright'); if (fs.existsSync(p)) places.push(p); } } catch (e) {}
  for (const p of places) {
    try { const pw = req(p); const b = await pw.chromium.launch({ headless: true }); return { browser: b, from: p }; }
    catch (e) { tried.push(p + ': ' + String(e.message).split('\n')[0]); }
  }
  console.error('No working Playwright found. Tried:\n  ' + tried.join('\n  ') + '\nSet PLAYWRIGHT_DIR to a folder that holds it, or run: npx playwright install chromium');
  process.exit(2);
}
const { browser, from } = await findBrowser();
console.log('playwright: ' + from);

const problems = [];
// Ready, not a fixed time (the run machinery, round 11): the page has loaded, the doc engine has run (html.z-ready),
// fonts are in, and nothing in the page or the comment layer's shadow root has changed for `quiet` ms. Never longer
// than `cap`, the fixed wait it replaces. The motion pass keeps its own timing (it films mid-move).
const SETTLE = async ({ quiet, cap }) => {
  const t0 = performance.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), left = () => cap - (performance.now() - t0);
  while (document.readyState !== 'complete' && left() > 0) await sleep(20);
  if (document.querySelector('main') && document.querySelector('script[src*="doc.js"], #doc-data, main.zoom, main.plain')) while (!document.documentElement.classList.contains('z-ready') && left() > 0) await sleep(20);
  try { await Promise.race([document.fonts.ready, sleep(Math.max(0, left()))]); } catch (e) {}
  let last = performance.now();
  const mo = new MutationObserver(() => { last = performance.now(); });
  const opts = { subtree: true, childList: true, attributes: true, characterData: true };
  mo.observe(document.documentElement, opts);
  document.querySelectorAll('*').forEach(e => { if (e.shadowRoot) mo.observe(e.shadowRoot, opts); });
  while (performance.now() - last < quiet && left() > 0) await sleep(Math.max(10, Math.min(30, quiet / 3)));
  mo.disconnect();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  return Math.round(performance.now() - t0);
};
// (a page with scripts off, or one that never paints, cannot run the wait: it then ends at cap, as before)
const settle = (page, cap = 1500, quiet = 200) => Promise.race([page.evaluate(SETTLE, { quiet, cap }).catch(() => page.waitForTimeout(cap)), new Promise(r => setTimeout(r, cap + 100))]);
// warnings: worth a look, never a failure (round 8: heavy wrapping in a code block, a code panel that is only a signature)
const warns = [];
const warn = (where, what) => { const k = where + ': ' + what; if (!warns.includes(k)) warns.push(k); };
// round 11: how much of each printed page is blank below its last mark, in percent (pdftoppm at 24 dpi, gray)
const pdfBlankTails = pdf => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chk-pg-'));
  try {
    execFileSync('pdftoppm', ['-r', '24', '-gray', pdf, path.join(dir, 'p')], { stdio: 'ignore' });
    return fs.readdirSync(dir).filter(f => f.endsWith('.pgm')).sort().map(f => {
      const b = fs.readFileSync(path.join(dir, f)); let i = 0; const fields = [];
      while (fields.length < 4) { while (/\s/.test(String.fromCharCode(b[i]))) i++; let s = ''; while (!/\s/.test(String.fromCharCode(b[i]))) s += String.fromCharCode(b[i++]); fields.push(s); }
      i++; const w = +fields[1], h = +fields[2], px = b.subarray(i), bg = px[2 * w + 2]; let last = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.abs(px[y * w + x] - bg) > 24) { last = y; break; }
      return Math.round((1 - (last + 1) / h) * 100);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
// round 14: print as a reader does: right after load, with no media switch and no beforeprint from the checker,
// on A4 and on Letter. Fails a Mermaid diagram that prints blank (its labels are not in the PDF), a comment mark or
// box that prints in color (a reader with saved threads), and a block wider than the printed column.
// CHECK_PLANT_DIRECT=1 plants all three (a diagram with no picture, a comment rule that prints, a wide block).
async function directPrintPass() {
  const PLANT = !!process.env.CHECK_PLANT_DIRECT;
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await dctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  const dp = await dctx.newPage();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chk-dp-'));
  const warmPx = pdf => {
    // pixels with a warm tint (the comment layer's amber), counted on every page at 30 dpi
    const dir = fs.mkdtempSync(path.join(tmp, 'px-'));
    execFileSync('pdftoppm', ['-r', '30', pdf, path.join(dir, 'p')], { stdio: 'ignore' });
    let n = 0;
    fs.readdirSync(dir).filter(f => f.endsWith('.ppm')).forEach(f => {
      const b = fs.readFileSync(path.join(dir, f)); let i = 0; const fields = [];
      while (fields.length < 4) { while (/\s/.test(String.fromCharCode(b[i]))) i++; let t = ''; while (!/\s/.test(String.fromCharCode(b[i]))) t += String.fromCharCode(b[i++]); fields.push(t); }
      i++; const px = b.subarray(i);
      for (let k = 0; k + 2 < px.length; k += 3) { const r = px[k], g = px[k + 1], bl = px[k + 2]; if (r - bl > 28 && r >= g && g > bl) n++; }
    });
    return n;
  };
  const words = pdf => {
    const x = execFileSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    const pages = [];
    for (const m of x.matchAll(/<page width="([\d.]+)" height="[\d.]+">([\s\S]*?)<\/page>/g)) {
      pages.push({ W: +m[1], w: [...m[2].matchAll(/<word xMin="([\d.]+)" yMin="[\d.]+" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map(a => ({ x0: +a[1], x1: +a[2], t: a[3] })) });
    }
    return pages;
  };
  try {
    await dp.goto(url, { waitUntil: 'load' });
    await dp.waitForFunction(() => document.documentElement.classList.contains('z-ready') && (!document.querySelector('main .mermaid') || document.documentElement.hasAttribute('data-mm-paper')), null, { timeout: 8000 }).catch(() => {});
    // what each diagram should print: its node labels, from the screen picture or the paper copy
    const dia = await dp.evaluate(plant => {
      const ms = [...document.querySelectorAll('main .mermaid')];
      const paper = m => { for (let e = m.nextElementSibling; e && !e.matches('.mermaid, figcaption'); e = e.nextElementSibling) if (e.classList.contains('z-mm-paper')) return e; return null; };
      const got = ms.map((m, i) => {
        const t = [...m.querySelectorAll('svg .nodeLabel, svg text, svg foreignObject'), ...(paper(m) ? paper(m).querySelectorAll('svg .nodeLabel, svg text, svg foreignObject') : [])].map(e => e.textContent.trim()).filter(x => /[A-Za-z]{3}/.test(x));
        const src = (m.getAttribute('data-src') || m.dataset.code || '').match(/\[([^\]]{3,})\]/g) || [];
        return { i, labels: [...new Set(t.length ? t : src.map(x => x.slice(1, -1)))].slice(0, 8), pic: !!m.querySelector('svg') };
      });
      // the plant: the first diagram never drew (the round 14 fault: a folded diagram had no paper copy)
      if (plant && ms[0]) { ms[0].innerHTML = ''; if (paper(ms[0])) paper(ms[0]).remove(); ms[0].setAttribute('data-src', 'zz not a diagram'); ms[0].querySelectorAll('template, textarea').forEach(t => t.remove()); ms[0].classList.add('z-has-paper', 'failed'); }
      return got;
    }, PLANT);
    if (PLANT) await dp.evaluate(() => {
      const st = document.createElement('style');
      st.textContent = '@media print { html mark.az-hl.az-on { background: rgba(251,179,21,.6) !important; } html body az-box.az-on { display: block !important; background: rgba(251,179,21,.5) !important; } }';
      document.head.appendChild(st);
      const w = document.createElement('p'); w.className = 'zz-wide'; w.style.cssText = 'width:1500px;white-space:nowrap';
      w.textContent = 'A planted block wider than the column: ' + 'column '.repeat(60); (document.querySelector('main section, main') || document.body).appendChild(w);
    });
    // a reader with saved comments: one lit mark over a paragraph and one lit comment box
    const lay = async on => dp.evaluate(on => {
      document.querySelectorAll('.zz-dp').forEach(e => { if (e.tagName === 'MARK') e.replaceWith(...e.childNodes); else e.remove(); });
      if (!on) return;
      const p = [...document.querySelectorAll('main p')].find(p => p.textContent.length > 120 && !p.closest('figure, .t-check, details, .z-map, nav'));
      if (p) { const m = document.createElement('mark'); m.className = 'az-hl az-on zz-dp'; while (p.firstChild) m.appendChild(p.firstChild); p.appendChild(m); }
      const b = document.createElement('az-box'); b.className = 'az-on zz-dp'; b.style.cssText = 'left:60px;top:300px;width:400px;height:160px';
      document.body.appendChild(b);
    }, on);
    for (const format of ['A4', 'Letter']) {
      await lay(true);
      const pdf = path.join(out, 'print-direct-' + format.toLowerCase() + '.pdf');
      await dp.pdf({ path: pdf, format, printBackground: true });
      const pages = words(pdf), text = pages.map(p => p.w.map(w => w.t).join(' ')).join(' ');
      dia.forEach(d => {
        const norm = x => ' ' + x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
        const hit = d.labels.filter(l => norm(text).includes(norm(l)));
        if (!d.labels.length || hit.length < Math.ceil(d.labels.length / 2)) say('doc', `printed straight after load (${format}), diagram ${d.i + 1} is blank or cut: ${hit.length} of ${d.labels.length} of its labels are on paper (the kit draws each diagram's paper copy at load, also in folded ideas; a diagram that fails to draw on screen prints nothing)`);
      });
      // the column: the left margin is the leftmost word in the whole print (a page of one indented box has none
      // at the margin), and the right margin mirrors it
      const left = Math.max(20, Math.min(...pages.flatMap(pg => pg.w.map(w => w.x0)), 1e9));
      pages.forEach((pg, k) => {
        if (!pg.w.length) return;
        const right = pg.W - left;
        const over = pg.w.filter(w => w.x1 > right + 6);
        if (over.length) say('doc', `printed straight after load (${format}), page ${k + 1} has a block wider than the column: "${over.slice(0, 4).map(w => w.t).join(' ')}" runs ${Math.round(Math.max(...over.map(w => w.x1)) - right)}pt past the right margin (a wide table or block must fit the column on paper)`);
      });
      if (format === 'A4') {
        await lay(false);
        const base = path.join(tmp, 'base.pdf');
        await dp.pdf({ path: base, format, printBackground: true });
        const extra = warmPx(pdf) - warmPx(base);
        if (extra > 40) say('doc', `printed straight after load, a comment mark or comment box prints in color (${extra} amber pixels at 30 dpi that a page without comments does not have): paper must show content only`);
      }
    }
  } catch (e) { say('doc', 'the direct print could not run: ' + e.message); }
  finally { await dctx.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
}
// one line per fault: the same fault at a second setting of the same figure is not listed again
const seenFaults = new Set();
// round 13: every readout a figure showed while it was driven (laptop, light), to hold the text's numbers against
const readouts = {};
// round 12: the paper pass (see the call). Returns nothing; reports through say / warn.
async function paperPass() {
  const PLANT = !!process.env.CHECK_PLANT_PAPER;
  const sentences = t => t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/).map(x => x.trim()).filter(x => x.split(' ').length >= 4 && /[a-z]/.test(x));
  const res = {};
  for (const scheme of ['dark', 'light']) {
    const pctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce' });
    await pctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    const pp = await pctx.newPage();
    try {
      await pp.goto(url, { waitUntil: 'load' }); await settle(pp, 1500);
      // the prose a reader sees with every level open (the text the page itself keeps off paper is left out:
      // controls, the tutor's buttons, the map's how-to line, marked {try: …} sentences, the drawings' own labels)
      const COLLECT = (paper) => {
        const SKIP = '.t-ui:not(.t-kept), .xp-controls, .xp-steps, .xp-stepbar, button, .z-try, .xp-try, .xp-hint, .z-ol-more, .z-src-more, .xp-strip, .z-mini, .z-bar, .z-sheet, svg, .xp-overlay, .xp-show, .xp-frames:not(.xp-choiceframes), .xp-choiceframes .xp-stage, .xp-fallback, .katex-mathml, pre, script, style, template, az-annotate, .t-gut, .z-plain-exit, figure.is-stage .xp-cap, .xp-error, .z-swipe, .z-pop, .copy';
        const vis = e => { for (let n = e; n && n !== document.body; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return e.getClientRects().length > 0; };
        const out = [];
        for (const el of document.querySelectorAll('main h1, main h2, main h3, main h4, main p, main li, main td, main th, main dt, main dd, main figcaption, main blockquote, h1')) {
          if (el.closest(SKIP) || !vis(el)) continue;
          if (el.parentElement && el.parentElement.closest('main p, main li, main td, main th, main dd, main figcaption, main blockquote')) continue;   // its parent is read whole
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t = '', n;
          while ((n = w.nextNode())) { const pe = n.parentElement; if (pe.closest(SKIP) || !vis(pe)) continue; t += n.data; }
          // round 15: on paper, each text says where it sits: a worked example's steps (\u0001: an algorithm's own verbs,
          // "Pick A (3), relax A→C", are never orders there) or a caption (\u0002: where "pick a …" waits for the reader)
          const where = !paper ? '' : el.closest('.z-steps, [data-block="steps"], [data-block="trace"]') ? '\u0001' : el.closest('figcaption, .xp-cap, .xp-framecap, .xp-framelist, .xp-stepcap') ? '\u0002' : '';
          if (t.trim()) out.push(where + t.replace(/\s+/g, ' ').trim());
        }
        return out;
      };
      await pp.evaluate(async () => { if (window.ZOOM && ZOOM.setLevel) ZOOM.setLevel(ZOOM.isZoom ? 3 : 2); document.querySelectorAll('details').forEach(d => d.open = true); await new Promise(r => setTimeout(r, 600)); });
      // round 13: diagrams draw when seen, then draw their paper copy: wait for both (at most 12 s)
      await pp.evaluate(async () => { for (const m of document.querySelectorAll('main .mermaid')) { m.scrollIntoView(); await new Promise(r => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await pp.waitForFunction(() => [...document.querySelectorAll('main .mermaid')].every(m => m.classList.contains('failed') || !m.getClientRects().length || (m.querySelector('svg') && m.nextElementSibling && m.nextElementSibling.classList.contains('z-mm-paper'))), null, { timeout: 12000 }).catch(() => {});
      const screen = await pp.evaluate(COLLECT, false);
      if (PLANT) await pp.addStyleTag({ content: '@media print { main .idea-body > p:first-of-type { display: none !important; } :root:not(#zz) { --ink: #e6e6e6 !important; } } ' });
      if (PLANT) await pp.evaluate(() => { const b = document.querySelector('main .idea-body'); if (b) { const p = document.createElement('p'); p.textContent = 'Tap the box to see the planted part.'; b.appendChild(p); } });
      if (process.env.CHECK_PLANT_PAPER13) await pp.addStyleTag({ content: '@media print { main .z-mm-paper { display: none !important; } main .mermaid.z-has-paper { display: block !important; } main .mermaid svg { max-width: none !important; width: 1100px !important; } .xp-boxlab.xp-pdoor .n { display: none !important; } main .xp-frames .xp-stage { min-width: 900px !important; } .z-ready .z-step.next h4::after { content: "Try this step yourself, then reveal it" !important; display: block !important; } } ' });
      if (process.env.CHECK_PLANT_PAPER13) await pp.evaluate(() => { document.querySelectorAll('main .mermaid svg').forEach(s => s.querySelectorAll('text, tspan').forEach(t => t.setAttribute('style', 'fill: rgb(236, 235, 232) !important'))); });
      await pp.emulateMedia({ media: 'print', colorScheme: scheme });
      const paper = await pp.evaluate(async ([COLLECT_SRC, PLANT_PH]) => {
        window.dispatchEvent(new Event('beforeprint'));
        await new Promise(r => setTimeout(r, 400));
        // the planted placeholder goes in after the print redraw (the redraw rebuilds each picture)
        if (PLANT_PH) { const sv = document.querySelector('main figure.xp:not(.is-stage) .xp-svg'); if (sv) sv.insertAdjacentHTML('beforeend', '<rect class="xp-shape xp-box xp-ph" x="10" y="10" width="120" height="40" stroke-dasharray="5 4"></rect>'); }
        const COLLECT = eval('(' + COLLECT_SRC + ')');
        const texts = COLLECT(true);
        const lum = c => { c = String(c); const m = c.match(/[\d.]+/g); if (!m) return 1; let [r, g, b, a] = m.map(Number); if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; } if (a !== undefined && a < 0.5) return null; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
        const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
        const ink = lum(getComputedStyle(document.querySelector('main p, main li, main h1, h1') || document.body).color);
        const page = lum(getComputedStyle(document.body).backgroundColor) ?? lum(getComputedStyle(document.documentElement).backgroundColor) ?? 1;
        const slabs = [...document.querySelectorAll('main *')].filter(e => { if (!vis(e) || e.closest('.ink, .xp-ink, .katex, pre, code') || /^(ink|shade)$/.test(e.getAttribute('data-fill') || '')) return false; if (e instanceof SVGElement && !/^(rect|circle|ellipse|polygon|path)$/.test(e.tagName)) return false; const cs = getComputedStyle(e); if (e instanceof SVGElement && (+cs.fillOpacity) * (+cs.opacity) < 0.5) return false; const l = lum(e instanceof SVGElement ? (cs.fill === 'none' || /^(path)$/.test(e.tagName) && !e.closest('.mermaid') && !e.hasAttribute('data-fill') ? 'rgba(0,0,0,0)' : cs.fill) : cs.backgroundColor); if (l === null || l > 0.22) return false; const r = e.getBoundingClientRect(); return r.width * r.height > 400; }).slice(0, 4).map(e => (e.className.baseVal ?? e.className ?? e.tagName) + '');
        const phs = [...document.querySelectorAll('main .xp-ph')].filter(vis).map(e => { const f = e.closest('figure'); return ((f && f.querySelector('.xp-title')) || {}).textContent || 'a figure'; });
        const outlines = [...document.querySelectorAll('main figure.xp rect.clickable, main figure.xp .xp-door')].filter(e => vis(e) && e.getBoundingClientRect().width > 8).map(e => { const f = e.closest('figure'); return ((f && f.querySelector('.xp-title')) || {}).textContent || 'a figure'; });
        // round 13: diagram labels are dark ink; nothing printed is wider than its card; a door keeps its number;
        // the kit's own hint lines (drawn by CSS, so not in the text) say nothing that needs a screen
        const title = e => { const f = e.closest('figure'); return (f && f.querySelector('.xp-title') || {}).textContent || (e.closest('.mermaid, .z-mm-paper') ? 'a diagram' : 'a figure'); };
        const pale = [];
        document.querySelectorAll('main .mermaid svg, main .z-mm-paper svg').forEach(sv => { if (!vis(sv)) return; const w = document.createTreeWalker(sv, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const pe = n.parentElement; if (!n.data.trim() || !vis(pe)) continue; const cs = getComputedStyle(pe); const l = lum(pe instanceof SVGElement ? cs.fill : cs.color); if (l !== null && l > 0.6) { pale.push('“' + n.data.trim().slice(0, 40) + '”'); break; } } });
        const wide = [];
        document.querySelectorAll('main svg, main .xp-frames .xp-stage, main .xp-stage').forEach(e => {
          if (!vis(e) || e.closest('.katex, button, .z-bar, az-annotate') || (e instanceof SVGElement && e.parentElement.closest('svg'))) return;
          const box = e.closest('figure.xp, .z-mm-paper, .mermaid, figure, main'); if (!box || box === e) return;
          const cs = getComputedStyle(box), br = box.getBoundingClientRect(), r = e.getBoundingClientRect();
          if (r.width < 40) return;
          const right = br.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth), left = br.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
          if (r.right > right + 3 || r.left < left - 3) wide.push(title(e) + ' (' + Math.round(r.width) + 'px in ' + Math.round(right - left) + 'px)');
        });
        const nonum = [...document.querySelectorAll('main .xp-boxlab.xp-pdoor:not(.tool)')].filter(e => vis(e) && !(e.querySelector('.n') && vis(e.querySelector('.n')))).map(e => '“' + e.textContent.trim().slice(0, 24) + '” in ' + title(e));
        const hints = [];
        for (const e of document.querySelectorAll('main *')) { for (const ps of ['::before', '::after']) { const c = getComputedStyle(e, ps).content; if (!c || c === 'none' || c === 'normal' || !/[A-Za-z]{3}/.test(c)) continue; if (!vis(e) || getComputedStyle(e, ps).display === 'none') continue; if (/\b(tap|click|reveal|drag|swipe|hover|try this|press)\b/i.test(c)) hints.push(c.replace(/^"|"$/g, '').slice(0, 60)); } }
        window.dispatchEvent(new Event('afterprint'));
        return { texts, ink, page, slabs: [...new Set(slabs)], phs: [...new Set(phs)], outlines: [...new Set(outlines)], pale: [...new Set(pale)], wide: [...new Set(wide)], nonum: [...new Set(nonum)], hints: [...new Set(hints)] };
      }, [COLLECT.toString(), PLANT]);
      await pp.emulateMedia({ media: 'screen' });
      const all = ' ' + paper.texts.join(' ').replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ') + ' ';
      const missing = [...new Set(screen.flatMap(sentences))].filter(x => !all.includes(x));
      const TRYW = /(^|[;:,]\s|\bthen\s|\bor\s)(tap (the|a|an|any|each|one|it|on|to)|click (the|a|an|any|each|one|it|on)|hover (over|on)|scroll (down|up|to|through)|swipe (left|right|up|down|through|between)|toggle (the|a|it)|step through|drag (the|a|an|it|them|this|each|either|any)|slide (the|it|to)|(pick|choose|set|switch|turn|change|move|type|use|press|select) [^.!?]{0,40}\b(slider|figure|chart|handle|button|box|stage|toggle|switch|dot|chip|picture|knob|above|below))(?![a-z])/i;
      // round 13: a caption that waits for the reader ("after a pick", "once you tap") is a control word too
      const WORDS = /\b(tap|click|drag the|pick a|switch the|set the|step through|slider|scrub|hover|after (a|the|your|you) (pick|tap|click|choice|choose)|once you (pick|tap|click|choose))\b/i;
      // round 15: "pick a", "set the" and the like are the field's own words ("Set the source's label to 0", "Pick A (3)").
      // They count only when their object is a page control, or in a caption; never inside a worked example's steps.
      const CTL = /\b(pick|choose|set|switch|select|drag|turn|change|move)\b(?: (?:a|an|the|one|it|each|any))? [^.!?]{0,30}?\b(slider|switch|toggle|box(?:es)?|button|handle|dot|option|chip|knob|control|stage|figure|picture)\b/i;
      const SOFT = /\b([Pp]ick a|[Ss]et the|[Ss]witch the|[Dd]rag the)\b/;
      // round 16: "a click", "each tap" are nouns (a sign-up, a click): only the verb is a control word
      const WORDS2 = /(?<!\b(?:a|an|one|each|per|every|the|no|any|single|double|its|their|your|his|her|that|this)\s)\b(tap|click|hover)\b|\b(step through|slider|scrub|after (a|the|your|you) (pick|tap|click|choice|choose)|once you (pick|tap|click|choose))\b/i;
      const words0 = x => x.startsWith('\u0001') ? false : WORDS2.test(x) || CTL.test(x) || (x.startsWith('\u0002') && SOFT.test(x));
      const sents = [...new Set(paper.texts.flatMap(t => { const tag = /^[\u0001\u0002]/.test(t) ? t[0] : ''; return t.slice(tag.length).replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map(x => tag + x); }))];
      const clean = x => x.replace(/^[\u0001\u0002]/, '');
      res[scheme] = { missing, orders: sents.filter(x => !x.startsWith('\u0001') && TRYW.test(clean(x))).map(clean), words: sents.filter(x => !TRYW.test(clean(x)) && words0(x)).map(clean), ink: paper.ink, page: paper.page, slabs: paper.slabs, phs: paper.phs, outlines: paper.outlines, pale: paper.pale, wide: paper.wide, nonum: paper.nonum, hints: paper.hints };
    } finally { await pctx.close(); }
  }
  const q = a => a.slice(0, 3).map(x => '“' + x.slice(0, 90) + '”').join(', ') + (a.length > 3 ? ` and ${a.length - 3} more` : '');
  if (res.dark && res.light) for (const k of ['missing', 'orders', 'words']) res.light[k] = res.light[k].filter(x => !res.dark[k].includes(x));
  for (const scheme of ['dark', 'light']) {
    const r = res[scheme]; if (!r) continue;
    const from = `printed from a ${scheme} screen`;
    if (r.ink === null || r.ink > 0.35 || r.page < 0.9) say('doc', `paper ${from} is not dark ink on white (text lightness ${r.ink == null ? '?' : r.ink.toFixed(2)}, page ${r.page.toFixed(2)}): print must use the light colors whatever the screen's theme`);
    if (r.slabs.length) say('doc', `paper ${from} prints dark blocks: ${r.slabs.join(', ')} (print uses the light colors; a real object that must be dark takes fill: 'ink')`);
    if (r.missing.length) say('doc', `paper ${from} drops ${r.missing.length} sentence(s) the screen shows: ${q(r.missing)} (only a sentence marked {try: …} may be left off paper; reword a sentence that leans on one)`);
    if (r.orders.length) say('doc', `paper ${from} still tells the reader to use a control: ${q(r.orders)} (mark the sentence {try: …}, or say the fact without the action)`);
    if (r.words.length) warn('doc', `paper ${from} still has a control word: ${q(r.words)} (if it asks the reader to act, mark it {try: …})`);
    if (r.phs.length) say('doc', `paper ${from} prints an empty placeholder in ${r.phs.slice(0, 3).join(', ')} (the kit skips placeholders on paper; give the box placeholder: true)`);
    if (r.outlines.length) say('doc', `paper ${from} prints button outlines in ${r.outlines.slice(0, 3).join(', ')} (doors and buttons do nothing on paper)`);
    if (r.pale.length) say('doc', `paper ${from} prints pale diagram labels: ${r.pale.slice(0, 3).join(', ')} (diagrams print from the kit's light paper copy; do not style a diagram's text by hand)`);
    if (r.wide.length) say('doc', `paper ${from} prints something wider than its card, so its edge is cut: ${r.wide.slice(0, 3).join(', ')} (paper cannot scroll: draw from fig.W, and let the kit fit diagrams)`);
    if (r.nonum.length) say('doc', `paper ${from} prints a door with no number: ${r.nonum.slice(0, 3).join(', ')} (captions say "box N", so a printed door keeps its number)`);
    if (r.hints.length) say('doc', `paper ${from} prints a screen-only hint: ${r.hints.slice(0, 3).map(x => '“' + x + '”').join(', ')} (paper shows every step and answer; hide this line in print)`);
  }
}
const say = (where, what) => {
  const key = where + ': ' + what.replace(/ \((at |as it first shows|as the doc opens|after dragging)[^)]*\)/, '').replace(/ broke at \w+ = [^:]+:/, ' broke:');
  if (seenFaults.has(key)) return;
  seenFaults.add(key); problems.push(`${where}: ${what}`);
};

// The names one picture shows (round 8): box names that are not doors, and short labels in full-size text (a row's
// name, a place). Small notes, values and sentences are not names. Used to compare a copy with the stage.
const NAMES_OF = `(host => {
  const VALUE_ONLY = p => { if (!/\\d/.test(p)) return false; const w = p.replace(/[\\d$€£%,.:;±×+−-]/g, ' ').replace(/\\s+/g, ' ').trim(); return w.replace(/ /g, '').length < 3 || w.split(' ').every(x => /^(k|m|mn|bn|thousand|million|billion|short|over|under|left|more|less|extra|per|a|of|to|ms|s|sec|min|h|hr|hrs|kg|g|km|mi|mph|pt|pts|points?|percent|units?|x)$/i.test(x)); };
  const doors = [...host.querySelectorAll('rect.xp-box.clickable:not(.xp-stepbox)')].map(d => d.getBoundingClientRect());
  const isDoor = l => { const r = l.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return doors.some(d => cx > d.left && cx < d.right && cy > d.top && cy < d.bottom); };
  const out = new Set();
  host.querySelectorAll('.xp-overlay > div').forEach(l => {
    // round 13: a placeholder ("joins at step 3") is a note about later steps; the copies leave it out on purpose
    if (!l.getClientRects().length || l.classList.contains('xp-axlabel') || l.classList.contains('xp-ph')) return;
    const box = l.classList.contains('xp-boxlab');
    const t = ((box ? l.querySelector('.t') : l) || l).textContent.replace(/\\s+/g, ' ').replace(/^\\d+\\s*/, '').trim();
    if (!t || !/[A-Za-z]/.test(t)) return;
    if (box) { if (!isDoor(l)) out.add(t.toLowerCase()); return; }
    if (l.classList.contains('small')) return;
    // round 15: a joined label ("bet $50 · call $50") holds one name per part
    // round 16: a label made of numbers and unit words ("$1,000, 100k", "44k short") is a value, not a name
    t.split(/\\s+·\\s+/).forEach(p => { if (p && /[A-Za-z]/.test(p) && p.length <= 16 && p.split(' ').length <= 2 && !VALUE_ONLY(p)) out.add(p.toLowerCase()); });
  });
  // round 17: a rail key ("1 keeper, 2 attacker") under the copy holds the copy's names
  host.querySelectorAll('.xp-railkey li[data-name]').forEach(li => out.add(li.getAttribute('data-name').toLowerCase()));
  return [...out];
})`;
// Measured in the page, for every figure that is showing.
const FIGURE_AUDIT = (focus) => {
  const res = { overlaps: [], crossings: [], touches: [], spills: [], stripSpills: [], loose: [], fill: {}, tiny: 0, cut: [], drift: [], litHidden: [], rawCaption: [], text: [] };
  const shrink = (r, k) => ({ left: r.left + k, right: r.right - k, top: r.top + k, bottom: r.bottom - k });
  const inside = (p, r) => p[0] > r.left && p[0] < r.right && p[1] > r.top && p[1] < r.bottom;
  // The drawn marks a label must stay off: solid bars and dots and poses (their area), box and bar
  // edges, lines, arrows and curves (points sampled along the stroke, in screen pixels).
  const marksOf = svg => {
    const solids = [], strokes = [];
    const pt = (el, x, y) => { const m = el.getScreenCTM(); return m ? [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : [x, y]; };
    svg.querySelectorAll('rect.xp-shape').forEach(r => {
      const b = r.getBoundingClientRect(); if (b.width < 1 && b.height < 1) return;
      if (r.getAttribute('data-fill') === '1' && +(r.getAttribute('opacity') || 1) > 0.25) solids.push({ r: b, what: 'a bar' });
      const x = +r.getAttribute('x'), y = +r.getAttribute('y'), w = +r.getAttribute('width'), h = +r.getAttribute('height'), pts = [];
      const n = Math.max(2, Math.round((w + h) / 3));
      for (let i = 0; i <= n; i++) { const t = i / n; pts.push(pt(r, x + w * t, y), pt(r, x + w * t, y + h), pt(r, x, y + h * t), pt(r, x + w, y + h * t)); }
      strokes.push({ pts, what: r.classList.contains('xp-box') ? 'a box edge' : 'a bar edge' });
    });
    svg.querySelectorAll('circle.xp-shape[data-fill="1"], polygon.xp-pose').forEach(c => { const b = c.getBoundingClientRect(); if (b.width) solids.push({ r: shrink(b, 1), what: c.tagName === 'polygon' ? 'a pose arrow' : 'a dot' }); });
    // round 7: the outline of a circle or an ellipse (a cell, a node) counts as a line: a label on it hides inside from outside
    svg.querySelectorAll('line.xp-line, .xp-arrow line, path.xp-path, polyline, circle.xp-shape:not([data-fill="1"]), ellipse.xp-shape:not([data-fill="1"])').forEach(l => {
      if (l.closest('.xp-handle')) return;
      if (/^(circle|ellipse)$/.test(l.tagName) && (+(l.getAttribute('opacity') ?? 1) < 0.2 || l.getBoundingClientRect().width < 24)) return;
      let len = 0; try { len = l.getTotalLength(); } catch (e) { return; }
      if (!len) return;
      const n = Math.min(400, Math.max(2, Math.round(len / 3))), pts = [];
      for (let i = 0; i <= n; i++) { const q = l.getPointAtLength(len * i / n); pts.push(pt(l, q.x, q.y)); }
      strokes.push({ pts, what: l.closest('.xp-arrow') ? 'an arrow' : /^(circle|ellipse)$/.test(l.tagName) ? 'the outline of a ' + (l.tagName === 'circle' ? 'circle' : 'shape') : 'a line' });
    });
    // round 11: an axis line counts too: a curve's name pushed onto the axis reads as the axis's own label
    svg.querySelectorAll('line.xp-axis').forEach(l => {
      const x1 = +l.getAttribute('x1'), y1 = +l.getAttribute('y1'), x2 = +l.getAttribute('x2'), y2 = +l.getAttribute('y2'), len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 20) return;   // a tick mark
      const n = Math.min(400, Math.max(2, Math.round(len / 3))), pts = [];
      for (let i = 0; i <= n; i++) pts.push(pt(l, x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n));
      strokes.push({ pts, what: 'an axis line' });
    });
    return { solids, strokes };
  };
  const textExtent = el => { const rg = document.createRange(); rg.selectNodeContents(el); const r = rg.getBoundingClientRect(); return r.width ? r : el.getBoundingClientRect(); };
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const textBoxes = root => [...root.querySelectorAll('svg text:not(.xp-gridn), .xp-overlay > div:not(.xp-boxlab)')]
    .filter(e => e.getClientRects().length && (e.textContent || '').trim())
    .map(e => ({ r: e.getBoundingClientRect(), t: e.textContent.trim().slice(0, 24) }));
  // round 12: a figure's faults are reported under its own settings only (focus: the figure being driven; the
  // stage's strips and the rail copy count as the stage's). '__rail__' audits the pinned rail copy alone.
  const stageId = window.FIGS && window.FIGS.stage ? window.FIGS.stage.id : null;
  const railOnly = focus === '__rail__';
  const figsAll = railOnly ? [...document.querySelectorAll('.z-mini-stage')] : [...document.querySelectorAll('main figure'), ...document.querySelectorAll('.z-mini-stage')];
  figsAll.forEach((f, i) => {
    if (!f.getClientRects().length || f.closest('[hidden]')) return;
    const rail = f.classList.contains('z-mini-stage');
    const strip = rail ? f : f.classList.contains('xp-strip') && f.closest('section.idea');
    if (focus && !railOnly && (strip ? focus !== stageId : (f.getAttribute('data-fig') || '') !== focus)) return;
    const name = rail ? 'the pinned rail copy' : strip ? `the stage strip at idea "${strip.getAttribute('data-idea')}"` : (f.querySelector('.xp-title') || {}).textContent || f.getAttribute('data-fig') || 'figure ' + (i + 1);
    const tb = textBoxes(f);
    if (!rail) for (let a = 0; a < tb.length; a++) for (let b = a + 1; b < tb.length; b++) if (hit(tb[a].r, tb[b].r)) res.overlaps.push(`${name}: "${tb[a].t}" and "${tb[b].t}"`);
    tb.forEach(x => { if (x.r.height && x.r.height < 9) res.tiny++; });
    // round 17: a drag handle with no name (no label: and no aria:) is an unnamed dot on screen and on paper
    if (!rail && !strip) { const nn = f.querySelectorAll('svg .xp-handle[data-noname]').length; if (nn) (res.noName = res.noName || []).push(`${name}: ${nn} handle${nn > 1 ? 's' : ''}`); }
    // round 17: two figure labels less than 4px apart read as one label ("buffer zone half-way"): a warning, since a
    // two-line name or a row of cell numbers is often drawn that way on purpose. A label that touches another part's
    // label and sits well away from its own mark names the wrong part: a problem. Labels drawn at one point (a name
    // and its value) belong together and are left alone.
    if (!rail) {
      const ov = f.querySelector('.xp-overlay'), ob = ov ? ov.getBoundingClientRect() : null;
      const ls = ob ? [...ov.querySelectorAll(':scope > div:not(.xp-boxlab):not(.xp-axlabel)')].filter(e => e.getClientRects().length && (e.textContent || '').trim() && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.xp-fading'))
        .map(e => ({ r: textExtent(e), t: e.textContent.trim().slice(0, 24), p: e.dataset.ax != null ? [ob.left + +e.dataset.ax, ob.top + +e.dataset.ay] : null })) : [];
      const gap = (a, b) => Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right), Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
      const toPt = (r, p) => Math.hypot(Math.max(r.left - p[0], 0, p[0] - r.right), Math.max(r.top - p[1], 0, p[1] - r.bottom));
      const same = (a, b) => a.p && b.p && Math.abs(a.p[0] - b.p[0]) < 3 && Math.abs(a.p[1] - b.p[1]) < 3;
      for (let a = 0; a < ls.length; a++) for (let b = a + 1; b < ls.length; b++) {
        const A = ls[a], B = ls[b]; if (!A.r.width || !B.r.width || same(A, B) || hit(A.r, B.r)) continue;
        const g = gap(A.r, B.r);
        if (g < 4) { (res.labTouch = res.labTouch || []).push(`${name}: "${A.t}" and "${B.t}" (${Math.round(g)}px apart)`); continue; }
      }
      ls.forEach(A => {
        if (!A.p || !A.r.width) return;
        const own = toPt(A.r, A.p);
        const B = ls.filter(B => B !== A && B.r.width && !same(A, B) && !hit(A.r, B.r)).sort((x, y) => gap(A.r, x.r) - gap(A.r, y.r))[0];
        if (B && own >= 14 && gap(A.r, B.r) < 4 && gap(A.r, B.r) + 8 < own) (res.labStray = res.labStray || []).push(`${name}: "${A.t}" sits ${Math.round(gap(A.r, B.r))}px from "${B.t}" but ${Math.round(own)}px from its own point`);
      });
    }
    // round 9: axis numbers in one row need a gap between them ("10:0012 min/km" read as one number): 4px or more
    const ticks = [...f.querySelectorAll('svg text.xp-tick:not(.xp-gridn)')].filter(e => e.getClientRects().length && e.textContent.trim()).map(e => ({ r: textExtent(e), t: e.textContent.trim() }));
    const rowsT = []; ticks.forEach(k => { let w = rowsT.find(w => Math.abs(w.y - k.r.top) < 4); if (!w) rowsT.push(w = { y: k.r.top, ks: [] }); w.ks.push(k); });
    rowsT.forEach(w => { w.ks.sort((a, b) => a.r.left - b.r.left); for (let i = 1; i < w.ks.length; i++) if (w.ks[i].r.left - w.ks[i - 1].r.right < 4) res.tickClash = (res.tickClash || []).concat(`${name}: "${w.ks[i - 1].t}" and "${w.ks[i].t}" (${Math.round(w.ks[i].r.left - w.ks[i - 1].r.right)}px apart)`); });
    f.querySelectorAll(':scope > .xp-body > .xp-stage, :scope > .xp-stage').forEach(stage => {
      const box = stage.getBoundingClientRect();
      // a label across a drawn mark, and a box label that spills out of its box
      const svg = stage.querySelector('svg.xp-svg');
      if (svg) {
        const mk = marksOf(svg);
        stage.querySelectorAll('.xp-overlay > div').forEach(l => {
          const isBox = l.classList.contains('xp-boxlab'), t = (l.textContent || '').trim().slice(0, 24);
          if (!t) return;
          const tr = textExtent(isBox ? (l.querySelector('.t') || l) : l);
          if (!tr.width) return;
          const r = shrink(tr, 2);
          if (isBox) {
            const d = l.getBoundingClientRect();
            // across: the name against the box's sides; down: every line of the label (number, name, sub)
            // against the box's top and bottom (the label is centred on its box)
            const all = textExtent(l), bh = +l.dataset.bh, cy = (d.top + d.bottom) / 2;
            if (!rail && (tr.left < d.left - 4 || tr.right > d.right + 4 || (bh && all.height && (all.top < cy - bh / 2 + 1 || all.bottom > cy + bh / 2 - 1)))) (strip ? res.stripSpills : res.spills).push(strip ? { name, t, bh } : `${name}: "${t}"`);
          } else {
            const s = mk.solids.find(o => Math.min(r.right, o.r.right) - Math.max(r.left, o.r.left) > 1 && Math.min(r.bottom, o.r.bottom) - Math.max(r.top, o.r.top) > 1);
            if (s) { res.crossings.push(`${name}: "${t}" sits on ${s.what}`); return; }
          }
          const k = mk.strokes.find(o => (!isBox || o.what !== 'a box edge') && o.pts.some(p => inside(p, r)));
          if (k) res.crossings.push(`${name}: "${t}" is crossed by ${k.what}`);
          // round 8: in a strip copy (small, so a touch reads as part of the outline) a label that touches a line is worth a look
          else if (strip && !isBox) { const k2 = mk.strokes.find(o => o.pts.some(p => inside(p, tr))); if (k2) res.touches.push(`${name}: "${t}" touches ${k2.what}`); }
        });
        // in a drawing of boxes, an arrow starts and ends at a box (within about 6px), or at the end of
        // another line it continues; an arrow that starts in empty space shows nothing moving between parts
        // round 8: a box is fig.box or an outlined fig.rect (a grid cell, a frame); a filled bar is not
        // (and an outlined ellipse or circle 24px or more across: a cell, an organ, a node)
        const boxes = [...svg.querySelectorAll('rect.xp-box, rect.xp-shape:not([data-fill="1"])')].map(r => r.getBoundingClientRect()).filter(b => b.width > 4 && b.height > 4)
          .concat([...svg.querySelectorAll('ellipse.xp-shape:not([data-fill="1"]), circle.xp-shape:not([data-fill="1"])')].map(r => r.getBoundingClientRect()).filter(b => b.width >= 24 && b.height >= 24));
        // round 11: a line, a curve or an arrow that runs into a door box (the stage's "open this idea" boxes) seems to
        // point at that idea. Marks that stop at its edge (within 3px) are fine.
        {
          const doors = [...svg.querySelectorAll('rect.xp-box.clickable:not(.xp-stepbox)')].map(d => d.getBoundingClientRect()).filter(b => b.width > 8 && b.height > 8);
          if (doors.length) {
            const into = new Set();
            mk.strokes.filter(o => o.what !== 'a box edge' && o.what !== 'a bar edge' && o.what !== 'an axis line').forEach(o => {
              const d = doors.find(b => o.pts.some(p => p[0] > b.left + 3 && p[0] < b.right - 3 && p[1] > b.top + 3 && p[1] < b.bottom - 3));
              if (d) into.add(o.what);
            });
            into.forEach(w => (res.intoDoor = res.intoDoor || []).push(`${name}: ${w} runs into a door box`));
          }
        }
        if (boxes.length >= 2) {
          const P = (el, x, y) => { const m = el.getScreenCTM(); return m ? [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : [x, y]; };
          const ends = [];
          svg.querySelectorAll('line.xp-line, path.xp-path, .xp-arrow line').forEach(l => { try { const n = l.getTotalLength(); if (n > 2) ends.push({ el: l, a: P(l, l.getPointAtLength(0).x, l.getPointAtLength(0).y), b: P(l, l.getPointAtLength(n).x, l.getPointAtLength(n).y) }); } catch (e) {} });
          const toBox = p => Math.min(...boxes.map(b => Math.hypot(Math.max(b.left - p[0], 0, p[0] - b.right), Math.max(b.top - p[1], 0, p[1] - b.bottom))));
          svg.querySelectorAll('g.xp-arrow').forEach(g => {
            const ln = g.querySelector('line'), hd = g.querySelector('path.head'); if (!ln || !hd) return;
            if (g.dataset.vector || g.dataset.path) return;   // round 17: a motion path ({ path: true }) neither; round 11: a force or a velocity ({ vector: true }) is not a step between boxes
            const m = (hd.getAttribute('d') || '').match(/M\s*([-\d.]+)[ ,]([-\d.]+)/); if (!m) return;
            const tail = P(ln, +ln.getAttribute('x1'), +ln.getAttribute('y1')), tip = P(hd, +m[1], +m[2]);
            if (Math.hypot(tip[0] - tail[0], tip[1] - tail[1]) < 3) return;
            const joined = p => ends.some(e => e.el !== ln && (Math.hypot(e.a[0] - p[0], e.a[1] - p[1]) <= 6 || Math.hypot(e.b[0] - p[0], e.b[1] - p[1]) <= 6));
            // an arrow between boxes: one end touches a box, or both ends sit near boxes (40px). An arrow out in
            // the scene, far from every box (a guess moving, a force), is not one and is left alone
            const touch = p => toBox(p) <= 6 || joined(p), near = p => toBox(p) <= 40;
            if (!((touch(tail) || touch(tip) || (near(tail) && near(tip))) && !(touch(tail) && touch(tip)))) return;
            const bad = [[tail, 'starts'], [tip, 'ends']].filter(([p]) => !touch(p)).map(([p, w]) => `${w} ${Math.round(toBox(p))}px from the nearest box`);
            if (bad.length) res.loose.push(`${name}: an arrow ${bad.join(' and ')}`);
          });
        }
        // round 12: two boxes that partly cover each other (one inside the other is a container, and fine)
        {
          const bx = [...svg.querySelectorAll('rect.xp-box')].filter(r => +(r.getAttribute('opacity') ?? 1) > 0.2).map(r => r.getBoundingClientRect()).filter(b => b.width > 6 && b.height > 6);
          const labOf = b => { const l = [...stage.querySelectorAll('.xp-overlay > .xp-boxlab')].find(l => { const r = l.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return cx > b.left && cx < b.right && cy > b.top && cy < b.bottom; }); return l ? ((l.querySelector('.t') || l).textContent || '').trim().slice(0, 20) : 'a box'; };
          for (let a = 0; a < bx.length; a++) for (let b = a + 1; b < bx.length; b++) {
            const A = bx[a], B = bx[b], ix = Math.min(A.right, B.right) - Math.max(A.left, B.left), iy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
            if (ix <= 2 || iy <= 2) continue;
            const inside2 = (P, Q) => P.left >= Q.left - 1 && P.right <= Q.right + 1 && P.top >= Q.top - 1 && P.bottom <= Q.bottom + 1;
            if (inside2(A, B) || inside2(B, A)) continue;
            (res.boxOver = res.boxOver || []).push(`${name}: "${labOf(A)}" and "${labOf(B)}" (${Math.round(ix)}×${Math.round(iy)}px)`);
          }
        }
        // round 12: an arrow too short to read: a step arrow under 10px collapses onto its boxes; a force or a velocity
        // ({ vector: true }) under 24px is a speck
        svg.querySelectorAll('g.xp-arrow').forEach(g => {
          const ln = g.querySelector('line'), hd = g.querySelector('path.head'); if (!ln || !hd) return;
          const m = (hd.getAttribute('d') || '').match(/M\s*([-\d.]+)[ ,]([-\d.]+)/); if (!m) return;
          const P2 = (el, x, y) => { const q = el.getScreenCTM(); return q ? [q.a * x + q.c * y + q.e, q.b * x + q.d * y + q.f] : [x, y]; };
          const t0 = P2(ln, +ln.getAttribute('x1'), +ln.getAttribute('y1')), t1 = P2(hd, +m[1], +m[2]), L = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]);
          if (L < 1 || g.dataset.path) return;   // round 17: a motion path is drawn to scale: its length is the distance
          if (g.dataset.vector && L < 24) (res.shortVec = res.shortVec || []).push(`${name}: ${Math.round(L)}px`);
          else if (!g.dataset.vector && L < 10) (res.loose = res.loose || []).push(`${name}: an arrow is only ${Math.round(L)}px long, so it lies on the boxes' edges`);
        });
        // round 12: an axis number crossed by a curve, a line or an arrow (not by its own axis)
        {
          const yr = svg.querySelectorAll('line.xp-axis');
          [...svg.querySelectorAll('text.xp-tick:not(.xp-gridn)')].filter(e => e.textContent.trim() && e.getClientRects().length).forEach(e => {
            const r = shrink(textExtent(e), 1);
            const k = mk.strokes.find(o => o.what !== 'an axis line' && o.what !== 'a box edge' && o.what !== 'a bar edge' && o.pts.some(p => inside(p, r)));
            if (k) res.crossings.push(`${name}: the axis number "${e.textContent.trim()}" is crossed by ${k.what} (when the values run below zero, fig.axes({ …, at: 'bottom' }) keeps the numbers under the plot)`);
          });
        }
      }
      // a label, a pose, a dot or a handle that the stage's edge cuts
      [...stage.querySelectorAll('.xp-overlay > div, .xp-pose, circle[data-fill="1"], .xp-handle .knob')].forEach(e => {
        const r = e.getBoundingClientRect(); if (!r.width) return;
        if (r.left < box.left - 2 || r.right > box.right + 2 || r.top < box.top - 2 || r.bottom > box.bottom + 2) res.cut.push(`${name}: "${(e.textContent || e.getAttribute('class') || '').trim().slice(0, 24)}"`);
      });
      // how much of the drawing holds something: its height, and its height times its width. The caller
      // judges it at the figure's busiest state, and the stage's first step against its busiest step.
      const marks = [...stage.querySelectorAll('path, line:not(.xp-grid), circle, rect, ellipse, polygon, text:not(.xp-gridn), .xp-overlay > div')]
        .filter(e => +(e.getAttribute('opacity') ?? 1) > 0.05).map(e => e.getBoundingClientRect()).filter(r => r.width + r.height > 0);
      if (marks.length && box.height > 120 && !(name in res.fill)) {
        const top = Math.min(...marks.map(r => r.top)), bottom = Math.max(...marks.map(r => r.bottom));
        const lf = Math.min(...marks.map(r => r.left)), rt = Math.max(...marks.map(r => r.right));
        const used = (Math.min(bottom, box.bottom) - Math.max(top, box.top)) / box.height;
        const usedW = (Math.min(rt, box.right) - Math.max(lf, box.left)) / box.width;
        // round 11: a drawing that keeps its shape (view equal: true) in a wide card draws as a small picture with
        // empty sides; the height rule never sees it, so its width is measured too
        const eqS = svg && svg.hasAttribute('data-equal') ? +svg.getAttribute('data-equal') : 1;
        if (eqS < 0.45 && !strip && box.width >= 500) (res.eqThin = res.eqThin || []).push(`${name}: it keeps its shape (equal: true), so its height leaves it only ${Math.round(eqS * 100)}% of the ${Math.round(box.width)}px width; give it wide-height: ${Math.round(box.height * Math.min(1.8, 0.6 / Math.max(eqS, 0.1)) / 10) * 10} so it grows on a wide screen`);
        // ink: the share of a 24 × 16 grid over the drawing that a mark touches. Axes, ticks and grid lines do
        // not count, lines and curves count along their length, and a background as big as the stage counts not at all.
        let inDoor = false; const cellsND = new Set();
        const GX = 24, GY = 16, cells = new Set(), cell = (x, y) => { if (x < box.left || x > box.right || y < box.top || y > box.bottom) return; const gy = Math.min(GY - 1, Math.floor((y - box.top) / box.height * GY)); const key = (Math.min(GX - 1, Math.floor((x - box.left) / box.width * GX)) + ',' + gy); cells.add(key); if (!inDoor) cellsND.add(key); rowsND.add(gy); };
        const doorRects = [...stage.querySelectorAll('rect.xp-box.clickable:not(.xp-stepbox)')].map(d => d.getBoundingClientRect());
        // round 8: a big empty frame (an outlined box with nothing in it but its own title, such as a terminal before
        // anything runs) is empty space, not a part: its outline and its title do not count
        const emptyFrames = new Set(), placeholders = new Set();
        {
          const inR = (r, b) => { const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return cx > b.left + 1 && cx < b.right - 1 && cy > b.top + 1 && cy < b.bottom - 1; };
          const all = [...stage.querySelectorAll('path, line, polyline, circle, rect, ellipse, polygon, text, .xp-overlay > div')].filter(e => +(e.getAttribute('opacity') ?? 1) > 0.05 && !e.closest('.xp-fading'));
          // round 10: a tinted track (fill: 'tint') is a drawn mark, not an empty frame; a dashed outline with a label
          // inside (a labeled placeholder: "not sent yet") counts over its whole area, as SKILL.md promises
          stage.querySelectorAll('rect.xp-shape[stroke-dasharray]:not([data-fill="1"]), rect.xp-box[stroke-dasharray]').forEach(fr => {
            const b = fr.getBoundingClientRect(); if (b.width < 8 || b.height < 8) return;
            if (all.some(e => e !== fr && e.matches('text, .xp-overlay > div') && (e.textContent || '').trim() && inR(e.getBoundingClientRect(), b))) placeholders.add(fr);
          });
          stage.querySelectorAll('rect.xp-shape:not([data-fill="1"]):not([data-fill="tint"])').forEach(fr => {
            if (placeholders.has(fr)) return;
            if (fr.classList.contains('clickable')) return;
            const b = fr.getBoundingClientRect(); if (b.width * b.height < 0.03 * box.width * box.height || b.width * b.height > 0.5 * box.width * box.height) return;
            const inside = all.filter(e => e !== fr && inR(e.getBoundingClientRect(), b));
            const texts = inside.filter(e => e.matches('text, .xp-overlay > div') && (e.textContent || '').trim());
            if (inside.length - texts.length === 0 && texts.length <= 1) { emptyFrames.add(fr); texts.forEach(t => emptyFrames.add(t)); }
          });
        }
        const rowsND = new Set();
        // round 13: tinted frames that hold two or more marks (not counting words) are drawn parts and count in full
        const tintFull = new Set();
        {
          const inR2 = (r, b) => { const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return cx > b.left + 1 && cx < b.right - 1 && cy > b.top + 1 && cy < b.bottom - 1; };
          const marks2 = [...stage.querySelectorAll('path, line, polyline, circle, rect, ellipse, polygon')].filter(e => +(e.getAttribute('opacity') ?? 1) > 0.05 && !e.closest('.xp-fading') && !/\bxp-(axis|grid|tick)\b/.test(e.getAttribute('class') || ''));
          stage.querySelectorAll('rect[data-fill="tint"]').forEach(fr => { const b = fr.getBoundingClientRect(); if (marks2.filter(e => e !== fr && inR2(e.getBoundingClientRect(), b)).length >= 2) tintFull.add(fr); });
        }
        const isDoor = e => /\bxp-box\b[^"]*\bclickable\b|\bclickable\b[^"]*\bxp-box\b/.test(e.getAttribute('class') || '') || (e.closest('.xp-overlay') && doorRects.some(d => { const r = e.getBoundingClientRect(); return r.left >= d.left - 2 && r.right <= d.right + 2 && r.top >= d.top - 2 && r.bottom <= d.bottom + 2; }));
        stage.querySelectorAll('path, line, polyline, circle, rect, ellipse, polygon, text, .xp-overlay > div').forEach(e => {
          if (emptyFrames.has(e)) return;
          inDoor = isDoor(e);
          if (e.closest('.xp-axis, .xp-grid, .xp-tick, .xp-gridn, .xp-axlabel, .xp-fading') || /\bxp-(axis|grid|tick|gridn|axlabel)\b/.test(e.getAttribute('class') || '')) return;
          if (+(e.getAttribute('opacity') ?? 1) <= 0.05 || getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).display === 'none') return;
          const r = e.getBoundingClientRect(); if (r.width + r.height <= 0) return;
          if (r.width * r.height > 0.5 * box.width * box.height) return;
          // round 13: a big tinted frame (a bin, a lane) that holds at most one mark is mostly empty colour: it counts
          // along its edge and over a quarter of its inside, not over its whole area
          if (e.tagName === 'rect' && e.getAttribute('data-fill') === 'tint' && r.width * r.height >= 0.06 * box.width * box.height && !tintFull.has(e)) {
            const dx = box.width / GX / 2, dy = box.height / GY / 2;
            for (let x = r.left; x <= r.right; x += dx) { cell(x, r.top + 1); cell(x, r.bottom - 1); }
            for (let y = r.top; y <= r.bottom; y += dy) { cell(r.left + 1, y); cell(r.right - 1, y); }
            for (let x = r.left; x <= r.right; x += dx) for (let y = r.top; y <= r.bottom; y += dy) { const gx = Math.floor((x - box.left) / box.width * GX), gy = Math.floor((y - box.top) / box.height * GY); if ((gx + 2 * gy) % 4 === 0) cell(x, y); }
            return;
          }
          // an empty frame (a box, lane or plot with no fill) is ink only along its outline, not over its area
          if (placeholders.has(e)) { for (let x = r.left; x <= r.right; x += box.width / GX / 2) for (let y = r.top; y <= r.bottom; y += box.height / GY / 2) cell(x, y); cell(r.right, r.bottom); return; }
          const cs = getComputedStyle(e), hollow = /^(rect|circle|ellipse|polygon)$/.test(e.tagName) && (cs.fill === 'none' || +cs.fillOpacity === 0 || /rgba\([^)]*,\s*0\)/.test(cs.fill));
          if (typeof e.getTotalLength === 'function' && (/^(path|line|polyline)$/.test(e.tagName) || hollow) && e.getScreenCTM()) {
            let L = 0; try { L = e.getTotalLength(); } catch (err) {}
            const m = e.getScreenCTM();
            for (let i = 0; i <= 60 && L > 0; i++) { const q = e.getPointAtLength(L * i / 60); cell(m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f); }
            if (L > 0) return;
          }
          for (let x = r.left; x <= r.right; x += box.width / GX / 2) for (let y = r.top; y <= r.bottom; y += box.height / GY / 2) cell(x, y);
          cell(r.right, r.bottom);
        });
        // round 15: the doors are the scene (an argument map, a code map) when links of the drawing end on them: two or
        // more doors touched by the end of a line, path or arrow. Then they count as drawn for the thin-step-1 rule.
        let doorScene = false;
        if (doorRects.length >= 2) {
          const touch = new Set(), near = (x, y) => doorRects.forEach((d, k) => { if (x >= d.left - 5 && x <= d.right + 5 && y >= d.top - 5 && y <= d.bottom + 5 && !(x > d.left + 3 && x < d.right - 3 && y > d.top + 3 && y < d.bottom - 3)) touch.add(k); });
          stage.querySelectorAll('path, line, polyline').forEach(e => {
            if (isDoor(e) || e.closest('.xp-fading, .xp-axis, .xp-grid') || /\bxp-(axis|grid|tick|box)\b/.test(e.getAttribute('class') || '') || typeof e.getTotalLength !== 'function' || !e.getScreenCTM()) return;
            let L = 0; try { L = e.getTotalLength(); } catch (err) {} if (L < 4) return;
            const m = e.getScreenCTM();
            [0, L].forEach(t => { const q = e.getPointAtLength(t); near(m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f); });
          });
          doorScene = touch.size >= 2;
        }
        // round 16: a chart's axes are part of its first picture (SKILL.md: draw the axes from step 1). Their ink (the axis
        // lines along their length, the tick numbers) is measured apart, for the thin-step-1 rule only
        const axCells = new Set();
        stage.querySelectorAll('line.xp-axis, text.xp-tick:not(.xp-gridn)').forEach(e => {
          if (e.closest('.xp-fading') || +(e.getAttribute('opacity') ?? 1) <= 0.05) return;
          const add = (x, y) => { if (x < box.left || x > box.right || y < box.top || y > box.bottom) return; const key = Math.min(GX - 1, Math.floor((x - box.left) / box.width * GX)) + ',' + Math.min(GY - 1, Math.floor((y - box.top) / box.height * GY)); if (!cells.has(key)) axCells.add(key); };
          const r = e.getBoundingClientRect(); if (r.width + r.height <= 0) return;
          if (e.tagName === 'line' && typeof e.getTotalLength === 'function' && e.getScreenCTM()) { let L = 0; try { L = e.getTotalLength(); } catch (err) {} const m = e.getScreenCTM(); for (let i = 0; i <= 60 && L > 0; i++) { const q = e.getPointAtLength(L * i / 60); add(m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f); } return; }
          for (let x = r.left; x <= r.right; x += box.width / GX / 2) for (let y = r.top; y <= r.bottom; y += box.height / GY / 2) add(x, y);
        });
        // round 17: the plot area between a chart's two axes is its container, as a tinted lane is: it counts over a quarter
        // of its inside (every fourth cell), so a chart stage that reveals its line step by step from a named start is
        // not "thin" at step 1.
        {
          const ax = [...stage.querySelectorAll('line.xp-axis')].filter(e => !e.closest('.xp-fading') && +(e.getAttribute('opacity') ?? 1) > 0.05).map(e => e.getBoundingClientRect());
          const hz = ax.filter(r => r.width > 40 && r.height < 4), vt = ax.filter(r => r.height > 40 && r.width < 4);
          const L = vt.length ? Math.min(...vt.map(r => r.left)) : 0, R = hz.length ? Math.max(...hz.map(r => r.right)) : 0, T = vt.length ? Math.min(...vt.map(r => r.top)) : 0, B = hz.length ? Math.max(...hz.map(r => r.bottom)) : 0;
          // only when the step names a mark inside the plot (a start point, a first value): the reader then sees what
          // the chart is about. Axes and an unnamed dot stay thin (the round 16 fixture's true fault).
          const named = hz.length && vt.length && [...stage.querySelectorAll('.xp-overlay > .xp-lab')].some(l => { if (l.closest('.xp-fading') || /xp-ax/.test(l.className) || !(l.textContent || '').trim() || !l.getClientRects().length) return false; const r = l.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return cx > L && cx < R && cy > T && cy < B; });
          if (named) {
            for (let gx = 0; gx < GX; gx++) for (let gy = 0; gy < GY; gy++) {
              const x = box.left + (gx + 0.5) * box.width / GX, y = box.top + (gy + 0.5) * box.height / GY, key = gx + ',' + gy;
              if (x > L && x < R && y > T && y < B && (gx + 2 * gy) % 4 === 0 && !cells.has(key)) axCells.add(key);
            }
          }
        }
        res.fill[name] = { used, cover: used * usedW, ink: cells.size / (GX * GY), inkND: cellsND.size / (GX * GY), axInk: axCells.size / (GX * GY), rows: [...rowsND], stage: !!f.closest('.is-stage') && !strip, id: f.getAttribute('data-fig'), doorScene };
      }
      // a label the kit had to push far from the point it names: it then points at nothing
      // round 9: a box that lost its second line to fit (its minutes, its value) says nothing on the page: warn
      if (!strip) stage.querySelectorAll('.xp-overlay > .xp-boxlab[data-sub-dropped]').forEach(l => { if (l.getClientRects().length) (res.subDrop = res.subDrop || []).push(`${name}: the box "${((l.querySelector('.t') || l).textContent || '').trim().slice(0, 24)}" drops its second line "${l.dataset.subDropped.slice(0, 24)}"`); });
      stage.querySelectorAll('.xp-overlay > div[data-drift]').forEach(l => res.drift.push(`${name}: "${(l.textContent || '').trim().slice(0, 24)}" sits ${l.dataset.drift}px from its point`));
    });
    // lit code lines must be on screen inside their listing
    f.querySelectorAll('.xp-code:not([hidden]) .xp-pre').forEach(pre => {
      const lit = [...pre.querySelectorAll('.ln.on')]; if (!lit.length) return;
      const p = pre.getBoundingClientRect(); if (!p.height) return;
      const seen = lit.filter(l => { const r = l.getBoundingClientRect(); return r.top >= p.top - 1 && r.top < p.bottom - 8; });
      if (!seen.length) res.litHidden.push(`${name}: ${lit.length} lit line(s) in ${(pre.parentElement.querySelector('.xp-codehead span') || {}).textContent || 'a listing'}, none in view`);
    });
    f.querySelectorAll('.xp-stepcap, .xp-cap, .xp-viewcap, .xp-framecap').forEach(c => { if (/\*\*|\\\(|\{\{/.test(c.textContent)) res.rawCaption.push(`${name}: "${c.textContent.trim().slice(0, 50)}"`); });
  });
  return res;
};
// Every piece of text in one figure (focus) or in the whole doc must show in full: a label, a readout, a
// caption, a control. It fails text that is cut by its box (or by a box that scrolls sideways, when the box
// holds a drawing), text that runs past its card or the screen, and, inside the figure being driven, text that
// another part of the figure covers. Each line names the figure (or idea) and quotes the text.
const TEXT_AUDIT = ({ focus }) => {
  const out = [];
  const root = focus ? document.getElementById('fig-' + focus) : document.querySelector('main');
  if (!root || !root.getClientRects().length) return out;
  const W = document.documentElement.clientWidth, H = innerHeight;
  const SKIP = 'script,style,template,pre,code,.xp-pre,.katex-mathml,.xp-frames,textarea,[hidden],.z-bar,.xp-doors,title,.mermaid,.xp-fallback';
  const nameOf = el => {
    const f = el.closest('figure.xp, figure.xp-strip');
    if (f) { const strip = f.classList.contains('xp-strip') && f.closest('section.idea'); return strip ? `the stage strip at idea "${strip.getAttribute('data-idea')}"` : `figure "${((f.querySelector('.xp-title') || {}).textContent || f.getAttribute('data-fig') || '').trim()}"`; }
    const sv = el.closest('svg[aria-label]'); if (sv) return `the drawing "${sv.getAttribute('aria-label').slice(0, 40)}"`;
    const s = el.closest('section.idea'); if (s) return `idea "${((s.querySelector('h2') || {}).textContent || '').trim().slice(0, 40)}"`;
    return 'the top of the doc';
  };
  const partOf = el => el.closest('.xp-show') ? 'a readout' : el.closest('.xp-cap, .xp-stepcap, .xp-viewcap, figcaption') ? 'a caption' : el.closest('.xp-controls, .xp-ctl, .xp-stepbar, .xp-more, button') ? 'a control' : el.closest('.xp-overlay, svg') ? 'a label' : el.closest('.xp-title') ? 'the title' : 'text';
  const what = h => { const l = h.closest('.xp-overlay > div'); if (l) return `the label "${l.textContent.trim().slice(0, 24)}"`; if (h.closest('.xp-ctl, button, input')) return 'a control'; if (h.closest('svg')) return 'a drawn ' + h.tagName.toLowerCase(); return 'another part (' + h.tagName.toLowerCase() + (h.className && typeof h.className === 'string' ? '.' + h.className.split(' ')[0] : '') + ')'; };
  let st = null;
  if (focus) {
    const F = '#fig-' + CSS.escape(focus);
    st = document.createElement('style');
    st.textContent = `${F} * { pointer-events: auto !important } ${F} .xp-overlay, ${F} .xp-doors, ${F} .xp-doors *, ${F} .xp-handle .hit, ${F} .xp-handle .halo { pointer-events: none !important }`;
    document.head.appendChild(st);
  }
  const shown = e => !e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = new Set(); let n;
  while ((n = tw.nextNode())) {
    if (!n.data.trim()) continue;
    let el = n.parentElement; if (!el || el.closest(SKIP) || !shown(el)) continue;
    const kx = el.closest('.katex'); let rects;
    if (kx) { if (seen.has(kx)) continue; seen.add(kx); el = kx; rects = [kx.getBoundingClientRect()]; }
    else { const rg = document.createRange(); rg.selectNodeContents(n); rects = [...rg.getClientRects()]; if (!rects.length && el.closest('svg')) rects = [el.getBoundingClientRect()]; }
    rects = rects.filter(x => x.width > 1 && x.height > 1);
    if (!rects.length) continue;
    const r = { left: Math.min(...rects.map(x => x.left)), right: Math.max(...rects.map(x => x.right)), top: Math.min(...rects.map(x => x.top)), bottom: Math.max(...rects.map(x => x.bottom)) };
    const text = (kx ? (kx.querySelector('annotation') || kx).textContent : n.data).trim().replace(/\s+/g, ' ');
    const q = '"' + text.slice(0, 40) + (text.length > 40 ? '…' : '') + '"';
    let bad = null;
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      if (cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) break;
      if (a.matches('.katex-display, .xm-d, .table, pre, .z-sheet-box, .z-mini')) break;
      const b = a.getBoundingClientRect(), L = b.left + a.clientLeft, R = L + a.clientWidth, T = b.top + a.clientTop, B = T + a.clientHeight;
      const scrolls = /auto|scroll/.test(cs.overflowX), drawing = !!a.querySelector('svg');
      const meets = r.right > L && r.left < R && r.bottom > T && r.top < B;
      if (r.right > R + 1.5 || r.left < L - 1.5) {
        if (scrolls && drawing) { bad = 'is hidden past the edge of a drawing that scrolls sideways (draw it to fit the phone, or lay it out tall)'; break; }
        if (!scrolls && meets) { bad = 'is cut off by its box (let it wrap, shorten it, or give it a wider box)'; break; }
      }
      if (!scrolls && /hidden|clip/.test(cs.overflowY) && meets && (r.bottom > B + 1.5 || r.top < T - 1.5)) { bad = 'is cut off by its box (give it more height, or shorten it)'; break; }
      if (scrolls) break;
    }
    const card = el.closest('figure');
    if (!bad && card && !card.closest('.z-svg-scroll')) { const c = card.getBoundingClientRect(); if (r.right > c.right + 1.5 || r.left < c.left - 1.5) bad = 'runs past the edge of its card (let it wrap, or shorten it)'; }
    if (!bad && (r.right > W + 1 || r.left < -1) && !el.closest('.z-svg-scroll, .table, .katex-display, .xm-d')) bad = 'runs past the edge of the screen (let it wrap, or shorten it)';
    if (!bad && focus) {
      for (const x of rects.slice(0, 3)) {
        const px = (x.left + x.right) / 2, py = (x.top + x.bottom) / 2;
        if (px < 0 || py < 0 || px > W || py > H) continue;
        const h = document.elementFromPoint(px, py);
        if (!h || h === el || el.contains(h) || h.contains(el) || !root.contains(h)) continue;
        bad = 'is covered by ' + what(h) + ' (move one of them)'; break;
      }
    }
    if (bad) out.push(`text does not show in full in ${nameOf(el)}: ${partOf(el)} ${q} ${bad}`);
  }
  if (st) st.remove();
  return out;
};
// Raw math or placeholders left as text, anywhere on the page (the comment layer and the tutor's cards too).
// Each text piece is tested alone, so two labels that touch ("thousand $" then "$10,000") are not one "$$".
const RAW_SCAN = () => {
  const out = [];
  const SKIP = 'script,style,template,pre,code,.katex,.xp-pre,textarea,noscript';
  const pats = [[/\$\$/, '$$'], [/\\\(|\\\)/, '\\( or \\)'], [/\\\[|\\\]/, '\\[ or \\]'], [/\{\{|\}\}/, '{{ }}'], [/zz[a-z0-9]{6}q(?:math|live|code|fig)\d+zz/, 'a placeholder'], [/\\(?:[A-Za-z]{2,}|[,;!])/, 'a TeX command'], [/[\w)]\^[\d(]/, 'a raw ^ power (write it as math: \\(2^{7/12}\\))']];
  const nameOf = el => {
    const f = el.closest('figure.xp, figure.xp-strip'); if (f) return `figure "${((f.querySelector('.xp-title') || {}).textContent || f.getAttribute('data-fig') || '').trim()}"`;
    const s = el.closest('section.idea'); if (s) return `idea "${((s.querySelector('h2') || {}).textContent || '').trim().slice(0, 40)}"`;
    if (el.closest('main')) return 'the top of the doc';
    const c = el.closest('[class]'); return 'the page chrome (' + (c ? c.className.toString().split(' ')[0] : el.tagName.toLowerCase()) + ')';
  };
  const roots = [document.body];
  document.querySelectorAll('*').forEach(e => { if (e.shadowRoot) roots.push(e.shadowRoot); });
  for (const root of roots) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) {
      const p = n.parentElement; if (!p || p.closest(SKIP)) continue;
      for (const [re, kind] of pats) {
        const m = n.data.match(re); if (!m) continue;
        const ctx = n.data.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ').trim();
        out.push(`${kind} in ${nameOf(p)}: "…${ctx}…"`); break;
      }
    }
  }
  // round 14: inline code is skipped above (code may hold braces), but the kit's own tokens never belong in it, and
  // {{ }} in the inline code of a check or a figure is a live value that inline code never fills
  document.querySelectorAll('main code').forEach(c => {
    if (c.closest('pre, .xp-pre, figure.z-code')) return;
    const t = c.textContent;
    if (/\{\{@|zz[a-z0-9]{6}q(?:math|live|code|fig)\d+zz/.test(t)) out.push(`a kit token inside inline code in ${nameOf(c)}: "${t.slice(0, 60)}"`);
    else if (/\{\{[^}]+\}\}/.test(t) && c.closest('.t-check, .z-check, figure.xp')) out.push(`{{ }} inside inline code in ${nameOf(c)}: "${t.slice(0, 60)}" (inline code is never live: put the value outside the backticks)`);
  });
  return [...new Set(out)];
};
// round 10: a drag handle drawn on the x axis while a dot of the same figure sits above it at the same x reads as a
// second data point ("19 electors" and "0 electors" for one share). The handle belongs on the mark it moves.
const AXIS_HANDLE = () => {
  const out = [];
  document.querySelectorAll('main figure.xp').forEach(fg => {
    if (!fg.getClientRects().length) return;
    const id = fg.getAttribute('data-fig') || fg.id;
    const axes = [...fg.querySelectorAll('line.xp-axis')].map(l => l.getBoundingClientRect()).filter(r => r.height < 2 && r.width > 40);
    const dots = [...fg.querySelectorAll('circle[data-fill="1"], circle.xp-shape')].filter(c => !c.closest('.xp-handle, .xp-fading') && +(c.getAttribute('opacity') ?? 1) > 0.2).map(c => c.getBoundingClientRect());
    fg.querySelectorAll('.xp-handle .knob').forEach(k => {
      const r = k.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const onAxis = axes.some(a => Math.abs(a.top - cy) <= 5 && cx >= a.left - 2 && cx <= a.right + 2);
      if (!onAxis) return;
      // the nearest dot above it at the same x (a figure may stack two charts, each with a dot at that x)
      // a dot right on the handle (the value is near zero) means the handle sits on its own mark: fine
      if (dots.some(d => Math.abs(d.left + d.width / 2 - cx) <= 8 && Math.abs(cy - (d.top + d.height / 2)) <= 12)) return;
      // and in the same chart: no other x axis runs between the dot and the handle
      const twin = dots.filter(d => { const dy = d.top + d.height / 2; return Math.abs(d.left + d.width / 2 - cx) <= 8 && cy - dy > 12 && !axes.some(a => a.top > dy && a.top < cy - 5 && cx >= a.left - 2 && cx <= a.right + 2); }).sort((p, q) => q.top - p.top)[0];
      // a stem from the axis up to the dot makes the handle and the dot one mark (a lollipop): that is fine
      const stem = twin && [...fg.querySelectorAll('svg line')].filter(l => !l.closest('.xp-fading, .xp-handle') && !/xp-(axis|grid|tick)/.test(l.getAttribute('class') || '')).map(l => l.getBoundingClientRect())
        .some(b => b.width < 4 && Math.abs(b.left + b.width / 2 - cx) <= 6 && b.bottom >= cy - 6 && b.top <= twin.top + twin.height / 2 + 6);
      if (twin && !stem) out.push(`figure "${id}"`);
    });
  });
  return [...new Set(out)];
};
// round 10: a chart with two or more lines must name at least one of them where it runs (a label within 18px of the
// line), or the reader guesses which line is which from the caption. A warning: a legend in the caption may do.
const LINE_NAMES = () => {
  const out = [];
  document.querySelectorAll('main figure.xp').forEach(fg => {
    if (!fg.getClientRects().length) return;
    const id = fg.getAttribute('data-fig') || fg.id;
    const paths = [...fg.querySelectorAll('svg path.xp-path')].filter(p => !p.closest('.xp-fading, .xp-handle') && +(p.getAttribute('opacity') ?? 1) > 0.2).filter(p => p.getBoundingClientRect().width > 60);
    if (paths.length < 2) return;
    const labs = [...fg.querySelectorAll('.xp-overlay > div:not(.xp-boxlab):not([class*="xp-ax"]), svg text:not(.xp-gridn):not(.xp-tick):not([class*="xp-ax"])')].filter(l => (l.textContent || '').trim()).map(l => l.getBoundingClientRect());
    const near = (x, y) => labs.some(r => Math.max(0, r.left - x, x - r.right) <= 18 && Math.max(0, r.top - y, y - r.bottom) <= 18);
    const named = paths.some(p => { let L = 0; try { L = p.getTotalLength(); } catch (e) {} const m = p.getScreenCTM(); if (!L || !m) return false; for (let i = 0; i <= 40; i++) { const q = p.getPointAtLength(L * i / 40); if (near(m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f)) return true; } return false; });
    if (!named) out.push(`figure "${id}" draws ${paths.length} lines`);
  });
  return [...new Set(out)];
};
// round 12: a count printed with a bare ".0" ("about 5.0 beats", "1.0 are sick") reads as a measure, not a count.
// Scans the figure's words (labels, captions, readouts) at each setting; units after the number are fine (2.0 s, 1.0 m).
const ZERO_SCAN = focus => {
  const out = [];
  const COUNT = /^(are|were|is|was|of|in|out|people|persons?|men|women|children|kids?|babies|adults?|beats?|notes?|cards?|items?|visitors?|users?|buyers?|customers?|cases?|patients?|students?|voters?|votes?|seats?|players?|goals?|apartments?|rentals?|homes?|houses?|cars?|jobs?|nodes?|edges?|particles?|tries|trials?|tests?|samples?|moves?|steps?|words?|letters?|lines?|files?|calls?|requests?|errors?|bugs?|books?|pages?|rows?|cells?|dots?|sentences?|questions?|answers?|cards?|coins?|dice|rolls?|flips?|heads|tails|births?|deaths?|animals?|cells?|genes?|atoms?|molecules?|teams?|games?|matches|wins?|losses|events?)\b/i;
  const UNIT = /^(%|°|s|ms|min|h|hr|m|cm|mm|km|g|kg|mg|lb|oz|in|ft|mi|K|V|A|W|kW|J|N|Hz|kHz|dB|L|mL|x|×|times|percent|degrees?|seconds?|meters?|hours?|minutes?)\b/;
  document.querySelectorAll('main figure.xp, main figure.xp-strip').forEach(f => {
    if (focus && f.getAttribute('data-fig') !== focus && !(f.classList.contains('xp-strip') && window.FIGS && window.FIGS.stage && window.FIGS.stage.id === focus)) return;
    // each label, caption and readout on its own: a readout's "100.0" next to the following label's words is not a count
    const name = ((f.querySelector('.xp-title') || {}).textContent || f.getAttribute('data-fig') || 'a strip').trim();
    f.querySelectorAll('.xp-overlay > *, figcaption, [class*="cap"], .xp-show dd, svg text').forEach(el => {
      if (!el.getClientRects().length) return;
      const t = (el.textContent || '').replace(/\s+/g, ' ');
      const re = /(^|[^\d.,])(\d+)\.0 ([A-Za-z]\S*)/g; let m;
      while ((m = re.exec(t))) {
        if (UNIT.test(m[3])) continue;
        // round 17: only a word that names countable things (beats, people, cards) or a count's verb ("1.0 are sick")
        // makes it a count; a measured gap ("4.0 pH units", "2.0 points") keeps its ".0"
        if (!COUNT.test(m[3])) continue;
        out.push(`figure "${name}": "${t.slice(Math.max(0, m.index - 20), m.index + m[0].length + 10).trim()}"`);
      }
    });
  });
  return [...new Set(out)];
};
const auditNow = async (page, focus) => { const a = await page.evaluate(FIGURE_AUDIT, focus || null); a.zeros = await page.evaluate(ZERO_SCAN, focus || null).catch(() => []); a.text = await page.evaluate(TEXT_AUDIT, { focus }); a.fails = await takeFails(page); a.axisHandle = await page.evaluate(AXIS_HANDLE).catch(() => []); a.lineNames = (await page.evaluate(LINE_NAMES).catch(() => [])).filter(x => !focus || x.startsWith(`figure "${focus}"`));
  // round 18: every control value is a number, a word or yes/no (a choice once read "gold" as the page's heading element)
  a.badState = focus ? await page.evaluate(id => { const fg = window.FIGS && window.FIGS.byId[id]; if (!fg) return []; return fg.def.controls.filter(c => { const v = fg.state[c.name]; return !(typeof v === 'number' && !isNaN(v)) && typeof v !== 'string' && typeof v !== 'boolean'; }).map(c => `figure "${id}" (${c.kind} ${c.name} = ${Object.prototype.toString.call(fg.state[c.name])})`); }, focus).catch(() => []) : [];
  return a; };
// round 10: values the page could not read (they show "–" or "?") and controls drawn with no label, as the kit lists them
const takeFails = page => page.evaluate(() => window.DocExpr && window.DocExpr.takeFails ? window.DocExpr.takeFails() : []).catch(() => []);
const reportFails = (tag, fails, at) => (fails || []).forEach(x => x.kind === 'label'
  ? say('doc', `a control has no label in ${x.where || 'a figure'}: "${x.text}" (write "${x.text.split(' ')[0]} ${x.text.split(' ')[1]} = … : words the reader knows"; its code name never shows)`)
  : /^sound /.test(x.text) ? say(tag, `a play button has nothing to play in ${x.where || 'a figure'}: ${x.text}${at} (give it frequencies in Hz, from 20 to 8,000: one number or a list; put a choice in a let line)`)
  : say(tag, `a value shows "–" (it could not be read) in ${x.where || 'the doc'}: ${x.text}${at} (check the expression and its format: frac, %, %~1, ~1, deg, 2, ",", $)`));
let fillMax = {};
const stripAcc = { labels: new Set(), views: new Set(), hs: [] };
const report = (tag, a, at) => {
  a.overlaps.forEach(x => say(tag, 'labels overlap in ' + x + at));
  (a.noName || []).forEach(x => say(tag, 'a drag handle has no name in ' + x + at + " (give it label: 'attacker', drawn beside it and kept in copies and on paper; or aria: 'the reading z' when it rides on a mark the figure already names)"));
  (a.labTouch || []).forEach(x => warn(tag, 'labels touch in ' + x + at + ' (two labels under 4px apart read as one: move one with dx/dy or anchor, or give the figure more room)'));
  (a.labStray || []).forEach(x => say(tag, 'a label names the wrong part in ' + x + at + ' (a label must sit nearer its own mark than any other label: place it with dx/dy or anchor beside its mark)'));
  (a.touches || []).forEach(x => warn(tag, 'a label touches a line in ' + x + at + ' (give it a few pixels of room: raise strip-height: or move the label)'));
  a.crossings.forEach(x => say(tag, 'a label is drawn across a mark in ' + x + at + ' (put it beside the mark: move it with dx/dy or anchor, give the drawing room above bars and lines, and in a pixel layout keep 24px free above a bar that has a label)'));
  a.spills.forEach(x => say(tag, 'a box label spills out of its box in ' + x + at + ' (shorter words, or a wider box)'));
  // a spill only in the stage strips is one cause (the strip is too short for its boxes): one line, with a count
  a.stripSpills.forEach(x => { stripAcc.labels.add(x.t); stripAcc.views.add(tag); if (+x.bh) stripAcc.hs.push(+x.bh); });
  [...new Set(a.boxOver || [])].forEach(x => say(tag, 'two boxes overlap in ' + x + at + ' (size the rows from fig.H, not fixed pixels: a strip is strip-height tall and the rail copy 0.9 × strip-height)'));
  [...new Set(a.shortVec || [])].forEach(x => warn(tag, 'a force or velocity arrow is too short to read in ' + x + at + ' (draw it at least 24px, about 1.5 times the body it acts on, with its name at its tip)'));
  (a.zeros || []).forEach(x => warn(tag, 'a count shows a bare ".0" in ' + x + at + ' (a count is a whole number: write fmt(v, \'~1\') or {{v|~1}}, which drops the ".0", or round it)'));
  a.loose.forEach(x => say(tag, x + at + ' (draw it from the edge of the box that sends to the edge of the box that gets: start and end within 6px of a box; a force or a velocity takes { vector: true }, a pass, a run or a flight path takes { path: true })'));
  // judged as the figure first shows: a fit view of a round path is round at every setting, and that is not the fault
  if (at === ' (as it first shows)') [...new Set(a.eqThin || [])].forEach(x => say(tag, 'a small picture in a wide card in ' + x + at));
  [...new Set(a.intoDoor || [])].forEach(x => say(tag, x + at + ' (it seems to point at that idea: end it clear of the door row, or move the doors)'));
  a.cut.forEach(x => say(tag, 'cut by the figure\'s edge in ' + x + at + ' (move it inside, or use fig.view({ fit }))'));
  a.drift.forEach(x => say(tag, 'a label was pushed away from its mark in ' + x + at + ' (no free room beside it: place it with dx/dy or anchor, or leave it out at that setting)'));
  (a.text || []).forEach(x => say(tag, x + at));
  for (const k in a.fill) { const m = fillMax[k] = fillMax[k] || { used: 0, cover: 0, ink: 0, first: null, stage: a.fill[k].stage }; m.used = Math.max(m.used, a.fill[k].used); m.cover = Math.max(m.cover, a.fill[k].cover); m.ink = Math.max(m.ink, a.fill[k].ink); }
  a.litHidden.forEach(x => say(tag, 'lit lines out of view in ' + x + at + ' (give that stop its own short listing: from=\'text\' max=N)'));
  a.rawCaption.forEach(x => say(tag, 'raw Markdown or math marks in a caption of ' + x));
  (a.tickClash || []).forEach(x => say(tag, 'axis numbers run together in ' + x + at + ' (use fewer ticks, shorter tick words, or put the unit in the axis name)'));
  reportFails(tag, a.fails, at);
  [...new Set(a.badState || [])].forEach(x => say(tag, `a figure value is not a number or a word in ${x}${at} (a choice default and its options are words: write them plainly, never as code)`));
  (a.lineNames || []).forEach(x => warn(tag, `${x} and names none of them${at} (write each line's name where it ends or beside it, such as "errors this minute" and "15-min average")`));
  (a.axisHandle || []).forEach(x => say(tag, `a drag handle sits on the axis under a dot at the same place in ${x}${at}: it reads as a second data point (put the handle on the mark it moves, such as the dot or the curve; a handle on the axis only when the height means nothing)`));
  (a.subDrop || []).forEach(x => warn(tag, 'a box drops its second line in ' + x + at + ' (the box is too small for both lines: shorten its name, widen the box, or put the value in the step text)'));
};

// The stage tells the doc's story in order: step N lights box N (the idea numbered N) and nothing else,
// so the step count and the box numbers never disagree. Every numbered idea owns a part of the picture:
// two ideas whose strips draw the same marks (only what is lit differs) fail. A Tool idea may only light.
// round 13: on a dark screen, a muted (grey) part must not be lighter than a background-filled part it shares one
// shape with: two halves of one object are a lit side and a dark side, and grey over black draws night lighter
// than day. Each figure as it stands (the caller drives the states).
async function darkSideAudit(page) {
  return page.evaluate(() => {
    const out = [];
    const lum = c => { const m = String(c).match(/[\d.]+/g); if (!m) return null; const [r, g, b] = m.slice(0, 3).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    document.querySelectorAll('main figure.xp:not([data-broken]) > .xp-body svg.xp-svg, main figure.xp .xp-stage > svg.xp-svg').forEach(svg => {
      const fig = svg.closest('figure.xp'); if (!fig || !svg.getClientRects().length) return;
      const parts = [...svg.querySelectorAll('path, circle, ellipse, rect, polygon')].map(e => {
        const cs = getComputedStyle(e), a = (+cs.fillOpacity) * (+cs.opacity); if (cs.fill === 'none' || a < 0.1) return null;
        const r = e.getBoundingClientRect(); if (r.width * r.height < 150) return null;
        const df = e.getAttribute('data-fill') || '', cl = e.getAttribute('class') || '';
        return { r, l: lum(cs.fill), a, round: /^(circle|ellipse)$/.test(e.tagName), muted: /\bmuted\b/.test(cl) && !/^(lit|shade|paper|ink)$/.test(df), bg: df === 'bg', box: /xp-box/.test(cl) };
      }).filter(Boolean);
      const ov = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 0 && h > 0 ? w * h / Math.min(a.width * a.height, b.width * b.height) : 0; };
      // the grey part as the eye sees it: its colour laid over the background-filled part at its own opacity (a 16% tint
      // too). The lit part is a round body (a planet, a moon, a ball): a background panel with a grey band is not one,
      // and the grey part covers a side of it (a quarter of its box or more): a small grey nucleus in a cell is not
      for (const m of parts) if (m.muted && !m.box) for (const b of parts) if (b.bg && b.round && b.a >= 0.5 && !b.box && b !== m && ov(m.r, b.r) > 0.3 && m.r.width * m.r.height >= 0.25 * b.r.width * b.r.height && m.a * m.l + (1 - Math.min(1, m.a)) * b.l > b.l + 0.04) {
        const t = (fig.querySelector('.xp-title') || {}).textContent || fig.id;
        out.push(`figure "${t}": on a dark screen a grey (muted) part is lighter than the background-filled part of the same shape, so a dark side would read as the light one (give a lit side fill: 'lit' and a dark side fill: 'shade'; they keep their light and dark in both themes)`);
        return;
      }
    });
    return [...new Set(out)];
  });
}
// round 13: a number in the text near a figure that nearly matches one of the figure's readouts in the same unit, but
// not exactly ("14 h 50 min" in the text, "14 h 51 min" in the readout): one of the two is wrong or rounded apart.
async function grabReadouts(page, id) {
  const t = await page.evaluate(id => { const el = document.getElementById('fig-' + id); return el ? [...el.querySelectorAll('.xp-show dd, figcaption.xp-cap')].map(d => d.textContent).join(' | ') : ''; }, id).catch(() => '');
  (readouts[id] = readouts[id] || new Set()).add(t);
}
async function proseNumberAudit(page) {
  const prose = await page.evaluate(() => [...document.querySelectorAll('main figure.xp[data-fig]')].map(f => {
    const sec = f.closest('section.idea') || f.parentElement;
    const ps = [...sec.querySelectorAll('p, li, td')].filter(p => !p.closest('figure, .t-check, .z-check, template, .xp-fallback, .t-ui, .xp-strip'));
    return { id: f.getAttribute('data-fig'), title: (f.querySelector('.xp-title') || {}).textContent || f.getAttribute('data-fig'), text: ps.map(p => p.textContent).join(' \n ') };
  }));
  const Q = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(h|min|ms|s|Hz|km|m|kg|g|cm|mm|°C|°F|°|million km)(?![A-Za-z²³])/g;
  const HM = /(\d+)\s?h\s(\d+)\s?min\b/g;
  const toks = t => { t = String(t); const hm = [...t.matchAll(HM)].map(m => ({ v: +m[1] * 60 + +m[2], u: 'h min', s: m[0].trim() }));
    return hm.concat([...t.replace(HM, ' ').matchAll(Q)].map(m => ({ v: +m[1].replace(/,/g, ''), u: m[2], s: m[0].trim() }))); };
  const out = [];
  for (const p of prose) {
    const R = toks([...(readouts[p.id] || [])].join(' | ')); if (!R.length) continue;
    for (const a of toks(p.text)) {
      if (R.some(r => r.u === a.u && Math.abs(r.v - a.v) < 1e-9)) continue;
      const near = R.find(r => r.u === a.u && Math.abs(r.v - a.v) <= 0.02 * Math.abs(r.v) && Math.abs(r.v - a.v) > 0);
      if (near) out.push(`the text near figure "${p.title}" says “${a.s}”, but the figure shows “${near.s}” in that unit: make them agree, or round both the same way`);
    }
  }
  return [...new Set(out)].slice(0, 6);
}
async function stageAudit(page) {
  const out = [];
  const st = await page.evaluate(async (nm) => {
    const namesOf = eval(nm);
    const f = window.FIGS && window.FIGS.stage; if (!f || !window.ZOOM) return null;
    const stepC = f.def.controls.find(c => c.kind === 'steps'); if (!stepC) return null;
    const info = window.ZOOM.info();
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (window.ZOOM.setLevel) window.ZOOM.setLevel(3);
    // an idea with its own figure hides its strip; the audit still holds every idea's copy against the stage
    document.documentElement.classList.add('z-all-strips');
    scrollTo(0, 0); await new Promise(r => setTimeout(r, 600));
    const stage = f.el.querySelector('.xp-stage');
    const nums = () => [...stage.querySelectorAll('.xp-overlay .xp-boxlab .n')].map(n => +n.textContent);
    const lit = () => [...stage.querySelectorAll('.xp-overlay .xp-boxlab.on .n')].map(n => +n.textContent).sort((a, b) => a - b);
    const all = [...new Set(nums())].sort((a, b) => a - b), dup = nums().filter((n, i, a) => a.indexOf(n) !== i);
    const per = [];
    // what each step adds: labels whose words are new, and marks that were not drawn before. A new label
    // names a new mark, so it must sit near one (a label in a fixed slot under the picture names nothing)
    const svgEl = stage.querySelector('svg.xp-svg');
    const markSet = () => [...svgEl.querySelectorAll('path, line, polyline, circle, rect, ellipse, polygon')].filter(e => !e.closest('.xp-fading, .xp-handle') && !/\bxp-(axis|grid|tick|box)\b/.test(e.getAttribute('class') || '') && +(e.getAttribute('opacity') ?? 1) > 0.05).map(e => ({ k: e.tagName + ['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'width', 'height', 'points', 'class', 'fill', 'data-fill'].map(n => e.getAttribute(n) || '').join('|'),   /* round 14: a fill drawn over its track (same shape, its own class and fill) is a new mark */ gk: e.tagName + ['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'width', 'height', 'points'].map(n => e.getAttribute(n) || '').join('|'), r: e.getBoundingClientRect(), part: e.getAttribute('data-fill') === '1' })).filter(m => m.r.width + m.r.height > 0 && m.r.width * m.r.height < 0.4 * svgEl.getBoundingClientRect().width * svgEl.getBoundingClientRect().height);
    const labSet = () => [...stage.querySelectorAll('.xp-overlay > div:not(.xp-boxlab):not(.xp-axlabel)')].filter(l => l.textContent.trim()).map(l => { const rg = document.createRange(); rg.selectNodeContents(l); return { t: l.textContent.trim(), r: rg.getBoundingClientRect(), small: l.classList.contains('small') }; });
    const far = [], dropped = []; let prevM = null, prevL = null, prevTitle = '';
    // the first screen: a color nobody names, and thin empty tracks that read as a page still loading
    const first = { colors: [], tracks: 0 };
    const firstLook = () => {
      const on = [...svgEl.querySelectorAll('rect, circle, ellipse, polygon, path, line, polyline')].filter(e => !e.closest('.xp-fading, .xp-handle, defs') && +(e.getAttribute('opacity') ?? 1) > 0.05 && e.getBoundingClientRect().width + e.getBoundingClientRect().height > 0);
      const labs = [...stage.querySelectorAll('.xp-overlay > div')].filter(l => /[A-Za-z]/.test(l.textContent)).map(l => { const g = document.createRange(); g.selectNodeContents(l); return g.getBoundingClientRect(); });
      const near = (r, d) => labs.some(l => Math.hypot(Math.max(0, r.left - l.right, l.left - r.right), Math.max(0, r.top - l.bottom, l.top - r.bottom)) <= d);
      ['accent', 'alt', 'good', 'warn'].forEach(c => { const m = on.filter(e => e.classList.contains(c)); if (m.length && !stage.querySelector('.xp-overlay > .' + c + ':not(.xp-boxlab)') && !m.some(e => near(e.getBoundingClientRect(), 10))) first.colors.push(c); });
      const thin = on.filter(e => e.tagName === 'rect' && e.getAttribute('data-fill') === 'tint' && !['accent', 'alt', 'good', 'warn'].some(c => e.classList.contains(c))).map(e => e.getBoundingClientRect()).filter(r => r.height < 10 && r.width > 100);
      first.tracks = thin.filter(r => !near(r, 6) && !on.some(e => { const q = e.getBoundingClientRect(); return q.width < r.width * 0.98 && q.left >= r.left - 1 && q.right <= r.right + 1 && q.top < r.bottom && q.bottom > r.top; })).length;
    };
    const gap = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
    for (let k = 0; k < stepC.captions.length; k++) {
      window.FIGS.set(f.id, stepC.name, k); await frame(); await new Promise(r => setTimeout(r, 30)); per.push(lit());
      // round 18: measured once the move has ended: a mark still fading in (opacity near 0) is drawn all the same (a
      // panel name 16px under a frame that fades in at this step was said to float 47px away)
      for (let w = 0; w < 50 && svgEl._tw; w++) await new Promise(r => setTimeout(r, 30));
      if (k === 0) firstLook();
      const M = markSet(), Lb = labSet();
      if (prevM) {
        const pk = new Set(prevM.map(m => m.k)), pt = new Set(prevL.map(l => l.t));
        // a mark is new when its shape is new, or when one more mark than before has that shape (a fill drawn over its
        // track); a mark that only changed its class (lit, muted) is the same mark
        const cnt = (L, g) => L.filter(m => m.gk === g).length, pg = new Set(prevM.map(m => m.gk));
        const newM = M.filter(m => !pg.has(m.gk) || (!pk.has(m.k) && cnt(M, m.gk) > cnt(prevM, m.gk))), newL = Lb.filter(l => !pt.has(l.t) && !prevL.some(o => Math.abs(o.r.left - l.r.left) < 6 && Math.abs(o.r.top - l.r.top) < 6)); // new words in an old label's slot are a relabel
        // round 15: measured against every mark in the picture, not only the step's new ones: a value that changes on a node
        // already drawn ("9" beside D) names that node (a label in a fixed slot under the picture is still far from all)
        if (newM.length) newL.forEach(l => { const d = Math.min(...M.map(m => gap(l.r, m.r))); if (d > 40) far.push(`step ${k + 1}, ${stepC.name} = ${k}: "${l.t.slice(0, 30)}" sits ${Math.round(d)}px from the nearest mark`); });
        // round 8: a part's name that goes away while its part stays drawn (the parts of a bar lose their names)
        const mk = new Set(M.map(m => m.k));
        prevL.filter(l => { if (l.small) return false;   // round 18: a small label is a step's note, which may show at its own step only
          const nc = l.t.replace(/\s+/g, ''); return (nc.match(/[A-Za-z]/g) || []).length >= 0.6 * nc.length && l.t.length <= 24 && l.t.split(/\s+/).length <= 3; }).forEach(l => {
          if (Lb.some(o => o.t === l.t || (Math.abs(o.r.left - l.r.left) < 6 && Math.abs(o.r.top - l.r.top) < 6))) return;
          // a note that repeats a box's or door's own name ("Spikes on show") names the step, not a part
          const nt = x => x.toLowerCase().replace(/^\d+\s*/, '').replace(/[.:]\s*$/, '').replace(/\s+/g, ' ').trim();
          if (nt(prevTitle) === nt(l.t) || [...stage.querySelectorAll('.xp-boxlab .t')].some(t => nt(t.textContent) === nt(l.t))) return;
          const near = prevM.filter(m => gap(l.r, m.r) <= 14 && m.r.width * m.r.height > 30).sort((a, b) => gap(l.r, a.r) - gap(l.r, b.r))[0];
          if (near && near.part && mk.has(near.k)) dropped.push(`step ${k + 1}: "${l.t}"`);
        });
      }
      prevM = M; prevL = Lb; prevTitle = ((f.el.querySelector('.xp-stepcap strong') || {}).textContent || '');
    }
    // round 8: each strip keeps the names the stage shows at that strip's step
    const stripLost = [];
    for (const sec of document.querySelectorAll('main section.idea[data-stage]')) {
      const host = sec.querySelector('figure.xp-strip'); if (!host || !host.querySelector('svg.xp-svg *')) continue;
      const spec = (sec.getAttribute('data-stage') || '').split(/\s*;\s*/).map(a => a.match(/^\s*([A-Za-z_]\w*)\s*=\s*(-?[\d.]+)\s*$/)).filter(Boolean);
      if (!spec.length) continue;
      spec.forEach(x => window.FIGS.set(f.id, x[1], +x[2])); await frame(); await new Promise(r => setTimeout(r, 30));
      const want = namesOf(stage), have = namesOf(host);
      const lost = want.filter(n => !have.includes(n));
      if (window.__plantStripNames && !stripLost.length && want.length) lost.push(want[0]);
      if (lost.length) stripLost.push(`"${(sec.querySelector('h2') || {}).textContent.trim().slice(0, 40)}": ${lost.slice(0, 4).map(x => '"' + x + '"').join(', ')}`);
    }
    window.FIGS.set(f.id, stepC.name, stepC.value); await frame();
    // each idea's strip: the marks it draws, with what is lit or faded left out (class, opacity, fill)
    // the marks a strip draws, as numbers (what is lit or faded is left out: class, opacity, fill)
    const sig = host => {
      const svg = host.querySelector('svg.xp-svg'); if (!svg) return { marks: [], words: [] };
      const marks = [...svg.querySelectorAll('path, line, polyline, circle, rect, ellipse, polygon')].filter(e => !e.closest('.xp-handle')).map(e => ({ t: e.tagName, n: ['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points'].map(n => e.getAttribute(n) || '').join(' ').match(/-?\d+\.?\d*/g) || [],
        /* round 15: a link's meaning is a new mark: a line, path or arrow head whose meaning class (good, warn, bad: support, attack, a fault) or dash changes is not only lit */
        c: /^(path|line|polyline|polygon)$/.test(e.tagName) && !/\bxp-box\b/.test(e.getAttribute('class') || '') ? ((e.getAttribute('class') || '').match(/\b(good|warn|bad)\b/) || [''])[0] + '|' + (e.getAttribute('stroke-dasharray') || '') : '' }));
      const words = [...host.querySelectorAll('.xp-overlay > div')].map(l => l.textContent.trim()).filter(Boolean).sort();
      return { marks, words };
    };
    const strips = [...document.querySelectorAll('main section.idea[data-stage]')].map(sec => {
      const host = sec.querySelector('figure.xp-strip'); const id = sec.getAttribute('data-idea');
      const pspec = sec.getAttribute('data-stage') || '', named = new RegExp('(^|;)\\s*' + stepC.name + '\\s*=').test(pspec);
      return { id, stepless: !!info.tool[id] && !named && !sec.hasAttribute('data-stage-from'), tool: !!info.tool[id], title: (sec.querySelector('h2') || {}).textContent.trim().slice(0, 50), sig: host ? sig(host) : { marks: [], words: [] }, words: host ? [...host.querySelectorAll('.xp-overlay > div')].filter(l => l.textContent.trim()).length : 0, drawn: !!(host && host.querySelector('svg.xp-svg *')) };
    });
    const stageWords = [...stage.querySelectorAll('.xp-overlay > div')].filter(l => l.textContent.trim()).length;
    document.documentElement.classList.remove('z-all-strips');
    return { steps: stepC.captions.length, all, dup: [...new Set(dup)], per, strips, stageWords, numbered: Object.keys(info.num).length, first, far, dropped, stripLost };
  }, NAMES_OF);
  if (process.env.CHECK_DEBUG) console.log('stage audit', JSON.stringify(st && { steps: st.steps, all: st.all, per: st.per, strips: st.strips.map(x => [x.id, x.tool, x.drawn, x.words, x.sig.marks.length]) }));
  if (!st) return out;
  if (st.first.colors.length >= 2) out.push(`step 1 of the stage uses colors it does not name (${st.first.colors.join(', ')}): put each part's name on or beside its mark (draw one mark large enough to carry the names), or draw it muted until the step that explains it`);
  if (st.first.tracks >= 2) out.push(`step 1 of the stage shows ${st.first.tracks} thin empty tracks, which look like a page still loading: use one labeled placeholder box, or leave the space out`);
  if ((st.dropped || []).length) out.push(`a stage step drops the name of a part that is still drawn (${st.dropped.slice(0, 4).join(', ')}): keep each part's name from the step that adds it, so the step where the reader decides still says which part is which`);
  (st.stripLost || []).forEach(x => out.push(`the stage strip at idea ${x} leaves out names the stage shows at that step (a copy keeps the names of its parts; leave out only doors, values and side notes)`));
  (st.far || []).forEach(x => out.push(`a stage label floats away from the mark it names (${x}): put the label beside its mark, with a short leader line if it cannot fit`));
  st.strips.filter(x => x.stepless).forEach(x => out.push(`the Tool idea "${x.title}" names no step and no idea needs it, so its strip shows step 1: give it the step that uses it in its stage="…" (every Tool needs stage=; needs= alone is not enough)`));
  if (st.dup.length) out.push(`two boxes on the stage show the same number (${st.dup.join(', ')}): give each idea one door, or draw one box with two arrows`);
  if (st.all.length && st.steps !== st.all.length) out.push(`the stage has ${st.steps} steps but ${st.all.length} numbered boxes: give it one step per numbered idea, in idea order, so step N lights box N`);
  st.per.forEach((l, k) => { if (st.all.length && (l.length !== 1 || l[0] !== k + 1)) out.push(`stage step ${k + 1} lights ${l.length ? 'box ' + l.join(', ') : 'no numbered box'}: step N must light box N and only box N`); });
  // two pictures are the same when they hold the same words and every mark of one has a twin in the
  // other, of the same kind, within 14px (a lit span that moves a little is still only re-lighting)
  // a path that one picture draws a little further (a line that grows by under 14px) is the same mark
  const twin = (a, b) => {
    if (a.t !== b.t || (a.c || '') !== (b.c || '')) return false;
    const [p, q] = a.n.length <= b.n.length ? [a.n, b.n] : [b.n, a.n];
    if (q.length !== p.length && (a.t !== 'path' || q.length - p.length > 4 || p.length < 2)) return false;
    if (!p.every((v, k) => Math.abs(+v - +q[k]) <= 14)) return false;
    for (let k = p.length; k + 1 < q.length; k += 2) if (Math.abs(+q[k] - +p[p.length - 2]) > 14 || Math.abs(+q[k + 1] - +p[p.length - 1]) > 14) return false;
    return true;
  };
  const covers = (A, B) => { const used = new Set(); return A.every(m => { const k = B.findIndex((q, i) => !used.has(i) && twin(m, q)); if (k < 0) return false; used.add(k); return true; }); };
  const samePic = (a, b) => JSON.stringify(a.words) === JSON.stringify(b.words) && a.marks.length === b.marks.length && covers(a.marks, b.marks) && covers(b.marks, a.marks);
  const groups = [];
  st.strips.filter(x => !x.tool && x.drawn).forEach(x => { const g = groups.find(g => samePic(g[0].sig, x.sig)); if (g) g.push(x); else groups.push([x]); });
  groups.filter(g => g.length > 1).forEach(g => out.push(`ideas ${g.map(x => '"' + x.title + '"').join(' and ')} show the same stage picture; only what is lit differs. Give each idea a part of the stage it owns (a mark, a label, a value it adds), or merge the ideas`));
  if (st.stageWords) st.strips.filter(x => x.drawn && !x.words).forEach(x => out.push(`the stage strip at idea "${x.title}" has no words: keep short names of the parts in the copies; leave out only the doors and side notes`));
  return out;
}

// A number check whose answer already shows above it in the same idea (a figure readout or label, or
// "= value" in the text) tests copying, not understanding. Its defaults must differ from the worked case.
async function checkAnswerAudit(page) {
  return page.evaluate(() => {
    const X = window.DocExpr, out = []; if (!X) return out;
    const numsIn = t => (String(t).replace(/−/g, '-').match(/-?\d+(?:\.\d+)?(?:\s*\/\s*\d+)?/g) || []).map(x => { const m = x.split('/'); return m.length === 2 ? +m[0] / +m[1] : +x; });
    const afterEq = t => (String(t).replace(/−/g, '-').match(/[=≈]\s*-?\d+(?:\.\d+)?(?:\s*\/\s*\d+)?/g) || []).map(x => numsIn(x.slice(1))[0]);
    const tex = e => [...e.querySelectorAll('annotation')].map(a => a.textContent.replace(/\\[dt]?frac\{(\d+)\}\{(\d+)\}/g, '$1/$2').replace(/\\approx/g, '≈')).join(' ');
    document.querySelectorAll('main .t-check[data-kind="num"]').forEach(box => {
      // a wrong answer with no trap match shows the first hint: without one the reader is sent to a folded answer
      const q0 = (box.querySelector('.t-ask') || box).textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!(box.querySelector('template') || {}).content?.querySelector('[data-hint]')) out.push(`the check "${q0}" has no hint: line (a wrong answer that matches no trap shows the first hint)`);
      let want; try { const decl = JSON.parse(box.getAttribute('data-decl')); const v = {}; decl.vars.forEach(x => { v[x.name] = x.def; }); want = X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, v)); } catch (e) { return; }
      // the answer box's example must never be the answer, or pass as it (the reader would copy it)
      const ph = ((box.querySelector('.t-answer input') || {}).placeholder || '').replace(/^.*?\blike\s+/i, '');
      if (ph && /\d/.test(ph)) {
        const tol = box.getAttribute('data-tol') || '', unit = box.getAttribute('data-unit') || '';
        const forms = Array.isArray(want) ? [ph] : ph.split(/\s+or\s+/);
        // a band of right answers (accept: lo .. hi) counts too: an example inside it would pass
        let bands = []; try { const decl = JSON.parse(box.getAttribute('data-decl')); const v = {}; decl.vars.forEach(x => { v[x.name] = x.def; }); bands = [...(box.querySelector('template')?.content.querySelectorAll('[data-accept]') || [])].map(t => { try { return X.rangeOf(t.getAttribute('data-accept'), X.scopeFor(decl, v)); } catch (e) { return null; } }).filter(Boolean); } catch (e) {}
        const hit = forms.find(f => { const t = X.parseAnswer(f, unit); return t && !t.refuse && (X.matches(t, want, tol, unit) || bands.some(r => X.inRange(t, r, unit)) || (!Array.isArray(want) && t.length === 1 && Math.abs(t[0] - want) <= Math.max(1e-9, Math.abs(want) * 0.05))); });
        if (hit) out.push(`the check "${q0}" shows its own answer as the example in its answer box ("${hit}"): the kit picks another example, so update the kit, or change the check's numbers`);
      }
      if (typeof want !== 'number' || !isFinite(want) || (Number.isInteger(want) && Math.abs(want) < 10)) return;
      // a zoom doc looks inside the check's idea; a plain doc looks back to the check's heading
      const sec = box.closest('section.idea') || box.closest('main'); if (!sec) return;
      const head = sec.matches('section.idea') ? null : [...sec.querySelectorAll('h2, h3')].filter(h => h.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      const same = n => Math.abs(n - want) <= Math.max(1e-9, Math.abs(want) * 1e-3);
      let where = null;
      for (const e of sec.querySelectorAll('.xp-show dd, .xp-overlay > div, .xp-stepcap, p, li, .katex-display')) {
        if (!(box.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING) || (head && !(head.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) || e.closest('.t-check, .z-check, .z-steps, template, details:not([open]), [hidden], .xp-strip') || !e.getClientRects().length) continue;
        const shown = e.matches('.xp-show dd, .xp-overlay > div') ? numsIn(e.textContent) : afterEq(e.textContent + ' ' + tex(e));
        if (shown.some(same)) { where = e.matches('.xp-show dd') ? 'a figure readout' : e.matches('.xp-overlay > div') ? 'a figure label' : 'the text'; break; }
      }
      const q = (box.querySelector('.t-ask') || box).textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
      if (where) out.push(`the check "${q}" shows its own answer (${+want.toFixed(4)}) above it, in ${where}: open the check on other numbers than the worked case (change its var defaults)`);
    });
    // A free-text or think check whose model answer mostly repeats the text just above it tests re-reading,
    // not understanding: ask a new case or a "what if" instead. Measured on the answer's first two sentences:
    // the share of its content words (not in the question) that the three blocks above already hold.
    const STOP = new Set('the a an and or but of to in on at by for with from as is are was were be been being it its this that these those there their they them then than so if not no do does did can could will would should may might must has have had into out up down over under about more most less least very just also only one two three each every all any some what which who whom whose why how when where your you our we i he she his her own same other such much many few new old first last next because against per via versus within without across among between toward towards upon instead'.split(' '));
    const stem = w => w.replace(/(ies)$/, 'y').replace(/(sses)$/, 'ss').replace(/(ing|ed|es|s)$/, '').replace(/e$/, '');
    const words = t => String(t).toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem);
    // round 8: a reveal check whose title is a label ("A processor twice as fast") hides its question with the answer
    document.querySelectorAll('main .z-check').forEach(box => {
      const head = box.querySelector(':scope > .z-head'), ans = box.querySelector(':scope > .z-answer');
      if (!ans || (head && head.querySelector('.z-clabel'))) return;
      const ht = head ? head.textContent.trim().replace(/\s+/g, ' ') : '';
      const first = [...ans.children].find(e => e.textContent.trim());
      // round 14: also a question after a setup sentence, or one Markdown joined with its answer ("… now? No. …"):
      // any sentence of the first hidden paragraph that ends with "?"
      const qSent = first ? first.textContent.trim().split(/(?<=[.!?:])\s+/).find(x => /\?\s*$/.test(x.trim()) || /\?["”’)]?\s*$/.test(x.trim())) : null;
      if (!/\?/.test(ht) && first && qSent && !/\?\s*$/.test(first.textContent.trim())) out.push(`the reveal check "${(ht || first.textContent).slice(0, 60)}" shows only its title, and its question ("${qSent.slice(0, 60)}") is hidden with the answer: write the question as the title line, or give it as ask: (the title then shows as a label above it)`);
      else if (!/\?/.test(ht) && first && /\?\s*$/.test(first.textContent.trim())) out.push(`the reveal check "${(ht || first.textContent).slice(0, 60)}" shows only its title, and its question ("${first.textContent.trim().slice(0, 50)}") is hidden with the answer: write the question as the title line, or give it as ask: (the title then shows as a label above it)`);
    });
    // round 16: the doc's own common words (its 20 most used content words that occur 5 times or more in its prose)
    // say nothing about whether the text above answers a check: "standard error" in a statistics doc is everywhere
    const proseWords = {};
    document.querySelectorAll('main p, main li, main td').forEach(e => { if (e.closest('.t-check, .z-check, details, figure')) return; words(e.textContent).forEach(w => { proseWords[w] = (proseWords[w] || 0) + 1; }); });
    const docTop = new Set(Object.keys(proseWords).filter(w => proseWords[w] >= 5).sort((a, b) => proseWords[b] - proseWords[a]).slice(0, 20));
    const flat = t => ' ' + String(t).toLowerCase().replace(/−/g, '-').replace(/[^a-z0-9.±%-]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    document.querySelectorAll('main .t-check[data-kind="open"], main .z-check').forEach(box => {
      const q = (box.querySelector('.t-ask, .z-head') || box).textContent.trim().replace(/\s+/g, ' ');
      const keyEl = box.querySelector('.t-key, .z-answer'); if (!keyEl) return;
      const first = keyEl.textContent.split(/(?<=[.!?])\s/).slice(0, 2).join(' ');
      const prev = []; let e = box.previousElementSibling;
      while (e && prev.length < 3) { if (!e.matches('details, .t-check, .z-check') && e.textContent.trim().length > 20) prev.push(e.matches('figure') ? [...e.querySelectorAll('.xp-stepcap, .xp-cap, figcaption, .xp-title, .xp-show, .xp-overlay')].map(x => x.textContent).join(' ') : e.textContent); e = e.previousElementSibling; }
      const above = new Set(words(prev.join(' '))), qs = new Set(words(q));
      const kw = [...new Set(words(first))].filter(w => !qs.has(w));
      const hit = kw.filter(w => above.has(w));
      // a question that brings its own case (most of its words are not in the text above) is a new case: the
      // answer may then reuse the text's terms, since it applies them
      const qw = [...qs], fresh = qw.filter(w => !above.has(w)).length;
      // round 8: an aside (or the block just above) that states the rule as "if … then …" and holds most of a short
      // answer's words answers the check, whatever the question brings: the reader only reads the line above
      if (kw.length >= 3) {
        let e2 = box.previousElementSibling, n2 = 0;
        while (e2 && n2 < 3) {
          if (!e2.matches('details, .t-check, .z-check') && e2.textContent.trim().length > 20) {
            n2++;
            const isAside = e2.matches('aside, blockquote') || !!e2.querySelector(':scope > aside');
            if (isAside || (n2 === 1 && e2.matches('p, ul, ol'))) {
              const bw = new Set(words(e2.textContent)), h2 = kw.filter(w => bw.has(w));
              // round 15: words in common are not enough when the answer turns on values (numbers, a route "S→B→A"):
              // the block must also state at least half of the answer's own values (those the question does not give)
              const vals = t => (String(t).replace(/−/g, '-').match(/[A-Za-z0-9]+(?:\s*(?:→|->)\s*[A-Za-z0-9]+)+|-?\d+(?:[.,]\d+)?%?/g) || []).map(v => v.replace(/\s+/g, '').replace(/->/g, '→'));
              const qv = new Set(vals(q)), kv = [...new Set(vals(first))].filter(v => !qv.has(v)), bv = new Set(vals(e2.textContent));
              const valsOk = !kv.length || kv.filter(v => bv.has(v)).length * 2 >= kv.length;
              if (/\b(if|when|unless)\b/i.test(e2.textContent) && h2.length / kw.length >= 0.75 && valsOk) { out.push(`the check "${q.slice(0, 60)}" is answered by the ${isAside ? 'aside' : 'block'} just above it (${h2.length} of its answer's ${kw.length} key words: ${h2.slice(0, 5).join(', ')}; it states the rule as "if … then"): ask a case that rule does not spell out, or move the check before the aside`); return; }
            }
          }
          e2 = e2.previousElementSibling;
        }
      }
      if (qw.length >= 4 && fresh / qw.length >= 0.4) return;
      // round 16: the doc's common words are left out of the count, and the text above must also hold something only
      // this answer says: one of its numbers, or a run of three of its words, that the question does not give
      const kwD = kw.filter(w => !docTop.has(w)), hitD = hit.filter(w => !docTop.has(w));
      const aF = flat(first), qF = flat(q), pF = flat(prev.join(' '));
      const nums = (aF.match(/-?\d+(?:\.\d+)?%?/g) || []).filter(n => !qF.includes(' ' + n + ' ') && !/^-?[0-9]$/.test(n));
      const numHit = nums.some(n => pF.includes(' ' + n + ' ') || pF.includes(' ' + n + '%') || pF.includes('±' + n));
      const aw = aF.trim().split(' '), phraseHit = aw.some((w, i) => { if (i + 3 > aw.length) return false; const tri = ' ' + aw.slice(i, i + 3).join(' ') + ' '; return aw.slice(i, i + 3).filter(x => x.length > 3).length >= 2 && !qF.includes(tri) && pF.includes(tri); });
      if (kwD.length >= 6 && hitD.length / kwD.length >= 0.6 && (numHit || phraseHit)) out.push(`the check "${q.slice(0, 60)}" is answered by the text just above it (${hitD.length} of its answer's ${kwD.length} key words: ${hitD.slice(0, 5).join(', ')}${phraseHit ? '; it repeats a phrase from that text' : ''}${numHit ? '; it repeats a number from that text' : ''}): ask a new case or a "what if" the text did not spell out`);
    });
    return out;
  });
}

// One contact sheet per figure and view: every picture of that figure on one image, labelled.
let sheetPage = null;
async function sheet(tag, id, phone) {
  const pre = `${tag}-fig-${id}-`;
  const files = fs.readdirSync(out).filter(f => f.startsWith(pre) && f.endsWith('.png')).sort();
  if (!files.length) return;
  if (!sheetPage) sheetPage = await (await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })).newPage();
  const w = phone ? 300 : 520;
  const cells = files.map(f => `<figure><img src="data:image/png;base64,${fs.readFileSync(path.join(out, f)).toString('base64')}" style="width:${w}px"><figcaption>${f.slice(pre.length, -4)}</figcaption></figure>`).join('');
  await sheetPage.setContent(`<style>body{margin:12px;background:#777;font:13px sans-serif;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start}figure{margin:0;background:#fff;padding:4px}figcaption{padding:2px 0}img{display:block}</style><h3 style="width:100%;margin:0">${tag} · ${id}</h3>${cells}`);
  await sheetPage.screenshot({ path: path.join(out, `sheet-${tag}-${id}.png`), fullPage: true }).catch(() => {});
}
// The code panels and the tutor's "Show the code" must search the same folder.
{
  const u = new URL(url), base = decodeURIComponent(u.pathname.replace(/^\/+|\/+$/g, '').replace(/\.(md|html?)$/, ''));
  try {
    const r = await fetch(`${u.origin}/__annot/project?doc=${encodeURIComponent(base)}`);
    if (r.ok) {
      const p = await r.json();
      if (p.conflict) say('doc', `the saved project link (${base}.project.json) names "${p.conflict}", but the doc's repo: is "${p.tutor || p.code}": fix or delete the link file`);
      if ((p.tutor || null) !== (p.code || null)) say('doc', `the code panels read "${p.code}" but the tutor searches "${p.tutor}": they must be one folder`);
      if (p.stale) say('doc', `the doc's code folder is missing: ${p.tutor || p.code || '(none)'}`);
    }
  } catch (e) {}
}
// The length budget (doc-length.mjs): words a reader sees per idea at each depth, the heaviest blocks of an idea over
// budget, the same words said twice inside one idea, and a rewrite that is longer than the doc it rewrites (rewrites:).
// CHECK_NO_LENGTH=1 measures but gives no verdict, for test docs written before the budget; it says so loudly.
async function lengthPass() {
  const off = !!process.env.CHECK_NO_LENGTH;
  const lctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await lctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  const lp = await lctx.newPage();
  try {
    const resp = await lp.goto(url, { waitUntil: 'load' }); if (resp && resp.status() >= 400) return;
    await settle(lp, 1500);
    const data = await lp.evaluate(LENGTH_PROBE); if (!data || !data.levels.explain.per.length) return;
    const src = await lp.evaluate(() => { const t = document.getElementById('z-rewrites'); return t ? { name: t.getAttribute('data-name'), words: +t.getAttribute('data-words'), text: t.content.textContent } : null; });
    const v = lengthVerdict(data, { off, source: src });
    if (off) console.log('\n!!!!! ' + v.note + ' !!!!!\n');
    console.log('LENGTH (budget: ' + BUDGET.explain + ' words per idea at Explain; Explain / Everything per ' + (data.zoom ? 'idea' : 'section') + ')\n  ' + v.table.join('\n  '));
    if (src) console.log(`  rewrites ${src.name}: ${src.words} words`);
    v.fail.forEach(x => say('doc', 'length: ' + x));
    v.warn.forEach(x => warn('doc', 'length: ' + x));
  } catch (e) { say('doc', 'length: the word count could not run: ' + String(e.message).split('\n')[0]); }
  finally { await lctx.close(); }
}
// CHECK_PAPER_ONLY=1: only the round 12 paper pass (print from a dark and a light screen against the screen text)
if (!process.env.CHECK_PAPER_ONLY) await lengthPass();
if (process.env.CHECK_PAPER_ONLY) {
  await paperPass(); await directPrintPass(); await browser.close();
  if (warns.length) console.log('WARNINGS\n- ' + warns.join('\n- '));
  if (problems.length) { console.log('PROBLEMS\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('OK: paper holds the screen\'s text'); process.exit(0);
}
const thinWide = {};   // round 16: the thin-step-1 verdict at the wide views, which the phone views take
const views = [['light', { width: 1280, height: 900 }, 'light', false], ['dark', { width: 1280, height: 900 }, 'dark', false], ['phone', { width: 390, height: 844 }, 'light', true], ['phone-dark', { width: 390, height: 844 }, 'dark', true]];
for (const [tag, viewport, scheme, touch] of views) {
  const phone = touch;
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, reducedMotion: 'reduce', hasTouch: touch, isMobile: touch });
  // the checker is not a reader: nothing it does may be saved as reading state ("You stopped at …")
  await ctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  // CHECK_PLANT_RAIL=1 puts a 6px axis number in the rail copy (the round 6 fault) to prove the rail rule fires
  if (process.env.CHECK_PLANT_RAIL) await ctx.addInitScript(() => { window.__plantRail = 1; });
  if (process.env.CHECK_PLANT_RAILNAMES) await ctx.addInitScript(() => { window.__plantRailNames = 1; });
  if (process.env.CHECK_PLANT_RAILWORDS) await ctx.addInitScript(() => { window.__plantRailWords = 1; });
  if (process.env.CHECK_PLANT_STRIPNAMES) await ctx.addInitScript(() => { window.__plantStripNames = 1; });
  // CHECK_PLANT_OWN=1 pushes the stage's number box far down (the round 10 fault) to prove the first-screen rule reads it
  if (process.env.CHECK_PLANT_OWN) await ctx.addInitScript(() => { window.__plantOwn = 1; });
  const page = await ctx.newPage();
  const errors = [];
  fillMax = {};
  page.on('console', m => { if ((m.type() === 'error' && !/favicon|\.annot-snaps|Failed to load resource/.test(m.text())) || /^figure .*(could not run|:)/.test(m.text()) && m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  const resp = await page.goto(url, { waitUntil: 'load' });
  await settle(page, 1500);
  // A doc the renderer could not build: say why, and stop (there is nothing else to check).
  const broken = await page.evaluate(() => { const m = document.querySelector('main'); return !m ? 'the page has no content: ' + document.body.innerText.slice(0, 300) : m.getAttribute('data-render-error'); });
  if (broken || (resp && resp.status() >= 400)) { say('doc', `the doc could not be built (HTTP ${resp ? resp.status() : '?'}): ${broken || ''}`); await ctx.close(); break; }
  const zoom = await page.evaluate(() => document.querySelector('main.zoom') !== null);
  // On a phone the stage is the point of the first screen: its top row must show without scrolling.
  if (phone && zoom) {
    const top = await page.evaluate(() => { const s = document.querySelector('main .is-stage .xp-stage'); return s ? Math.round(s.getBoundingClientRect().top + scrollY) : null; });
    if (top !== null && top + 110 > 844) say(tag, `the stage starts ${top}px down, below the phone's first screen (keep the answer to two sentences and sources: to about eight words)`);
    // the first screen must also hold the way forward (the stage's Next button) and the first door (box 1),
    // with 16px to spare: without them the reader sees a still picture with no control and no name (the bottom
    // bar covers its row). It runs twice: on a first visit, and for a reader who comes back to a saved place
    // (the "Back to ..." line then shows above the stage).
    else if (top !== null) {
      const firstScreen = () => page.evaluate(() => {
        const bar = document.querySelector('.z-bar'), lim = bar && bar.getBoundingClientRect().top > innerHeight / 2 ? bar.getBoundingClientRect().top : innerHeight;
        const st = document.querySelector('main .is-stage'), nx = st && st.querySelector('.xp-next');
        const one = st && [...st.querySelectorAll('.xp-overlay .xp-boxlab')].find(l => (l.querySelector('.n') || {}).textContent === '1');
        // round 18: a :::verse before the stage (the poem a close reading is about) is read first, on purpose: the
        // stage's first screen starts after it
        const vs = st ? [...document.querySelectorAll('main .z-verse')].filter(v => v.compareDocumentPosition(st) & Node.DOCUMENT_POSITION_FOLLOWING) : [];
        const vh = vs.reduce((a, v) => a + v.getBoundingClientRect().height + 22, 0);
        const b = e => e ? Math.round(e.getBoundingClientRect().bottom + scrollY - vh) : null;
        // round 8: the step's own text too: each Next tap changes it, so it must show with the button
        const cap = st && st.querySelector('.xp-stepcap');
        // round 10: a number the reader types into the stage (their own day) is what step 1 shows: it must be on the first screen too
        const own = st && [...st.querySelectorAll('.xp-controls .xp-number')].filter(e => e.getClientRects().length && !e.closest('details:not([open])'));
        const ownB = own && own.length ? Math.max(...own.map(b)) : null;
        if (window.__plantOwn && own && own.length) own.forEach(e => { e.style.marginTop = '900px'; });
        // round 16: what the message may still suggest: door rows on the phone stage, the answer's words, step 1's lines
        const drEls = st ? [...st.querySelectorAll('.xp-stage rect.xp-box.clickable:not(.xp-stepbox)')].filter(e => e.getClientRects().length) : [];
        const drs = drEls.map(e => Math.round(e.getBoundingClientRect().top));
        // round 19: doors stacked in one column (a timeline's or a tree's row names) cannot go into rows of 3
        const drX = drEls.map(e => Math.round(e.getBoundingClientRect().left)), colN = drX.length ? Math.max(...[...new Set(drX)].map(x => drX.filter(v => v === x).length)) : 0;
        const intro = document.querySelector('main .z-intro'), lh = cap ? parseFloat(getComputedStyle(cap).lineHeight) || 24 : 24;
        const fix = { doors: drs.length, doorRows: new Set(drs).size, column: drs.length >= 4 && colN >= drs.length - 1, answer: intro ? intro.textContent.trim().split(/\s+/).length : 0, capLines: cap ? Math.round(cap.getBoundingClientRect().height / lh) : 0 };
        return { fix, lim: Math.round(lim), next: b(nx), one: b(one), cap: cap && cap.textContent.trim() ? b(cap) : null, own: window.__plantOwn && own && own.length ? Math.max(...own.map(b)) : ownB, ownName: own && own.length ? own[0].textContent.trim().slice(0, 40) : '', resume: !!document.querySelector('main .t-resume') };
      });
      // round 16: the message lists only the steps still open (no "put the doors in one row" once the doors are gone)
      const todo = fx => { const t = []; if (!fx) return ''; if (fx.column) { t.push('the doors are a column of row names (a timeline, a tree): on the phone shrink the row pitch to about 26px (boxes 22px tall) and put the Tool door at the right end of the last row, not on a row of its own'); if (fx.answer > 30) t.push('shorten the answer above the stage to about 30 words'); if (fx.capLines > 2) t.push("cut step 1's text to two short lines"); t.push('lower phone-height: (keep every door, the Tool door too)'); return ', in this order: ' + t.join(', then '); } if (fx.doors && fx.doors <= 4 && fx.doorRows > 1) t.push('put the doors in one row on the phone (names only)'); if (fx.doors > 4 && fx.doorRows > 2) t.push('put the doors in two rows of 3 on the phone (names only: a phone row holds 4 doors at most)'); if (fx.answer > 30) t.push('shorten the answer above the stage to about 30 words'); if (fx.capLines > 2) t.push("cut step 1's text to two short lines"); if (fx.doors) t.push('leave the doors off the phone stage (the kit then drops "(box N)" from the step text on the phone)'); return t.length ? ', in this order: ' + t.join(', then ') : ' (the doors, the answer and step 1 are already short: lower the drawing itself)'; };
      const judge = (fs, who) => {
        // the message names the limit itself, so 756 against "771" never reads as a pass (round 7)
        const lim = fs.lim - 16, over = Math.max(fs.next - lim, fs.one - lim, (fs.cap || 0) - lim, (fs.own || 0) - lim);
        const miss = [fs.next > lim ? `Next button (it ends at ${fs.next}px; it must end by ${lim}px)` : '', fs.one > lim ? `box 1 (it ends at ${fs.one}px; it must end by ${lim}px)` : '', fs.cap > lim ? `step 1 text (it ends at ${fs.cap}px; it must end by ${lim}px)` : '', fs.own > lim ? `number box the reader types into, "${fs.ownName}" (it ends at ${fs.own}px; it must end by ${lim}px)` : ''].filter(Boolean);
        if (miss.length) say(tag, `${who}the phone's first screen does not show the stage's ${miss.join(' or ')}. The limit is the bottom bar at ${fs.lim}px minus 16px to spare. Lower phone-height: by at least ${over}px${todo(fs.fix)}. Keep the places and containers step 1 draws (a placeholder counts as drawn)`);
      };
      judge(await firstScreen(), '');
      // round 9: every later step too. Tap Next from the first screen: each step's text must show above the bar (the
      // kit scrolls it into view as far as the picture's top allows). A step that still runs under the bar fails; one
      // that needs a long scroll is a warning.
      {
        const nx = page.locator('main .is-stage .xp-next').first();
        const n = await page.evaluate(() => { const st = document.querySelector('main .is-stage'); return st ? st.querySelectorAll('.xp-dots > *').length : 0; });
        // CHECK_PLANT_STEPCAP=1 makes every later step's text far too tall (the round 9 fault, beyond any scroll) to prove the rule fires
        if (process.env.CHECK_PLANT_STEPCAP) await page.evaluate(() => { const st = document.createElement('style'); st.textContent = 'main .is-stage .xp-stepcap { padding-bottom: 600px !important; }'; document.head.appendChild(st); });
        const y0 = await page.evaluate(() => scrollY);
        for (let k = 2; k <= n && await nx.count(); k++) {
          await nx.click({ timeout: 3000 }).catch(() => {}); await settle(page, 450, 100);
          const m = await page.evaluate(() => { const bar = document.querySelector('.z-bar'), br = bar && bar.getBoundingClientRect(), lim = br && br.top > innerHeight / 2 && br.height ? br.top : innerHeight; const cap = document.querySelector('main .is-stage .xp-stepcap'); return { lim: Math.round(lim), cap: cap && cap.textContent.trim() ? Math.round(cap.getBoundingClientRect().bottom) : 0, y: Math.round(scrollY) }; });
          if (m.cap > m.lim) say(tag, `stage step ${k}'s text ends at ${m.cap}px, under the phone's bottom bar at ${m.lim}px, even after the kit scrolls it up: shorten step ${k} to about two lines on a phone`);
          else if (m.y - y0 > 90) warn(tag, `stage step ${k}'s text needs the page to scroll ${m.y - y0}px on a phone before it shows: shorter step text keeps the picture still`);
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.reload({ waitUntil: 'load' }); await settle(page, 1200);
      }
      // a returning reader: a saved place far down the doc, in this browser only (the checker never saves to the helper)
      const back = await page.evaluate(() => { const d = JSON.parse((document.getElementById('tutor-data') || {}).textContent || '{}'); const ids = (d.sections || []).map(x => x.id).filter(Boolean); if (!d.base || !ids.length) return null; const k = 'tutor::' + d.base; const s = { v: 2, checks: {}, lost: [], kept: {}, know: {}, last: { section: ids[Math.min(2, ids.length - 1)], y: 5000, at: Date.now() }, updated: Date.now() + 1e9 }; try { localStorage.setItem(k, JSON.stringify(s)); } catch (e) { return null; } return k; });
      if (back) {
        await page.reload({ waitUntil: 'load' }); await settle(page, 1200);
        // CHECK_PLANT_RESUME=1 makes the returning reader's line push the stage down (the round 6 fault)
        if (process.env.CHECK_PLANT_RESUME) await page.evaluate(() => { const st = document.createElement('style'); st.textContent = 'main .t-resume{white-space:normal!important;padding-bottom:60px!important}'; document.head.appendChild(st); });
        const fs2 = await firstScreen();
        if (!fs2.resume) say(tag, 'a reader who comes back to a saved place is not offered the "Back to" line on a phone');
        else judge(fs2, 'for a returning reader, ');
        await page.screenshot({ path: path.join(out, `${tag}-first-screen-returning.png`) }).catch(() => {});
        await page.evaluate(k => { try { localStorage.removeItem(k); } catch (e) {} }, back);
        await page.reload({ waitUntil: 'load' }); await settle(page, 1200);
      }
    }
  }
  // round 14: a figure title is a name, never an order to touch the page ("Drag Earth around the sun"): paper keeps
  // the title, and the order means nothing there. Orders go in {try: …}. CHECK_PLANT_ORDERTITLE=1 plants one.
  if (tag === 'light') {
    const bad = await page.evaluate(plant => {
      const ts = [...document.querySelectorAll('main figure.xp:not(.xp-strip) .xp-title, main figure:not(.xp) > figcaption')].map(e => e.textContent.trim());
      if (plant) ts.push('Drag the dot to the wall');
      return [...new Set(ts.filter(t => /^(drag|tap|click|change|slide|type|pick|press|move|turn|set|toggle|scroll|step through)\b/i.test(t)))];
    }, !!process.env.CHECK_PLANT_ORDERTITLE);
    bad.forEach(t => say('doc', `a figure title gives an order to touch the page ("${t}"): name what the figure shows ("Earth around the sun, through the year") and put the order in {try: …} under it, which paper leaves off`));
  }
  // round 9: the level a doc opens at must show at least one of its figures (or say where they are). A short
  // decision doc that opens at Overview with its one chart folded away hides its case from a reader in a hurry.
  if (tag === 'light') {
    // CHECK_PLANT_OUTLINE=1 folds the first figure, table and cues away again (the round 8 Overview) to prove the rule fires
    if (process.env.CHECK_PLANT_OUTLINE) await page.evaluate(() => document.querySelectorAll('main.plain > figure[data-ol], main.plain > .table[data-ol], main.plain > .z-ol-more, main.plain > p[data-ol] > svg').forEach(e => { if (e.matches('.z-ol-more')) e.remove(); else (e.tagName.toLowerCase() === 'svg' ? e.parentElement : e).removeAttribute('data-ol'); }));
    const fv = await page.evaluate(() => {
      const figs = [...document.querySelectorAll('main figure, main p > svg')].filter(f => !f.closest('.t-ui, template, .xp-frames, .z-terms'));
      const shown = figs.filter(f => f.getClientRects().length && f.checkVisibility());
      return { n: figs.length, shown: shown.length, cue: [...document.querySelectorAll('.z-ol-more')].some(c => c.checkVisibility() && /figure/.test(c.textContent)), level: ({ 1: 'Overview', 2: 'Explain', 3: 'Everything' })[(document.querySelector('.z-seg-b[aria-checked="true"]') || { getAttribute: () => '' }).getAttribute('data-level')] || '' };
    });
    if (fv.n && !fv.shown) say('doc', `the doc opens at ${fv.level ? '"' + fv.level + '"' : 'its first level'} with every figure folded away (${fv.n} in the doc)${fv.cue ? '' : ' and nothing says they are there'}: keep the first figure in the opening view (a plain doc keeps its first figure and table at Overview), or open the doc one level deeper`);
  }
  const levels = zoom ? [1, 2, 3] : [2];
  for (const L of levels) {
    // round 8: a short plain doc opens at Overview, where its figures and most text are folded: check it at Explain
    if (zoom || await page.locator(`.z-seg-b[data-level="${L}"]`).count()) { if (await page.locator(`.z-seg-b[data-level="${L}"]`).first().isVisible().catch(() => false)) await page.click(`.z-seg-b[data-level="${L}"]`, { timeout: 3000 }).catch(() => {}); await settle(page, 400, 120); }   // a level the doc lacks (no button to click) no longer waits out Playwright's 30s click timeout
    // the pinned rail copy (a wide screen, inside an idea): its words at 11px or more, none on top of another
    if (zoom && !phone && L === 2) {
      const rail = await page.evaluate(async (nm) => {
        const sec = document.querySelectorAll('main section.idea[data-stage]')[1] || document.querySelector('main section.idea[data-stage]');
        if (!sec) return null;
        const y0 = scrollY; scrollTo(0, sec.getBoundingClientRect().top + scrollY - 80);
        await new Promise(r => setTimeout(r, 500));
        const m = document.querySelector('.z-mini-stage'); if (!m || !m.getClientRects().length) { scrollTo(0, y0); return null; }
        if (window.__plantRail) { const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('x', 10); t.setAttribute('y', 20); t.setAttribute('font-size', '6'); t.textContent = '200'; m.querySelector('svg').appendChild(t); }
        const sv = m.querySelector('svg'), k = sv.getBoundingClientRect().width / ((sv.viewBox && sv.viewBox.baseVal.width) || sv.getBoundingClientRect().width || 1);
        const ts = [...m.querySelectorAll('svg text, .xp-overlay > div')].filter(e => e.getClientRects().length && e.textContent.trim()).map(e => {
          const inner = e.matches('div') ? (e.querySelector('.t') || e) : e;
          const px = parseFloat(e.getAttribute && e.getAttribute('font-size') || getComputedStyle(inner).fontSize) * (e.matches('div') ? 1 : k);
          return { t: e.textContent.trim().slice(0, 20), px, r: e.getBoundingClientRect() };
        });
        const small = ts.filter(x => x.px < 10.95).map(x => `"${x.t}" (${x.px.toFixed(1)}px)`);
        // a box name that runs over the top, bottom or sides of its own box (round 7: "Bulk rise" on two lines in a one-line pill)
        if (window.__plantRail) { const l = m.querySelector('.xp-overlay > .xp-boxlab[data-bh] .t'); if (l) { l.parentElement.classList.remove('clip'); l.style.cssText = 'font-size:14px !important;white-space:normal'; l.textContent = 'Planted long rail name'; } }
        const spills = [...m.querySelectorAll('.xp-overlay > .xp-boxlab[data-bh]')].filter(l => l.getClientRects().length && l.querySelector('.t') && l.querySelector('.t').textContent.trim()).filter(l => {
          const t = l.querySelector('.t'), rg = document.createRange(); rg.selectNodeContents(t); const tr = rg.getBoundingClientRect(), lr = l.getBoundingClientRect(), bh = +l.getAttribute('data-bh'), cy = (lr.top + lr.bottom) / 2;
          return tr.top < cy - bh / 2 - 1 || tr.bottom > cy + bh / 2 + 1 || tr.width > lr.width + 2;
        }).map(l => (l.classList.contains('clip') ? 'cut:' : '') + `"${l.querySelector('.t').textContent.trim().slice(0, 20)}"`);
        const over = [];
        for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) { const a = ts[i].r, b = ts[j].r; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) over.push(`"${ts[i].t}" and "${ts[j].t}"`); }
        // round 8: the copy keeps the stage's names at the same step (a bar chart with no row names reminds of nothing)
        if (window.__plantRailNames) m.querySelectorAll('.xp-overlay > div:not(.xp-boxlab)').forEach(e => e.remove());
        const namesOf = eval(nm), railNames = namesOf(m);
        const f = window.FIGS && window.FIGS.stage; let lost = [], keep = null;
        // round 12: the words a drawing shows, axis numbers and door names left out (the copy has no doors)
        const wordsOf = root => {
          const doors = [...root.querySelectorAll('rect.clickable')].map(r => r.getBoundingClientRect());
          const ws = new Set();
          // axis titles are not part names (the rail drops them with the axis numbers)
          root.querySelectorAll('svg text:not(.xp-tick):not(.xp-gridn), .xp-overlay > div:not(.xp-axlabel)').forEach(e => {
            if (!e.getClientRects().length || e.classList.contains('xp-ph')) return;
            const r = e.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
            if (e.classList.contains('xp-boxlab') && doors.some(d => cx > d.left && cx < d.right && cy > d.top && cy < d.bottom)) return;
            // round 15: a small side note is not a name: the rail drops it by design, so it is not counted (a step whose
            // only words are doors and small notes has nothing the rail must keep)
            if (e.classList.contains('small')) return;
            ((e.matches('div.xp-boxlab') ? (e.querySelector('.t') || e) : e).textContent.toLowerCase().match(/[a-z][a-z'’-]+/g) || []).forEach(w => ws.add(w));
          });
          root.querySelectorAll('.xp-railkey li[data-name]').forEach(li => (li.getAttribute('data-name').toLowerCase().match(/[a-z][a-z'’-]+/g) || []).forEach(w => ws.add(w)));   // round 17: the rail key
          return ws;
        };
        if (window.__plantRailWords) m.querySelectorAll('.xp-overlay > div, svg text:not(.xp-tick)').forEach((e, k) => { if (k) e.remove(); });   // keeps one word: the round 12 fault (a rail with no names)
        const railW = wordsOf(m);
        if (f) {
          const spec = (sec.getAttribute('data-stage') || '').split(/\s*;\s*/).map(a => a.match(/^\s*([A-Za-z_]\w*)\s*=\s*(-?[\d.]+)\s*$/)).filter(Boolean);
          const old = spec.map(x => [x[1], f.state ? f.state[x[1]] : undefined]);
          spec.forEach(x => window.FIGS.set(f.id, x[1], +x[2]));
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const mainNames = namesOf(f.el.querySelector('.xp-stage'));
          const mainW = wordsOf(f.el.querySelector('.xp-stage'));
          if (mainW.size >= 4) keep = { n: [...mainW].filter(w => railW.has(w)).length, of: mainW.size, gone: [...mainW].filter(w => !railW.has(w)).slice(0, 6) };
          old.forEach(([n, v]) => { if (v !== undefined) window.FIGS.set(f.id, n, v); });
          // round 18: a rail box may hold a whole line of the stage's words (a text stage: one box per line, syllables
          // joined with "·"): a stage name is kept when a rail name holds it as a run of words or syllables
          const nrm = t => ' ' + String(t).toLowerCase().replace(/[^a-z0-9'’\s]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
          const forms = railNames.flatMap(r => [nrm(r.replace(/·/g, ' ')), nrm(r.replace(/·/g, ''))]);
          lost = mainNames.filter(n => !railNames.includes(n) && !(nrm(n).trim() && forms.some(f => f.includes(nrm(n)))));
        }
        scrollTo(0, y0);
        // round 16: names the doc hid from the rail with { rail: false } (the kit lists what it hid on the copy's svg)
        const hidSrc = m.querySelector('svg[data-rail-hidden]'); let hidden = [];
        try { hidden = JSON.parse(hidSrc ? hidSrc.getAttribute('data-rail-hidden') : '[]'); } catch (e) {}
        // a value with a unit word ("44k short", "3 pts") is a value too, as in the copy-names rule
        const VALUE = t => { if (!/\d/.test(t)) return false; const w = t.replace(/[\d$€£%,.:;±×+−-]/g, ' ').replace(/\s+/g, ' ').trim(); return w.replace(/ /g, '').length < 3 || w.split(' ').every(x => /^(k|m|mn|bn|thousand|million|billion|short|over|under|left|more|less|extra|per|a|of|to|ms|s|sec|min|h|hr|hrs|kg|g|km|mi|mph|pt|pts|points?|percent|units?|x)$/i.test(x)); };
        hidden = hidden.filter(t => /[A-Za-z]{2}/.test(t) && t.split(/\s+/).length <= 3 && t.length <= 24 && !VALUE(t) && !/[.!?]$/.test(t));
        return { small, over, spills, lost, keep, hidden, y: sec.getBoundingClientRect().top + scrollY - 80 };
      }, NAMES_OF);
      // round 12: the rail copy gets the drawing rules too (boxes that overlap, arrows that collapse or float)
      if (rail) {
        const y0 = await page.evaluate(() => scrollY);
        await page.evaluate(async y => { scrollTo(0, y); await new Promise(r => setTimeout(r, 500)); }, rail.y);
        const ra = await page.evaluate(FIGURE_AUDIT, '__rail__');
        await page.evaluate(y => scrollTo(0, y), y0);
        [...new Set(ra.boxOver || [])].forEach(x => say(tag, 'two boxes overlap in ' + x + ' (size the rows from fig.H, not fixed pixels: the rail copy is 0.9 × strip-height tall)'));
        [...new Set(ra.loose || [])].forEach(x => say(tag, x + ' (in a copy, rows sized in fixed pixels squeeze the gaps between boxes: size them from fig.H)'));
        [...new Set(ra.crossings || [])].forEach(x => say(tag, 'a label is drawn across a mark in ' + x));
        if (rail.keep && rail.keep.n < rail.keep.of / 2) say(tag, `the pinned rail copy keeps ${rail.keep.n} of the stage's ${rail.keep.of} words (it drops ${rail.keep.gone.map(w => '"' + w + '"').join(', ')}): a copy keeps the names of its parts (the rail keeps box labels and full-size names; mark a small part name { rail: true })`);
      }
      const cut = rail ? rail.spills.filter(x => x.startsWith('cut:')).map(x => x.slice(4)) : [], spilt = rail ? rail.spills.filter(x => !x.startsWith('cut:')) : [];
      if (spilt.length) say(tag, `text spills out of its box in the pinned rail copy: ${spilt.slice(0, 4).join(', ')} (the kit shrinks rail names to 11px, then wraps them to two lines; this one still runs over its box)`);
      if (cut.length) say(tag, `box names are cut short in the pinned rail copy: ${cut.slice(0, 4).join(', ')} (too wide for their boxes even at 11px on two lines: when fig.rail is true, give those boxes more width, for example two rows; for a line of text, one box holding the whole line, never a line split over two rows)`);
      if (rail && rail.small.length) say(tag, `text in the pinned rail copy is under 11px: ${rail.small.slice(0, 4).join(', ')} (leave axis numbers and small notes out of the copy: draw them only when !fig.rail)`);
      if (rail && rail.over.length) say(tag, `text overlaps in the pinned rail copy: ${rail.over.slice(0, 3).join('; ')}`);
      if (rail && rail.hidden && rail.hidden.length) say(tag, `the pinned rail copy hides a part's name with { rail: false }: ${rail.hidden.slice(0, 4).map(x => '"' + x + '"').join(', ')} (a copy may leave out notes and values only: keep the name, shorten it, or give it room)`);
      if (rail && rail.lost && rail.lost.length) say(tag, `the pinned rail copy drops names the stage shows at the same step: ${rail.lost.slice(0, 5).map(x => '"' + x + '"').join(', ')} (a copy keeps the names of its parts; leave out only doors, values and side notes. Do not hide a part's name with !fig.rail or !fig.copy)`);
      // round 14: the rail copy at every idea with a stage step: no mark or label past the copy's edge (cut in half),
      // and no label the kit had to push onto a bar or a line for want of room. CHECK_PLANT_RAILCUT=1 draws one bar
      // past the bottom edge to prove the rule fires
      const rb = await page.evaluate(async plant => {
        const out = [], y0 = scrollY, m = document.querySelector('.z-mini-stage');
        if (!m) return out;
        for (const sec of document.querySelectorAll('main section.idea[data-stage]')) {
          scrollTo(0, sec.getBoundingClientRect().top + scrollY - 80);
          await new Promise(r => setTimeout(r, 450));
          if (!m.getClientRects().length) continue;
          const sv = m.querySelector('svg.xp-svg') || m.querySelector('svg'); if (!sv) continue;
          if (plant && !out.length) { const R0 = sv.viewBox.baseVal; sv.insertAdjacentHTML('beforeend', `<rect class="xp-shape" x="10" y="${R0.height - 6}" width="60" height="20" data-key="planted"></rect>`); }
          const R = sv.getBoundingClientRect(), name = (sec.querySelector('h2') || {}).textContent || sec.getAttribute('data-idea');
          const past = r => Math.max(R.top - r.top, r.bottom - R.bottom, R.left - r.left, r.right - R.right);
          [...sv.querySelectorAll(':scope > *:not(defs):not(g.xp-fading):not(.xp-handle)')].forEach(e => { const r = e.getBoundingClientRect(); if (r.width + r.height < 1) return; const p = past(r); if (p > 3) out.push(`at "${name.trim().slice(0, 40)}": a mark (${e.getAttribute('data-key') || e.getAttribute('data-link') || e.tagName}) runs ${Math.round(p)}px past the copy's edge`); });
          m.querySelectorAll('.xp-overlay > div').forEach(l => { if (!l.getClientRects().length || !l.textContent.trim()) return; const p = past(l.getBoundingClientRect()); if (p > 3) out.push(`at "${name.trim().slice(0, 40)}": the label "${l.textContent.trim().slice(0, 24)}" runs ${Math.round(p)}px past the copy's edge`); if (l.hasAttribute('data-crowded')) out.push(`at "${name.trim().slice(0, 40)}": the label "${l.textContent.trim().slice(0, 24)}" had no free place and sits on a mark`); });
        }
        scrollTo(0, y0);
        return [...new Set(out)];
      }, !!process.env.CHECK_PLANT_RAILCUT);
      if (rb.length) say(tag, `the pinned rail copy is cut or crowded: ${rb.slice(0, 4).join('; ')} (the rail copy is about 210 to 260px wide and 0.9 × strip-height tall: size rows from fig.H, for example const k = fig.H / 300, never fixed pixels; when fig.rail is true, leave out notes and values that do not fit, never a part's name)`);
    }
    if (L === 3 || !zoom) {
      await page.evaluate(() => {
        document.querySelectorAll('.z-deep-toggle').forEach(b => { if (b.getAttribute('aria-expanded') !== 'true') b.click(); });
        document.querySelectorAll('.z-steps .z-btn.quiet').forEach(b => { if (!b.hidden && /all/i.test(b.getAttribute('data-label') || '')) b.click(); });
        document.querySelectorAll('.z-check .z-btn').forEach(b => { if (!b.hidden) b.click(); });
        document.querySelectorAll('details').forEach(d => { d.open = true; });
      });
      await settle(page, 900, 150);
    }
    (await page.evaluate(TEXT_AUDIT, { focus: null })).forEach(x => say(tag, x + (zoom ? ` (at depth ${['', 'Overview', 'Explain', 'Everything'][L]})` : '')));
    // round 11: an Overview row is a grid (number, title, minutes); the whole title must be one cell. A title split
    // into several cells ("Lines: memory moves in" / "64-byte" / "chunks" under the minutes) fails.
    // CHECK_PLANT_OVSPLIT=1 takes the title's wrapper away again (the round 11 fault) to prove the rule fires
    if (zoom && L === 1) {
      const split = await page.evaluate(plant => {
        const out = [];
        document.querySelectorAll('main.has-map .idea .idea-head').forEach(head => {
          if (!head.getClientRects().length || getComputedStyle(head).display !== 'grid') return;
          const h = head.querySelector('h2'), meta = head.querySelector('.idea-meta'); if (!h) return;
          if (plant) { const t = h.querySelector('.idea-t'); if (t) { while (t.firstChild) h.insertBefore(t.firstChild, t); t.remove(); } }
          const n = h.querySelector('.idea-n');
          const cells = [...h.childNodes].filter(c => c !== n && (c.nodeType === 1 ? c.getClientRects().length : c.textContent.trim())).length;
          const rs = []; const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT); let x;
          while ((x = w.nextNode())) { if (!x.data.trim() || (n && n.contains(x))) continue; const rg = document.createRange(); rg.selectNodeContents(x); rs.push(...[...rg.getClientRects()].filter(r => r.width > 1)); }
          const m = meta && meta.getClientRects().length ? meta.getBoundingClientRect() : null;
          const under = m && rs.some(r => r.right > m.left + 1 && r.left < m.right - 1);
          if (cells > 1 || under) out.push({ t: h.textContent.trim().slice(0, 60), cells, under: !!under });
        });
        return out;
      }, !!process.env.CHECK_PLANT_OVSPLIT);
      split.forEach(x => say(tag, `the Overview row for "${x.t}" splits its title into ${x.cells} grid cells${x.under ? ', and part of it sits under the minutes' : ''}: the title must be one cell (the kit wraps it; a heading with a glued word or a link inside must keep that wrapper)`));
    }
    // the Overview list is the map in words: on a phone each idea's title fits two lines, and its gist is
    // one or two short sentences (the page shows it whole, so a long one makes the list a wall)
    if (zoom && L === 1 && phone) {
      const ov = await page.evaluate(() => [...document.querySelectorAll('main .idea')].filter(s => s.getClientRects().length).map(s => {
        const h = s.querySelector('h2'), g = s.querySelector('.gist'), lh = h ? parseFloat(getComputedStyle(h).lineHeight) || 24 : 24;
        return { t: h ? h.textContent.trim() : '', lines: h ? Math.round(h.getBoundingClientRect().height / lh) : 0, words: g ? g.textContent.trim().split(/\s+/).length : 0 };
      }));
      ov.filter(x => x.lines > 2).forEach(x => say(tag, `the idea title "${x.t.slice(0, 60)}" takes ${x.lines} lines in the phone's Overview list: keep a title to 8 words or fewer (the gist carries the full claim)`));
      ov.filter(x => x.words > 40).forEach(x => say(tag, `the gist of "${x.t.slice(0, 40)}" is ${x.words} words: keep it to one or two short sentences (40 words at most)`));
    }
    // fixed chrome (the bar, the comment button) would float over the content in a full-page picture
    const chrome = '.z-bar, az-annotate, .t-gut, .z-mini';
    await page.evaluate(sel => document.querySelectorAll(sel).forEach(e => e.style.setProperty('visibility', 'hidden')), chrome);
    await page.screenshot({ path: path.join(out, `${tag}-level${L}.png`), fullPage: true });
    await page.evaluate(sel => document.querySelectorAll(sel).forEach(e => e.style.removeProperty('visibility')), chrome);
  }
  reportFails(tag, await takeFails(page), ' (as the doc opens)');
  // Drive every figure: every step, both ends of every slider, every choice and toggle, every handle.
  const figIds = await page.evaluate(() => window.FIGS ? window.FIGS.figs.map(f => ({ id: f.id, ok: f.ok, failed: !!f.failed })) : []);
  for (const f of process.env.CHECK_QUICK ? [] : figIds) {   // CHECK_QUICK=1: skip driving the figures (a fast look at the doc-wide rules)
    if (!f.ok) { say('doc', `figure "${f.id}" did not run`); continue; }
    const el = page.locator('#fig-' + f.id);
    await page.evaluate(id => document.getElementById('fig-' + id).scrollIntoView({ block: 'center' }), f.id);
    await settle(page, 250, 80);
    let n = 0;
    // a part lit by a focused control (a linked name) dims the rest of its figure: clear it before each picture
    const snap = name => page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); document.querySelectorAll('.lit').forEach(e => e.classList.remove('lit')); const m = document.querySelector('main'); if (m) m.classList.remove('xl-active'); }).catch(() => {}).then(() => page.waitForTimeout(60))
      // round 15: after any exit move ends (the old picture fading out, a caption sliding in), so a frame never shows a mark that is already gone
      .then(() => page.waitForFunction(id => { const e = document.getElementById('fig-' + id); return !e || (!e.querySelector('g.xp-fading') && !(e.getAnimations ? e.getAnimations({ subtree: true }) : []).some(a => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity)); }, f.id, { timeout: 1500 }).catch(() => {}))
      .then(() => el.screenshot({ path: path.join(out, `${tag}-fig-${f.id}-${String(n++).padStart(2, '0')}-${name}.png`) }).catch(() => {}));
    // CHECK_PLANT_STATE=1 puts back the round 18 fault: a choice value read as code becomes the page element with that id
    if (process.env.CHECK_PLANT_STATE) await page.evaluate(id => { const fg = window.FIGS.byId[id], c = fg.def.controls.find(c => c.kind === 'choice'), h = document.querySelector('main h2[id], main [id]'); if (c && h) window.FIGS.set(id, c.name, h); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }, f.id);
    await snap('default');                        // one picture of every figure as it first shows
    const a0 = await auditNow(page, f.id);
    report(tag, a0, ' (as it first shows)');
    for (const k in a0.fill) if (a0.fill[k].id === f.id && a0.fill[k].stage && fillMax[k].first === null) fillMax[k].first = a0.fill[k].ink;
    const plan = await page.evaluate(id => {
      const fg = window.FIGS.byId[id]; const o = [];
      fg.def.controls.forEach(c => {
        if (c.kind === 'steps') for (let k = 0; k < c.captions.length; k++) o.push([c.name, k]);
        else if (c.kind === 'slider') o.push([c.name, c.min], [c.name, c.max], [c.name, c.value]);
        else if (c.kind === 'number' && c.min !== undefined && c.max !== undefined) o.push([c.name, c.min], [c.name, c.max], [c.name, c.value]);
        else if (c.kind === 'choice') c.options.forEach(op => o.push([c.name, op.value])), o.push([c.name, c.value]);
        else if (c.kind === 'toggle') o.push([c.name, !c.value], [c.name, c.value]);
      });
      return o;
    }, f.id);
    // a stepped figure with a choice or toggle: each option at the last step too (that is where outcomes show)
    const last = await page.evaluate(id => {
      const fg = window.FIGS.byId[id], st = fg.def.controls.find(c => c.kind === 'steps'); if (!st) return [];
      // each picture starts from the defaults, so one option is shown alone at the last step
      const o = [], base = fg.def.controls.filter(c => c.kind === 'choice' || c.kind === 'toggle').map(c => [c.name, c.value]);
      fg.def.controls.forEach(c => {
        if (c.kind === 'choice') c.options.forEach(op => o.push(base.concat([[st.name, st.captions.length - 1], [c.name, op.value]])));
        else if (c.kind === 'toggle') o.push(base.concat([[st.name, st.captions.length - 1], [c.name, !c.value]]));
      });
      fg.def.controls.forEach(c => { if (c.kind === 'choice' || c.kind === 'toggle' || c.kind === 'steps') o.push([[c.name, c.value]]); });
      return o.length ? o : [];
    }, f.id);
    for (const combo of last) plan.push(['__combo', combo]);
    const stepName = await page.evaluate(id => { const c = window.FIGS.byId[id].def.controls.find(c => c.kind === 'steps'); return c ? c.name : null; }, f.id);
    for (const [name, v] of plan) {
      if (name === '__combo') {
        await page.evaluate(([id, combo]) => combo.forEach(([n, x]) => window.FIGS.set(id, n, x)), [f.id, v]);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        if (v.length > 1) {
          await page.waitForTimeout(40);
          await snap('last-' + v.slice(-2).map(([n, x]) => n + String(x).replace(/[^\w.-]/g, '')).join('-'));
          report(tag, await auditNow(page, f.id), ` (at ${v.slice(-2).map(([n, x]) => n + ' = ' + JSON.stringify(x)).join(', ')})`);
          if (tag === 'light') await grabReadouts(page, f.id);
        }
        continue;
      }
      const r = await page.evaluate(([id, name, v]) => new Promise(res => { window.FIGS.set(id, name, v); requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = document.getElementById('fig-' + id); const err = el.querySelector('.xp-error:not([hidden])');
        res(err ? err.textContent : null); })); }), [f.id, name, v]);
      if (r) say(tag, `figure "${f.id}" broke at ${name} = ${JSON.stringify(v)}: ${r}`);
      await page.waitForTimeout(40);
      if (n < 44) await snap(`${name}-${String(v).replace(/[^\w.-]/g, '')}`);
      const aS = await auditNow(page, f.id);
      report(tag, aS, ` (at ${name} = ${JSON.stringify(v)})`);
      if (tag === 'light') await grabReadouts(page, f.id);
      // the steps of every stepped figure (round 10; the stage's alone before), at the other controls' defaults: judged against step 1 below
      if (name === stepName) for (const k in aS.fill) if (aS.fill[k].id === f.id && fillMax[k]) (fillMax[k].steps = fillMax[k].steps || []).push([aS.fill[k].ink, aS.fill[k].inkND, aS.fill[k].rows, aS.fill[k].doorScene, aS.fill[k].axInk || 0]);
    }
    // drag every handle a little, and take its picture
    const handles = await page.locator(`#fig-${f.id} .xp-body .xp-handle`).count();
    for (let h = 0; h < handles; h++) {
      const box = await page.locator(`#fig-${f.id} .xp-body .xp-handle`).nth(h).locator('.knob').boundingBox().catch(() => null);
      if (!box) continue;
      // round 18: a drag that changes nothing on screen (a handle pushed into its clamp) proves nothing: try the
      // other ways (back, up, down), and fail a handle that no drag moves
      const looksNow = () => page.evaluate(id => { const el = document.getElementById('fig-' + id), b = el.querySelector('.xp-body') || el; return JSON.stringify(window.FIGS.byId[id].state) + '|' + [...b.querySelectorAll('svg.xp-svg')].map(s => s.innerHTML).join(''); }, f.id);
      const seenD0 = await looksNow();
      let moved = false, tries = 0;
      for (const [ddx, ddy] of [[34, -8], [-34, 8], [0, -40], [0, 40]]) {
        // the knob must be on screen (a phone shows part of a tall figure), or the drag misses it
        const kn = page.locator(`#fig-${f.id} .xp-body .xp-handle`).nth(h).locator('.knob');
        await kn.evaluate(k => k.scrollIntoView({ block: 'center', inline: 'center' })).catch(() => {}); await page.waitForTimeout(60);
        const bx = await kn.boundingBox().catch(() => null) || box;
        await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2);
        await page.mouse.down(); await page.mouse.move(bx.x + bx.width / 2 + ddx, bx.y + bx.height / 2 + ddy, { steps: 4 }); await page.mouse.up();
        await page.waitForTimeout(120); tries++;
        if (await looksNow() !== seenD0) { moved = true; break; }
      }
      if (!moved) say(tag, `figure "${f.id}": dragging handle ${h + 1} changed nothing (tried right, left, up and down): a handle the reader cannot move is broken (check its drag: function, its bind and the value's range)`);
      else if (tries > 1 && tag === 'light') console.log(`  note: figure "${f.id}": handle ${h + 1} first moved on try ${tries} (the first drag pushed it into its limit)`);
      await snap('drag' + (h + 1));
      // round 17: a handle's own name moves where the reader drops it, so after a drag it is left out of the label
      // checks (the reader may stack two players); it is judged where the author put it, as the figure first shows
      const hid = await page.evaluate(id => { const ls = [...document.querySelectorAll(`#fig-${id} .xp-body .xp-hname`)]; ls.forEach(l => { l.dataset.chkDisp = l.style.display; l.style.display = 'none'; }); return ls.length; }, f.id);
      report(tag, await auditNow(page, f.id), ` (after dragging handle ${h + 1})`);
      if (hid) await page.evaluate(id => document.querySelectorAll(`#fig-${id} .xp-body .xp-hname`).forEach(l => { l.style.display = l.dataset.chkDisp || ''; delete l.dataset.chkDisp; }), f.id);
    }
    // round 13: press every click box (by keyboard, as a keyboard reader would: focus its button, then Enter) and
    // every button control once, and picture each result. A box or button that changes nothing fails.
    const presses = await page.evaluate(id => {
      const el = document.getElementById('fig-' + id), fg = window.FIGS.byId[id];
      const boxes = [...el.querySelectorAll('.xp-body .xp-picks .xp-door')].slice(0, 8).map((b, i) => ({ kind: 'box', i, label: b.getAttribute('aria-label') || 'a box', set: b.getAttribute('data-set') }));
      const btns = fg.def.controls.filter(c => c.kind === 'button').map(c => ({ kind: 'button', name: c.name, label: String(c.label || c.name).replace(/<[^>]+>/g, '') }));
      return boxes.concat(btns);
    }, f.id);
    // what the reader sees: the drawing, its words, the caption and the readouts (a press may change a value nothing shows)
    const looks = id => page.evaluate(id => { const el = document.getElementById('fig-' + id), b = el.querySelector('.xp-body') || el; return [...b.querySelectorAll('svg.xp-svg')].map(s => s.innerHTML).join('') + '|' + [...b.querySelectorAll('.xp-overlay')].map(o => o.innerText).join('') + '|' + [...el.querySelectorAll('figcaption, .xp-show, .xp-stepcap')].map(c => c.textContent).join('|'); }, id);
    for (const pr of presses) {
      const before = await page.evaluate(id => JSON.stringify(window.FIGS.byId[id].state), f.id), seen0 = await looks(f.id);
      if (pr.kind === 'box') {
        const loc = page.locator(`#fig-${f.id} .xp-body .xp-picks .xp-door`).nth(pr.i);
        const already = JSON.parse(pr.set || '{}'), st0 = JSON.parse(before);
        if (Object.keys(already).every(k => String(st0[k]) === String(already[k]))) continue;   // already chosen: no change expected
        await loc.focus().catch(() => {}); await page.keyboard.press('Enter').catch(() => {});
      } else {
        await page.evaluate(([id, name]) => { const fg = window.FIGS.byId[id]; const x = (fg.inputs || []).find(x => x.c.name === name); const b = x && x.w && (x.w.matches('button') ? x.w : x.w.querySelector('button')); if (b) b.click(); else window.FIGS.set(id, name, (fg.state[name] || 0) + 1); }, [f.id, pr.name]);
      }
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const after = await page.evaluate(id => { const el = document.getElementById('fig-' + id), err = el.querySelector('.xp-error:not([hidden])'); return { st: JSON.stringify(window.FIGS.byId[id].state), err: err ? err.textContent : null }; }, f.id);
      if (after.st !== before && await looks(f.id) === seen0) after.st = before;   // a value changed, but nothing on screen did
      if (after.err) say(tag, `figure "${f.id}" broke after pressing ${pr.kind === 'box' ? 'the box “' + pr.label + '”' : 'the button “' + pr.label + '”'}: ${after.err}`);
      else if (after.st === before) say(tag, `figure "${f.id}": pressing ${pr.kind === 'box' ? 'the box “' + pr.label + '” (Enter on its keyboard button)' : 'the button “' + pr.label + '”'} changed nothing`);
      await page.waitForTimeout(40);
      if (n < 52) await snap(`press-${pr.kind}-${String(pr.label).replace(/[^\w.-]+/g, '_').slice(0, 24)}`);
      report(tag, await auditNow(page, f.id), ` (after pressing ${pr.kind === 'box' ? 'the box “' + pr.label + '”' : 'the button “' + pr.label + '”'})`);
    }
    if (presses.length) await page.evaluate(id => { const fg = window.FIGS.byId[id]; Object.keys(fg.defaults).forEach(k => window.FIGS.set(id, k, fg.defaults[k])); }, f.id);
    await sheet(tag, f.id, phone);
    const misses = await page.evaluate(id => window.FIGS.misses(id), f.id);
    if (misses.length && tag === 'light') say('doc', `figure "${f.id}": find('…') matched no line for ${misses.map(m => '“' + m + '”').join(', ')}`);
  }
  // the strips show on a phone (a wide screen pins one copy in the rail instead)
  if (tag === 'phone' && zoom) for (const x of await stageAudit(page)) say('doc', x);
  // round 14: the stage's number boxes are the reader's own values, the stage's control: never folded under "More inputs"
  if (tag === 'phone' && zoom) {
    const folded = await page.evaluate(() => { const st = document.querySelector('main figure.xp[data-stage]'); if (!st) return null; const ins = [...st.querySelectorAll('.xp-number input, input[type=number]')]; return ins.length && ins.every(i => i.closest('details')) ? ins.length : 0; });
    if (folded) say('doc', `the stage's ${folded} number box(es) sit folded under "More inputs": the reader's own value is what the stage is for, so keep it out of more: (cut the answer or the doors first if the phone's first screen gets too tall)`);
  }
  // round 14: a strip (the stage at one idea, on a phone) with an empty band between its parts: the kit leaves the
  // stage's placeholders out of copies, so a band the stage fills with "more pages, if any" is a hole in the strip
  if (tag === 'phone' && zoom) {
    const bands = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('main .xp-strip').forEach(st => {
        const sv = st.querySelector('svg.xp-svg'); if (!sv || !st.getClientRects().length) return;
        const R = sv.getBoundingClientRect(); if (R.height < 80) return;
        const rows = new Array(16).fill(false);
        const mark = r => {
          if (r.width <= 0 || r.height <= 0 || (r.height > 0.6 * R.height && r.width > 0.6 * R.width)) return;
          const a = Math.max(0, Math.floor((r.top - R.top) / R.height * 16)), b = Math.min(15, Math.floor((r.bottom - R.top - 0.01) / R.height * 16));
          for (let y = a; y <= b; y++) rows[y] = true;
        };
        sv.querySelectorAll(':scope > *:not(defs):not(g.xp-fading)').forEach(e => mark(e.getBoundingClientRect()));
        st.querySelectorAll('.xp-overlay > *').forEach(e => { if (e.textContent.trim()) mark(e.getBoundingClientRect()); });
        const lo = rows.indexOf(true), hi = rows.lastIndexOf(true); let run = 0, worst = 0;
        for (let y = lo; y <= hi; y++) { if (!rows[y]) { run++; worst = Math.max(worst, run); } else run = 0; }
        if (lo >= 0 && worst >= 4) out.push(`the strip at “${(st.closest('section.idea') || {}).getAttribute ? st.closest('section.idea').getAttribute('data-idea') : '?'}” has an empty band: ${worst} of 16 rows hold nothing between its parts (copies leave the stage's placeholders out: when fig.copy is true, close the gap or draw what is already there)`);
      });
      return out;
    });
    bands.forEach(x => say('doc', x));
  }
  if (tag === 'dark') for (const x of await darkSideAudit(page)) say('doc', x);
  if (tag === 'light') for (const x of await proseNumberAudit(page)) warn('doc', x);
  // round 13: a placeholder ("comes at step 6") belongs to the stage alone: the strips and the rail copy repeat the
  // scene, and the kit leaves placeholders out of them. CHECK_PLANT_COPYPH=1 puts one back in the first copy.
  if (tag === 'phone' || tag === 'dark') {
    const cp = await page.evaluate(plant => {
      if (plant) { const sv = document.querySelector('main .xp-strip svg.xp-svg, .z-mini-stage svg.xp-svg'); if (sv) sv.insertAdjacentHTML('beforeend', '<rect class="xp-shape xp-box xp-ph" x="4" y="4" width="90" height="24" stroke-dasharray="5 4"></rect>'); }
      return [...document.querySelectorAll('.xp-strip .xp-ph, .z-mini-stage .xp-ph')].filter(e => +(e.getAttribute('opacity') ?? 1) > 0.05).map(e => e.closest('.z-mini-stage') ? 'the rail copy' : 'the strip of “' + ((e.closest('section.idea') || {}).getAttribute ? e.closest('section.idea').getAttribute('data-idea') : '?') + '”');
    }, !!process.env.CHECK_PLANT_COPYPH);
    if (cp.length) say('doc', `a placeholder shows in ${[...new Set(cp)].slice(0, 3).join(', ')} (a copy of the stage repeats the scene, not its "comes later" notes: draw placeholders with placeholder: true, which the kit leaves out of copies and paper)`);
  }
  // CHECK_PLANT_EXAMPLE=1 puts each number check's own answer in its box's example (the round 6 fault) to prove the rule fires
  if (tag === 'light' && process.env.CHECK_PLANT_EXAMPLE) await page.evaluate(() => document.querySelectorAll('main .t-check[data-kind="num"]').forEach(box => { try { const decl = JSON.parse(box.getAttribute('data-decl')); const v = {}; decl.vars.forEach(x => { v[x.name] = x.def; }); const a = window.DocExpr.evaluate(box.getAttribute('data-answer'), window.DocExpr.scopeFor(decl, v)); const i = box.querySelector('.t-answer input'); if (i && typeof a === 'number') i.placeholder = 'A number, like ' + a.toLocaleString('en-US'); } catch (e) {} }));
  if (tag === 'light') for (const x of await checkAnswerAudit(page)) say('doc', x);
  if (SELF && tag === 'light') {
    // everything open, so the planted faults land on drawn diagrams and listings; each stepped figure back at its
    // first step, where its listings have lit lines
    await page.evaluate(() => { if (window.ZOOM && ZOOM.setLevel) ZOOM.setLevel(3); (window.FIGS ? FIGS.figs : []).forEach(f => { const st = f.def.controls.find(c => c.kind === 'steps'); if (st) FIGS.set(f.id, st.name, 0); }); });
    await settle(page, 1500);
    await page.evaluate(() => {
      const pre = [...document.querySelectorAll('.xp-code:not([hidden]) .xp-pre')].find(p => p.querySelector('.ln.on') && p.getClientRects().length);
      if (pre) { pre.style.maxHeight = '40px'; const lit = pre.querySelector('.ln.on'); const at = lit.getBoundingClientRect().top - pre.getBoundingClientRect().top + pre.scrollTop; pre.scrollTop = at > 60 ? 0 : pre.scrollHeight; }
      // a diagram drawn as a speck (a planted one: the kit redraws its own diagrams at full size)
      const sp = document.createElement('div'); sp.className = 'mermaid'; sp.innerHTML = '<svg viewBox="0 0 10 10" style="width:16px;height:16px"><rect width="10" height="10"/></svg>'; (document.querySelector('main section.idea .idea-body') || document.querySelector('main')).appendChild(sp);
      const cap = [...document.querySelectorAll('.xp-stepcap')].find(c => c.getClientRects().length); if (cap) cap.appendChild(document.createTextNode(' **raw**'));
      const st = document.createElement('style'); st.textContent = '@media print { .z-bar { display: flex !important; } }'; document.head.appendChild(st);
      // a readout too wide for its card, and raw TeX outside the main text
      // its own readout row: the figure redraws its readouts and would wipe a planted text
      let dd = null;
      { const fg = [...document.querySelectorAll('main figure.xp')].find(x => x.getClientRects().length); if (fg) { const sh = document.createElement('div'); sh.className = 'xp-show'; sh.innerHTML = '<div><dt>planted</dt><dd></dd></div>'; fg.appendChild(sh); dd = sh.querySelector('dd'); } }
      if (dd) { dd.style.whiteSpace = 'nowrap'; dd.textContent = 'PLANTED_READOUT_' + 'X'.repeat(160); }
      const foot = document.createElement('p'); foot.textContent = 'Same equations as Q3, with \\Delta t = 1'; document.body.appendChild(foot);
      // a label laid across a drawn line or box edge
      const stg = [...document.querySelectorAll('main figure .xp-stage')].find(s => s.getClientRects().length && s.querySelector('line.xp-line, .xp-arrow line, rect.xp-shape'));
      if (stg) {
        const ln = stg.querySelector('line.xp-line, .xp-arrow line, rect.xp-shape'), b = ln.getBoundingClientRect(), o = stg.getBoundingClientRect();
        const d = document.createElement('div'); d.textContent = 'planted label';
        Object.assign(d.style, { left: (b.left - o.left + b.width / 2) + 'px', top: (b.top - o.top + b.height / 2) + 'px', transform: 'translate(-50%,-50%)' });
        stg.querySelector('.xp-overlay').appendChild(d);
      }
    });
    if (process.env.CHECK_DEBUG) console.log('planted', await page.evaluate(() => { const d = [...document.querySelectorAll('dd')].find(x => /PLANTED/.test(x.textContent)); if (!d) return 'none'; const f = d.closest('figure'); const r = d.getBoundingClientRect(), fr = f && f.getBoundingClientRect(); return JSON.stringify({ r: [r.left, r.right, r.width], f: fr && [fr.left, fr.right], vis: d.checkVisibility(), skip: !!d.closest('script,style,template,pre,code,.xp-pre,.katex-mathml,.xp-frames,textarea,[hidden],.z-bar,.xp-doors,title,.mermaid,.xp-fallback'), fid: f && f.id }); }));
    report(tag, await auditNow(page, null), ' (self-test)');
    const selfText = await page.evaluate(TEXT_AUDIT, { focus: null });
    if (process.env.CHECK_DEBUG) console.log('selftext', JSON.stringify(selfText).slice(0, 600));
    selfText.forEach(x => say(tag, x + ' (self-test)'));
  }
  const audit = await page.evaluate(FIGURE_AUDIT);
  const rawFinds = await page.evaluate(RAW_SCAN);
  // CHECK_PLANT_SWIPE=1 takes away the swipe line under wide diagrams and tables (the round 6 and 7 faults) to prove the rules fire
  if (process.env.CHECK_PLANT_SWIPE) await page.evaluate(() => document.querySelectorAll('.z-swipe').forEach(e => e.remove()));
  // CHECK_PLANT_WRAP=1 brings back the round 8 phone code wrap (the round 9 fault) to prove the code-wrap rule fires
  if (process.env.CHECK_PLANT_WRAP) await page.evaluate(() => { const st = document.createElement('style'); st.textContent = 'main pre, main pre > code, .ln .tx { white-space: pre-wrap !important; overflow-wrap: anywhere !important; } .ln { width: auto !important; grid-template-columns: 3.4em minmax(0,1fr) !important; }'; document.head.appendChild(st); });
  const r = await page.evaluate(() => {
    const main = document.querySelector('main');
    const W = document.documentElement.clientWidth;
    const wideFigs = [...main.querySelectorAll('figure > svg, .z-map svg, figure.xp')].filter(s => !s.closest('.z-svg-scroll') && s.getBoundingClientRect().right > W + 1).map(s => (s.closest('figure') && (s.closest('figure').querySelector('.xp-title, figcaption') || {}).textContent || s.getAttribute('aria-label') || 'a figure').trim().slice(0, 40));
    const wideMath = [...main.querySelectorAll('.katex-display')].filter(k => k.getClientRects().length && (k.classList.contains('z-wide') || k.scrollWidth > k.clientWidth + 2)).map(k => (k.querySelector('annotation') || k).textContent.trim().slice(0, 50));
    // a diagram wider than its box on a phone must say it scrolls (the kit adds a swipe line; a figure cut with no cue fails)
    const unCued = innerWidth < 720 ? [...main.querySelectorAll('.mermaid')].filter(m => { if (!m.getClientRects().length) return false; const sv = m.querySelector('svg'); if (!sv) return false; const over = sv.getBoundingClientRect().width > m.clientWidth + 4; let nx = m.nextElementSibling; if (nx && nx.classList.contains('z-mm-paper')) nx = nx.nextElementSibling; const cue = nx && nx.matches('.z-swipe:not([hidden])'); return over && !cue; }).map(m => (m.getAttribute('data-src') || '').split('\n').slice(0, 2).join(' ').slice(0, 50)) : [];
    // a table wider than its box on a phone hides columns: it needs the kit's swipe line under it (round 7)
    const wideTables = innerWidth < 720 ? [...main.querySelectorAll('.table')].filter(b => { const t = b.querySelector('table'); if (!t || !b.getClientRects().length || b.closest('details:not([open]), [hidden]')) return false; const cue = b.nextElementSibling && b.nextElementSibling.matches('.z-swipe:not([hidden])'); return t.scrollWidth > b.clientWidth + 2 && !cue; }).map(b => ({ head: [...b.querySelectorAll('th')].map(h => h.textContent.trim()).join(' | ').slice(0, 50), w: b.querySelector('table').scrollWidth, box: b.clientWidth })) : [];
    const specks = [...main.querySelectorAll('.mermaid')].filter(m => m.getClientRects().length && m.querySelector('svg') && m.querySelector('svg').getBoundingClientRect().width < 80).length;
    return {
      wideFigs, wideMath, specks, unCued, wideTables,
      sideways: document.documentElement.scrollWidth - W,
      missingCode: [...document.querySelectorAll('.z-code-missing, .xp-gone')].map(e => e.getAttribute('data-file') || e.closest('.xp-code')?.querySelector('.xp-codehead span')?.textContent),
      notes: [...document.querySelectorAll('[data-note]')].map(e => e.getAttribute('data-note')).concat(window.DOC_NOTES || []),
      undefinedTerms: [...document.querySelectorAll('dfn.z-term.nodef')].map(e => e.textContent),
      // round 16: [[arm|arms]] shows the singular where the link names the plural ("two arm"): shown and entry swapped
      termSwap: [...new Set([...document.querySelectorAll('dfn.z-term')].filter(e => !e.closest('template')).map(e => { const sh = e.textContent.trim().toLowerCase(), k = (e.getAttribute('data-term') || '').toLowerCase(); return sh && k && sh !== k && (k === sh + 's' || k === sh + 'es' || (sh.endsWith('y') && k === sh.slice(0, -1) + 'ies')) ? `[[${e.textContent.trim()}|${k}]]` : null; }).filter(Boolean))],
      // round 8: every glossary word is also a tap definition where it is used: an entry no [[word]] points at
      // round 9: a mark the reader must open something extra to see (an "another way" block, a fold, a check's
      // answer) does not count: "self-host" was marked only inside a hidden block
      unmarked: (() => { const keys = [...document.querySelectorAll('dfn.z-term')].filter(d => !d.closest('.t-alt, .t-alt-src, template')).map(d => (d.getAttribute('data-term') || '').toLowerCase()); const hits = k => keys.some(d => d === k || d.replace(/s$/, '') === k || d.replace(/es$/, '') === k || d + 's' === k); return [...document.querySelectorAll('.z-terms li > strong:first-child')].map(s => s.textContent.trim()).filter(t => t && !hits(t.toLowerCase())); })(),
      sigOnly: [...document.querySelectorAll('.z-code[data-sig-only]')].map(e => (e.querySelector('figcaption span') || {}).textContent || e.getAttribute('data-file')),
      // a code or text block on a phone that wraps more than a third of its lines (long comments, padded columns)
      wraps: innerWidth < 720 ? [...main.querySelectorAll('pre')].filter(p => p.getClientRects().length && !p.closest('details:not([open]), [hidden], .t-work')).map(p => {
        const cs = getComputedStyle(p); if (!/pre-wrap|break-spaces/.test(cs.whiteSpace)) return null;
        const lines = p.textContent.replace(/\n+$/, '').split('\n'); if (lines.length < 2) return null;
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5, inner = p.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        const vis = Math.round(inner / lh), extra = vis - lines.length;
        const cv = document.createElement('canvas').getContext('2d'); cv.font = cs.font; const cpl = Math.floor((p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / (cv.measureText('0').width || 8));
        const wrapped = lines.filter(l => l.length > cpl).length;
        return wrapped > lines.length / 3 && extra > 0 ? { first: lines[0].trim().slice(0, 40), wrapped, n: lines.length, cpl } : null;
      }).filter(Boolean) : [],
      // round 9: a code line that wraps on a phone inside brackets or right after an operator ("Float64Array(N" then
      // "* N);") reads as two lines of code. The kit scrolls code sideways on a phone, so this fails.
      codeWraps: innerWidth < 720 ? (() => {
        const out = [], r = document.createRange();
        [...main.querySelectorAll('pre')].filter(p => p.getClientRects().length && !p.closest('details:not([open]), [hidden], .t-work')).forEach(p => {
          const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.no, .copy, .gutter, button') ? 2 : 1 });
          let n, line = '', top = null, row = null, cnt = 0;
          while ((n = w.nextNode()) && cnt < 2) {
            const rw = n.parentElement.closest('.ln'); if (rw !== row) { row = rw; line = ''; top = null; }
            for (let i = 0; i < n.data.length; i++) {
              const ch = n.data[i];
              if (ch === '\n') { line = ''; top = null; continue; }
              if (!ch.trim()) { line += ch; continue; }
              r.setStart(n, i); r.setEnd(n, i + 1); const rc = r.getClientRects()[0];
              if (rc && top != null && rc.top > top + rc.height * 0.5) {
                const before = line.trimEnd(), depth = [...before].reduce((d, c) => d + ('([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0), 0);
                if (depth > 0 || /[-+*/%=<>&|^!~?:,.]$/.test(before)) { out.push(before.slice(-28) + ' ⏎ ' + n.data.slice(i, i + 12).split('\n')[0]); cnt++; }
              }
              if (rc) top = rc.top;
              line += ch;
            }
          }
        });
        return out.slice(0, 6);
      })() : [],
      katexErrors: document.querySelectorAll('.katex-error').length,
      ideas: document.querySelectorAll('.idea').length,
      gistless: [...document.querySelectorAll('.idea')].filter(s => !s.querySelector('.gist')).map(s => s.querySelector('h2').textContent.trim()),
      doors: document.querySelectorAll('.z-map a.door').length, stage: !!(window.FIGS && window.FIGS.stage),
      noFallback: [...document.querySelectorAll('figure.xp script[type="text/x-figure"]')].filter(s => !/^\s*fallback\s*:/m.test(s.textContent)).map(s => s.closest('figure').getAttribute('data-fig'))
    };
  });
  if (errors.length) say(tag, 'console errors: ' + [...new Set(errors)].join(' | '));
  rawFinds.forEach(x => say(tag, 'raw math or a placeholder left as text: ' + x));
  if (r.specks) say(tag, `${r.specks} diagram(s) drawn under 80px wide`);
  (r.unCued || []).forEach(x => say(tag, `a diagram is wider than the phone and cut, with no swipe line under it: "${x}" (shorten its labels so it fits, or let the kit add the swipe line)`));
  (r.wideTables || []).forEach(x => say(tag, `a table is ${x.w}px wide in a ${x.box}px box and hides columns, with no swipe line under it: "${x.head}" (keep phone tables to 2 or 3 short columns, put sources as numbers, or let the kit add the swipe line)`));
  if (phone && r.sideways > 0) say(tag, `the page scrolls sideways by ${r.sideways}px`);
  if (phone) (r.codeWraps || []).forEach(x => say(tag, `a code line wraps on a phone inside brackets or after an operator ("${x}"): a wrapped line reads as a new line of code; keep code in a plain fence or code panel (the kit scrolls code sideways on a phone) and break long lines yourself where a reader would`));
  if (tag === 'phone') (r.wraps || []).forEach(x => warn(tag, `a code block wraps ${x.wrapped} of its ${x.n} lines on a phone ("${x.first}"): a phone shows about ${x.cpl} characters a line; put comments on their own lines and keep column output under ${x.cpl} characters`));
  if (phone && r.wideFigs.length) say(tag, `figure(s) wider than the screen: ${r.wideFigs.join("; ")} (give the svg a viewBox and no width)`);
  if (phone && zoom) r.wideMath.forEach(m => say(tag, `a formula is wider than the phone screen: ${m} … (break it over two lines with \\begin{aligned} … \\\\ … \\end{aligned})`));
  if (phone && audit.tiny) say(tag, `${audit.tiny} figure label(s) render under 9px tall: draw the figure narrower or the text bigger`);
  // empty space is judged at each figure's busiest state: a figure that adds parts step by step passes if
  // some step fills it. The stage's first step is the first screen's picture: it must show the whole shape.
  if (process.env.CHECK_DEBUG) console.log(tag, JSON.stringify(fillMax));
  for (const k in fillMax) {
    const m = fillMax[k];
    if (m.used < 0.6) say(tag, `empty space in ${k}: even at its busiest state only ${Math.round(m.used * 100)}% of its height has anything in it (draw to the edges of the scale with fig.view({ fit }), or lower its height:; a label above a bar still needs about 24px)`);
    else if (m.stage && m.steps && m.steps.length > 1 && (() => {
      // leave the door buttons out when the drawing has marks of its own; when the doors are the drawing, keep them
      // round 15: when the doors are the scene (links end on them at some step), they count as drawn
      // round 16: a chart's axes count as drawn; the phone takes the wide screen's verdict (the same picture judged
      // twice must not pass on one screen and fail on the other)
      const nd = !m.steps.some(x => x[3]) && Math.max(...m.steps.map(x => x[1])) >= 0.08, ink = m.steps.map(x => (nd ? x[1] : x[0]) + (x[4] || 0));
      m.f1 = ink[0]; m.fx = Math.max(...ink);
      const thin = m.f1 < 0.5 * m.fx;
      if (!phone) { if (!(thinWide[k] && thinWide[k].thin)) thinWide[k] = { thin, f1: m.f1, fx: m.fx }; return thin; }
      if (thinWide[k]) { if (thinWide[k].thin) { m.f1 = thinWide[k].f1; m.fx = thinWide[k].fx; } return thinWide[k].thin; }
      return thin;
    })()) say(tag, `the stage's first step is a thin picture in ${k}: it draws on ${Math.round(m.f1 * 100)}% of the drawing, its busiest step on ${Math.round(m.fx * 100)}% (step 1 is the first screen: draw every part from step 1 and light each part at its step)`);
    // round 8: an empty band across step 1 (3 or more rows of 16 with nothing in them, between parts) that a later
    // step fills: the first screen looks half loaded. Fill it at step 1 (a container, real output) or close it up.
    // (its own rule, not behind the thin-picture one: a stage can be both, and the band is the part to fix)
    // round 10: on every stepped figure, not only the stage (the TCP figure opened with two empty rows)
    if (m.steps && m.steps.length > 1 && m.steps[0][2]) {
      const r1 = new Set(m.steps[0][2]), later = new Set([].concat(...m.steps.slice(1).map(x => x[2] || [])));
      const lo = Math.min(...r1), hi = Math.max(...r1); let run = [], bad = null;
      for (let y = lo; y <= hi + 1 && !bad; y++) { if (y <= hi && !r1.has(y)) run.push(y); else { if (run.length >= 3 && run.filter(z => later.has(z)).length >= 2) bad = run.slice(); run = []; } }
      if (bad) say(tag, `${m.stage ? "the stage's first step" : 'step 1'} has an empty band in ${k}: ${bad.length} of 16 rows (${Math.round(bad.length / 16 * 100)}% of its height) hold nothing at step 1 and fill in later (step 1 is the first screen: show what is already there, such as the whole as one segment or a startup line; or draw a short dashed placeholder with a label saying what comes; a plain empty outline looks like a blank input; or leave the band out until its step)`);
    }
  }
  if (tag === 'light') {
    if (r.missingCode.length) say('doc', 'code that could not be read from the repo: ' + r.missingCode.join(', '));
    if (r.notes.length) say('doc', 'broken blocks: ' + [...new Set(r.notes)].join(' | '));
    if (r.undefinedTerms.length) say('doc', 'words marked [[…]] with no :::terms entry: ' + r.undefinedTerms.join(', '));
    if (r.termSwap && r.termSwap.length) warn('doc', `a [[shown|entry]] link shows the singular of a plural entry: ${r.termSwap.slice(0, 4).join(', ')} (the shown words come first: write [[arms|arm]] to show "arms" and link the entry "arm")`);
    if (r.unmarked.length) say('doc', `glossary words with no tap definition in the text: ${r.unmarked.join(', ')} (mark the first use of each as [[word]], so the reader can tap it where it is used)`);
    r.sigOnly.forEach(x => warn('doc', `the code panel "${x}" shows only the function's first line and parameters, none of its body: start it inside the body with from='text', or raise max=`));
    if (r.katexErrors) say('doc', `${r.katexErrors} formula(s) KaTeX could not read (shown in red)`);
    if (r.gistless.length) say('doc', 'ideas with no gist sentence under the heading: ' + r.gistless.join(' | '));
    if (r.noFallback.length) say('doc', 'figures with no fallback: line (what the page shows without its script): ' + r.noFallback.join(', '));
    console.log(`ideas: ${r.ideas}, figures: ${figIds.length}, map: ${r.stage ? 'the stage' : r.doors ? r.doors + ' doors' : 'none (the overview is the list alone)'}`);
    // Paper: a real PDF, and what the print rules leave showing.
    await page.pdf({ path: path.join(out, 'print.pdf'), format: 'A4', printBackground: true }).catch(e => say('doc', 'no PDF could be made: ' + e.message));
    await page.emulateMedia({ media: 'print' });
    if (process.env.CHECK_PLANT_PRINT) await page.evaluate(() => { window.__plantPrint = 1; });
    const pr = await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeprint'));
      const shown = e => e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
      const left = ['.z-sheet', '.z-bar', '.z-mini', 'az-annotate', '.z-btn', '.xp-controls', '.xp-stepbar', '.t-work', '.copy', '.t-gut'].filter(s => [...document.querySelectorAll(s)].some(shown));
      const c = document.querySelector('main').cloneNode(true); c.querySelectorAll('pre, code, script, style, template').forEach(e => e.remove());
      const stars = /\*\*[^*\n]{2,60}\*\*/.test([...document.querySelectorAll('main .xp-frames, main .xp-fallback:not([hidden])')].map(e => e.textContent).join(' '));
      // the printed stage: nothing lit, and the caption under its picture names only parts on paper (a word some
      // step's labels use, other than a door name, must be among the printed picture's labels)
      // CHECK_PLANT_PRINT=1: light a printed box and name a part of another step under the picture (the round 6 fault)
      if (window.__plantPrint) document.querySelectorAll('main .xp-frames[data-vocab]').forEach(fr => { const b = fr.querySelector('rect.xp-box'); if (b) b.classList.add('on'); const sh = JSON.parse(fr.dataset.shown); const w = JSON.parse(fr.dataset.vocab).find(x => x && /\s/.test(x) && !sh.includes(x)) || 'planted part'; fr.dataset.vocab = JSON.stringify(JSON.parse(fr.dataset.vocab).concat([w])); const c = fr.querySelector('.xp-framecap'); if (c) c.append(' and the ' + w); });
      const litP = [...document.querySelectorAll('main figure.is-stage .xp-frames')].some(fr => fr.querySelector('rect.xp-box.on, .xp-boxlab.on'));
      const capMiss = [];
      document.querySelectorAll('main .xp-frames[data-vocab]').forEach(fr => {
        const vocab = JSON.parse(fr.dataset.vocab || '[]'), shownW = new Set(JSON.parse(fr.dataset.shown || '[]'));
        const cap = fr.querySelector('.xp-framecap'); if (!cap) return;
        const c2 = cap.cloneNode(true); c2.querySelectorAll('span:first-child, strong, b').forEach(e => e.remove());
        const ct = ' ' + c2.textContent.toLowerCase().replace(/\s+/g, ' ') + ' ';
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // round 15: a one-word label that is a common word in its plain sense ("settled", "cheapest", "done") is not a
        // part's name: a caption may use the word. Multi-word labels and one-word nouns ("robot", "queue") still count.
        const PLAIN = /^(and|the|for|but|not|yes|all|any|new|old|now|then|than|done|best|worst|next|last|first|true|false|more|less|most|least|cost|per|via|out|off|on|in|up|down|left|right|start|end|open|closed|final|here|there|before|after|again|only)$/;
        const nameLike = p => /\s/.test(p) || (!PLAIN.test(p) && !/^[a-z]+(ed|est|ly)$/.test(p));
        const miss = vocab.filter(p => p.length > 2 && nameLike(p) && !shownW.has(p) && ![...shownW].some(s => s.includes(p)) && new RegExp('(^|[^a-z0-9])' + esc(p) + '($|[^a-z0-9])').test(ct));
        if (miss.length) capMiss.push(`step ${fr.dataset.step}, print-step: ${fr.dataset.step}: ${miss.slice(0, 4).join(', ')}`);
      });
      // round 11: the printed panels get the screen's label rule: no two words on paper sit on each other (the
      // resample figure printed "0" over "0" when its panels were shorter than the figure)
      const panelHits = [];
      document.querySelectorAll('main .xp-frames .xp-frame > .xp-stage').forEach((st, k) => {
        if (!st.getClientRects().length) return;
        const f = st.closest('figure'), nm = ((f && f.querySelector('.xp-title')) || {}).textContent || (f && f.getAttribute('data-fig')) || 'a figure';
        const ext = e => { const rg = document.createRange(); rg.selectNodeContents(e); const r = rg.getBoundingClientRect(); return r.width ? r : e.getBoundingClientRect(); };
        const tb = [...st.querySelectorAll('svg text, .xp-overlay > div')].filter(e => (e.textContent || '').trim() && getComputedStyle(e).display !== 'none').map(e => ({ t: e.textContent.trim().slice(0, 20), r: ext(e.classList.contains('xp-boxlab') ? (e.querySelector('.t') || e) : e) }));
        for (let a = 0; a < tb.length; a++) for (let b = a + 1; b < tb.length; b++) { const A = tb[a].r, B = tb[b].r; if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 2) panelHits.push(`"${nm.trim().slice(0, 40)}": "${tb[a].t}" and "${tb[b].t}"`); }
      });
      window.dispatchEvent(new Event('afterprint'));
      return { left, stars, litP, capMiss, panelHits: [...new Set(panelHits)] };
    });
    await page.emulateMedia({ media: 'screen' });
    // round 10: paper as a reader prints it, from the level the doc opens at: every level open, no "Show …" line
    // (it points at nothing on paper), and every table the Everything level shows is on paper too.
    // CHECK_PLANT_PRINTCUE=1 brings back the round 10 fault (the cue on paper, the tables left off) to prove the rule fires.
    {
      // a fresh browser: the level this view chose is saved in its own storage, and paper starts where a new reader does
      const pctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      await pctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
      const pp = await pctx.newPage();
      try {
        await pp.goto(url, { waitUntil: 'load' }); await settle(pp, 1500);
        if (process.env.CHECK_PLANT_BLANK) await pp.addStyleTag({ content: '@media print { main figure.xp, main .z-pbreak, main .xp-code, main .z-steps { break-inside: avoid !important; } }' });
        if (process.env.CHECK_PLANT_PRINTCUE) await pp.addStyleTag({ content: '@media print { html.z-ready.z-outline body main.plain > p.z-ol-more { display: block !important; } html.z-ready.z-outline body main.plain > .table.table { display: none !important; } }' });
        await pp.emulateMedia({ media: 'print' });
        const onPaper = await pp.evaluate(() => {
          window.dispatchEvent(new Event('beforeprint'));
          const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
          const cues = [...document.querySelectorAll('main button, main p, main a')].filter(e => shown(e) && /^Show \d+ (figure|table|check)/.test(e.textContent.trim())).map(e => e.textContent.trim());
          const tabs = [...document.querySelectorAll('main table')].map((t, i) => shown(t) ? i : -1).filter(i => i >= 0);
          window.dispatchEvent(new Event('afterprint'));
          return { cues: [...new Set(cues)], tabs };
        });
        await pp.pdf({ path: path.join(out, 'print-opening.pdf'), format: 'Letter', printBackground: true }).catch(() => {});
        await pp.emulateMedia({ media: 'screen' });
        const all = await pp.evaluate(async () => {
          if (window.ZOOM && ZOOM.setLevel) ZOOM.setLevel(ZOOM.isZoom ? 3 : 2);
          await new Promise(r => setTimeout(r, 500));
          return [...document.querySelectorAll('main table')].map((t, i) => t.getClientRects().length ? [i, (t.querySelector('th, td') || t).textContent.trim().slice(0, 40)] : null).filter(Boolean);
        });
        // round 11: no printed page but the last is mostly blank (a tall block that will not break pushed to the next
        // page), and the print has no "drag / tap / click" instruction left (a warning: a drawing may name a click)
        // CHECK_PLANT_BLANK=1 keeps every figure and tall block whole on paper again (the round 11 fault)
        try {
          const tails = pdfBlankTails(path.join(out, 'print-opening.pdf'));
          tails.slice(0, -1).forEach((v, i) => { if (v > 50) say('doc', `printed page ${i + 1} is ${v}% blank at its foot: a block that does not fit moved whole to the next page (let it break: a figure of many panels breaks between rows, a block taller than half a page between its lines; or move it)`); });
          // (round 12: the words on paper are checked by the paper pass, against the screen, from a dark and a light screen)
        } catch (e) {}
        let pdfCue = [];
        try { pdfCue = (execFileSync('pdftotext', ['-layout', path.join(out, 'print-opening.pdf'), '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).match(/Show \d+ (figures?|tables?|checks?)[^\n]*/g) || []); } catch (e) {}
        const cueAll = [...new Set(onPaper.cues.concat(pdfCue.map(x => x.trim())))];
        if (cueAll.length) say('doc', `print shows a "Show …" line that does nothing on paper: ${cueAll.slice(0, 3).map(x => '“' + x + '”').join(', ')} (paper opens every level; the kit hides these lines in print)`);
        const lost = all.filter(([i]) => !onPaper.tabs.includes(i));
        if (lost.length) say('doc', `print leaves out ${lost.length} table(s) the Everything level shows: ${lost.slice(0, 3).map(([, t]) => '“' + t + '”').join(', ')} (paper must hold every level)`);
      } finally { await pctx.close(); }
    }
    // round 12: paper against the screen, printed from a dark screen and from a light one. Paper must hold every
    // sentence the screen shows (only a sentence marked {try: …} and the kit's own hints may be left off), use no
    // control on paper, print no empty placeholder or button outline, and print dark ink on white in both schemes.
    // CHECK_PLANT_PAPER=1 plants each fault once (a real sentence hidden, a "Tap the box" line, a placeholder, pale ink).
    await paperPass();
    await directPrintPass();
    if (pr.left.length) say('doc', 'print still shows: ' + pr.left.join(', '));
    if (pr.stars) say('doc', 'print shows raw ** marks');
    if (pr.litP) say('doc', 'print lights a box on the stage: paper shows every part unlit');
    (pr.panelHits || []).forEach(x => say('doc', `labels overlap in a printed panel of ${x} (paper draws each step as its own panel: give the panel's parts the same room as on screen)`));
    pr.capMiss.forEach(x => say('doc', `the printed stage's caption names parts that are not in the printed picture (${x}): choose the print step with print-step: N, or draw those parts at that step`));
  }
  // round 19: a value shown with |frac that is no fraction (denominator over 1000) shows as a decimal: say so once
  if (tag === 'light') { const fb = await page.evaluate(() => (window.XP_FRAC_FALLBACK || []).slice(0, 4)).catch(() => []); if (fb.length) warn('doc', `a value shown as a fraction (|frac) is no fraction with a denominator up to 1000, so it shows as a decimal: ${fb.map(v => +v.toPrecision(5)).join(', ')} (show it with |3, or make the check grade the decimal)`); }
  await ctx.close();
}
// The comment layer, shown: on a doc with saved threads, tap a mark at 1440 and on a phone; a card (or the
// phone's sheet) must paint on screen. The full-page pictures above hide this layer, so this is its own pass.
// CHECK_PLANT_COMMENT=1 plants the round 4 fault (the card column clipped to nothing) to prove the rule fires.
async function commentPass() {
  for (const [tag, viewport, touch] of [['comments-1440', { width: 1440, height: 900 }, false], ['comments-phone', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport, colorScheme: 'dark', reducedMotion: 'reduce', hasTouch: touch, isMobile: touch });
    await ctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'load' }); await settle(page, 1800);
    const find = () => page.evaluate(() => { const m = [...document.querySelectorAll('mark.az-hl')].find(x => x.checkVisibility() && !x.closest('details:not([open])') && x.getClientRects()[0]); if (!m) return null; const r = m.getClientRects()[0]; return { x: r.left + Math.min(r.width / 2, 30), y: r.top + r.height / 2, t: m.textContent.slice(0, 30) }; });
    let at = await find();
    // round 9: a thread inside a part folded at the opening level shows once the reader opens every level
    if (!at && await page.evaluate(() => !!document.querySelector('mark.az-hl'))) {
      await page.evaluate(() => { const b = [...document.querySelectorAll('.z-seg-b[data-level]')].pop(); if (b) b.click(); }); await settle(page, 700, 150); at = await find();
    }
    if (!at) { await ctx.close(); return; }   // no saved threads on this doc
    if (process.env.CHECK_PLANT_COMMENT) await page.evaluate(() => { const st = document.createElement('style'); st.textContent = '.rail{clip-path:inset(64px -60px -60px -60px)!important}'; document.querySelector('az-annotate').shadowRoot.appendChild(st); });
    await page.evaluate(() => { const m = [...document.querySelectorAll('mark.az-hl')].find(x => x.checkVisibility() && !x.closest('details:not([open])') && x.getClientRects()[0]); m.scrollIntoView({ block: 'center' }); });
    await settle(page, 500, 120); at = await find();
    if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
    await settle(page, 900, 150);
    const shown = await page.evaluate(() => {
      const sr = document.querySelector('az-annotate').shadowRoot;
      return [...sr.querySelectorAll('.card, .panel')].filter(c => { const r = c.getBoundingClientRect(); if (r.width < 40 || r.height < 40 || r.bottom < 40 || r.top > innerHeight - 40 || r.left > innerWidth - 40 || r.right < 40) return false; const y = Math.max(r.top, 0) + Math.min(r.bottom, innerHeight) >> 1, x = Math.max(r.left, 0) + Math.min(r.right, innerWidth) >> 1; const h = sr.elementFromPoint(x, y); return !!(h && c.contains(h)); }).length;
    });
    await page.screenshot({ path: path.join(out, `${tag}-tapped.png`) });
    if (!shown) say(tag, `a tap on the comment mark "${at.t}…" shows no card or sheet on screen (the comment layer is laid out but does not paint)`);
    // round 9: an open card whose answer runs past its box must say so ("See more" and a faded edge)
    await settle(page, 600, 150);
    if (process.env.CHECK_PLANT_SEEMORE) await page.evaluate(() => { const st = document.createElement('style'); st.textContent = '.card.overflowing .seemore{display:none!important}'; document.querySelector('az-annotate').shadowRoot.appendChild(st); });
    const hid = await page.evaluate(() => {
      const sr = document.querySelector('az-annotate').shadowRoot;
      return [...sr.querySelectorAll('.card.on, .card.lifted, .card.sheet')].map(c => { const sc = c.querySelector('.scroll'), sm = c.querySelector('.seemore'); if (!sc || sc.scrollHeight - sc.clientHeight - sc.scrollTop <= 8) return null; return sm && getComputedStyle(sm).display !== 'none' ? null : Math.round(sc.scrollHeight - sc.clientHeight); }).filter(x => x != null);
    });
    hid.forEach(px => say(tag, `an open comment card hides the last ${px}px of its answer with no "See more" (the reader cannot tell it scrolls)`));
    await ctx.close();
  }
}
await commentPass();
// The stage in motion: film each step change mid-move at 1440 (motion on). A mark that sits still from one
// step to the next must not travel in between (two places trading bodies). CHECK_PLANT_SWAP=1 brings back
// the round 6 matching (marks paired by draw order) to prove the rule fires.
// round 10: at 1440 and on a phone; a word that shows in two places at once mid-move fails too.
// CHECK_PLANT_DUPLABEL=1 brings back the round 9 label fade (a moved label fades out and in) to prove that rule fires.
async function motionPass(phone) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!phone, hasTouch: !!phone, colorScheme: 'dark', reducedMotion: 'no-preference' });
  await ctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  if (process.env.CHECK_PLANT_SWAP) await ctx.addInitScript(() => { window.XP_LEGACY_TWEEN = 1; });
  if (process.env.CHECK_PLANT_DUPLABEL) await ctx.addInitScript(() => { window.XP_LABEL_FADE = 1; });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load' }); await settle(page, 1500);
  const found = await page.evaluate(MOTION_AUDIT, { midMs: 150, settleMs: 700 }).catch(e => ['the motion pass could not run: ' + e.message]);
  [...new Set(found)].slice(0, 6).forEach(x => say('motion' + (phone ? ' (phone)' : ''), x + (/two places at once/.test(x) ? '' : ' (give the mark a key: so it is matched by name, or draw it in the same place at both steps)')));
  await ctx.close();
}
if (!process.env.CHECK_QUICK || process.env.CHECK_PLANT_SWAP || process.env.CHECK_PLANT_DUPLABEL) { await motionPass(false); await motionPass(true); }
// Live code: a #name panel must show where the name is defined, never a call site. The self-test plants a
// TypeScript class whose method is called before it is defined, and a name that is only called.
if (SELF) {
  const R = createRequire(import.meta.url)(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'render-doc.js'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-code-'));
  fs.writeFileSync(path.join(dir, 'planted.ts'), [
    'export class Client {', '  async run(schema: string): Promise<string> {', '    const p = this.buildPrompt(schema);', '    return onlyCalled(p);', '  }', '',
    '  private buildPrompt(', '    schema: string,', '  ): string {', '    return `rules: ${schema}`;', '  }', '}', ''].join('\n'));
  const def = R.readCode(dir, 'planted.ts#buildPrompt'), used = R.readCode(dir, 'planted.ts#onlyCalled');
  if (def.error || def.a !== 7) problems.push(`SELF: the live-code reader shows line ${def.a || '?'} for planted.ts#buildPrompt, not its definition at line 7 (${def.error || def.code.split('\n')[0]})`);
  if (used.error) say('doc', `code that could not be read: planted.ts#onlyCalled (${used.error})`);
  fs.rmSync(dir, { recursive: true, force: true });
}
await browser.close();
console.log(`pictures: ${out}`);
if (SELF) {
  const want = { 'a label across a mark': /a label is drawn across a mark/, 'lit lines out of view': /lit lines out of view/, 'a diagram drawn as a speck': /diagram\(s\) drawn under 80px/, 'raw marks in a caption': /raw Markdown or math marks in a caption/, 'print still shows a control': /print still shows: .*\.z-bar/, 'a readout too wide for its card': /text does not show in full in .*PLANTED_READOUT/, 'raw TeX outside the doc text': /a TeX command in the page chrome/, 'a code panel naming a function that is only called': /planted\.ts#onlyCalled \(.*only used in the file/ };
  const missed = Object.keys(want).filter(k => !problems.some(p => want[k].test(p)));
  console.log(missed.length ? 'SELF-TEST FAILED: no report for ' + missed.join('; ') : 'SELF-TEST OK: all ' + Object.keys(want).length + ' planted faults were reported');
  const selfBad = problems.filter(p => /^SELF:/.test(p));
  if (selfBad.length) console.log(selfBad.join('\n'));
  process.exit(missed.length || selfBad.length ? 1 : 0);
}
if (stripAcc.labels.size) { const n = stripAcc.labels.size; say('doc', `box labels spill out of their boxes in the stage strips (${n} label${n > 1 ? 's' : ''}, e.g. "${[...stripAcc.labels][0]}", in ${[...stripAcc.views].join(', ')}${stripAcc.hs.length ? `; boxes ${Math.round(Math.min(...stripAcc.hs))}px tall` : ''}): the strip is too short for these boxes: raise strip-height: (about 36px per row of boxes with a second line, 24px without), do not shorten the words`); }
// round 9: one fault seen in several views or at several settings is one line, with a count and where it shows
const grouped = list => {
  const SET = / \((at [^)]*|as it first shows|after dragging[^)]*)\)/;
  const g = new Map();
  list.forEach(x => {
    const i = x.indexOf(': '), where = x.slice(0, i), what = x.slice(i + 2), m = what.match(SET), key = what.replace(SET, '');
    if (!g.has(key)) g.set(key, { wheres: [], sets: [], n: 0 });
    const e = g.get(key); e.n++; if (!e.wheres.includes(where)) e.wheres.push(where); if (m && !e.sets.includes(m[1])) e.sets.push(m[1]);
  });
  return [...g].map(([what, e]) => {
    // round 11: the settings note goes after the quoted words, never inside them ("angle (°)" stays whole)
    const sets = e.sets.length > 1 ? ` (${e.sets.slice(0, 3).join('; ')}${e.sets.length > 3 ? '; …' : ''}; ${e.n} times)` : e.sets.length ? ` (${e.sets[0]})` : e.n > 1 ? ` (${e.n} times)` : '';
    let at = -1, q = false;
    for (let i = 0; i < what.length; i++) { const c = what[i]; if (c === '"') q = !q; else if (c === '“') q = true; else if (c === '”') q = false; else if (!q && c === ' ' && what[i + 1] === '(') { at = i; break; } }
    const body = sets ? (at > 0 ? what.slice(0, at) + sets + what.slice(at) : what + sets) : what;
    return `${e.wheres.join(', ')}: ${body}`;
  });
};
if (warns.length) console.log('WARNINGS (worth a look; they do not fail the doc)\n- ' + grouped(warns).join('\n- '));
if (problems.length) { console.log('PROBLEMS\n- ' + grouped(problems).join('\n- ')); process.exit(1); }
console.log('OK: no problems found. Now look at every contact sheet (sheet-*.png) and the depth pictures.');
