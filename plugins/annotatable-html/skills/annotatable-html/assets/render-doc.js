/*!
 * render-doc.js: turns a Markdown doc into a full page through the shared doc kit.
 * The bridge calls it on every request, so a change to the kit (layout, styles, components,
 * comment engine) shows up in every doc at once. A doc is content only:
 *
 *   ---
 *   title: How the image cache works
 *   date: Dec 13, 2026
 *   sources: the vendor docs and our load tests
 *   ---
 *   The key finding in two to four sentences.
 *
 *   ## A section
 *   Text, lists, tables (`---:` right-aligns a number column), code fences,
 *   math as \( inline \), \[ display \] or $$ display $$,
 *   > [!NOTE] / > [!WARNING] callouts,
 *   ```mermaid diagrams, followed by an *italic line* that becomes the caption,
 *   <details><summary>…</summary> … </details> for long side detail, raw <svg> figures.
 */
const fs = require('fs');
const path = require('path');
const MarkdownIt = require('./vendor/markdown-it.min.js');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = s => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';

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

// Math must reach the page untouched (Markdown would eat its backslashes and underscores).
// It is swapped for placeholders before parsing and put back, escaped, after; doc.js renders it.
// Single-dollar math is not supported on purpose: prices like "$5 or $10" are common in docs.
function protectMath(body) {
  const saved = [];
  const keep = s => { saved.push(s); return 'zzmathzz' + (saved.length - 1) + 'zz'; };
  // leave code fences and inline code alone
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/\$\$[\s\S]+?\$\$/g, keep)
      .replace(/\\\[[\s\S]+?\\\]/g, keep)
      .replace(/\\\([\s\S]+?\\\)/g, keep);
  }
  return { body: parts.join(''), restore: html => html.replace(/zzmathzz(\d+)zz/g, (_, i) => esc(saved[+i])), count: saved.length };
}

// A hand-drawn figure (<svg> … </svg>) must reach the page in one piece. Markdown ends a block of
// raw HTML at the first blank line, so a blank line inside a figure would cut it in half and spill
// its labels out as text. Blank lines carry no meaning inside SVG, so they are removed.
function keepFiguresWhole(body) {
  const parts = body.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(/<svg\b[\s\S]*?<\/svg>/gi, svg => svg.replace(/\n[ \t]*(?=\n)/g, ''));
  }
  return parts.join('');
}

function makeRenderer() {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false });
  md.linkify.set({ fuzzyLink: false });   // only real web addresses become links, not file names like README.md

  // > [!NOTE] / [!TIP] / [!IMPORTANT] → aside.note;  > [!WARNING] / [!CAUTION] → aside.note.warn
  md.core.ruler.after('inline', 'callouts', state => {
    const t = state.tokens;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'blockquote_open' || !t[i + 2] || t[i + 2].type !== 'inline') continue;
      const m = t[i + 2].content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n?/i);
      if (!m) continue;
      const warn = /WARNING|CAUTION/i.test(m[1]);
      let depth = 0, j = i;
      for (; j < t.length; j++) { if (t[j].type === 'blockquote_open') depth++; if (t[j].type === 'blockquote_close' && --depth === 0) break; }
      t[i].tag = 'aside'; t[i].attrSet('class', warn ? 'note warn' : 'note');
      if (t[j]) t[j].tag = 'aside';
      const inl = t[i + 2];
      inl.content = inl.content.slice(m[0].length);
      if (inl.children && inl.children.length) {
        const first = inl.children[0];
        first.content = first.content.replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i, '');
        while (inl.children.length && (inl.children[0].type === 'softbreak' || (inl.children[0].type === 'text' && !inl.children[0].content))) inl.children.shift();
      }
    }
  });

  // Stable ids on h2/h3 so sections can be linked and the section rail can jump to them.
  md.core.ruler.push('heading_ids', state => {
    const used = new Set(), t = state.tokens;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'heading_open' || !/^h[1-4]$/.test(t[i].tag) || t[i].attrGet('id')) continue;
      let id = slug(t[i + 1].content), n = 2;
      while (used.has(id)) id = slug(t[i + 1].content) + '-' + n++;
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

/**
 * Renders the Markdown file at `file` into a full page.
 *   kitUrl: where the kit is served from (e.g. "/_kit/")
 *   layout: the layout template text (the kit's doc-layout.html)
 *   threadsUrl: the doc's threads file, relative to the page
 */
function renderDoc({ file, kitUrl, layout, threadsUrl, base }) {
  const src = fs.readFileSync(file, 'utf8');
  const { meta, body } = frontMatter(src);
  const math = protectMath(keepFiguresWhole(body));
  renderer = renderer || makeRenderer();
  let html = captions(math.restore(renderer.render(math.body)));
  // Title: front matter, else the first "# " heading (which then stays as the page's h1).
  let title = meta.title;
  const h1 = html.match(/^\s*<h1[^>]*>([\s\S]*?)<\/h1>\s*/);
  if (h1 && !title) title = h1[1].replace(/<[^>]+>/g, '');
  if (h1) html = html.slice(h1[0].length);
  title = title || path.basename(file, '.md');
  const chips = ['date', 'sources', 'for', 'status'].filter(k => meta[k]).map(k => `<span>${esc(meta[k])}</span>`).join('');
  const katex = math.count || /\\\(|\\\[|\$\$/.test(body)
    ? '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">\n<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>\n<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>'
    : '';
  const fill = { kit: kitUrl, title: esc(title), meta: chips ? `<p class="meta">${chips}</p>` : '', content: html, threads: esc(threadsUrl), katex, base: esc(base) };
  return layout.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
}

module.exports = { renderDoc, frontMatter };
