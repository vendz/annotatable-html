// doc-length.mjs: how long a doc is, as a reader sees it, and where it says one thing twice.
// The checker (check-doc.mjs) uses it; it also runs alone:
//   node doc-length.mjs <doc address> [--json]
// Words are the rendered text a reader sees at each depth: headings, prose, lists, captions, asides, the
// question of each check, and the folds at Everything. Left out: code, math, the drawings' own labels and
// readouts, controls, and the numbers in tables (a table's words count, its figures do not).

// The budget. One place, so the skill, the checker and the proof read the same numbers.
export const BUDGET = {
  explain: 250,      // visible words per idea at Explain (a plain doc: per ## section, folds shut)
  fail: 1.5,         // an idea over 1.5 × the budget fails the doc
  docFail: 1.2,      // so does a doc whose ideas, on average, are over 1.2 × the budget
  everything: 450,   // words per idea at Everything (folds open): more is a second doc, not detail
  deeper: 1.15,      // a doc with folds: Everything should add at least 15% to Explain
};

// Runs in the page. Returns, per depth, the visible words of the whole doc and of each idea, with each idea's
// blocks (the heaviest are named when an idea is over budget) and the text of each block (to find repeats).
export async function LENGTH_PROBE() {
  const main = document.querySelector('main'); if (!main) return null;
  const Z = window.ZOOM, zoom = main.classList.contains('zoom');
  const kind = main.getAttribute('data-kind') || '';
  const SKIP = '.t-ui:not(.t-kept), .xp-controls, .xp-steps, .xp-stepbar, button, .xp-hint, .xp-strip, .z-mini, .z-bar, .z-sheet, svg, .xp-overlay, .xp-show, .xp-fallback, .katex, .katex-display, pre, .z-code, .xp-pre, script, style, template, az-annotate, .t-gut, .xp-error, .z-src-more, .z-ol-more, .mermaid, .z-mm-paper, .z-doorhint, .z-deep-toggle, .z-clabel, .t-clabel';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const shown = new Map();
  const vis = e => { if (shown.has(e)) return shown.get(e); const v = !!(e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.getClientRects().length); shown.set(e, v); return v; };
  const ANY = /[\p{L}\p{N}]+(?:['’.,\-/][\p{L}\p{N}]+)*/gu;
  const textOf = el => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, n1 = 0, t = '';
    while ((n = w.nextNode())) {
      const pe = n.parentElement; if (!pe || pe.closest(SKIP) || !vis(pe)) continue;
      const toks = n.data.match(ANY) || [];
      // in a table, only words count: its numbers are looked up, not read
      n1 += pe.closest('td, th') ? toks.filter(x => /\p{L}/u.test(x)).length : toks.length;
      t += ' ' + n.data;
    }
    return { n: n1, t: t.replace(/\s+/g, ' ').trim() };
  };
  const short = s => { const w = String(s || '').replace(/\s+/g, ' ').trim().split(' '); return w.slice(0, 7).join(' ') + (w.length > 7 ? ' …' : ''); };
  const label = (el, vt) => {
    const c = el.classList, tag = el.tagName;
    if (c.contains('z-deep')) return `fold "${short((el.querySelector('.z-deep-toggle') || {}).textContent)}"`;
    if (el.matches('figure.xp, figure')) return `figure "${short((el.querySelector('.xp-title, figcaption') || {}).textContent || el.getAttribute('data-fig') || '')}"`;
    if (c.contains('t-check') || c.contains('z-check')) return `check "${short(vt)}"`;
    if (c.contains('t-alt-src') || /t-alt/.test(el.className)) return 'another-way block';
    if (el.matches('.xm, .z-formula') || el.querySelector(':scope > .katex-display')) return `formula block "${short(vt)}"`;
    if (tag === 'TABLE' || c.contains('table') || el.querySelector(':scope > table')) return `table "${short((el.querySelector('th') || el).textContent)}"`;
    if (tag === 'BLOCKQUOTE' || c.contains('note') || c.contains('z-note')) return `aside "${short(vt)}"`;
    if (tag === 'UL' || tag === 'OL') return `list "${short(vt)}"`;
    if (/^H\d$/.test(tag)) return `heading "${short(vt)}"`;
    if (c.contains('z-steps') || el.getAttribute('data-block') === 'steps') return `worked steps "${short(vt)}"`;
    if (tag === 'P') return `paragraph "${short(vt)}"`;
    return `${tag.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''} "${short(vt)}"`;
  };
  // the units: a zoom doc's ideas (end matter left out); a plain doc's ## sections
  const units = () => {
    if (zoom) return [...main.querySelectorAll('section.idea')].map(s => ({ id: s.getAttribute('data-idea'), title: ((s.querySelector('.idea-t') || {}).textContent || '').trim(), tool: s.hasAttribute('data-tool'), head: s.querySelector('.idea-head'), gist: s.querySelector('.gist'), blocks: [...(s.querySelector('.idea-body') || s).children] }));
    const hs = [...main.querySelectorAll('h2')].filter(h => !h.closest('.z-sources, .z-glossary') && !/^(sources|references|words used here|glossary)\b/i.test(h.textContent.trim()));
    return hs.map(h => { const blocks = []; let n = h.nextElementSibling; while (n && n.tagName !== 'H2' && !n.querySelector('h2')) { blocks.push(n); n = n.nextElementSibling; }
      const g = blocks[0] && blocks[0].tagName === 'P' ? blocks.shift() : null;
      return { id: h.id, title: h.textContent.trim(), tool: false, head: h, gist: g, blocks }; });
  };
  const measure = () => {
    shown.clear();
    const all = textOf(main).n;
    const per = units().map(u => {
      const g = u.gist ? textOf(u.gist) : { n: 0, t: '' };
      const blocks = u.blocks.map(b => { const x = textOf(b); return { label: label(b, x.t), n: x.n, t: x.t, kind: b.classList.contains('z-deep') ? 'fold' : b.tagName === 'FIGURE' ? 'figure' : b.classList.contains('t-check') ? 'check' : 'block' }; }).filter(b => b.n);
      // the heading and gist are Overview's; an idea's Explain words are its body
      return { id: u.id, title: u.title, tool: u.tool, gist: g.t, n: blocks.reduce((a, b) => a + b.n, 0), blocks };
    });
    return { all, per };
  };
  const setL = async L => { if (Z && Z.setLevel) Z.setLevel(L); await sleep(350); };
  const out = { zoom, kind, levels: {}, folds: main.querySelectorAll('.z-deep').length };
  const startL = Z && Z.info ? (Z.info().level || 1) : 1;
  if (zoom) {
    await setL(1); out.levels.overview = measure();
    await setL(2); document.querySelectorAll('main details').forEach(d => { if (!d.closest('.z-deep')) d.open = false; }); out.levels.explain = measure();
    await setL(3); document.querySelectorAll('main details').forEach(d => d.open = true);
    document.querySelectorAll('main .z-deep').forEach(d => { const b = d.querySelector('.z-deep-toggle'); if (b && b.getAttribute('aria-expanded') === 'false') b.click(); });
    await sleep(200); out.levels.everything = measure();
    out.levels.everything.thin = !!(Z && Z.info && document.querySelectorAll('.z-seg-b[data-level="3"]').length === 0);
  } else {
    await setL(1); out.levels.overview = measure();
    await setL(2); out.levels.explain = measure();
    document.querySelectorAll('main details').forEach(d => d.open = true);
    document.querySelectorAll('main .z-deep').forEach(d => { const b = d.querySelector('.z-deep-toggle'); if (b && b.getAttribute('aria-expanded') === 'false') b.click(); });
    await sleep(200); out.levels.everything = measure();
  }
  await setL(startL);
  return out;
}

// Six-word runs: the same run of six words in two blocks of one idea (or in an idea and its gist) is a fact said
// twice. Copied sentences are what this finds reliably; a fact said again in other words is left to the writer.
const norm = t => String(t || '').toLowerCase().replace(/[’']/g, "'").match(/[\p{L}\p{N}']+/gu) || [];
const runs = (t, k = 6) => { const w = norm(t), s = new Set(); for (let i = 0; i + k <= w.length; i++) s.add(w.slice(i, i + k).join(' ')); return s; };
export function repeats(data) {
  if (!data) return [];
  const E = data.levels.everything || data.levels.explain, out = [];
  for (const u of E.per) {
    const seen = [];
    // a check restates its case on purpose (it must stand alone), so checks are left out
    const parts = [{ label: 'the gist', t: u.gist }].concat(u.blocks.filter(b => b.kind !== 'check'));
    for (const p of parts) {
      const R = runs(p.t);
      for (const q of seen) {
        const shared = [...R].filter(x => q.R.has(x));
        if (!shared.length) continue;
        // a run that also sits inside a figure's own label list is not prose said twice; two runs or more is
        const words = shared.length + 5;
        if (words >= 9 || (q.label === 'the gist' && words >= 7)) { out.push({ idea: u.title, a: q.label, b: p.label, words, sample: shared[0] }); }
      }
      seen.push({ label: p.label, R });
    }
  }
  // one value with its unit ("17.5 ms", "672 tokens") stated in three blocks of one idea: a figure, a table, the
  // prose and an aside each saying it again
  const NUM = /(?<![\w.])\d[\d,]*(?:\.\d+)?\s?(?:%|ms|s|GB|TB|MB|KB|tokens?|Hz|fps|km|cm|mm|kg|m|g|°C|°F|°|×)?(?![\w])/g;
  for (const u of E.per) {
    const m = new Map();
    // a fold may restate what it derives from; a check restates its case on purpose
    [{ label: 'the gist', t: u.gist }].concat(u.blocks.filter(b => b.kind !== 'check' && b.kind !== 'fold')).forEach(p => {
      new Set((String(p.t).match(NUM) || []).map(x => x.replace(/\s/g, '')).filter(x => /[^\d,.]/.test(x) || x.replace(/\D/g, '').length >= 3)).forEach(x => m.set(x, (m.get(x) || []).concat(p.label)));
    });
    for (const [v, where] of m) if (where.length >= 3) out.push({ idea: u.title, value: v, where });
  }
  return out;
}
// The share of a source's six-word runs that the doc repeats word for word (a rewrite should keep facts, not sentences)
export function copiedShare(srcText, docText) {
  const S = runs(srcText), D = runs(docText); if (!S.size) return 0;
  let n = 0; for (const x of S) if (D.has(x)) n++;
  return n / S.size;
}

// The verdict on a measured doc: lines for the report, warnings and failures.
export function lengthVerdict(data, opt = {}) {
  const res = { table: [], warn: [], fail: [] };
  if (!data) return res;
  const B = Object.assign({}, BUDGET, opt.budget || {});
  const X = data.levels.explain, E = data.levels.everything, O = data.levels.overview;
  const ref = /reference/i.test(data.kind);
  const ideas = X.per.filter(u => !u.tool || u.n);
  const n = Math.max(1, ideas.length);
  const xTot = X.per.reduce((a, u) => a + u.n, 0), eTot = E.per.reduce((a, u) => a + u.n, 0);
  res.table.push(`words a reader sees: Overview ${O.all} · Explain ${X.all} · Everything ${E.all} (whole page)`);
  res.table.push(`per ${data.zoom ? 'idea' : 'section'} (body, gist left out): budget ${B.explain} at Explain, ${B.everything} at Everything${ref ? ' · kind: reference, so a lookup table may run long' : ''}`);
  X.per.forEach((u, i) => { const e = E.per[i] || u; const over = u.n > B.explain ? '  OVER' : ''; res.table.push(`  ${String(u.n).padStart(5)} / ${String(e.n).padStart(5)}  ${u.title.slice(0, 60)}${over}`); });
  const heavy = u => u.blocks.slice().sort((a, b) => b.n - a.n).slice(0, 3).map(b => `${b.label} ${b.n}`).join(', ');
  if (opt.off) { res.note = 'LENGTH RULE OFF (CHECK_NO_LENGTH): this doc is not held to the length budget'; return res; }
  // a reference is looked up, not read: its tables may run long, but its prose may not
  const cnt = u => ref ? u.blocks.filter(b => !/^table /.test(b.label)).reduce((a, b) => a + b.n, 0) : u.n;
  for (const u of ideas) {
    const w = cnt(u);
    if (w > B.explain * B.fail) res.fail.push(`"${u.title.slice(0, 50)}" has ${w} words at Explain, over 1.5 × the budget of ${B.explain}. Its heaviest blocks: ${heavy(u)}. Cut repeats first (one fact, one place), then move side detail into a :::deep fold`);
    else if (w > B.explain) res.warn.push(`"${u.title.slice(0, 50)}" has ${w} words at Explain (budget ${B.explain}). Heaviest: ${heavy(u)}`);
  }
  const avg = ideas.reduce((a, u) => a + cnt(u), 0) / n;
  if (avg > B.explain * B.docFail) res.fail.push(`the ${data.zoom ? 'ideas' : 'sections'} average ${Math.round(avg)} words at Explain, over 1.2 × the budget of ${B.explain}: the doc is too long to read. Cut repeats, then fold side detail`);
  const eAvg = E.per.filter(u => !u.tool || u.n).reduce((a, u) => a + cnt(u), 0) / n;
  if (!ref && eAvg > B.everything) res.warn.push(`at Everything the ${data.zoom ? 'ideas' : 'sections'} average ${Math.round(eAvg)} words (budget ${B.everything}): keep in folds only what this reader's goal can use`);
  if (data.zoom && data.folds && eTot < xTot * B.deeper && xTot > ideas.length * B.explain * 0.8) res.warn.push(`Everything adds only ${Math.round((eTot / Math.max(1, xTot) - 1) * 100)}% to Explain while Explain is near its budget: move side detail into folds`);
  if (opt.source) {
    const share = copiedShare(opt.source.text, E.per.map(u => u.gist + ' ' + u.blocks.map(b => b.t).join(' ')).join(' '));
    if (E.all > opt.source.words) res.fail.push(`the doc at Everything (${E.all} words) is longer than its source ${opt.source.name} (${opt.source.words} words): a rewrite keeps the facts and cuts the words`);
    if (share > 0.3) res.warn.push(`${Math.round(share * 100)}% of the source's six-word runs appear unchanged: rewrite the sentences for this reader; do not paste them`);
  }
  for (const r of repeats(data)) res.warn.push(r.value ? `"${r.idea.slice(0, 40)}" states ${r.value} in ${r.where.length} places (${r.where.slice(0, 4).join('; ')}): say a value once, where the reader uses it` : `"${r.idea.slice(0, 40)}" says the same ${r.words}+ words in ${r.a} and ${r.b} (“${r.sample} …”): keep the fact in one place`);
  return res;
}

// alone: print the measures and the verdict
if (import.meta.url === 'file://' + process.argv[1]) {
  const url = process.argv[2]; if (!url) { console.error('usage: doc-length.mjs <doc address> [--json]'); process.exit(2); }
  const { createRequire } = await import('module'); const os = await import('os'); const fs = await import('fs'); const path = await import('path');
  const req = createRequire(import.meta.url); let b = null;
  for (const p of [process.env.PLAYWRIGHT_DIR, 'playwright', ...(() => { try { const d = path.join(os.homedir(), '.npm', '_npx'); return fs.readdirSync(d).map(x => path.join(d, x, 'node_modules', 'playwright')).filter(x => fs.existsSync(x)); } catch (e) { return []; } })()].filter(Boolean)) { try { b = await req(p).chromium.launch({ headless: true }); break; } catch (e) {} }
  if (!b) { console.error('No working Playwright found: set PLAYWRIGHT_DIR'); process.exit(2); }
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await ctx.route('**/__tutor/state', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  const page = await ctx.newPage(); await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.classList.contains('z-ready'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const data = await page.evaluate(LENGTH_PROBE);
  await b.close();
  if (process.argv.includes('--json')) { console.log(JSON.stringify(data)); process.exit(0); }
  const v = lengthVerdict(data);
  console.log(v.table.join('\n'));
  if (v.warn.length) console.log('WARN\n- ' + v.warn.join('\n- '));
  if (v.fail.length) console.log('FAIL\n- ' + v.fail.join('\n- '));
}
