/*!
 * tutor.js: the part of a doc that adapts to its reader. Loaded on every doc, after doc.js.
 *
 * On every doc (old plain docs too):
 *   - any block can be explained again: simpler, analogy, example with new numbers, picture, deeper,
 *     or "I'm lost" (the tutor finds the missing idea and teaches it). Prepared :::alt versions show
 *     at once; the rest stream in from the fast model. A version can be kept in place of the block.
 *   - in a doc linked to a project, "Show the code" finds the real lines
 *   - the page remembers where the reader stopped and offers to continue there
 * On docs that use them:
 *   - "Do you remember …?" primers (## Heading {#id primer="…"}): "Not really" opens that idea and moves
 *     it right before the first idea that needs it
 *   - graded :::check blocks: numbers checked on the page with trap-aware feedback and new-number
 *     variants; free answers graded by the model against the doc's own model answer and wrong ideas
 *
 * Model calls go to the helper (POST /__tutor/ask) and stream in. Nothing waits on them: the authored
 * doc is always shown first, and when the helper or the model is down every feature falls back to what
 * the doc already holds.
 */
(function () {
  'use strict';
  var main = document.querySelector('main');
  if (!main || /[?&]az-snap\b/.test(location.search)) return;
  var X = window.DocExpr;
  var dataEl = document.getElementById('tutor-data');
  var D = {};
  try { D = dataEl ? JSON.parse(dataEl.textContent) : {}; } catch (e) { D = {}; }
  var cfg = window.ANNOTATE_CONFIG || {};
  D.base = D.base || cfg.base || location.pathname.replace(/^\//, '').replace(/\.html?$/, '');
  D.sections = D.sections || []; D.terms = D.terms || [];
  var KINDS = { simpler: 'Simpler', analogy: 'Analogy', example: 'Example', picture: 'Picture', deeper: 'Deeper' };
  var served = /^https?:$/.test(location.protocol);
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var Z = window.ZOOM || null;

  /* ------------------------------------------------------------------ helpers */
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function readLS(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function writeLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  var ICON = {
    spark: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l1.4 4.1 4.1 1.4-4.1 1.4L8 12.5 6.6 8.4 2.5 7l4.1-1.4z" fill="currentColor"/><path d="M13 11.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>'
  };

  // Model answers hold math: KaTeX is loaded on first need if the doc itself had none.
  var katexLoading = null;
  function loadKatex() {
    if (window.renderMathInElement) return Promise.resolve();
    if (katexLoading) return katexLoading;
    var V = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/';
    var add = function (src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); };
    var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = V + 'katex.min.css'; document.head.appendChild(css);
    katexLoading = add(V + 'katex.min.js').then(function () { return add(V + 'contrib/auto-render.min.js'); }).catch(function () {});
    return katexLoading;
  }
  function math(node) {
    if (!node) return;
    var go = function () {
      if (!window.renderMathInElement) return;
      window.renderMathInElement(node, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false }], ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'], throwOnError: false, preProcess: window.DocTexWords, trust: function (c) { return c.command === '\\htmlClass'; } });
    };
    if (window.renderMathInElement) go();
    else if (/\\\(|\\\[|\$\$/.test(node.textContent)) loadKatex().then(go);
  }
  // A piece of the page as a reader sees it, cut at a whole word: each formula once, as its visible
  // symbols (never its TeX source or its hidden MathML copy).
  function shortText(node, max) {
    if (!node) return '';
    var c = node.cloneNode(true);
    c.querySelectorAll('.t-ui, script, style, template, .katex-mathml').forEach(function (n) { n.remove(); });
    var t = norm(c.textContent);
    if (t.length <= max) return t;
    var cut = t.slice(0, max), sp = cut.lastIndexOf(' ');
    return (sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,;:.(]+$/, '') + '…';
  }
  // The plain text of a piece of the page, as the model should read it: math as TeX, figures as their source.
  function plainOf(node) {
    if (!node) return '';
    if (node.matches && node.matches('figure.xp') && window.FIGS) { var d = window.FIGS.describe(node.getAttribute('data-fig')); if (d) return d; }
    var c = node.cloneNode(true);
    c.querySelectorAll('.t-ui, .copy, script, style, template, .t-hidden, .gutter, .z-mm-paper').forEach(function (n) { n.remove(); });
    c.querySelectorAll('.katex-display').forEach(function (k) { var a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '\n\\[' + a.textContent + '\\]\n' : k.textContent)); });
    c.querySelectorAll('.katex').forEach(function (k) { var a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '\\(' + a.textContent + '\\)' : k.textContent)); });
    c.querySelectorAll('.mermaid').forEach(function (m) { m.replaceWith(document.createTextNode('[diagram]\n' + (m.getAttribute('data-src') || ''))); });
    c.querySelectorAll('svg').forEach(function (s) { s.replaceWith(document.createTextNode('[figure: ' + (s.getAttribute('aria-label') || 'drawing') + '] ' + s.textContent.replace(/\s+/g, ' '))); });
    c.querySelectorAll('tr').forEach(function (tr) { tr.appendChild(document.createTextNode('\n')); });
    c.querySelectorAll('td,th').forEach(function (td) { td.appendChild(document.createTextNode(' | ')); });
    c.querySelectorAll('p,li,h2,h3,h4,pre,div,dd,dt').forEach(function (p) { p.appendChild(document.createTextNode('\n')); });
    return c.textContent.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }

  /* ------------------------------------------------------------------ what the page remembers */
  // In localStorage right away, and in "<doc>.reader.json" through the helper (so the tutor model can
  // read it and it survives a new browser). The newer of the two wins.
  var LSK = 'tutor::' + D.base;
  var S = (function () {
    var a = D.state || null, b = readLS(LSK, null);
    var s = (a && b) ? ((a.updated || 0) > (b.updated || 0) ? a : b) : (a || b || {});
    s.v = 2; s.checks = s.checks || {}; s.lost = s.lost || []; s.kept = s.kept || {}; s.know = s.know || {};
    return s;
  })();
  var saveTimer = null;
  // A browser driven by a test (navigator.webdriver: Playwright, Selenium) never writes <doc>.reader.json, so a test
  // run cannot leave "Back to …" or read marks the user later sees (round 9). A test that checks saving opts in with
  // ?save-reading=1 in the address or localStorage 'annot::save-reading' = '1'.
  var AUTOMATED = (function () { try { return navigator.webdriver === true && !/[?&]save-reading=1\b/.test(location.search) && localStorage.getItem('annot::save-reading') !== '1'; } catch (e) { return navigator.webdriver === true; } })();
  function save() {
    S.updated = Date.now();
    try { S.zoom = JSON.parse(localStorage.getItem('zoom2::' + location.pathname) || 'null'); } catch (e) {}
    writeLS(LSK, S);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!served || AUTOMATED) return;
      fetch('/__tutor/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: D.base, state: S }) }).catch(function () {});
    }, 800);
  }

  /* ------------------------------------------------------------------ talking to the helper */
  var offline = !served;
  function ask(body, on) {
    if (offline && !body.retry) return Promise.reject(new Error('offline'));
    return fetch('/__tutor/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ base: D.base }, body)) }).then(function (res) {
      if (!res.ok || !res.body) throw new Error('the helper answered ' + res.status);
      var rd = res.body.getReader(), dec = new TextDecoder(), buf = '', last = null;
      var pump = function () {
        return rd.read().then(function (r) {
          if (r.value) buf += dec.decode(r.value, { stream: true });
          var lines = buf.split('\n'); buf = lines.pop();
          lines.forEach(function (l) { if (!l.trim()) return; var ev; try { ev = JSON.parse(l); } catch (e) { return; } if (ev.t === 'done') last = ev; else on(ev); });
          if (r.done) { if (!last) throw new Error('the answer was cut off'); if (!last.ok) throw new Error(last.error || 'the model did not answer'); return last; }
          return pump();
        });
      };
      return pump();
    }, function () { offline = true; throw new Error('offline'); });
  }
  var OFFLINE_MSG = 'The tutor is offline right now (the docs helper or the model is not answering), so only what the doc already holds is shown.';

  /* ------------------------------------------------------------------ sections */
  var secMeta = {};
  D.sections.forEach(function (s) { secMeta[s.id] = s; });
  // The section a node belongs to: a zoom idea, or in a plain doc the run of blocks under one h2.
  function sectionOf(node) {
    var s = node.closest && node.closest('section.idea');
    if (s) { var id = s.getAttribute('data-idea'); return { id: id, title: (secMeta[id] || {}).title || id, node: s, text: plainOf(s.querySelector('.idea-body')) }; }
    var top = node; while (top.parentElement && top.parentElement !== main) top = top.parentElement;
    var h = top; while (h && !(h.tagName === 'H2')) h = h.previousElementSibling;
    if (!h) return { id: '', title: document.title, node: null, text: '' };
    var text = plainOf(h), n = h.nextElementSibling, count = 0;
    while (n && n.tagName !== 'H2' && count++ < 60) { text += '\n' + plainOf(n); n = n.nextElementSibling; }
    return { id: h.id, title: h.textContent.trim(), node: h, text: text };
  }

  /* ------------------------------------------------------------------ blocks the reader can ask about */
  var BLOCK = 'p, ul, ol, figure, .table, aside.note, blockquote, .katex-display, .z-formula';
  var NOT = '.t-ui, .t-check, .z-check, .z-terms, .t-alt-src, .meta, .t-kept, h1, h2, h3, h4, summary, figure.z-code, .z-map, .idea-head, .z-glossary, .xp-controls, .xp-steps, .z-step-ctl, .doc-list';
  function blockOf(node) {
    if (!node || node.nodeType !== 1) node = node && node.parentElement;
    if (!node || !main.contains(node) || node.closest(NOT)) return null;
    var found = null;
    for (var e = node; e && e !== main; e = e.parentElement) if (e.matches(BLOCK)) found = e;
    if (found && found.matches('.katex-display')) found = found.closest('p') || found;
    if (found && found.closest('.z-formula')) found = found.closest('.z-formula');
    return found;
  }
  function keyOf(block) { var s = sectionOf(block); return (s.id || 'top') + ':' + hash(norm(block.textContent).slice(0, 300)); }

  // Explanations the writer prepared (:::alt), attached to the block just above them.
  var alts = new Map();
  main.querySelectorAll('details.t-alt-src').forEach(function (d) {
    var prev = d.previousElementSibling;
    while (prev && prev.matches('details.t-alt-src')) prev = prev.previousElementSibling;
    var block = prev && (prev.matches(BLOCK) ? prev : blockOf(prev.lastElementChild || prev));
    if (!block) return;
    var c = d.cloneNode(true); c.querySelector('summary').remove();
    var m = alts.get(block) || {}; m[d.getAttribute('data-kind')] = c.innerHTML; alts.set(block, m);
    d.classList.add('t-hidden');
    block.classList.add('t-has-alt');
  });

  // The gutter button (mouse) and a tap (touch) open the tools under a block.
  var touchUI = matchMedia('(hover: none), (max-width: 759px)');
  var gut = el('button', 't-gut t-ui', ICON.spark);
  gut.type = 'button'; gut.setAttribute('aria-label', 'Explain this another way'); gut.title = 'Explain this another way, or say you are lost';
  document.body.appendChild(gut);
  var gutBlock = null, hideGut = null;
  function placeGut(block) {
    if (gutBlock) gutBlock.classList.remove('t-picked');
    var sel = getSelection();
    if (!block || !block.getClientRects().length || (sel && !sel.isCollapsed)) { gut.classList.remove('on', 'touch'); gutBlock = null; return; }
    var r = block.getBoundingClientRect(), mr = main.getBoundingClientRect();
    var pad = parseFloat(getComputedStyle(main).paddingLeft) || 0;
    if (touchUI.matches) {
      // on touch: at the block's top right corner, in the page margin, with the block tinted
      gut.style.top = (scrollY + r.top - 6) + 'px';
      gut.style.left = (scrollX + Math.min(innerWidth - 46, mr.right - pad - 26)) + 'px';
      block.classList.add('t-picked');
    } else {
      // in the left gutter; when the gutter is too narrow (a side panel pushed the column left), in the
      // right margin at the block's top, or just above the block's top right corner. Never on the text.
      var x = Math.min(r.left, mr.left + pad) - 38, y = r.top + 1;
      if (x < 6) {
        x = r.right + 8;
        if (x + 30 > innerWidth - 4) { x = Math.max(6, r.right - 30); y = r.top - 32; }
      }
      gut.style.top = (scrollY + y) + 'px';
      gut.style.left = (scrollX + x) + 'px';
    }
    gut.classList.toggle('touch', touchUI.matches);
    gut.classList.add('on'); gutBlock = block;
    window.dispatchEvent(new Event('t-gut-shown'));
  }
  // the column moves (a side panel opens, the window narrows): the spark moves with its block
  var regut = function () { if (gutBlock) placeGut(gutBlock); };
  if (window.ResizeObserver) new ResizeObserver(regut).observe(main);
  new MutationObserver(function () { requestAnimationFrame(regut); setTimeout(regut, 320); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  addEventListener('resize', regut);
  // A spot inside a comment's box or highlight belongs to that comment, not to the tutor.
  function inComment(e) {
    if (e.target.closest && e.target.closest('mark.az-hl')) return true;
    var boxes = document.querySelectorAll('az-box');
    for (var i = 0; i < boxes.length; i++) { var b = boxes[i].getBoundingClientRect(); if (b.width > 2 && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) return true; }
    return false;
  }
  main.addEventListener('mousemove', function (e) {
    if (touchUI.matches) return;
    var b = blockOf(e.target);
    if (b && b !== gutBlock) placeGut(b);
    clearTimeout(hideGut);
    if (!b) hideGut = setTimeout(function () { placeGut(null); }, 700);
  });
  gut.addEventListener('mouseenter', function () { clearTimeout(hideGut); });
  gut.addEventListener('click', function () { if (gutBlock) openTools(gutBlock); });
  // Touch: a tap on a block only shows the spark (nothing moves). A tap on the spark opens the row.
  document.addEventListener('click', function (e) {
    if (!touchUI.matches || e.target.closest('.t-gut')) return;
    var sel = getSelection(); if (sel && !sel.isCollapsed) return placeGut(null);
    if (!main.contains(e.target) || inComment(e) || e.target.closest('a, button, input, textarea, select, label, summary, dfn, mark, .t-ui, svg, .mermaid, .xl, .z-legend, figure.xp, .katex, .idea-head')) return placeGut(null);
    var b = blockOf(e.target);
    placeGut(b && b !== gutBlock ? b : null);
  });
  document.addEventListener('selectionchange', function () { var sel = getSelection(); if (sel && !sel.isCollapsed && gutBlock) placeGut(null); });

  var openRow = null;
  function closeTools() { if (openRow) { openRow.remove(); if (openRow._block) openRow._block.classList.remove('t-focus'); openRow = null; } }
  // The tools row: one chip per way to explain, "I'm lost", and "Show the code" in a linked codebase doc.
  function openTools(block, start) {
    if (openRow && openRow._block === block) { if (!start) { closeTools(); return; } }
    else {
      closeTools();
      var row = el('div', 't-tools t-ui');
      row._block = block; block.classList.add('t-focus');
      var ready = alts.get(block) || {};
      var chips = el('div', 't-chips');
      chips.appendChild(el('span', 't-chips-h', 'Explain again'));
      Object.keys(KINDS).forEach(function (k) {
        var b = el('button', 't-chip' + (ready[k] ? ' ready' : ''), esc(KINDS[k]));
        b.type = 'button'; b.setAttribute('data-how', k);
        if (ready[k]) b.title = 'Written with the doc: shows at once';
        chips.appendChild(b);
      });
      var lost = el('button', 't-chip lost', 'I’m lost'); lost.type = 'button'; lost.setAttribute('data-act', 'lost'); chips.appendChild(lost);
      if (D.project) { var c = el('button', 't-chip', 'Show the code'); c.type = 'button'; c.setAttribute('data-act', 'where'); chips.appendChild(c); }
      var x = el('button', 't-x', ICON.close); x.type = 'button'; x.setAttribute('aria-label', 'Close'); chips.appendChild(x);
      row.appendChild(chips);
      row.appendChild(el('div', 't-out-wrap'));
      var after = block.nextElementSibling;
      while (after && after.matches('details.t-alt-src, .t-kept')) after = after.nextElementSibling;
      block.parentNode.insertBefore(row, after);
      chips.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b === x) return closeTools();
        chips.querySelectorAll('.t-chip').forEach(function (c) { c.classList.toggle('on', c === b); });
        if (b.getAttribute('data-how')) explain(row, b.getAttribute('data-how'));
        else if (b.getAttribute('data-act') === 'lost') imLost(row);
        else if (b.getAttribute('data-act') === 'where') whereCode(row);
      });
      openRow = row;
      placeGut(null);
    }
    if (start) { var chip = openRow.querySelector(start); if (chip) chip.click(); }
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openRow && !e.defaultPrevented && !document.querySelector('.z-pop:not([hidden])')) closeTools(); });

  function outArea(row, title) {
    var wrap = row.querySelector('.t-out-wrap');
    wrap.innerHTML = '';
    var o = el('div', 't-out');
    o.innerHTML = '<p class="t-out-h"></p><div class="t-out-body"></div><div class="t-out-act"></div>';
    o.querySelector('.t-out-h').textContent = title;
    wrap.appendChild(o);
    return o;
  }
  function writing(body) { body.innerHTML = '<p class="t-wait"><span></span><span></span><span></span> Writing for you…</p>'; }
  function fail(body, msg) { body.innerHTML = ''; body.appendChild(el('p', 't-off', esc(msg))); }

  function explain(row, how, fresh) {
    var block = row._block, ready = (alts.get(block) || {})[how];
    var label = KINDS[how] || how;
    var o = outArea(row, label + (ready && !fresh ? ' · written with the doc' : ' · from the tutor'));
    var body = o.querySelector('.t-out-body'), act = o.querySelector('.t-out-act');
    var done = function (html, by) {
      body.innerHTML = html; math(body);
      act.innerHTML = '';
      var keep = el('button', 't-act', 'Keep this version'); keep.type = 'button';
      keep.addEventListener('click', function () { keepVersion(block, how, body.innerHTML); closeTools(); });
      var again = el('button', 't-act', ready && !fresh ? 'Ask the tutor for another' : 'Try another way'); again.type = 'button';
      again.addEventListener('click', function () { explain(row, how, true); });
      act.appendChild(keep); act.appendChild(again);
      if (by) act.appendChild(el('span', 't-by', esc(by)));
    };
    if (ready && !fresh) return done(ready);
    writing(body);
    var sec = sectionOf(block);
    ask({ kind: 'alt', how: how, block: plainOf(block), section: sec.title, sectionText: sec.text, fresh: !!fresh }, function (ev) {
      if (ev.t === 'html') { body.innerHTML = ev.html; math(body); }
    }).then(function (r) { done(body.innerHTML, r.cached ? 'saved from an earlier ask' : ''); }, function (e) {
      if (ready) { done(ready); o.querySelector('.t-out-h').textContent = label + ' · written with the doc (the tutor is offline)'; return; }
      fail(body, e.message === 'offline' ? OFFLINE_MSG : 'The tutor could not answer: ' + e.message);
      offlineHelp(body, block);
    });
  }
  // What the doc itself can offer when the model cannot: prepared explanations, the ideas this one
  // builds on, and the definitions of the words in the block.
  function offlineHelp(body, block) {
    var ready = alts.get(block) || {};
    Object.keys(ready).forEach(function (k) {
      var d = el('details', 't-fallback'); d.innerHTML = '<summary>' + esc(KINDS[k]) + ' (written with the doc)</summary>' + ready[k]; body.appendChild(d); math(d);
    });
    var sec = sectionOf(block), m = secMeta[sec.id] || {};
    if (m.needs && m.needs.length) {
      var p = el('p', 't-needs', 'This part builds on: ');
      m.needs.forEach(function (n, i) { p.appendChild(needLink(n)); if (i < m.needs.length - 1) p.appendChild(document.createTextNode(', ')); });
      body.appendChild(p);
    }
    var defs = termsIn(block);
    if (defs.length) {
      var dl = el('dl', 't-defs');
      defs.forEach(function (t) { dl.appendChild(el('dt', '', esc(t.names[0]))); dl.appendChild(el('dd', '', esc(t.text))); });
      body.appendChild(dl);
    }
  }
  function termsIn(block) {
    var seen = {}, out = [];
    block.querySelectorAll('dfn.z-term').forEach(function (d) { var k = d.getAttribute('data-term'); var t = D.terms.filter(function (x) { return x.names[0].toLowerCase() === k || x.names[0].toLowerCase() === k.replace(/e?s$/, ''); })[0]; if (t && !seen[t.names[0]]) { seen[t.names[0]] = 1; out.push(t); } });
    return out.slice(0, 6);
  }
  function needLink(n) {
    var m = secMeta[n];
    var a = el('a', '', esc(m ? m.title : n)); a.href = '#' + n;
    a.addEventListener('click', function (e) { e.preventDefault(); goTo(n); });
    return a;
  }
  function goTo(id) {
    if (Z && Z.isZoom) { Z.openIdea(id, 2, true); return; }
    var h = document.getElementById(id); if (h) h.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function keepVersion(block, how, html) {
    var key = keyOf(block);
    S.kept[key] = { how: how, html: html, at: Date.now() };
    save(); showKept(block, S.kept[key]);
  }
  // A kept version takes the block's place; the original stays one click away.
  function showKept(block, k) {
    var old = block.nextElementSibling && block.nextElementSibling.matches('.t-kept') ? block.nextElementSibling : null;
    if (old) old.remove();
    var box = el('div', 't-kept t-ui');
    box.innerHTML = '<p class="t-kept-h"><span></span><button type="button" data-a="orig">Show the original</button><button type="button" data-a="drop">Remove mine</button></p><div class="t-kept-body"></div>';
    box.querySelector('span').textContent = 'Your kept version · ' + (KINDS[k.how] || k.how).toLowerCase();
    box.querySelector('.t-kept-body').innerHTML = k.html; math(box);
    block.classList.add('t-replaced');
    block.parentNode.insertBefore(box, block.nextSibling);
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.getAttribute('data-a') === 'orig') { var on = block.classList.toggle('t-replaced'); b.textContent = on ? 'Show the original' : 'Hide the original'; }
      else { delete S.kept[keyOf(block)]; save(); block.classList.remove('t-replaced'); box.remove(); }
    });
  }

  /* ---- "I'm lost": find the missing idea and teach it ---- */
  function imLost(row, said) {
    var block = row._block, sec = sectionOf(block);
    var o = outArea(row, 'Finding what is missing…');
    var body = o.querySelector('.t-out-body'), act = o.querySelector('.t-out-act');
    var m = secMeta[sec.id] || {};
    var quick = null;
    if (m.needs && m.needs.length) {
      quick = el('p', 't-needs', 'While the tutor looks: this part builds on ');
      m.needs.forEach(function (n, i) { quick.appendChild(needLink(n)); if (i < m.needs.length - 1) quick.appendChild(document.createTextNode(' and ')); });
      quick.appendChild(document.createTextNode('.'));
    }
    var teach = el('div', 't-teach');
    writing(teach);
    if (quick) body.appendChild(quick);
    body.appendChild(teach);
    var record = { section: sec.id, title: sec.title, at: Date.now() };
    S.lost.push(record); S.lost = S.lost.slice(-20); save();
    ask({ kind: 'lost', block: plainOf(block), section: sec.title, sectionText: sec.text, say: said || '' }, function (ev) {
      if (ev.t === 'meta' && ev.missing) { o.querySelector('.t-out-h').textContent = 'You may be missing: ' + ev.missing; record.missing = ev.missing; save(); }
      if (ev.t === 'html') { teach.innerHTML = ev.html; math(teach); }
    }).then(function () {
      if (/^Finding/.test(o.querySelector('.t-out-h').textContent)) o.querySelector('.t-out-h').textContent = 'What may be missing';
      act.innerHTML = '';
      var f = el('form', 't-say');
      f.innerHTML = '<input type="text" placeholder="Still lost? Say which part (optional)" aria-label="Which part is confusing"><button type="submit" class="t-act">Try again</button>';
      f.addEventListener('submit', function (e) { e.preventDefault(); imLost(row, f.querySelector('input').value); });
      act.appendChild(f);
    }, function (e) {
      o.querySelector('.t-out-h').textContent = 'The tutor is offline';
      teach.innerHTML = '';
      teach.appendChild(el('p', 't-off', esc(e.message === 'offline' ? OFFLINE_MSG : 'The tutor could not answer: ' + e.message)));
      offlineHelp(teach, block);
      if (quick) quick.remove();
    });
  }

  /* ---- "Show the code": the model searches the linked project; the helper reads the real lines ---- */
  function whereCode(row) {
    var block = row._block, sec = sectionOf(block);
    var o = outArea(row, 'Looking through the project…');
    var body = o.querySelector('.t-out-body');
    writing(body);
    ask({ kind: 'where', block: plainOf(block), section: sec.title }, function (ev) {
      if (ev.t === 'status') { var w = body.querySelector('.t-wait'); if (w) w.lastChild.textContent = ' ' + ev.text + '…'; }
      if (ev.t === 'refs') {
        body.innerHTML = '';
        o.querySelector('.t-out-h').textContent = ev.refs.length ? 'Where this happens in the code' : 'No code found';
        if (!ev.refs.length) body.appendChild(el('p', 't-off', esc(ev.none)));
        ev.refs.forEach(function (r) {
          var f = el('div', 't-ref'); f.innerHTML = r.html;
          if (r.why) f.appendChild(el('p', 't-why', esc(r.why)));
          body.appendChild(f);
          // the same numbered rows as the doc's own code panels (one row per line, colored)
          f.querySelectorAll('figure.z-code pre').forEach(function (p) { if (window.DocCodeRows) window.DocCodeRows(p); });
          f.querySelectorAll('pre code:not(.rows)').forEach(function (c) { if (window.hljs) try { window.hljs.highlightElement(c); } catch (e) {} });
        });
      }
    }).catch(function (e) {
      o.querySelector('.t-out-h').textContent = 'The tutor is offline';
      fail(body, e.message === 'offline' ? OFFLINE_MSG + ' The code panels the doc already shows still work.' : 'The search failed: ' + e.message);
    });
  }

  /* ------------------------------------------------------------------ graded checks */
  // A check answered right counts as having read its idea.
  function answered(box, ok) {
    var sec = box.closest && box.closest('section.idea');
    if (ok && sec && Z && Z.markRead) Z.markRead(sec.getAttribute('data-idea'));
    if (!ok && sec && Z && Z.checkWrong) Z.checkWrong(sec.getAttribute('data-idea'));
    try { document.dispatchEvent(new CustomEvent('t-check')); } catch (e) {}
  }
  function checkState(id) { return S.checks[id] || (S.checks[id] = { tries: 0, ok: false }); }
  // Live values inside a check follow its own numbers.
  function refill(box, Sc) {
    var scope = 'c:' + box.getAttribute('data-k');
    var nodes = [box].concat([].slice.call(box.querySelectorAll('template')).map(function (t) { return t.content; }));
    nodes.forEach(function (root) {
      root.querySelectorAll('.xv[data-scope="' + scope + '"]').forEach(function (v) { v.textContent = X.fill('{{' + v.getAttribute('data-x') + '}}', Sc, false); });
      root.querySelectorAll('.xm[data-scope="' + scope + '"]').forEach(function (m) {
        var t = X.fill(m.getAttribute('data-tex'), Sc, true);
        if (window.katex) { try { window.katex.render(window.DocTexWords ? window.DocTexWords(t) : t, m, { displayMode: m.getAttribute('data-display') === '1', throwOnError: false }); return; } catch (e) {} }
        m.textContent = t;
      });
    });
  }
  main.querySelectorAll('.t-check').forEach(function (box) {
    if (!X) return;
    var id = box.getAttribute('data-id'), kind = box.getAttribute('data-kind');
    var decl = { vars: [], lets: [] }; try { decl = JSON.parse(box.getAttribute('data-decl')); } catch (e) {}
    var tpl = box.querySelector('template'), parts = tpl ? tpl.content : document.createDocumentFragment();
    var work = box.querySelector('.t-work'), reveal = box.querySelector('.t-reveal'), askEl = box.querySelector('.t-ask');
    var hints = [].slice.call(parts.querySelectorAll('[data-hint]')), hintAt = 0;
    var st = checkState(id);
    work.classList.add('t-ui');
    var fb = el('div', 't-fb'); fb.setAttribute('aria-live', 'polite');
    var foot = el('div', 't-check-foot');
    var verdict = function (cls, text) { box.classList.remove('is-right', 'is-partly', 'is-wrong'); if (cls) box.classList.add('is-' + cls); return el('p', 't-verdict ' + (cls || ''), esc(text)); };
    var showHtml = function (node, html) { var d = el('div', 't-fb-more', html); node.appendChild(d); math(d); return d; };
    // a hint with a when: line shows only while its slip can happen with the numbers on screen
    var nextHint = function (sc) {
      var live = hints.filter(function (h) { var w = h.getAttribute('data-when'); if (!w || !X) return true; try { return !!X.evaluate(w, sc); } catch (e) { return false; } });
      if (hintAt >= live.length) return null; var h = live[hintAt++];
      return '<p class="t-hint-h">Hint ' + hintAt + (live.length > 1 ? ' of ' + live.length : '') + '</p>' + h.innerHTML;
    };
    if (st.ok) box.classList.add('was-right');

    if (kind === 'num') {
      var values = {}; decl.vars.forEach(function (v) { values[v.name] = v.def; });
      var form = el('form', 't-answer');
      form.innerHTML = '<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="Your answer"><button type="submit" class="t-go">Check</button>';
      var inp = form.querySelector('input');
      // the hint fits the answer's shape: one number, or a list of n numbers
      var shape = null; try { shape = X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, values)); } catch (e) {}
      // the unit the answer is in: the check's unit: line, else read from its question ("what percent",
      // "how many million dollars", "$200,000"); the placeholder speaks that unit
      var askText = plainOf(askEl);
      var unit = (box.getAttribute('data-unit') || '').trim();
      if (!unit) unit = /\bpercent\b|%\s*\?|\bin %/i.test(askText) ? '%' : /\bmillion\b/i.test(askText) ? 'million' : /\$\s*\d|\bdollars?\b/i.test(askText) ? '$' : '';
      if (unit === 'percent') unit = '%';
      // a list answer read by the question's own labels: "θ=2, x=5, y=0" means (5, 0, 2) for "(x, y, θ)" (round 9)
      var labels = Array.isArray(shape) ? X.labelsFrom(askText, shape.length) : null;
      // the box's example speaks the check's unit and is never the answer (nor within its tolerance)
      var tol0 = box.getAttribute('data-tol') || '';
      // bands of right answers (accept: lo .. hi) at the numbers on screen: the example stays out of them too
      var bands = function (sc) { return [].slice.call(parts.querySelectorAll('[data-accept]')).map(function (t) { try { return X.rangeOf(t.getAttribute('data-accept'), sc); } catch (e) { return null; } }).filter(Boolean); };
      // the example must show whole in the box: on a narrow phone box it drops its lead ("A number of ml, like 1,200"
      // becomes "like 1,200 ml"), round 8
      var lastAns = shape;
      var setExample = function (ans) {
        lastAns = ans;
        var ex = X.example(ans, unit, tol0, bands(X.scopeFor(decl, values)));
        inp.placeholder = ex.text; inp.title = ex.text;
        try {
          var cs = getComputedStyle(inp), cv = document.createElement('canvas').getContext('2d'); cv.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
          var room = inp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
          if (room > 0 && cv.measureText(ex.text).width > room && ex.forms.length) inp.placeholder = 'like ' + ex.forms[0] + (unit && !/^(%|\$|million)$/.test(unit) ? ' ' + unit : '');
        } catch (e) {}
      };
      setExample(shape);
      work.appendChild(form); work.appendChild(fb); work.appendChild(foot);
      requestAnimationFrame(function () { setExample(shape); });
      document.addEventListener('z-doc', function () { if (inp.clientWidth) setExample(lastAns); });
      var traps = [].slice.call(parts.querySelectorAll('[data-trap]'));
      var newNums = el('button', 't-act', 'New numbers, same idea'); newNums.type = 'button';
      var askTutor = el('button', 't-act', 'Ask the tutor what went wrong'); askTutor.type = 'button'; askTutor.hidden = true;
      if (!decl.vars.some(function (v) { return v.min != null; })) newNums.hidden = true;
      foot.appendChild(newNums); foot.appendChild(askTutor);
      var lastTyped = '';
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var typed = X.parseAnswer(inp.value, unit, false, labels);
        fb.innerHTML = '';
        var shp = null; try { shp = X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, values)); } catch (err) {}
        var help = function () { fb.appendChild(verdict('', X.formatHelp(shp, unit, box.getAttribute('data-tol') || '', bands(X.scopeFor(decl, values))))); };
        // a unit the page cannot put in the check's unit: ask for the check's unit, do not grade
        if (typed && typed.refuse) { fb.appendChild(verdict('', 'Give it in ' + (unit || 'the unit the question uses') + ': this question cannot turn ' + typed.refuse + ' into ' + (unit || 'it') + '. ' + X.example(shp, unit, tol0, bands(X.scopeFor(decl, values))).text + '.')); return; }
        if (!typed) { help(); return; }
        // the answer has n numbers: a different count (words between numbers, a stray number) is not graded
        var n = Array.isArray(shp) ? shp.length : 1;
        if (shp != null && typed.length !== n && !(typed.alts || []).some(function (a) { return a.length === n; })) { help(); return; }
        lastTyped = inp.value;
        var Sc = X.scopeFor(decl, values), want;
        try { want = X.evaluate(box.getAttribute('data-answer'), Sc); } catch (err) { fb.appendChild(verdict('', 'This question could not be checked.')); return; }
        st.tries++;
        var tol = box.getAttribute('data-tol') || '';
        // a second right answer (the exact value of a rule of thumb, say), with its own note
        // a range ("1305-1620", "1350 to 1400") is never a subtraction: right inside an accepted band or around the
        // answer, otherwise the page asks for one number and grades nothing
        if (typed.range) {
          var bs = bands(Sc);
          if (X.rangeRight(typed, want, bs)) {
            st.ok = true; st.last = Date.now(); save(); answered(box, true);
            fb.appendChild(verdict('right', 'Right.'));
            var inBand = [].slice.call(parts.querySelectorAll('[data-accept]')).filter(function (t) { try { var r = X.rangeOf(t.getAttribute('data-accept'), Sc); return r && typed.range[0] >= r[0] - 1e-9 && typed.range[1] <= r[1] + 1e-9; } catch (err) { return false; } })[0];
            if (inBand && inBand.textContent.trim()) showHtml(fb, inBand.innerHTML);
            else fb.appendChild(el('p', 't-small', 'Your range holds the answer, ' + X.format(want, '') + (unit ? ' ' + unit : '') + '.'));
            reveal.open = true; askTutor.hidden = true; newNums.textContent = 'Try it with new numbers';
            return;
          }
          st.tries--;
          var ex1 = X.example(shp, unit, tol0, bands(Sc)).forms[0] || '1,350';
          fb.appendChild(verdict('', 'Give one number, like ' + ex1 + (unit && !/[%$]/.test(unit) ? ' ' + unit : '') + '. A range is graded only when it sits inside the right band.'));
          return;
        }
        var acc = [].slice.call(parts.querySelectorAll('[data-accept]')).filter(function (t) { try { return X.accepts(typed, t.getAttribute('data-accept'), Sc, tol, unit); } catch (err) { return false; } })[0];
        if (X.matches(typed, want, tol, unit) || acc) {
          st.ok = true; st.last = Date.now(); save(); answered(box, true);
          fb.appendChild(verdict('right', 'Right.'));
          if (acc && !X.matches(typed, want, tol, unit) && acc.textContent.trim()) showHtml(fb, acc.innerHTML);
          reveal.open = true; askTutor.hidden = true;
          newNums.textContent = 'Try it with new numbers';
          return;
        }
        // round 16: a check in thousands or millions, answered with the full-size number ("80,000" for 80 thousand):
        // the number is right, only its unit is not. Say so, show it in the unit, and do not count a try
        var scaleWord = (String(unit).match(/^\s*(thousand|million|billion)s?\b/i) || [])[1];
        if (scaleWord && !Array.isArray(want) && typed.length === 1) {
          var sc0 = { thousand: 1e3, million: 1e6, billion: 1e9 }[scaleWord.toLowerCase()];
          if (X.matches([typed[0] / sc0], want, tol, unit)) {
            st.tries--;
            fb.appendChild(verdict('partly', 'Right number. Type it in ' + scaleWord.toLowerCase() + 's: ' + X.format(want, '') + '.'));
            return;
          }
        }
        // the right answer rounded too far ("0.9" for 0.857, "1" for 0.92 hours): say so, and do not count a try (round 9)
        var first = String(inp.value).match(/\d+(?:\.(\d+))?/), dp = first ? (first[1] || '').length : 0;
        if (!Array.isArray(want) && typed.length === 1 && typed[0] && first && Math.abs(typed[0] - want) <= 0.5 * Math.pow(10, -dp) + 1e-12 && !traps.some(function (t) { try { return X.matches(typed, X.evaluate(t.getAttribute('data-trap'), Sc), tol, unit); } catch (err) { return false; } })) {
          st.tries--;
          fb.appendChild(verdict('partly', 'Close: that is the right answer rounded too far.'));
          // round 10: ask for the precision the check needs (the fewest decimals that grade right), not two more than typed
          var need = dp + 1; while (need < 6 && !X.matches([Number(want.toFixed(need))], want, tol, unit)) need++;
          fb.appendChild(el('p', 't-small', 'Keep ' + (need === 1 ? 'one decimal place' : need + ' decimal places') + ' and check again.'));
          return;
        }
        st.ok = false; st.wrong = (st.wrong || 0) + 1; save(); answered(box, false);
        var trap = traps.filter(function (t) { try { return X.matches(typed, X.evaluate(t.getAttribute('data-trap'), Sc), tol, unit); } catch (err) { return false; } })[0];
        if (trap) {
          fb.appendChild(verdict('wrong', 'Not quite. That is a common slip:'));
          showHtml(fb, trap.innerHTML);
          fb.appendChild(el('p', 't-small', 'Fix that one step and check again.'));
        } else {
          fb.appendChild(verdict('wrong', 'Not quite.'));
          // round 18: the canned hint sits in its own box, so the tutor's own diagnosis can take its place
          var h = nextHint(Sc); if (h) { var hb = el('div', 't-canned'); fb.appendChild(hb); showHtml(hb, h); }
          // round 12: after a right answer the worked answer is already open (its button is gone): say so
          else fb.appendChild(el('p', 't-small', reveal.open ? 'The worked answer is open below: compare it step by step, or ask the tutor where yours went wrong.' : 'Open "Show the answer" below to see each step, or ask the tutor where yours went wrong.'));
        }
        askTutor.hidden = false;
      });
      newNums.addEventListener('click', function () {
        var next, tries = 0;
        // new numbers must give a new answer too (retyping the last answer must not pass again)
        var ansOf = function (v) { try { return JSON.stringify(X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, v))); } catch (e) { return null; } };
        var nowAns = ansOf(values);
        do { next = X.reroll(decl); tries++; } while (tries < 30 && (JSON.stringify(next) === JSON.stringify(values) || ansOf(next) === nowAns));
        values = next; refill(box, X.scopeFor(decl, values));
        try { setExample(X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, values))); } catch (e) {}
        inp.value = ''; fb.innerHTML = ''; reveal.open = false; askTutor.hidden = true; hintAt = 0;
        box.classList.remove('is-right', 'is-wrong'); if (!reduce) { box.classList.add('t-flash'); setTimeout(function () { box.classList.remove('t-flash'); }, 700); }
        inp.focus({ preventScroll: true });
      });
      askTutor.addEventListener('click', function () {
        var sec = sectionOf(box), m = el('div', 't-fb-more');
        fb.appendChild(m); writing(m);
        askTutor.hidden = true;
        // a number check sends the right numbers too, so the tutor re-checks before it explains a "mistake" (round 9)
        var wantNow = null; try { wantNow = X.evaluate(box.getAttribute('data-answer'), X.scopeFor(decl, values)); } catch (e) {}
        var wantText = wantNow == null ? '' : (Array.isArray(wantNow) ? wantNow.map(function (v, i) { return (labels ? labels[i] + ' = ' : '') + X.format(v, ''); }).join(', ') : X.format(wantNow, '')) + (unit ? ' (' + unit + ')' : '');
        ask({ kind: 'grade', num: true, want: wantText, tol: box.getAttribute('data-tol') || '', ask: plainOf(askEl), key: plainOf(reveal.querySelector('.t-key')), answer: lastTyped, section: sec.title, sectionText: sec.text }, function (ev) {
          if (ev.t === 'meta' && ev.verdict === 'right') {
            // the two voices must agree: the tutor read the answer as right, so the check says Right too
            st.ok = true; st.last = Date.now(); save(); answered(box, true);
            var old = fb.querySelector('.t-verdict'); var nv = verdict('right', 'Right. The tutor read your answer as this number.');
            if (old) old.replaceWith(nv); else fb.insertBefore(nv, fb.firstChild);
            reveal.open = true;
          }
          // round 18: once the tutor's diagnosis arrives, the canned first hint above it goes (two voices must not disagree)
          if (ev.t === 'html') { m.innerHTML = ev.html; math(m); if (ev.html && ev.html.replace(/<[^>]+>/g, '').trim()) Array.prototype.forEach.call(fb.querySelectorAll('.t-canned'), function (c) { c.hidden = true; }); }
        }).catch(function (e) { m.innerHTML = ''; m.appendChild(el('p', 't-off', esc(e.message === 'offline' ? OFFLINE_MSG + ' Open the worked answer below and compare it step by step.' : 'The tutor could not answer: ' + e.message))); });
      });
      return;
    }

    // round 13: a graded choice. The options are buttons (Tab, then Enter or Space; or the keys 1, 2, 3 inside the
    // check). A wrong pick shows why it is wrong for this item (its miss line, else what that option is for) and stays
    // open for another try; a right pick shows why. Round 14: one counter ("3 of 10"), a right pick never opens the
    // answer below (the feedback already holds the reason), and a round ends with a score and a button to practice
    // only the items missed. An item counts as right only when its first pick was right.
    if (kind === 'choice') {
      var opts = []; try { opts = JSON.parse(box.getAttribute('data-options') || '[]'); } catch (e) {}
      var whyOf = {}; [].slice.call(parts.querySelectorAll('[data-why]')).forEach(function (w) { whyOf[w.getAttribute('data-why')] = w.innerHTML; });
      var items = [{ ask: askEl.innerHTML, answer: box.getAttribute('data-answer'), key: whyOf[box.getAttribute('data-answer')] || '', miss: '' }];
      [].slice.call(parts.querySelectorAll('[data-item]')).forEach(function (it) {
        var mi = it.querySelector('[data-miss]');
        items.push({ ask: it.querySelector('[data-ask]').innerHTML, answer: it.getAttribute('data-answer'), key: it.querySelector('[data-key]').innerHTML, miss: mi ? mi.innerHTML : '' });
      });
      // round: the item numbers dealt this time (all of them, then only the missed ones); pos: where we are in it
      var round = items.map(function (x, k) { return k; }), pos = 0, first = {}, practice = false;
      var row = el('div', 't-opts'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Your answer');
      var btns = opts.map(function (op, i) {
        var b = el('button', 't-opt'); b.type = 'button'; b.textContent = op; b.setAttribute('data-opt', op); b.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-keyshortcuts', String(i + 1));
        row.appendChild(b); return b;
      });
      var nextB = el('button', 't-act', 'Next one'); nextB.type = 'button'; nextB.hidden = true;
      // round 15: the round's score is the result of every pick: it shows first, at body size, above the button
      var tally = el('p', 't-tally t-score'); tally.hidden = true; tally.setAttribute('aria-live', 'polite');
      work.appendChild(row); work.appendChild(fb); work.appendChild(foot);
      foot.appendChild(tally); foot.appendChild(nextB);
      var kicker = box.querySelector('.t-kicker');
      // round 15: the position ("1 of 10") is a screen thing; paper says how many items the check holds
      var count = function () {
        if (!kicker) return;
        kicker.textContent = 'Check yourself';
        if (round.length > 1 || items.length > 1) {
          kicker.appendChild(el('span', 't-ui t-pos', ' · ' + (practice ? 'practice ' : '') + (pos + 1) + ' of ' + round.length));
          kicker.appendChild(el('span', 't-paper-only', ' · ' + items.length + ' items'));
        }
      };
      var showItem = function () {
        var it = items[round[pos]];
        askEl.innerHTML = it.ask; math(askEl);
        fb.innerHTML = ''; box.classList.remove('is-right', 'is-partly', 'is-wrong');
        btns.forEach(function (b) { b.disabled = false; b.classList.remove('is-right', 'is-wrong'); b.setAttribute('aria-pressed', 'false'); });
        // round 15: the answer panel only for the first item of the first round, before a right pick
        reveal.hidden = round[pos] !== 0 || practice; reveal.open = false;
        nextB.hidden = true; tally.hidden = true; fb.classList.remove('is-past');
        if (tally.parentNode !== foot) foot.insertBefore(tally, nextB);
        count();
      };
      // the end of a round: a score, and a button for the items missed (or to start again)
      var endRound = function () {
        var missed = round.filter(function (k) { return first[k] === false; }), right = round.length - missed.length;
        // round 16: the score is the round's result, so it moves up under the title, above the last item
        tally.hidden = false; fb.classList.add('is-past'); askEl.parentNode.insertBefore(tally, askEl);
        tally.textContent = right + ' of ' + round.length + ' right on the first try' + (practice ? ' this time' : '') + '.';
        nextB.hidden = false;
        nextB.textContent = missed.length ? 'Practice the ' + (missed.length === 1 ? 'one' : missed.length) + ' you missed' : 'Start again';
        nextB._next = missed.length ? missed : null;
      };
      var pick = function (b) {
        if (b.disabled) return;
        var k = round[pos], it = items[k], op = b.getAttribute('data-opt'), right = op === it.answer;
        var hadFocus = document.activeElement === b;   // a disabled button drops focus: keep the keyboard reader in the check
        fb.innerHTML = '';
        b.setAttribute('aria-pressed', 'true');
        if (first[k] === undefined || first[k] === 'new') first[k] = right;
        if (right) {
          btns.forEach(function (x) { x.disabled = true; });
          b.classList.add('is-right');
          reveal.hidden = true; reveal.open = false;   // round 15: the reason is already here
          fb.appendChild(verdict('right', 'Right.'));
          // round 17: the verdict already says "Right."; a why that starts the same way loses its first word
          if (it.key) showHtml(fb, String(it.key).replace(/^(\s*(?:<[^>]+>\s*)*)(?:Right|Correct|That is right|That's right)[.!]\s*/i, '$1'));
          if (k === 0 && !practice) { st.ok = true; st.tries++; st.last = Date.now(); save(); answered(box, true); }
          if (round.length < 2) { nextB.hidden = true; }
          else if (pos < round.length - 1) { nextB.hidden = false; nextB.textContent = 'Next one'; nextB._next = undefined; }
          else endRound();
          if (hadFocus) (nextB.hidden ? b : nextB).focus({ preventScroll: true });
        } else {
          b.disabled = true; b.classList.add('is-wrong');
          fb.appendChild(verdict('wrong', 'Not quite.'));
          // round 19: an option's why: line speaks about the first item only. A practice item never borrows it: a wrong
          // pick there shows the item's own miss line, else the check's hint (its own reason comes after the right pick)
          var h = parts.querySelector('[data-hint]'), hasH = h && h.textContent.trim();
          if (k === 0) { showHtml(fb, whyOf[op] || ''); if (hasH) showHtml(fb, '<p class="t-hint-h">Hint</p>' + h.innerHTML); }
          else if (it.miss) showHtml(fb, it.miss);
          else if (hasH) showHtml(fb, '<p class="t-hint-h">Hint</p>' + h.innerHTML);
          else fb.appendChild(el('p', '', 'Read the item again: which option does it need?'));
          if (k === 0 && !practice) { st.wrong = (st.wrong || 0) + 1; st.wrong0 = true; st.tries++; save(); answered(box, false); }
          fb.appendChild(el('p', 't-small', 'Pick again.'));
          if (hadFocus) { var nx = btns.filter(function (x) { return !x.disabled; })[0]; if (nx) nx.focus({ preventScroll: true }); }
        }
      };
      btns.forEach(function (b) { b.addEventListener('click', function () { pick(b); }); });
      box.addEventListener('keydown', function (e) {
        if (e.target.closest('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
        var n = parseInt(e.key, 10);
        if (n >= 1 && n <= btns.length) { e.preventDefault(); btns[n - 1].focus(); pick(btns[n - 1]); }
      });
      nextB.addEventListener('click', function () {
        if (nextB._next === undefined) pos++;
        else {
          // a new round: the missed items, or every item again
          round = nextB._next || items.map(function (x, k) { return k; }); practice = !!nextB._next; pos = 0;
          round.forEach(function (k) { first[k] = 'new'; });
        }
        showItem();
        if (!reduce) { box.classList.add('t-flash'); setTimeout(function () { box.classList.remove('t-flash'); }, 700); }
        btns[0].focus({ preventScroll: true });
      });
      count();
      return;
    }

    // A free answer: the model grades it against the doc's model answer and the known wrong ideas.
    var misses = [].slice.call(parts.querySelectorAll('[data-miss]'));
    var pointsEl = parts.querySelector('[data-points]');
    var variants = [].slice.call(parts.querySelectorAll('[data-variant]'));
    var used = [plainOf(askEl)], vAt = 0, keyNode = reveal.querySelector('.t-key');
    var f2 = el('form', 't-answer open');
    f2.innerHTML = '<textarea rows="3" aria-label="Your answer" placeholder="Answer in your own words. A sentence or two is enough."></textarea><div class="t-answer-row"><button type="submit" class="t-go">Check my answer</button></div>';
    var ta = f2.querySelector('textarea');
    work.appendChild(f2); work.appendChild(fb); work.appendChild(foot);
    var fresh = el('button', 't-act', 'A new question on the same idea'); fresh.type = 'button';
    foot.appendChild(fresh);
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); f2.requestSubmit(); } });
    var selfGrade = function () {
      fb.innerHTML = '';
      fb.appendChild(verdict('', 'The tutor is offline, so compare your answer with the model answer yourself.'));
      reveal.open = true;
      if (pointsEl) { fb.appendChild(el('p', 't-hint-h', 'A right answer says')); showHtml(fb, pointsEl.innerHTML); }
      var row = el('p', 't-self');
      var yes = el('button', 't-act', 'I had that'); yes.type = 'button';
      var no = el('button', 't-act', 'I missed something'); no.type = 'button';
      yes.addEventListener('click', function () { st.ok = true; st.tries++; save(); answered(box, true); fb.innerHTML = ''; fb.appendChild(verdict('right', 'Marked as got it.')); });
      no.addEventListener('click', function () {
        st.ok = false; st.tries++; st.wrong = (st.wrong || 0) + 1; save(); answered(box, false); fb.innerHTML = '';
        fb.appendChild(verdict('wrong', 'Marked to come back to. The usual mix-ups here:'));
        misses.forEach(function (mm) { showHtml(fb, '<p><strong>' + esc(mm.getAttribute('data-miss')) + '.</strong></p>' + mm.innerHTML); });
      });
      row.appendChild(yes); row.appendChild(no); fb.appendChild(row);
    };
    f2.addEventListener('submit', function (e) {
      e.preventDefault();
      var answer = ta.value.trim();
      fb.innerHTML = '';
      if (answer.length < 3) { fb.appendChild(verdict('', 'Write a sentence first. Rough is fine.')); return; }
      if (offline) return selfGrade();
      var v = el('p', 't-verdict pending', 'Reading your answer…'); fb.appendChild(v);
      var m = el('div', 't-fb-more'); fb.appendChild(m);
      var sec = sectionOf(box), meta = {};
      f2.querySelector('.t-go').disabled = true;
      ask({ kind: 'grade', ask: plainOf(askEl), key: plainOf(keyNode), points: pointsEl ? plainOf(pointsEl) : '', misses: misses.map(function (x) { return x.getAttribute('data-miss'); }), answer: answer, section: sec.title, sectionText: sec.text }, function (ev) {
        if (ev.t === 'meta') {
          meta = ev;
          var txt = { right: 'Right.', partly: 'Partly right.', wrong: 'Not yet.' }[ev.verdict] || 'Feedback';
          var nv = verdict(ev.verdict === 'right' ? 'right' : ev.verdict === 'partly' ? 'partly' : 'wrong', txt); v.replaceWith(nv); v = nv;
        }
        if (ev.t === 'html') { m.innerHTML = ev.html; math(m); }
      }).then(function () {
        f2.querySelector('.t-go').disabled = false;
        // round 11: a reply with no verdict never leaves "Reading your answer…" on the page
        if (v.classList.contains('pending')) { var nv0 = verdict('', 'No verdict this time. Read the tutor\'s note below and compare it with the key.'); v.replaceWith(nv0); v = nv0; }
        st.tries++; st.ok = meta.verdict === 'right'; if (!st.ok) st.wrong = (st.wrong || 0) + 1; st.last = Date.now(); save(); answered(box, st.ok);
        var miss = meta.miss && misses[meta.miss - 1];
        if (miss && meta.verdict !== 'right') {
          var d = el('div', 't-miss');
          d.setAttribute('data-from', meta.missFrom || 'model');   // round 16: who named it (model or the local matcher)
          d.innerHTML = '<p class="t-hint-h">The mix-up behind this</p><p><strong></strong></p>' + miss.innerHTML;
          d.querySelector('strong').textContent = miss.getAttribute('data-miss') + '.';
          fb.appendChild(d); math(d);
        }
        if (meta.missDropped) fb.setAttribute('data-miss-dropped', meta.missDropped); else fb.removeAttribute('data-miss-dropped');
        if (meta.verdict === 'right') reveal.open = true;
      }, function (e) {
        f2.querySelector('.t-go').disabled = false;
        if (e.message === 'offline') return selfGrade();
        v.textContent = 'The tutor could not grade this: ' + e.message;
      });
    });
    fresh.addEventListener('click', function () {
      fb.innerHTML = ''; ta.value = ''; reveal.open = false; box.classList.remove('is-right', 'is-partly', 'is-wrong');
      var swap = function (askHtml, keyHtml, from) {
        askEl.innerHTML = askHtml; keyNode.innerHTML = keyHtml; math(askEl); math(keyNode);
        used.push(plainOf(askEl));
        if (!reduce) { box.classList.add('t-flash'); setTimeout(function () { box.classList.remove('t-flash'); }, 700); }
        var k = box.querySelector('.t-kicker'); k.textContent = 'Check yourself' + (from ? ' · ' + from : '');
        ta.focus({ preventScroll: true });
      };
      if (vAt < variants.length) { var vv = variants[vAt++]; return swap(vv.querySelector('[data-ask]').innerHTML, vv.querySelector('[data-key]').innerHTML, 'variant ' + vAt); }
      var sec = sectionOf(box);
      fresh.disabled = true; fresh.textContent = 'Writing a new question…';
      ask({ kind: 'variant', ask: plainOf(askEl), key: plainOf(keyNode), used: used, section: sec.title, sectionText: sec.text }, function (ev) {
        if (ev.t === 'variant') swap(ev.ask, ev.key, 'new from the tutor');
      }).catch(function (e) {
        fb.appendChild(el('p', 't-off', esc(e.message === 'offline' ? 'The tutor is offline, and this check has no more prepared variants.' : 'No new question this time: ' + e.message)));
      }).then(function () { fresh.disabled = false; fresh.textContent = 'A new question on the same idea'; });
    });
  });

  /* ------------------------------------------------------------------ "Do you remember …?" primers */
  // One small card at the top. "Not really" opens that idea in full and moves it right before the first
  // idea that needs it. "Yes" leaves it folded to its one-line gist. The answers are kept.
  var primers = D.sections.filter(function (s) { return s.primer && document.getElementById(s.id); });
  function ideaEl(id) { var h = document.getElementById(id); return h && (h.closest('section.idea') || h); }
  function applyPrimer(s) {
    var idea = ideaEl(s.id); if (!idea || !idea.matches('section.idea')) return;
    var note = idea.querySelector(':scope > .t-primed'); if (note) note.remove();
    if (!idea._home) { idea._home = { parent: idea.parentNode, next: idea.nextElementSibling }; }
    if (S.know[s.id] === false) {
      var needer = D.sections.filter(function (x) { return x.needs.indexOf(s.id) >= 0; })[0];
      var target = needer && ideaEl(needer.id);
      if (target && target !== idea && target.parentNode && (idea.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING)) target.parentNode.insertBefore(idea, target);
      note = el('p', 't-primed t-ui', 'Start here: you said this was not fresh in your mind, so it was moved up.');
      idea.insertBefore(note, idea.firstChild);
      if (Z && Z.isZoom) Z.openIdea(s.id, 2, false);
    } else if (idea._home && idea.parentNode !== idea._home.parent || (idea._home && idea.nextElementSibling !== idea._home.next && S.know[s.id] !== false)) {
      if (idea._home.next && idea._home.next.parentNode === idea._home.parent) idea._home.parent.insertBefore(idea, idea._home.next); else idea._home.parent.appendChild(idea);
    }
    if (Z && Z.renumber) Z.renumber();
  }
  if (primers.length) {
    var card = el('div', 't-primers t-ui');
    card.appendChild(el('p', 't-primers-h', 'Before you start: a quick check'));
    primers.forEach(function (s) {
      var row = el('div', 't-primer');
      row.innerHTML = '<span class="t-primer-q"></span><span class="t-seg" role="group"><button type="button" data-v="1">Yes</button><button type="button" data-v="0">Not really</button></span>';
      row.querySelector('.t-primer-q').textContent = s.primer;
      var mark = function () { row.querySelectorAll('button').forEach(function (b) { var on = S.know[s.id] === (b.getAttribute('data-v') === '1'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); };
      var reply = el('p', 't-primer-reply'); reply.setAttribute('aria-live', 'polite');
      var say = function () {
        reply.innerHTML = '';
        if (S.know[s.id] === undefined) return;
        var info = Z && Z.info ? Z.info() : { order: {} }, n = info.order[s.id];
        var short = s.title.replace(/^Tool:\s*/i, '').split(/:|\.(?!\d)/)[0];   // round 17: never cut at a decimal point ("1.96")
        if (S.know[s.id] === false) {
          // say where it now sits: right after the idea before the first one that needs it
          var needer = D.sections.filter(function (x) { return x.needs.indexOf(s.id) >= 0; })[0];
          var prevT = '', ord = D.sections.filter(function (x) { return info.order[x.id] && x.id !== s.id; }).sort(function (a, b) { return info.order[a.id] - info.order[b.id]; });
          if (needer) { var ni = ord.map(function (x) { return x.id; }).indexOf(needer.id); if (ni > 0) prevT = ord[ni - 1].title.replace(/^Tool:\s*/i, '').split(':')[0]; }
          var a = el('a', '', esc(short)); a.href = '#' + s.id; a.addEventListener('click', function (e) { e.preventDefault(); goTo(s.id); });
          reply.appendChild(document.createTextNode('Read “'));
          reply.appendChild(a);
          var above = card.classList.contains('in-idea');
          reply.appendChild(document.createTextNode(above ? '” first: it is now the idea just above this one.' : prevT ? '” when you reach it: it now comes right after ' + prevT + '.' : '” first: it now comes before the ideas that use it.'));
        } else reply.appendChild(document.createTextNode('Good. “' + short + '” stays at the end, if you want to look it up.'));
      };
      row.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S.know[s.id] = b.getAttribute('data-v') === '1'; mark(); save(); applyPrimer(s); say(); });
      mark();
      card.appendChild(row); card.appendChild(reply);
      setTimeout(say, 0);
    });
    // The card asks at the point it matters: at the top of the first idea that needs the tool (so the
    // overview between the map and the idea list stays clear). With no such idea, under the map.
    var needIds = D.sections.filter(function (x) { return primers.some(function (s) { return x.needs.indexOf(s.id) >= 0; }); }).map(function (x) { return x.id; });
    var host = needIds.length && ideaEl(needIds[0]), hostBody = host && host.matches('section.idea') && host.querySelector('.idea-body');
    if (hostBody) { card.classList.add('in-idea'); card.firstChild.textContent = 'Before this idea: a quick check'; hostBody.insertBefore(card, hostBody.querySelector(':scope > .xp-strip') ? hostBody.querySelector(':scope > .xp-strip').nextSibling : hostBody.firstChild); }
    else {
      var intro = main.querySelector('.z-intro');
      var at = intro ? intro.querySelector('.z-map') : null;
      if (intro) { if (at && at.nextSibling) intro.insertBefore(card, at.nextSibling); else intro.appendChild(card); }
      else { var firstH2 = main.querySelector(':scope > h2'); main.insertBefore(card, firstH2 || null); }
    }
    primers.forEach(function (s) { if (S.know[s.id] === false) applyPrimer(s); });
  }

  // No tip band under the map: the first time the spark shows, a small note beside it says what it does.
  var tipShown = false; try { tipShown = !!localStorage.getItem('t-spark-tip'); } catch (e) {}
  var gutTip = el('span', 't-gut-tip t-ui', touchUI.matches ? 'Tap for a simpler version, an analogy or an example' : 'A simpler version, an analogy or an example');
  gutTip.hidden = true; document.body.appendChild(gutTip);
  // The column can still be moving (a side panel closing, a resize): the tip waits until the layout has been
  // still for a second, measures again, and skips this spark if anything moved in between.
  var layoutAt = 0, mainBox = function () { var b = main.getBoundingClientRect(); return Math.round(b.left) + ',' + Math.round(b.width); };
  if (window.ResizeObserver) new ResizeObserver(function () { layoutAt = Date.now(); }).observe(main);
  addEventListener('resize', function () { layoutAt = Date.now(); });
  window.addEventListener('t-gut-shown', function () {
    if (tipShown || Date.now() - layoutAt < 1000) return;
    var box0 = mainBox();
    setTimeout(function () { if (!tipShown && mainBox() === box0 && Date.now() - layoutAt >= 1000 && !gut.hidden && gut.getClientRects().length) placeTip(); }, 350);
  });
  function placeTip() {
    var r = gut.getBoundingClientRect();
    // only where it covers nothing: the place must be empty page (no text, no rail outline, no side panel).
    // Tried in order: left of the spark, right of it, under it; with no free place the tip waits for the next spark.
    var tw = 220, th = 40, gap = 8;
    var empty = function (x, y, w, h) {
      if (x < 4 || y < 4 || x + w > innerWidth - 4 || y + h > innerHeight - 4) return false;
      for (var i = 0; i <= 3; i++) for (var j = 0; j <= 2; j++) {
        var e = document.elementFromPoint(x + w * i / 3, y + h * j / 2);
        if (!e || e === gut || gut.contains(e)) continue;
        if (!(e === document.documentElement || e === document.body || e === main || (e.matches && e.matches('section.idea, .ideas, .z-intro, .idea-body')))) return false;
      }
      return true;
    };
    var spots = [[r.left - gap - tw, r.top + r.height / 2 - th / 2], [r.right + gap, r.top + r.height / 2 - th / 2], [r.left - 4, r.bottom + 6]];
    var at = null;
    for (var k = 0; k < spots.length && !at; k++) if (empty(spots[k][0], spots[k][1], tw, th)) at = spots[k];
    if (!at) return;
    tipShown = true; try { localStorage.setItem('t-spark-tip', '1'); } catch (e) {}
    gutTip.style.maxWidth = tw + 'px'; gutTip.style.width = tw + 'px';
    gutTip.style.top = (scrollY + at[1]) + 'px'; gutTip.style.left = (scrollX + at[0]) + 'px';
    gutTip.hidden = false; setTimeout(function () { gutTip.hidden = true; }, 4500);
  }

  /* ------------------------------------------------------------------ the end of the doc: what is done, what is left */
  if (Z && Z.isZoom && main.querySelector('.ideas')) {
    var endCard = el('div', 't-end t-ui');
    main.querySelector('.ideas').appendChild(endCard);
    var paintEnd = function () {
      var info = Z.info ? Z.info() : { read: {}, order: {}, count: 0 };
      var unread = D.sections.filter(function (x) { return info.order[x.id] && !info.read[x.id]; });
      var boxes = [].slice.call(main.querySelectorAll('.t-check'));
      var missed = boxes.filter(function (b) { var st = S.checks[b.getAttribute('data-id')]; return st && st.tries && !st.ok; });
      var untried = boxes.filter(function (b) { var st = S.checks[b.getAttribute('data-id')]; return !st || !st.tries; });
      var right = boxes.length - missed.length - untried.length;
      var html = '<p class="t-end-h">' + (unread.length ? 'Where you are' : 'You have read all of it') + '</p><p>' + (info.count - unread.length) + ' of ' + info.count + ' ideas read' + (boxes.length ? ' · ' + right + ' of ' + boxes.length + ' checks right' : '') + '.</p>';
      var links = function (label, list, attr) { return list.length ? '<p class="t-end-row"><span>' + label + '</span>' + list.map(function (x) { return '<a href="#" ' + attr(x) + '</a>'; }).join('') + '</p>' : ''; };
      html += links('Not read yet', unread, function (x) { return 'data-go="' + esc(x.id) + '">' + esc(x.title.replace(/^Tool:\s*/i, '').split(':')[0]); });
      html += links('Checks to retry', missed, function (b) { return 'data-check="' + esc(b.getAttribute('data-id')) + '">' + esc(shortText(b.querySelector('.t-ask'), 52)); });
      html += links('Checks not tried', untried, function (b) { return 'data-check="' + esc(b.getAttribute('data-id')) + '">' + esc(shortText(b.querySelector('.t-ask'), 52)); });
      html += '<p class="t-end-note">An idea counts as read after some time with it open (about a third of its reading time), or once you answer one of its checks.</p>';
      if (endCard._h !== html) { endCard.innerHTML = html; endCard._h = html; }
    };
    endCard.addEventListener('click', function (e) {
      var a = e.target.closest('a'); if (!a) return; e.preventDefault();
      if (a.getAttribute('data-go')) return goTo(a.getAttribute('data-go'));
      var box = main.querySelector('.t-check[data-id="' + a.getAttribute('data-check') + '"]'); if (!box) return;
      var sec = box.closest('section.idea'); if (sec) Z.openIdea(sec.getAttribute('data-idea'), 2, false);
      setTimeout(function () { box.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); var i = box.querySelector('input, textarea'); if (i) i.focus({ preventScroll: true }); }, 60);
    });
    document.addEventListener('z-doc', paintEnd);
    document.addEventListener('t-check', paintEnd);
    paintEnd();
  }

  /* ------------------------------------------------------------------ where the reader stopped */
  var scrollTimer = null, readerScrolled = false;
  ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(function (ev) { addEventListener(ev, function () { readerScrolled = true; }, { passive: true, capture: true }); });
  function track() {
    if (!readerScrolled) return;
    var y = innerHeight * 0.35, cur = null;
    var secs = [].slice.call(main.querySelectorAll('section.idea, :scope > h2'));
    secs.forEach(function (s) { var r = s.getBoundingClientRect(); if (r.top <= y && r.height) cur = s; });
    if (!cur) return;
    var id = cur.getAttribute('data-idea') || cur.id;
    S.last = { section: id, y: Math.round(scrollY), at: Date.now() };
    clearTimeout(scrollTimer); scrollTimer = setTimeout(save, 1500);
  }
  addEventListener('scroll', function () { requestAnimationFrame(track); }, { passive: true });
  function offerResume() {
    // the server keeps an empty line for it when it knows of a saved place, so nothing moves when it fills
    var slot = main.querySelector('.t-resume-slot');
    var drop = function () { if (slot) slot.remove(); };
    if (!S.last || !S.last.section || scrollY > 200 || location.hash) return drop();
    var target = document.getElementById(S.last.section) || main.querySelector('[data-idea="' + S.last.section + '"]');
    if (!target || S.last.y < innerHeight) return drop();
    var title = (secMeta[S.last.section] || {}).title || (target.querySelector && target.querySelector('h2') ? target.querySelector('h2').textContent : target.textContent);
    // One line in the page, under the title. It covers nothing and needs no timer.
    var b = el('p', 't-resume t-ui');
    b.innerHTML = '<span>You stopped at </span><button type="button" class="t-resume-go"></button><span> · </span><button type="button" class="t-resume-x">start from the top</button>';
    // On a phone the line takes the place of the sources line (the CSS hides that one while this shows), so
    // the stage's first screen keeps its Next button above the bottom bar. It must stay one short line there.
    var phoneW = matchMedia('(max-width: 700px)').matches, name = norm(title).split(/:\s/)[0];
    if (phoneW) { b.firstChild.textContent = 'Back to '; if (name.length > 20) name = name.slice(0, 19).replace(/\s+\S*$/, '') + '…'; }
    b.querySelector('.t-resume-go').textContent = '“' + name.slice(0, 48) + '”';
    var where = S.last;
    b.querySelector('.t-resume-go').addEventListener('click', function () { if (Z && Z.isZoom) Z.openIdea(where.section, 2, true); else scrollTo({ top: where.y, behavior: reduce ? 'auto' : 'smooth' }); b.remove(); });
    b.querySelector('.t-resume-x').addEventListener('click', function () { b.remove(); });
    if (slot) { slot.replaceWith(b); return; }
    var after = main.querySelector(':scope > .meta') || main.querySelector(':scope > h1');
    if (after) after.parentNode.insertBefore(b, after.nextSibling); else main.insertBefore(b, main.firstChild);
  }

  /* ------------------------------------------------------------------ start */
  Object.keys(S.kept).forEach(function (key) {
    var blocks = main.querySelectorAll(BLOCK);
    for (var i = 0; i < blocks.length; i++) { var b = blocks[i]; if (blockOf(b) === b && keyOf(b) === key) { showKept(b, S.kept[key]); break; } }
  });
  if (served) fetch('/__annot/ping', { cache: 'no-store' }).then(function (r) { offline = !r.ok; }, function () { offline = true; });
  offerResume();
  setTimeout(track, 300);

  // A small handle for tests and for the writing agent's own checks.
  window.Tutor = { state: S, openTools: openTools, goTo: goTo, get offline() { return offline; }, set offline(v) { offline = !!v; } };
})();
