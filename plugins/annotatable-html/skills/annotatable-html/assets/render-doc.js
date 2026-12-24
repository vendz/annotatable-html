/*!
 * render-doc.js: turns a Markdown doc into a full page through the shared doc kit.
 * The helper calls it on every request, so a kit change shows up in every doc at once.
 *
 * Two kinds of doc share one renderer:
 *
 *  1. Plain docs (every doc written before zoom docs): front matter, headings, text, tables, math,
 *     callouts, Mermaid, <svg> figures, <details>. They render as one readable column, exactly as
 *     before; the page adds an Outline / Full switch and the tutor's "explain this another way".
 *
 *  2. Zoom docs (front matter `layout: zoom`): a map of ideas the reader zooms into.
 *       - Text before the first ## is the answer in one or two sentences, plus an optional :::map.
 *       - Each ## is one idea. Its first paragraph is the gist (one sentence). The rest is the
 *         explanation; :::deep blocks hold the full detail.
 *
 * Blocks (each opens with a :::name line and closes with a bare ::: line). They work in any doc:
 *   :::map              the topic's own figure; <a href="#id"> parts are doors into ideas
 *   :::deep Title       full detail, folded until the reader asks
 *   :::steps Title      a worked example revealed one #### step at a time (:::trace for code)
 *   :::figure Title     an interactive figure: sliders, drag handles, steps, live code (figure.js)
 *   :::formula          one formula + symbol rows + "Say it:"; \v{x} links a symbol to its row
 *   :::check Question   a question; with answer:/trap: lines it is graded on the page, with key:/miss:
 *                       lines the tutor model grades a free answer
 *   :::alt kind         a prepared second explanation (simpler, analogy, example, picture, deeper)
 *                       of the block just above it
 *   :::code path#name   real lines from the linked repo, read on every page load
 *   :::terms            the glossary that [[word]] links point at
 * {{expr}} shows a live value (in docs with a figure or a graded check).
 * ## Heading {#id primer="Do you remember …?" needs="other-id"} marks a prerequisite idea.
 *
 * Nothing here may make a doc unreadable: an unknown or unclosed block renders as plain content with
 * a quiet note, every hidden layer is visible when the page script does not run, and a figure or a
 * graded check shows its default numbers as plain text.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const MarkdownIt = require('./vendor/markdown-it.min.js');
const X = require('./doc-expr.js');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const unesc = s => String(s).replace(/&(quot|amp|lt|gt|#39);/g, (m, k) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'" }[k]));
const slug = s => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
// The same hash runs in doc.js, so a symbol in a formula (\v{z^*}) finds its row in the symbol list.
const symKey = tex => { let h = 5381; const s = String(tex).replace(/\s+/g, ''); for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const KNOWN = new Set(['map', 'deep', 'steps', 'trace', 'check', 'formula', 'code', 'terms', 'figure', 'alt', 'verse']);
// Placeholders (math, live values, code panels, figures) carry a token made new for every render, so no
// text a writer types can ever be mistaken for one.
let TOKEN = 'zz';
const newToken = () => { TOKEN = 'zz' + Math.random().toString(36).slice(2, 8) + 'q'; };
const ALT_KINDS = { simpler: 'Simpler', analogy: 'Analogy', example: 'Example', picture: 'Picture', deeper: 'Deeper' };

// Front matter: simple "key: value" lines between --- fences.
function frontMatter(src) {
  const m = src.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: src };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: src.slice(m[0].length) };
}

/* ------------------------------ live code from the repo ------------------------------ */
const LANG = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', mts: 'typescript', tsx: 'typescript', jsx: 'javascript', py: 'python', sh: 'bash', bash: 'bash', zsh: 'bash', json: 'json', md: 'markdown', css: 'css', html: 'xml', go: 'go', rs: 'rust', rb: 'ruby', java: 'java', c: 'c', h: 'c', cpp: 'cpp', swift: 'swift', yml: 'yaml', yaml: 'yaml', sql: 'sql' };
// Where is `name` defined? A function, a method (with modifiers, type parameters and a return type), a class,
// a const or a Python def. Returns its line, -2 when the name is only used (a call site), -1 when it is absent.
// A use is never shown as the definition: a panel labeled with a name must hold that name's code.
function findDef(lines, name, py) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const MOD = '(?:(?:export|default|declare|abstract|public|private|protected|static|async|readonly|override|get|set|pub|unsafe|const)\\s+)*';
  const decl = [
    new RegExp(`^\\s*${MOD}function\\s*\\*?\\s*${n}\\b`),
    new RegExp(`^\\s*${MOD}(?:const|let|var|class|interface|type|enum|struct|trait|impl)\\s+${n}\\b`),
    new RegExp(`^\\s*(?:async\\s+)?(?:def|class)\\s+${n}\\b`),
    new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${n}\\b`),
    new RegExp(`^\\s*func\\s+(?:\\([^)]*\\)\\s*)?${n}\\b`),
    // a class field or object key that holds a function: name = (…) => …, name: async function (…)
    new RegExp(`^\\s*${MOD}['"]?${n}['"]?\\s*(?::\\s*[^=]+?)?\\s*[=:]\\s*(?:async\\s+)?(?:function\\b|\\([^)]*\\)\\s*(?::[^=]+)?=>|[A-Za-z_$][\\w$]*\\s*=>)`)
  ];
  for (const p of decl) { const i = lines.findIndex(l => p.test(l)); if (i >= 0) return i; }
  // A method: name(…) or name<T>(…), then an optional return type, then "{" (the signature may run over a few lines).
  // A call has a ";" or no "{" after its ")", so it is never taken for the method.
  const head = new RegExp(`^\\s*${MOD}\\*?${n}\\s*(?:<[^>]*>)?\\s*\\(`);
  for (let i = 0; i < lines.length; i++) {
    if (!head.test(lines[i])) continue;
    const t = lines.slice(i, i + 8).join('\n').replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/gm, '');
    let k = t.indexOf('(', t.search(new RegExp(n))), d = 0;
    for (; k < t.length; k++) { if (t[k] === '(') d++; else if (t[k] === ')' && --d === 0) break; }
    if (k >= t.length) continue;
    if (py ? /^\s*(?:->[^:]+)?:/.test(t.slice(k + 1)) : /^\s*(?::\s*[^;{=]+?)?\s*\{/.test(t.slice(k + 1))) return i;
  }
  return lines.some(l => new RegExp(`\\b${n}\\b`).test(l)) ? -2 : -1;
}
// "src/core.mjs#run max=30", "src/core.mjs#L10-L40", "src/core.mjs" (first lines)
function readCode(repo, arg) {
  let rest = String(arg).trim(), from = null, maxS = null;
  rest = rest.replace(/\s+from=(?:'([^']*)'|"([^"]*)")/, (m, a, b) => { from = a != null ? a : b; return ''; });
  rest = rest.replace(/\s+max=(\d+)/, (m, n) => { maxS = n; return ''; });
  const m = rest.match(/^(\S+?)(?:#(\S+))?(?:\s+(.*))?$/);
  if (!m) return { error: 'no file named' };
  const [, rel, sel] = m;
  const max = Math.min(Number(maxS) || 30, 120);
  if (!repo) return { rel, error: 'no repo is linked to this doc' };
  const full = path.resolve(repo, rel);
  if (!full.startsWith(path.resolve(repo) + path.sep)) return { rel, error: 'the path leaves the repo' };
  let text;
  try { text = fs.readFileSync(full, 'utf8'); } catch (e) { return { rel, error: 'the file is not there any more' }; }
  const lines = text.split(/\r?\n/);
  let a = 0, b = Math.min(lines.length, max) - 1, what = '', bodyAt = -1;
  const range = sel && sel.match(/^L(\d+)(?:-L?(\d+))?$/i);
  if (range) {
    a = Number(range[1]) - 1; b = Math.min(lines.length - 1, Number(range[2] || range[1]) - 1);
    if (a < 0 || a >= lines.length || b < a) return { rel, error: `lines ${sel} are not in the file (it has ${lines.length})` };
  } else if (sel) {
    a = findDef(lines, sel, /\.py$/.test(rel));
    if (a === -2) return { rel, error: `“${sel}” is only used in the file, never defined there (no function, method, class or const named so)` };
    if (a < 0) return { rel, error: `“${sel}” is not in the file any more` };
    what = sel;
    // The block ends where its braces close (or, for Python, where the indent returns).
    let depth = 0, pd = 0, seen = false; b = a; bodyAt = -1;
    const pm = lines[a].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '').match(new RegExp('\\b' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:<[^>]*>)?\\s*\\('));
    const pstart = pm ? pm.index + pm[0].length - 1 : -1;
    if (/\.py$/.test(rel)) {
      const ind = lines[a].match(/^\s*/)[0].length;
      for (b = a + 1; b < lines.length; b++) if (lines[b].trim() && lines[b].match(/^\s*/)[0].length <= ind) break;
      b--;
    } else {
      for (let i = a; i < lines.length; i++) {
        const l = lines[i].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
        // braces inside the parameter list ("options: { topK?: number } = {}") are not the body (round 8)
        // (only the list right after the name is skipped: a call such as createServer((req, res) => ...) holds its body)
        for (let c = 0; c < l.length; c++) {
          const ch = l[c];
          if (i === a && c === pstart) { pd = 1; continue; }
          if (pd > 0) { if (ch === '(') pd++; else if (ch === ')') pd--; continue; }
          if (ch === '{') { depth++; if (!seen) bodyAt = i; seen = true; } else if (ch === '}') depth--;
        }
        b = i;
        if (seen && depth <= 0) break;
        if (!seen && pd === 0 && /;\s*$/.test(l)) break;
      }
    }
  }
  // from='text': start at the first line (inside the named block, when there is one) that holds the text
  if (from != null) {
    let k = -1;
    for (let i = a; i <= (sel ? b : lines.length - 1); i++) if (lines[i].indexOf(from) >= 0) { k = i; break; }
    if (k < 0) return { rel, error: `the text “${from}” is not in ${sel ? '“' + sel + '”' : 'the file'} any more` };
    a = k; if (!sel) b = Math.min(lines.length - 1, a + max - 1);
  }
  while (b > a && !lines[b].trim()) b--;   // no blank lines at the end of a panel
  const total = b - a + 1;
  const cut = total > max ? total - max : 0;
  if (cut) b = a + max - 1;
  // a panel named for a function that shows none of its body (only the name and parameters) gets a warning
  const sigOnly = !!sel && !range && from == null && bodyAt >= 0 && b <= bodyAt;
  return { rel, a: a + 1, b: b + 1, cut, what, sigOnly, lang: LANG[(rel.split('.').pop() || '').toLowerCase()] || 'plaintext', code: lines.slice(a, b + 1).join('\n') };
}
function codeHtml(r) {
  // the line range never breaks ("lines 78–" then "97"); the path wraps first (round 9)
  const cap = `${esc(r.rel)}${r.what ? ' · ' + esc(r.what) : ''} · <span class="z-glue">lines ${r.a}–${r.b}</span>`;
  const more = r.cut ? `<span class="z-more-lines">${r.cut} more line${r.cut > 1 ? 's' : ''} in the file</span>` : '';
  return `<figure class="z-code" data-file="${esc(r.rel)}" data-lines="${r.a}-${r.b}"${r.sigOnly ? ' data-sig-only="1"' : ''}><figcaption><span>${cap}</span><span class="z-live" title="Read from the repo when this page loaded">live</span></figcaption><pre data-start="${r.a}"><code class="language-${r.lang}">${esc(r.code)}</code></pre>${more}</figure>`;
}

/* ------------------------------------ ::: blocks ------------------------------------ */
// Each ::: block becomes HTML wrappers around ordinary Markdown, so the inside keeps every building
// block (math, figures, tables). :::code, :::figure and graded :::check blocks are read raw and
// built here. A ## heading or the end of the file closes any block left open.
function blocks(body, env) {
  const { repo, notes } = env;
  const out = [], stack = [], codes = [], figs = [], checks = [];
  const RAW = new Set(['code', 'figure', 'check', 'verse']);
  const lines = body.split(/\r?\n/);
  let fence = null, lastFig = null, lineNo = 0;
  const closeAll = why => { while (stack.length) close(why); };
  const close = unclosed => {
    const b = stack[stack.length - 1];
    try { closeBlock(unclosed); }
    catch (e) {
      // One block that cannot be built never takes the page down: it shows as plain source with a note.
      if (stack[stack.length - 1] === b) stack.pop();
      notes.push(`:::${b.name} at line ${b.line}: ${e.message}`);
      out.push('', `<div class="z-unknown" data-block="${esc(b.name)}"><p class="z-note">This ${esc(b.name)} block (line ${b.line}) could not be built: ${esc(e.message)}</p></div>`, '', '```text', ...(b.lines || []), '```', '');
    }
  };
  const closeBlock = unclosed => {
    const b = stack.pop();
    if (b.name === 'code') {
      const r = readCode(repo, b.arg);
      const fallback = b.lines.join('\n');
      if (!r.error) {
        codes.push(r);
        out.push('', TOKEN + 'code' + (codes.length - 1) + 'zz', '');
      } else {
        notes.push(`code ${b.arg}: ${r.error}`);
        out.push('', `<div class="z-code-missing" data-file="${esc(r.rel || b.arg)}">`, '', `<p class="z-note">Could not read <code>${esc(r.rel || b.arg)}</code> (${esc(r.error)}).${fallback.trim() ? ' Showing the copy saved when this doc was written.' : ''}</p>`, '', fallback, '', '</div>', '');
      }
      return;
    }
    if (b.name === 'figure') {
      if (unclosed) notes.push(`figure “${b.arg}” (line ${b.line}) was not closed with a ::: line`);
      const f = buildFigure(b.arg, b.lines.join('\n'), env, figs);
      figs.push(f);
      lastFig = f.id;
      out.push('', TOKEN + 'fig' + (figs.length - 1) + 'zz', '');
      return;
    }
    if (b.name === 'verse') {
      // round 18: :::verse Who, "Title" (year): a text the reader must read exactly (a poem, a passage, a quote). Each
      // line keeps its break; a blank line starts a new stanza. "number: 5" (or "number: yes") as the first line
      // numbers every 5th line (or every line). It never splits on paper.
      if (unclosed) notes.push(`verse “${b.arg}” (line ${b.line}) was not closed with a ::: line`);
      let ls = b.lines.slice(), every = 0;
      while (ls.length && !ls[0].trim()) ls.shift();
      const nm = ls.length && ls[0].match(/^\s*number\s*:\s*(yes|every\s+line|\d+)\s*$/i);
      if (nm) { every = /^\d+$/.test(nm[1]) ? +nm[1] : 1; ls.shift(); }
      while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
      const html = ['', `<figure class="z-verse${every ? ' numbered' : ''}" data-block="verse">`, ''];
      let n = 0, open = false;
      ls.forEach(l => {
        if (!l.trim()) { if (open) { html.push(''); open = false; } return; }
        n++; open = true;
        const ind = (l.match(/^\s*/) || [''])[0].length;
        html.push(`<span class="z-vl"${every && n % every === 0 ? ` data-n="${n}"` : ''}${ind >= 2 ? ` style="--in:${Math.min(8, Math.floor(ind / 2))}"` : ''}>${l.trim()}</span>`);
      });
      html.push('');
      if (b.arg) html.push(`<figcaption class="z-vsrc">`, '', b.arg, '', '</figcaption>', '');
      html.push('</figure>', '');
      html.forEach(l => out.push(lastFig ? scopeLive(l, 'f:' + lastFig) : l));
      return;
    }
    if (b.name === 'check') {
      if (unclosed) notes.push(`check “${b.arg}” (line ${b.line}) was not closed with a ::: line`);
      const raw = b.lines;
      if (raw.some(l => /^\s*(answer|key)\s*:/.test(l))) { out.push(...gradedCheck(b.arg, raw, env, checks)); return; }
      out.push('', `<div class="z-check" data-block="check"${unclosed ? ' data-unclosed="1"' : ''}>`, '');
      // a reveal check may give its question as ask: (round 8): the title is then a short label above it, and
      // only the lines after the question hide behind "Show the answer"
      const ai = raw.findIndex(l => /^\s*ask\s*:/.test(l));
      let body = raw;
      if (ai >= 0) {
        let e = ai + 1; while (e < raw.length && raw[e].trim()) e++;
        const q = [raw[ai].replace(/^\s*ask\s*:\s?/, '')].concat(raw.slice(ai + 1, e)).join('\n');
        body = raw.slice(0, ai).concat(raw.slice(e));
        out.push('<div class="z-head">', '', b.arg ? `<p class="z-clabel">${esc(b.arg)}</p>` : '', '', q, '', '</div>', '');
      } else if (b.arg) out.push('<div class="z-head">', '', b.arg, '', '</div>', '');
      body.forEach(l => out.push(lastFig ? scopeLive(l, 'f:' + lastFig) : l));
      out.push('', '</div>', '');
      return;
    }
    if (unclosed) out[b.at] = out[b.at].replace('<div ', '<div data-unclosed="1" ').replace('<details ', '<details data-unclosed="1" ');
    out.push('', b.name === 'alt' ? '</details>' : '</div>', '');
  };
  for (const line of lines) {
    lineNo++;
    const top = stack[stack.length - 1];
    const raw = top && RAW.has(top.name);
    const f = line.match(/^\s*(```+|~~~+)/);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; push(line); continue; }
    if (f && !(raw && top.name === 'figure')) { fence = f[1]; push(line); continue; }
    if (/^##\s/.test(line)) closeAll(true);
    if (/^:::\s*$/.test(line)) { if (stack.length) close(false); continue; }
    const open = !raw && line.match(/^:::\s*([A-Za-z][\w-]*)\s*(.*)$/);
    if (open) {
      const name = open[1].toLowerCase(), arg = open[2].trim();
      if (RAW.has(name)) { stack.push({ name, arg, lines: [], line: lineNo + env.line0 }); continue; }
      if (name === 'alt') {
        const kind = ALT_KINDS[arg.toLowerCase()] ? arg.toLowerCase() : 'simpler';
        if (!ALT_KINDS[arg.toLowerCase()]) notes.push(`:::alt ${arg}: the kind must be one of ${Object.keys(ALT_KINDS).join(', ')}`);
        out.push('', `<details class="t-alt-src" data-kind="${kind}">`, `<summary>Another way: ${ALT_KINDS[kind].toLowerCase()}</summary>`, '');
        stack.push({ name, at: out.length - 3, line: lineNo + env.line0 });
        continue;
      }
      const cls = name === 'trace' ? 'steps z-trace' : KNOWN.has(name) ? name : 'unknown';
      out.push('', `<div class="z-${cls}" data-block="${esc(name)}">`, '');
      stack.push({ name, at: out.length - 2, line: lineNo + env.line0 });
      if (cls === 'unknown') notes.push(`unknown block :::${name}`);
      if (arg) out.push(`<div class="z-head">`, '', arg, '', '</div>', '');
      continue;
    }
    push(line);
  }
  if (stack.length) notes.push('a ::: block was not closed');
  closeAll(true);
  function push(l) {
    const t = stack[stack.length - 1];
    if (t && RAW.has(t.name)) t.lines.push(l);
    else out.push(lastFig && !fence ? scopeLive(l, 'f:' + lastFig) : l);
  }
  return { body: out.join('\n'), codes, figs, checks };
}
// {{expr}} in prose follows the nearest figure above it: the scope rides along as {{@f:id:expr}}.
function scopeLive(line, scope) {
  if (line.indexOf('{{') < 0) return line;
  return line.split(/(`[^`\n]*`)/).map((p, i) => (i % 2 ? p : p.replace(/\{\{(?![@{])/g, '{{@' + scope + ':'))).join('');
}

/* A :::figure: the source goes to the page as is (figure.js runs it). The renderer works out the
   default values (so live numbers in the text read right with no script), reads any live code the
   figure lights up, and writes a fallback the page shows if the figure cannot run. */
function buildFigure(arg, src, env, figs) {
  const n = figs.length + 1;
  let def = null, error = null;
  try { def = X.parseFigure(src); } catch (e) { error = e.message; }
  const o = def ? def.opts : {};
  if (!def) ['id', 'fallback', 'caption', 'title'].forEach(k => { const m = src.match(new RegExp('^\\s*' + k + '\\s*:\\s*(.+)$', 'm')); if (m) o[k] = m[1].trim(); });
  const id = (o.id || 'fig' + n).replace(/[^\w-]/g, '');
  const title = arg || o.title || '';
  if (error) env.notes.push(`figure “${title || id}”: ${error}`);
  if (figs.some(f => f.id === id)) env.notes.push(`two figures use the id “${id}”`);
  const isStage = !!(o.stage && !/^(no|false|off)$/i.test(o.stage));
  const others = {}; figs.forEach(f => { others[f.id] = f.defaults; });
  const defaults = def ? X.figureDefaults(def, others) : {};
  env.figDefaults[id] = defaults;
  const code = [];
  if (def) def.sections.filter(s => s.kind === 'code').forEach(s => {
    const cut = s.args.search(/(^|\s)hl=/);
    const spec = (cut < 0 ? s.args : s.args.slice(0, cut)).trim(), hlx = cut < 0 ? null : s.args.slice(cut).replace(/^\s*hl=/, '').trim();
    const m = [null, spec.split(/\s+/)[0], '', hlx];
    const r = m[1] ? readCode(env.repo, spec) : { error: 'no file named' };
    if (r.error) { env.notes.push(`figure “${title || id}” code ${m[1] || s.args}: ${r.error}`); code.push({ rel: m[1] || '?', error: r.error, fallback: s.code, hl: m[3] || null }); }
    else code.push({ rel: r.rel, what: r.what, a: r.a, b: r.b, lang: r.lang, code: r.code, hl: m[3] || null });
  });
  const sc = X.scope(others, defaults);
  const fill = t => X.fill(t || '', sc);
  // bold and inline code are set here, so the fallback reads as text and never shows Markdown marks
  const lite = t => esc(fill(t)).replace(/\{try:\s*([^{}]*?)\}/g, '<span class="xp-try">$1</span>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(^|[\s(\u201c"'>])\*(?![\s*])([^*\n]+?)(?<![\s*])\*(?=[\s.,;:!?)\u201d"'<]|$)/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\(~[\w-]+\)/g, '$1');
  const fb = o.fallback ? `<p>${lite(o.fallback)}</p>` : '';
  const cap = o.caption ? `<p class="xp-cap">${lite(o.caption)}</p>` : '';
  const steps = def ? def.controls.filter(c => c.kind === 'steps')[0] : null;
  const stepList = steps ? `<ol class="xp-fb-steps">${steps.captions.map(c => `<li>${lite(c)}</li>`).join('')}</ol>` : '';
  // round 13: --- print holds Markdown that paper shows under the figure and the screen never does (all practice
  // sentences with their answers, say): what the reader would have found by using the figure
  const printSec = def ? def.sections.filter(s => s.kind === 'print')[0] : null;
  // renderFragment makes its own placeholder token: keep the page's, or every figure after this one is left as a placeholder
  const keepTok = TOKEN;
  const printHtml = printSec ? `<div class="xp-print">${renderFragment(fill(printSec.lines.join('\n')))}</div>` : '';
  TOKEN = keepTok;
  const json = s => JSON.stringify(s).replace(/</g, '\\u003c');
  const html = `<figure class="xp" id="fig-${esc(id)}" data-fig="${esc(id)}"${error ? ' data-broken="1"' : ''}${isStage ? ' data-stage="1"' : ''}>` +
    `<div class="xp-fallback">${title ? `<p class="xp-title">${esc(title)}</p>` : ''}${fb}${stepList}${cap}` +
    `<p class="xp-note">${error ? 'This figure could not be built (' + esc(error) + '). The text around it explains the same idea.' : 'Interactive figure: it runs when the page script loads. The text around it explains the same idea.'}</p></div>` +
    printHtml + `<script type="text/x-figure">${src.replace(/<\/script/gi, '<\\/script')}</script>` +
    `<script type="application/json" class="xp-data">${json({ title, code })}</script></figure>`;
  return { id, html, defaults, stage: isStage, names: def ? def.controls.map(c => c.name) : [] };
}

/* A graded :::check.
   A number:   var / let lines, ask:, answer:, trap: <expr> | <why>, hint:, why:
   Free text:  ask:, key:, points:, miss: <wrong idea> | <fix>, hint:, variant: + key:
   Fields run until the next field line. {{expr}} uses the check's own vars. */
function gradedCheck(title, raw, env, checks) {
  const k = checks.length;
  const decl = [], fields = [];
  let cur = null;
  for (const l of raw) {
    if (/^\s*(var|let)\s/.test(l) && !cur) { decl.push(l); continue; }
    const m = l.match(/^\s*(ask|answer|accept|tolerance|unit|trap|hint|why|key|points|miss|variant|options|practice)\s*:\s?(.*)$/);
    if (m) { cur = { k: m[1], v: m[2] }; fields.push(cur); continue; }
    if (/^\s*(var|let)\s/.test(l)) { decl.push(l); continue; }
    if (cur) cur.v += '\n' + l;
  }
  const d = X.parseDecls(decl);
  d.errors.forEach(e => env.notes.push(`check “${title}”: ${e}`));
  const sc = X.scopeFor(d);
  const get = name => fields.filter(f => f.k === name);
  const one = name => (get(name)[0] || {}).v;
  const answer = one('answer'), key = one('key');
  if (one('options') != null) return choiceCheck(title, get, one, env, checks);
  const kind = answer != null ? 'num' : 'open';
  const id = 'c' + (k + 1) + '-' + slug(title).slice(0, 24);
  // {{expr}} → {{@c:k:expr}} so the later pass fills it from this check's scope.
  // round 14: inline code is never live (as in prose): `per_page={{p}}` keeps its words, and the checker flags it
  const live = t => String(t || '').split(/(`[^`\n]*`)/).map((p, i) => (i % 2 ? p : p.replace(/\{\{(?![@{])/g, '{{@c:' + k + ':'))).join('');
  env.checkScopes[k] = sc;
  if (kind === 'num') {
    try { X.evaluate(answer, sc); } catch (e) { env.notes.push(`check “${title}”: the answer “${answer}” does not compute (${e.message})`); }
    trapClashes(d, answer, get('trap').map(t => t.v.split('|')[0].trim()), (one('tolerance') || '').trim(), get('accept').map(t => t.v.split('|')[0].trim())).forEach(msg => env.notes.push(`check “${title}”: ${msg}`));
  }
  const md = t => ['', live(t).trim(), ''];
  const o = [];
  o.push('', `<div class="t-check" data-kind="${kind}" data-id="${esc(id)}" data-k="${k}"${kind === 'num' ? ` data-answer="${esc(answer.trim())}"` : ''}${one('tolerance') ? ` data-tol="${esc(one('tolerance').trim())}"` : ''}${one('unit') ? ` data-unit="${esc(one('unit').trim())}"` : ''} data-decl="${esc(JSON.stringify({ vars: d.vars, lets: d.lets }))}">`, '');
  o.push('<p class="t-kicker">Check yourself</p>', '');
  o.push(...checkLabel(title, one('ask')));
  o.push('<div class="t-ask">', ...md(one('ask') || title), '</div>', '');
  o.push('<div class="t-work"></div>', '');
  o.push('<template>', '');
  get('accept').forEach(t => { const [e, ...why] = t.v.split('|'); o.push(`<div data-accept="${esc(e.trim())}">`, ...md(why.join('|')), '</div>', ''); });
  get('trap').forEach(t => { const [e, ...why] = t.v.split('|'); o.push(`<div data-trap="${esc(e.trim())}">`, ...md(why.join('|')), '</div>', ''); });
  // hint: when <expr> | text  shows only while <expr> holds for the numbers on screen
  get('hint').forEach(t => { const w = t.v.match(/^\s*when\s+(.+?)\s+\|\s*([\s\S]*)$/); if (w) { try { X.evaluate(w[1], sc); } catch (e) { env.notes.push(`check “${title}”: the hint's when “${w[1]}” does not compute (${e.message})`); } } o.push(`<div data-hint="1"${w ? ` data-when="${esc(w[1])}"` : ''}>`, ...md(w ? w[2] : t.v), '</div>', ''); });
  get('miss').forEach(t => { const [lab, ...fix] = t.v.split('|'); o.push(`<div data-miss="${esc(lab.trim())}">`, ...md(fix.join('|')), '</div>', ''); });
  if (one('points')) o.push('<div data-points="1">', ...md(one('points')), '</div>', '');
  // variant: lines, each followed by its own key:
  let vi = -1;
  fields.forEach((f, i) => {
    if (f.k !== 'variant') return;
    vi = i;
    const vk = fields.slice(i + 1).find(g => g.k === 'key' || g.k === 'variant');
    o.push('<div data-variant="1">', '<div data-ask="1">', ...md(f.v), '</div>', '<div data-key="1">', ...md(vk && vk.k === 'key' ? vk.v : ''), '</div>', '</div>', '');
  });
  o.push('</template>', '');
  const firstKey = fields.find((f, i) => f.k === 'key' && !fields.slice(0, i).some(g => g.k === 'variant'));
  const reveal = kind === 'num' ? one('why') || `The answer is {{${answer}}}.` : (firstKey ? firstKey.v : key);
  o.push('<details class="t-reveal">', `<summary>${kind === 'num' ? 'Show the answer' : 'Show a model answer'}</summary>`, '', '<div class="t-key">', ...md(reveal), '</div>', '', '</details>', '');
  o.push('</div>', '');
  checks.push({ id, kind });
  return o;
}

/* round 14: a graded check with ask: shows its title as a short label above the question (all four kinds), unless
   the title is the question itself. */
function checkLabel(title, askText) {
  const n = t => String(t || '').replace(/[*_`\\]|\{\{[^}]*\}\}/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!askText || !title || n(title) === n(askText)) return [];
  return [`<p class="z-clabel t-clabel">${esc(title)}</p>`, ''];
}

/* round 13: a graded choice, checked on the page with no model.
   options: ser | estar            the buttons (two or more)
   answer: estar                   one of the options
   why: ser | <what that option is for: shows when the reader picks it>   one line per option
   practice: <a new item> | <its answer> | <why> [| <what a wrong pick missed>]   any number of lines
   hint: <shown under a wrong pick on the first item, after the option's why>
   Paper prints the answer with its why, and every practice item with its answer. */
function choiceCheck(title, get, one, env, checks) {
  const k = checks.length;
  const id = 'c' + (k + 1) + '-' + slug(title).slice(0, 24);
  const opts = String(one('options')).split('|').map(s => s.trim()).filter(Boolean);
  const answer = String(one('answer') || '').trim();
  const say = m => env.notes.push(`check “${title}”: ${m}`);
  if (opts.length < 2) say('options: needs two or more choices, split by |');
  if (opts.indexOf(answer) < 0) say(`the answer “${answer}” is not one of the options (${opts.join(', ')})`);
  const whys = {};
  get('why').forEach(t => { const i = t.v.indexOf('|'); if (i < 0) { say('a why: line must start with its option and a |: why: ser | …'); return; } whys[t.v.slice(0, i).trim()] = t.v.slice(i + 1).trim(); });
  opts.forEach(o => { if (!whys[o]) say(`no why: line for the option “${o}” (each option says what it is for; it shows when the reader picks it)`); });
  Object.keys(whys).forEach(o => { if (opts.indexOf(o) < 0) say(`why: names “${o}”, which is not an option`); });
  const items = get('practice').map(t => { const p = t.v.split('|').map(x => x.trim()); return { ask: p[0] || '', answer: p[1] || '', why: p[2] || '', miss: p.slice(3).join(' | ') }; });
  items.forEach((it, i) => {
    if (opts.indexOf(it.answer) < 0) say(`practice ${i + 1} (“${it.ask.slice(0, 40)}”): its answer “${it.answer}” is not one of the options`);
    if (!it.why) say(`practice ${i + 1} (“${it.ask.slice(0, 40)}”) needs a why: practice: <item> | <answer> | <why>`);
  });
  const md = t => ['', String(t || '').trim(), ''];
  const cell = t => String(t || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
  const o = [];
  o.push('', `<div class="t-check" data-kind="choice" data-id="${esc(id)}" data-k="${k}" data-answer="${esc(answer)}" data-options="${esc(JSON.stringify(opts))}">`, '');
  o.push('<p class="t-kicker">Check yourself</p>', '');
  o.push(...checkLabel(title, one('ask')));
  o.push('<div class="t-ask">', ...md(one('ask') || title), '</div>', '');
  o.push('<div class="t-work"></div>', '');
  o.push('<template>', '');
  opts.forEach(op => o.push(`<div data-why="${esc(op)}">`, ...md(whys[op]), '</div>', ''));
  items.forEach(it => o.push(`<div data-item="1" data-answer="${esc(it.answer)}">`, '<div data-ask="1">', ...md(it.ask), '</div>', '<div data-key="1">', ...md(it.why), '</div>', it.miss ? '<div data-miss="1">' : '', ...(it.miss ? md(it.miss) : []), it.miss ? '</div>' : '', '</div>', ''));
  get('hint').forEach(t => o.push('<div data-hint="1">', ...md(t.v), '</div>', ''));
  o.push('</template>', '');
  o.push('<details class="t-reveal">', '<summary>Show the answer</summary>', '', '<div class="t-key">', ...md(`**${answer}.** ${whys[answer] || ''}`), '</div>', '', '</details>', '');
  // paper: every practice item with its answer (the screen deals them out one at a time)
  if (items.length) o.push('<div class="t-choice-paper">', '', '| More to practice | Answer | Why |', '|---|---|---|', ...items.map(it => `| ${cell(it.ask)} | ${cell(it.answer)} | ${cell(it.why)} |`), '', '</div>', '');
  o.push('</div>', '');
  checks.push({ id, kind: 'choice' });
  return o;
}

// Try a number check over its vars' ranges (every combination when there are few, a fixed sample
// otherwise) and report a trap that equals the right answer, or two traps that are equal, for some set.
function trapClashes(d, answer, traps, tol, accepts) {
  if (!traps.length) return [];
  accepts = accepts || [];
  const ranged = d.vars.filter(v => v.min != null);
  const axis = v => { const n = Math.round((v.max - v.min) / v.step), o = []; for (let i = 0; i <= n; i++) o.push(Math.round((v.min + i * v.step) * 1e6) / 1e6); return o; };
  let combos = [{}];
  const total = ranged.reduce((t, v) => t * (Math.round((v.max - v.min) / v.step) + 1), 1);
  if (total <= 600) ranged.forEach(v => { const next = []; combos.forEach(c => axis(v).forEach(x => next.push(Object.assign({}, c, { [v.name]: x })))); combos = next; });
  else { const rand = X.H.rng(7); combos = []; for (let i = 0; i < 400; i++) { const c = {}; ranged.forEach(v => { c[v.name] = rand.pick(axis(v)); }); combos.push(c); } combos.push({}); }
  const out = [], seen = new Set();
  const val = (expr, sc) => { try { const v = X.evaluate(expr, sc); return (Array.isArray(v) ? v : [v]).map(Number); } catch (e) { return null; } };
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => X.near(v, b[i], tol));
  const at = c => { const k = Object.keys(c); return k.length ? k.map(n => n + ' = ' + c[n]).join(', ') : 'the default numbers'; };
  for (const c of combos) {
    const sc = X.scopeFor(d, c), want = val(answer, sc);
    traps.forEach((t, i) => {
      const tv = val(t, sc);
      if (same(tv, want) && !seen.has('a' + i)) {
        seen.add('a' + i);
        // a whole-number answer that the default window (0.6%) lets a trap reach: an exact window fixes it
        const whole = want && want.every(v => Number.isInteger(v)) && tv && tv.every(v => Number.isInteger(v)) && tv.some((v, k) => v !== want[k]);
        out.push(`the trap “${t}” gives the right answer when ${at(c)}: ` + (whole && !tol ? 'the answer is a whole number, so add "tolerance: 0.5" (it makes the answer exact; any tolerance replaces the default 0.6% window)' : 'narrow the ranges or change the trap'));
      }
      accepts.forEach((u, j) => {
        let r = null; try { r = X.rangeOf(u, sc); } catch (e) {}
        const hit = r ? tv && tv.length === 1 && tv[0] >= r[0] - 1e-9 && tv[0] <= r[1] + 1e-9 : same(tv, val(u, sc));
        if (hit && !seen.has('x' + i + ':' + j)) { seen.add('x' + i + ':' + j); out.push(`the trap “${t}” ${r ? 'falls inside the accepted band' : 'equals the accepted answer'} “${u}” when ${at(c)}: narrow the ranges or change the trap`); }
      });
      traps.forEach((u, j) => { if (j > i && same(tv, val(u, sc)) && !seen.has(i + ':' + j)) { seen.add(i + ':' + j); out.push(`the traps “${t}” and “${u}” give the same value when ${at(c)}, so the reader may get the wrong explanation`); } });
    });
  }
  return out;
}

/* ------------------------------ math, live values, figures, terms ------------------------------ */
// Math must reach the page untouched (Markdown would eat its backslashes and underscores).
// It is swapped for placeholders before parsing and put back, escaped, after; doc.js renders it.
// \v{tex} marks a symbol in a :::formula so its row in the symbol list can light it up.
// Math holding {{expr}} is live: it is written with its default numbers, and the page re-renders it.
function protectMath(body, live) {
  const saved = [];
  const keep = s => { saved.push(s); return TOKEN + 'math' + (saved.length - 1) + 'zz'; };
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/\$\$[\s\S]+?\$\$/g, keep)
      .replace(/\\\[[\s\S]+?\\\]/g, keep)
      .replace(/\\\([\s\S]+?\\\)/g, keep);
  }
  const marks = s => {
    let out = '', i = 0;
    while (i < s.length) {
      const j = s.indexOf('\\v{', i);
      if (j < 0) { out += s.slice(i); break; }
      out += s.slice(i, j);
      let d = 1, k = j + 3;
      while (k < s.length && d) { if (s[k] === '{') d++; else if (s[k] === '}') d--; k++; }
      const inner = s.slice(j + 3, k - 1);
      out += `\\htmlClass{zv zv-${symKey(inner)}}{${inner}}`;
      i = k;
    }
    return out;
  };
  const restoreOne = s => {
    if (!live || s.indexOf('{{') < 0) return esc(marks(s));
    const display = /^(\$\$|\\\[)/.test(s);
    const texSrc = s.replace(/^(\$\$|\\\[|\\\()/, '').replace(/(\$\$|\\\]|\\\))$/, '');
    const m = texSrc.match(/\{\{@([fc]:[\w-]+):/);
    const scope = m ? m[1] : '';
    const clean = texSrc.replace(/\{\{@[fc]:[\w-]+:/g, '{{');
    const filled = live.fill(clean, scope, true);
    return `<span class="xm${display ? ' xm-d' : ''}" data-display="${display ? 1 : 0}" data-scope="${esc(scope)}" data-tex="${esc(marks(clean))}">${esc(display ? '\\[' + marks(filled) + '\\]' : '\\(' + marks(filled) + '\\)')}</span>`;
  };
  return { body: parts.join(''), restore: html => html.replace(new RegExp(TOKEN + 'math(\\d+)zz', 'g'), (m, i) => (saved[+i] === undefined ? m : restoreOne(saved[+i]))), count: saved.length };
}
// {{expr}} in prose → a span the page keeps up to date, written with its default value.
function protectLive(body, live) {
  const saved = [];
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) parts[i] = parts[i].replace(/\{\{(?!\{)([\s\S]+?)\}\}/g, (m, inner) => { saved.push(inner); return TOKEN + 'live' + (saved.length - 1) + 'zz'; });
  const restore = html => html.replace(new RegExp(TOKEN + 'live(\\d+)zz', 'g'), (whole, i) => {
    if (saved[+i] === undefined) return whole;
    let inner = saved[+i].trim(), scope = '';
    const m = inner.match(/^@([fc]:[\w-]+):([\s\S]*)$/);
    if (m) { scope = m[1]; inner = m[2].trim(); }
    return `<span class="xv" data-scope="${esc(scope)}" data-x="${esc(inner)}">${esc(live.fill('{{' + inner + '}}', scope, false))}</span>`;
  });
  return { body: parts.join(''), restore };
}

// A hand-drawn figure (<svg> … </svg>) must reach the page in one piece. Markdown ends a block of
// raw HTML at the first blank line, so blank lines inside a figure are removed.
function keepFiguresWhole(body) {
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(/<svg\b[\s\S]*?<\/svg>/gi, svg => svg.replace(/\n[ \t]*(?=\n)/g, ''));
  }
  return parts.join('');
}

// [[word]] or [[shown words|glossary term]] → a tappable term defined in :::terms.
function terms(body) {
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(/\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g, (m, shown, term) => `<dfn class="z-term" data-term="${esc((term || shown).trim().toLowerCase())}">${shown}</dfn>`);
  }
  return parts.join('');
}
// round 12: {try: Drag the bob and watch it.} marks a sentence that asks the reader to use a control. The screen
// shows it as written; paper leaves it out. (Math and live values are already placeholders here, so the sentence
// holds no braces of its own.)
function tryMarks(body) {
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
  // round 19: the clause that sends the reader to the stage's boxes ("…, or tap a box to open that idea") is marked, so a
  // phone stage that draws no boxes can hide it
  for (let i = 0; i < parts.length; i += 2) parts[i] = parts[i].replace(/\{try:\s*([^{}]*?)\}/g, (m, t) => '<span class="z-try">' + t.replace(/(,?\s+or (?:tap|click|press|open) (?:a|any|one) (?:box|door)\b[^.;!?]*)/i, '<span class="z-doorhint">$1</span>') + '</span>');
  return parts.join('');
}
// [words](~name): a hover link. Words, figure parts and formula parts with the same name light together.
const hoverLinks = html => html.replace(/<a href="~([A-Za-z][\w-]*)">([\s\S]*?)<\/a>/g, '<span class="xl xl-$1" data-link="$1" tabindex="0">$2</span>');

function makeRenderer() {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false });
  md.linkify.set({ fuzzyLink: false });

  // > [!NOTE] / [!TIP] / [!IMPORTANT] → aside.note;  > [!WARNING] / [!CAUTION] → aside.note.warn;
  // > [!JUDGMENT] → aside.note.judge, which the page labels "Judgment" (the writer's estimate, not a source)
  md.core.ruler.after('inline', 'callouts', state => {
    const t = state.tokens;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'blockquote_open' || !t[i + 2] || t[i + 2].type !== 'inline') continue;
      const m = t[i + 2].content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|JUDGMENT|JUDGEMENT|INTERPRETATION|READING)\]\s*\n?/i);
      if (!m) continue;
      // round 19: > [!INTERPRETATION] (or [!READING]) is a cited author's reading of the facts, labeled "Interpretation"
      // with its source number; [!JUDGMENT] stays the writer's own
      const warn = /WARNING|CAUTION/i.test(m[1]), reading = /INTERPRETATION|READING/i.test(m[1]), judge = /JUDGE?MENT/i.test(m[1]) || reading;
      let depth = 0, j = i;
      for (; j < t.length; j++) { if (t[j].type === 'blockquote_open') depth++; if (t[j].type === 'blockquote_close' && --depth === 0) break; }
      t[i].tag = 'aside'; t[i].attrSet('class', warn ? 'note warn' : reading ? 'note judge reading' : judge ? 'note judge' : 'note');
      if (judge) t[i].attrSet('data-label', reading ? 'Interpretation' : 'Judgment');
      if (t[j]) t[j].tag = 'aside';
      const inl = t[i + 2];
      inl.content = inl.content.slice(m[0].length);
      if (inl.children && inl.children.length) {
        const first = inl.children[0];
        first.content = first.content.replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|JUDGMENT|JUDGEMENT|INTERPRETATION|READING)\]\s*/i, '');
        while (inl.children.length && (inl.children[0].type === 'softbreak' || (inl.children[0].type === 'text' && !inl.children[0].content))) inl.children.shift();
      }
    }
  });

  // Stable ids on headings. "## Title {#id}" sets the id by hand (a map links to it).
  // "{#id primer="…" needs="a b"}" also marks a prerequisite idea for the tutor.
  md.core.ruler.push('heading_ids', state => {
    const used = new Set(), t = state.tokens;
    const ATTR = /\s*\{#([A-Za-z][\w-]*)((?:\s+[a-z]+="[^"]*")*)\s*\}\s*$/;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'heading_open' || !/^h[1-4]$/.test(t[i].tag) || t[i].attrGet('id')) continue;
      const inl = t[i + 1];
      const want = inl.content.match(ATTR);
      if (want) {
        inl.content = inl.content.slice(0, want.index);
        // the attribute text may be split over several inline tokens: cut from the "{#"
        const kids = inl.children || [];
        let k = kids.length - 1, acc = '';
        for (; k >= 0; k--) { acc = (kids[k].content || '') + acc; if (/\{#/.test(kids[k].content || '')) break; }
        if (k >= 0) { kids[k].content = kids[k].content.replace(/\s*\{#[\s\S]*$/, ''); kids.splice(k + 1); }
        (want[2].match(/[a-z]+="[^"]*"/g) || []).forEach(a => { const [, n, v] = a.match(/([a-z]+)="([^"]*)"/); if (/^(primer|needs|stage)$/.test(n)) t[i].attrSet('data-' + n, v); });
      }
      let id = want ? want[1] : slug(inl.content), n = 2;
      while (used.has(id)) id = (want ? want[1] : slug(inl.content)) + '-' + n++;
      used.add(id); t[i].attrSet('id', id);
    }
  });

  // Tables: wrapped so they can scroll; right-aligned columns become number columns;
  // three or more text-heavy columns get the wide layout.
  md.core.ruler.push('tables', state => {
    const t = state.tokens;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'table_open') continue;
      let cols = 0, cells = 0, chars = 0, j = i;
      for (; j < t.length && t[j].type !== 'table_close'; j++) {
        if (t[j].type === 'th_open') cols++;
        if (t[j].type === 'inline' && t[j - 1] && t[j - 1].type === 'td_open') { cells++; chars += t[j].content.length; }
        if (t[j].type === 'th_open' || t[j].type === 'td_open') {
          const st = t[j].attrGet('style') || '';
          if (/text-align:\s*right/.test(st)) { t[j].attrs = (t[j].attrs || []).filter(a => a[0] !== 'style'); t[j].attrJoin('class', 'num'); }
        }
      }
      t[i].meta = { wide: cols >= 3 && cells && chars / cells > 32 };
    }
  });
  md.renderer.rules.table_open = (tokens, idx) => `<div class="table${tokens[idx].meta && tokens[idx].meta.wide ? ' wide' : ''}"><table>\n`;
  md.renderer.rules.table_close = () => '</table></div>\n';


  // ```mermaid → a diagram figure; other fences stay code blocks.
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, opts, env, self) => {
    const tk = tokens[idx];
    if (tk.info.trim().toLowerCase() === 'mermaid') return `<figure><div class="mermaid">${esc(tk.content.trim())}</div></figure>\n`;
    return fence(tokens, idx, opts, env, self);
  };
  return md;
}
let renderer = null;

// An italic-only paragraph right after a diagram, image or SVG becomes its caption.
function captions(html) {
  return html
    .replace(/<\/div><\/figure>\s*<p><em>([\s\S]*?)<\/em><\/p>/g, '</div><figcaption>$1</figcaption></figure>')
    .replace(/<p>(<img [^>]*>)<\/p>\s*<p><em>([\s\S]*?)<\/em><\/p>/g, '<figure>$1<figcaption>$2</figcaption></figure>')
    .replace(/(<svg[\s\S]*?<\/svg>)\s*<p><em>([\s\S]*?)<\/em><\/p>/g, (m, svg, cap) => `<figure>${svg}<figcaption>${cap}</figcaption></figure>`);
}

const words = html => (html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<template>[\s\S]*?<\/template>/g, ' ').replace(/<[^>]+>/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
const minutes = n => Math.max(1, Math.round(n / 200));

// A zoom doc: the intro (answer + map) and one <section class="idea"> per ## heading, with the
// gist in the header and the explanation in the body. Built here, so the page reads in full with
// no script at all.
// The closing Sources (or References) section's numbered list gets ids src-1, src-2, …; a bracketed number
// in the text ([3], [2, 5]) becomes a small link to that item. Code, math, figures and scripts are left alone.
// A number with no list item stays as typed, and the checker reports it.
function citations(html, notes) {
  const at = html.search(/<h2[^>]*>\s*(?:sources|references|bibliography|works cited)\b[^<]*<\/h2>\s*<ol[\s>]/i);
  if (at < 0) return html;
  const ol = html.indexOf('<ol', at), end = html.indexOf('</ol>', ol);
  let k = 0;
  const list = html.slice(ol, end).replace(/<li(?=[\s>])/g, () => `<li id="src-${++k}"`);
  html = html.slice(0, ol) + list + html.slice(end);
  const skip = /(<(code|pre|script|svg|template|style|kbd)[\s>][\s\S]*?<\/\2>|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|<[^>]+>)/g;
  let out = '', last = 0, m;
  const link = text => text.replace(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g, (all, nums) => {
    const ns = nums.split(/\s*,\s*/).map(Number);
    if (ns.some(n => n < 1 || n > k)) { if (notes) notes.push(`the source number [${nums}] has no item in the Sources list (it has ${k})`); return all; }
    return '<span class="z-cite">[' + ns.map(n => `<a href="#src-${n}" data-src="${n}">${n}</a>`).join(', ') + ']</span>';
  });
  while ((m = skip.exec(html))) { out += link(html.slice(last, m.index)) + m[0]; last = skip.lastIndex; }
  return out + link(html.slice(last));
}
const SOURCES_TITLE = /^(sources|references|bibliography|works cited|further reading)\b/i;
// research: the points that would change the doc's picture, kept together in one closing list (end matter)
const OPEN_TITLE = /^(open questions|what would change)\b/i;
function zoomLayout(html) {
  const cut = html.search(/<h2[\s>]/);
  const intro = cut < 0 ? html : html.slice(0, cut);
  const rest = cut < 0 ? '' : html.slice(cut);
  const parts = rest.split(/(?=<h2[\s>])/).filter(s => s.trim());
  let n = 0;
  // end matter: a Sources (or References) section with only end matter after it is not an idea
  const titleOf = part => ((part.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  const isSources = part => SOURCES_TITLE.test(titleOf(part));
  const isGloss = part => /^<h2[^>]*>[\s\S]*?<\/h2>\s*<div class="z-terms"/.test(part);
  const isOpenQ = part => OPEN_TITLE.test(titleOf(part));
  const endFrom = (() => { let k = parts.length; while (k > 0 && (isSources(parts[k - 1]) || isGloss(parts[k - 1]) || isOpenQ(parts[k - 1]))) k--; return k; })();
  const ideas = parts.map((part, pi) => {
    const h = part.match(/^<h2([^>]*)>([\s\S]*?)<\/h2>\s*/);
    if (!h) return part;
    const id = (h[1].match(/id="([^"]+)"/) || [])[1] || 'idea-' + (n + 1);
    let after = part.slice(h[0].length);
    let gist = '';
    const g = after.match(/^<p>([\s\S]*?)<\/p>\s*/);
    if (g) { gist = g[1]; after = after.slice(g[0].length); }
    if (pi >= endFrom && isSources(part)) return `<section class="z-sources" aria-labelledby="${id}"><h2${h[1]}>${h[2]}</h2>${gist ? `<p>${gist}</p>` : ''}${after}</section>\n`;
    if (pi >= endFrom && isOpenQ(part)) return `<section class="z-openq" aria-labelledby="${id}"><h2${h[1]}>${h[2]}</h2>${gist ? `<p>${gist}</p>` : ''}${after}</section>\n`;
    const glossary = /^<div class="z-terms"/.test(after.trim()) && !gist;
    if (glossary) return `<section class="z-glossary" aria-labelledby="${id}"><h2${h[1]}>${h[2]}</h2>${after}</section>\n`;
    n++;
    const w = words(after);
    const extra = ['primer', 'needs', 'stage'].map(k => { const m = h[1].match(new RegExp(`data-${k}="([^"]*)"`)); return m ? ` data-${k}="${m[1]}"` : ''; }).join('');
    // a tool idea (background some readers have): it has a primer or its title starts "Tool:"; it gets no number
    const tool = /data-primer="/.test(h[1]) || /^\s*Tool\s*:/i.test(h[2].replace(/<[^>]+>/g, '')) ? ' data-tool=""' : '';
    return `<section class="idea" data-idea="${esc(id)}" data-n="${n}" data-min="${minutes(w)}"${extra}${tool}>
<header class="idea-head"><h2${h[1]}><span class="idea-n" aria-hidden="true"></span><span class="idea-t">${tool ? h[2].replace(/^(\s*)(Tool\s*:\s*)(\p{Ll})?/iu, (m0, a, b, c) => a + '<span class="z-toolpre">' + b + '</span>' + (c ? c.toUpperCase() : '')) : h[2]}</span></h2>${gist ? `<p class="gist">${gist}</p>` : ''}</header>
<div class="idea-body">
${after}</div>
</section>\n`;
  });
  return { html: `<div class="z-intro">\n${intro}</div>\n<div class="ideas">\n${ideas.join('')}</div>\n`, count: n };
}

// The repo a doc's :::code panels read from: its `repo:` (or `project:`) front matter, else the
// linked project folder.
function repoFor(file, meta, project) {
  const want = meta.repo || meta.project;
  const raw = want ? want.replace(/^~(?=$|\/)/, os.homedir()) : project || null;
  return raw ? path.resolve(path.dirname(file), raw) : null;
}

// Everything the page needs, built once per request.
function build(file, project) {
  const src = fs.readFileSync(file, 'utf8');
  newToken();
  const { meta, body } = frontMatter(src);
  const repo = repoFor(file, meta, project);
  const notes = [];
  const env = { repo, notes, figDefaults: {}, checkScopes: {}, line0: src.slice(0, src.length - body.length).split('\n').length - 1 };
  const bl = blocks(body, env);
  const interactive = bl.figs.length > 0 || bl.checks.some(c => c.kind === 'num' || c.kind === 'choice') || /\{\{@c:/.test(bl.body);
  // How a live value is written before the page script runs: from the figure's or check's defaults.
  const live = {
    fill: (text, scope, inTex) => {
      let sc;
      if (/^c:/.test(scope)) sc = env.checkScopes[scope.slice(2)] || X.scope();
      else { const id = scope.slice(2); sc = X.scope(env.figDefaults, env.figDefaults[id] || {}); }
      return X.fill(text, sc, inTex);
    }
  };
  const math = protectMath(terms(keepFiguresWhole(bl.body)), interactive || bl.checks.length ? live : null);
  const lv = interactive || bl.checks.length ? protectLive(math.body, live) : { body: math.body, restore: h => h };
  renderer = renderer || makeRenderer();
  let html = captions(math.restore(lv.restore(renderer.render(tryMarks(lv.body)))));
  html = hoverLinks(html);
  html = html.replace(new RegExp('<p>' + TOKEN + 'code(\\d+)zz</p>', 'g'), (m, i) => (bl.codes[+i] ? codeHtml(bl.codes[+i]) : m));
  html = html.replace(new RegExp('<p>' + TOKEN + 'fig(\\d+)zz</p>', 'g'), (m, i) => (bl.figs[+i] ? bl.figs[+i].html : m));
  // Title: front matter, else the first "# " heading (which then stays as the page's h1).
  let title = meta.title;
  const h1 = html.match(/^\s*<h1[^>]*>([\s\S]*?)<\/h1>\s*/);
  if (h1 && !title) title = h1[1].replace(/<[^>]+>/g, '');
  if (h1) html = html.slice(h1[0].length);
  title = title || path.basename(file, '.md');
  html = citations(html, notes);
  const zoom = /^zoom$/i.test(meta.layout || '');
  if (meta.open && !/^(overview|explain|everything|all)$/i.test(String(meta.open).trim())) notes.push(`open: “${meta.open}” must be overview, explain or everything`);
  if (meta.kind && !/^reference$/i.test(String(meta.kind).trim())) notes.push(`kind: “${meta.kind}” is not known (the one kind is reference)`);
  const total = words(html);
  if (zoom) html = zoomLayout(html).html;
  // What the tutor knows about the doc's structure (ids, titles, prerequisites, glossary).
  const sections = [];
  html.replace(/<h2([^>]*)>([\s\S]*?)<\/h2>/g, (m, attrs, inner) => {
    const id = (attrs.match(/id="([^"]+)"/) || [])[1]; if (!id) return m;
    const get = k => (attrs.match(new RegExp(`data-${k}="([^"]*)"`)) || [])[1];
    sections.push({ id, title: unesc(inner.replace(/<[^>]+>/g, '')).trim(), primer: get('primer') || null, needs: (get('needs') || '').split(/\s+/).filter(Boolean) });
    return m;
  });
  // stage="…" on a heading must name values the doc's stage figure has
  const stageFig = bl.figs.find(f => f.stage);
  html.replace(/<h2[^>]*data-stage="([^"]*)"[^>]*>([\s\S]*?)<\/h2>/g, (m, spec, inner) => {
    const t = unesc(inner.replace(/<[^>]+>/g, '')).trim();
    if (!stageFig) { notes.push(`“${t}” has stage="…" but no figure in this doc has a "stage: yes" line`); return m; }
    unesc(spec).split(/\s*;\s*/).filter(Boolean).forEach(a => { const n = (a.match(/^\s*([A-Za-z_]\w*)\s*=/) || [])[1]; if (!n) notes.push(`“${t}”: stage="${unesc(spec)}" must look like name=value; name=value`); else if (stageFig.names.indexOf(n) < 0) notes.push(`“${t}”: the stage figure has no value named “${n}”`); });
    return m;
  });
  // with a stage, every idea names its state, so the rail and the strips always show where the reader is
  if (stageFig && zoom) sections.forEach(sx => { if (!/^words used here$/i.test(sx.title) && !html.includes(`class="z-sources" aria-labelledby="${sx.id}"`) && !html.includes(`class="z-openq" aria-labelledby="${sx.id}"`) && !new RegExp(`<h2[^>]*id="${sx.id.replace(/[^\w-]/g, '')}"[^>]*data-stage=|<h2[^>]*data-stage=[^>]*id="${sx.id.replace(/[^\w-]/g, '')}"`).test(html)) notes.push(`“${sx.title}” has no stage="…": with a stage, every idea names the state it shows (a Tool idea too: being listed in another idea's needs= is not enough)`); });
  if (bl.figs.filter(f => f.stage).length > 1) notes.push('more than one figure has "stage: yes"; a doc has one stage');
  const termList = [];
  html.replace(/<div class="z-terms"[\s\S]*?<\/div>/g, block => { block.replace(/<li><strong>([\s\S]*?)<\/strong>\s*:?\s*([\s\S]*?)<\/li>/g, (m, t, d) => { termList.push({ names: [unesc(t.replace(/<[^>]+>/g, ''))], text: unesc(d.replace(/<[^>]+>/g, '')).trim() }); }); });
  return { meta, html, title, zoom, total, notes, repo, sections, terms: termList, figs: bl.figs, checks: bl.checks, body, mathCount: math.count, interactive };
}

/**
 * Renders the Markdown file at `file` into a full page.
 *   kitUrl: where the kit is served from (e.g. "/_kit/")
 *   layout: the layout template text (the kit's doc-layout.html)
 *   threadsUrl: the doc's threads file, relative to the page
 *   project: the linked project folder (from <name>.project.json), used by :::code when the doc
 *            names no `repo:` of its own
 *   state: what the page has saved about its reader (<name>.reader.json), handed back to the page
 */
// rewrites: <older doc> (a doc that replaces another): the older doc's words, as plain text in a template, so the
// checker can hold the new doc's length against it. Its code, drawings and the numbers in its tables are left out.
function rewritesOf(file, meta, project, notes) {
  if (!meta.rewrites) return '';
  const sp = path.resolve(path.dirname(file), String(meta.rewrites).trim().replace(/^~(?=$|\/)/, os.homedir()));
  if (!fs.existsSync(sp) || !fs.statSync(sp).isFile()) { notes.push(`rewrites: “${meta.rewrites}” is not a file next to this doc`); return ''; }
  let h;
  try { h = build(sp, project).html; } catch (e) { notes.push(`rewrites: “${meta.rewrites}” could not be read: ${e.message}`); return ''; }
  h = h.replace(/<(pre|svg|script|style|template)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/g, (m, t, c) => ' ' + c.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(w => /\p{L}/u.test(w)).join(' ') + ' ')
    .replace(/<[^>]+>/g, ' ');
  const text = unesc(h).replace(/\s+/g, ' ').trim();
  const n = (text.match(/[\p{L}\p{N}]+(?:['’.,\-/][\p{L}\p{N}]+)*/gu) || []).length;
  return `<template id="z-rewrites" data-name="${esc(path.basename(sp))}" data-words="${n}">${esc(text)}</template>`;
}

function renderDoc({ file, kitUrl, layout, threadsUrl, base, project, state }) {
  const b = build(file, project);
  const { meta, title, zoom, notes, body } = b;
  const html = b.html + rewritesOf(file, meta, project, notes);
  const chips = ['date', 'sources', 'for', 'status'].filter(k => meta[k]).map(k => `<span>${esc(meta[k])}</span>`).join('');
  const needsMath = b.mathCount || /\\\(|\\\[|\$\$/.test(body) || b.checks.length;
  const katex = needsMath
    ? '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">\n<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>\n<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>'
    : '';
  const hljs = /<code class="language-(?!mermaid)/.test(html) || b.figs.some(f => /"code":\[\{/.test(f.html)) ? `<script src="${kitUrl}vendor/highlight.min.js"></script>` : '';
  const note = notes.length ? `<script>window.DOC_NOTES = ${JSON.stringify(notes).replace(/</g, '\\u003c')};</script>` : '';
  const data = { base, sections: b.sections, terms: b.terms, project: !!(meta.repo || meta.project) && !!b.repo, zoom, figures: b.figs.length, checks: b.checks.length, state: state || null };
  const tutor = `<script type="application/json" id="tutor-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  const scripts = [`<script src="${kitUrl}doc-expr.js"></script>`, b.figs.length ? `<script src="${kitUrl}figure.js"></script>` : '', `<script src="${kitUrl}tutor.js"></script>`].filter(Boolean).join('\n');
  const fill = {
    kit: kitUrl, title: esc(title), meta: (chips ? `<p class="meta">${chips}</p>` : '') + (state && state.last && state.last.section && state.last.y > 700 ? '<p class="t-resume-slot" aria-hidden="true"></p>' : ''), content: html, threads: esc(threadsUrl),
    katex: [katex, hljs, note].filter(Boolean).join('\n'), base: esc(base), tutor, scripts,
    mainClass: zoom ? 'zoom' : 'plain', minutes: String(minutes(b.total)),
    // round 14: open: overview | explain | everything sets the depth a first-time reader starts at
    // round 15: kind: reference (plan 9) keeps the lookup tables at every depth, Overview included
    mainAttrs: (() => { const o = { overview: 1, explain: 2, everything: 3, all: 3 }[String(meta.open || '').trim().toLowerCase()]; return (o ? ` data-open="${o}"` : '') + (/^reference$/i.test(String(meta.kind || '').trim()) ? ' data-kind="reference"' : '') + (meta.reader ? ' data-made-short="1"' : ''); })()
  };
  return layout.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
}

/* A short piece of Markdown written by the model (another explanation, feedback on an answer),
   turned into safe HTML: no raw HTML, math kept for KaTeX, a ```svg drawing cleaned and kept. */
let fragMd = null;
function cleanSvg(svg) {
  const s = String(svg).trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return null;
  if (/<(script|foreignObject|iframe|image|use|style|a)\b/i.test(s)) return null;
  return s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/\s(xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/\swidth="[^"]*"/i, '').replace(/\sheight="[^"]*"/i, '');
}
// A ```bars fence from the model: {"bars":[{"label":"particle 1","value":0.1},…],"accent":[2]}. The kit draws
// it, so every bar is to scale and every number sits above its own bar; a model's free drawing cannot promise that.
function drawBars(src) {
  let d; try { d = JSON.parse(String(src).trim()); } catch (e) { return null; }
  const bars = (d && Array.isArray(d.bars) ? d.bars : []).filter(b => b && isFinite(+b.value) && +b.value >= 0).slice(0, 8);
  if (!bars.length) return null;
  const acc = new Set([].concat(d.accent || []).map(Number));
  const W = 340, H = 220, top = 28, base = 182, max = Math.max(...bars.map(b => +b.value)) || 1;
  const slot = (W - 16) / bars.length, bw = Math.min(56, slot * 0.6);
  const t = x => esc(String(x)).slice(0, 24);
  const num = v => { const r = Math.round(v * 1000) / 1000; return String(r); };
  const parts = bars.map((b, i) => {
    const h = (base - top) * (+b.value / max), x = 8 + slot * i + (slot - bw) / 2, cls = acc.has(i) ? 'accent' : 'muted';
    return `<rect x="${x.toFixed(1)}" y="${(base - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}" rx="3" fill="currentColor" class="${cls}"/>` +
      `<text x="${(x + bw / 2).toFixed(1)}" y="${(base - h - 7).toFixed(1)}" text-anchor="middle" font-size="13" fill="currentColor">${num(+b.value)}</text>` +
      `<text x="${(x + bw / 2).toFixed(1)}" y="${base + 20}" text-anchor="middle" font-size="12" fill="currentColor" class="muted">${t(b.label)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(String(d.title || 'bars')).slice(0, 120)}"><line x1="4" y1="${base}" x2="${W - 4}" y2="${base}" stroke="currentColor" class="muted"/>${parts}</svg>`;
}
function renderFragment(text) {
  if (!fragMd) {
    fragMd = new MarkdownIt({ html: false, linkify: false, typographer: false });
    const f = fragMd.renderer.rules.fence;
    fragMd.renderer.rules.fence = (tokens, idx, opts, env, self) => {
      const tk = tokens[idx];
      if (/^svg$/i.test(tk.info.trim())) { const c = cleanSvg(tk.content); return c ? `<figure class="t-drawn">${c}</figure>\n` : ''; }
      if (/^bars$/i.test(tk.info.trim())) { const c = drawBars(tk.content); return c ? `<figure class="t-drawn">${c}</figure>\n` : ''; }
      return f(tokens, idx, opts, env, self);
    };
  }
  newToken();
  const math = protectMath(String(text || ''), null);
  return math.restore(fragMd.render(math.body));
}

/* The doc as the tutor model reads it: title, sections and glossary. */
function outline(file, project) {
  const b = build(file, project);
  return { title: b.title, reader: b.meta.reader || '', goal: b.meta.goal || '', sections: b.sections, terms: b.terms, repo: b.repo };
}

/* A doc the renderer could not build still shows as a readable page: what went wrong, then the source. */
function renderError({ file, kitUrl, error }) {
  let src = ''; try { src = fs.readFileSync(file, 'utf8'); } catch (e) {}
  const stack = String((error && error.stack) || '').split('\n').slice(0, 4).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(path.basename(file))}: could not be built</title><link rel="stylesheet" href="${kitUrl}doc.css"></head><body>
<main class="plain" data-render-error="${esc(String(error && error.message))}"><h1>${esc(path.basename(file, '.md'))}</h1>
<aside class="note warn"><p><strong>This doc could not be built.</strong> ${esc(String(error && error.message))}</p><p>The text below is the doc's source, so nothing is lost. Run the checker to find the block at fault.</p><details><summary>Where it failed</summary><pre>${esc(stack)}</pre></details></aside>
<pre style="white-space:pre-wrap">${esc(src)}</pre></main></body></html>`;
}

module.exports = { renderDoc, renderError, renderFragment, frontMatter, readCode, codeHtml, symKey, outline, build };
