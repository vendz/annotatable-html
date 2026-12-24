// Shared page script for docs. Load it once, after the content and before annotate.js.
//  1. Math (KaTeX), code colors (highlight.js), Copy buttons, figure sizing, Mermaid.
//  2. The ::: blocks: deep, steps, check, formula, terms, map (see render-doc.js).
//  3. Zoom: a zoom doc opens as an overview of its ideas; the reader picks the depth
//     (Overview, Explain, Everything) for the whole doc or opens one idea at a time.
//     A plain doc gets an Overview / Everything switch (headings only, or all). Both remember the reader's place.
// Every hiding rule needs html.z-ready, which is set only once the engine has run, so a
// failure anywhere leaves the whole doc visible.
(function () {
  var MERMAID = "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs";
  var ELK = "https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.2.3/dist/mermaid-layout-elk.esm.min.mjs";
  var main = document.querySelector("main") || document.body;
  var root = document.documentElement;
  var isZoom = main.classList.contains("zoom");
  var reduced = function () { return matchMedia("(prefers-reduced-motion: reduce)").matches; };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || main).querySelectorAll(sel)); };
  var KEY = "zoom2::" + location.pathname;
  var load = function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
  var save = function (s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };
  // round 12: a scroll the page makes itself (a depth change, a jump from the map) never tucks the phone toolbar away
  var barHoldUntil = 0;
  var holdBar = function (ms) { barHoldUntil = Date.now() + (ms || 900); };
  var safe = function (name, fn) { try { fn(); } catch (e) { console.warn("doc.js: " + name + " skipped:", e && e.message); } };
  var make = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // Same hash as render-doc.js: links a symbol in a formula to its row in the symbol list.
  var symKey = function (tex) { var h = 5381, s = String(tex).replace(/\s+/g, ""); for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

  /* ---------- math ---------- */
  window.DocTexWords = window.DocTexWords || function (m) { return String(m).replace(/_\{([A-Za-z]{3,})\}/g, '_{\\text{$1}}'); };
  safe("math", function () {
    if (!window.renderMathInElement) return;
    window.renderMathInElement(main, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false }
      ],
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
      ignoredClasses: ["mermaid"],
      throwOnError: false,
      strict: "ignore",
      // a word under a symbol (p_{short}, z_{max}) is a name, not three variables: set it upright
      preProcess: window.DocTexWords,
      trust: function (ctx) { return ctx.command === "\\htmlClass"; }
    });
  });

  // Punctuation right after inline math stays on its line: "z_max = 10." never breaks before the period.
  function glueMath() {
    $$(".katex").forEach(function (k) {
      if (k.closest(".katex-display, .z-glue")) return;
      // KaTeX's auto-render wraps each formula in a bare span: the punctuation follows that span, not the formula
      var el = k.closest(".xm, .xp-m") || k;
      while (!el.nextSibling && !el.previousSibling && el.parentElement && el.parentElement.tagName === "SPAN" && !el.parentElement.className && el.parentElement.childNodes.length === 1) el = el.parentElement;
      // round 11: an opening bracket right before the formula stays with it too ("(" alone at a line's end)
      var t = el.nextSibling, p = el.previousSibling;
      var m = t && t.nodeType === 3 ? t.data.match(/^[.,;:!?)\]]+/) : null, pm = p && p.nodeType === 3 ? p.data.match(/[(\[]$/) : null;
      if (!m && !pm) return;
      // a long formula must still wrap at its own operators: only a word joiner keeps the mark on its line
      var src = k.querySelector("annotation"), len = src ? src.textContent.replace(/\\[a-zA-Z]+|[{}\s]/g, "").length : 0;
      if (len > 16) { if (m && t.data.charAt(0) !== "\u2060") t.data = "\u2060" + t.data; if (pm && p.data.slice(-1) !== "\u2060") p.data += "\u2060"; return; }
      var g = make("span", "z-glue"); el.parentNode.insertBefore(g, el);
      if (pm) { g.appendChild(document.createTextNode(pm[0])); p.data = p.data.slice(0, -1); }
      g.appendChild(el);
      if (m) { g.appendChild(document.createTextNode(m[0])); t.data = t.data.slice(m[0].length); }
    });
  }
  // round 10: a short inline formula in body text never breaks inside itself ("2(z* −" then "z)/z*"): it stays on one
  // line when it fits in nine tenths of its line, else it may still wrap at its own operators
  function keepMathWhole() {
    $$(".katex").forEach(function (k) {
      if (k.closest(".katex-display") || !k.getClientRects().length) return;
      var box = k.closest("p, li, td, th, dd, figcaption, .gist, blockquote") || k.parentElement;
      k.classList.add("z-nobr");
      if (k.getBoundingClientRect().width > 0.9 * box.clientWidth) k.classList.remove("z-nobr");
    });
  }
  // round 10: a number and its hyphenated word stay together in titles and headings ("47-" then "minute")
  function glueHeads() {
    document.querySelectorAll("h1, main h2, main h3, main h4").forEach(function (h) {
      var w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), ts = [], n;
      while ((n = w.nextNode())) if (/\d-[A-Za-z]/.test(n.data) && !n.parentElement.closest(".z-glue, .katex")) ts.push(n);
      ts.forEach(function (t) {
        var frag = document.createDocumentFragment(), last = 0, re = /\d[\d.,]*-[A-Za-z]+/g, m;
        while ((m = re.exec(t.data))) {
          frag.appendChild(document.createTextNode(t.data.slice(last, m.index)));
          var g = make("span", "z-glue", m[0]); frag.appendChild(g); last = m.index + m[0].length;
        }
        frag.appendChild(document.createTextNode(t.data.slice(last)));
        t.parentNode.replaceChild(frag, t);
      });
    });
  }
  // round 11: a number and its unit never part at a line break ("2.0" then "s"): the pair is wrapped, so the
  // text itself (and every comment anchored on it) is unchanged
  var UNIT = /\d[\d.,]*\u00a0?\s(?:s|ms|µs|ns|m|cm|mm|km|kg|g|mg|h|min|Hz|kHz|MHz|GHz|V|mV|A|mA|W|kW|MW|J|kJ|N|Pa|kPa|K|°C|°F|px|KB|MB|GB|TB|mi|ft|lb|mph|m\/s²?|km\/h|rad\/s²?|rad|mL|L)(?![\w\/])/g;
  function glueUnits() {
    var root = document.querySelector("main"); if (!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), ts = [], n;
    while ((n = w.nextNode())) { UNIT.lastIndex = 0; if (UNIT.test(n.data) && !n.parentElement.closest("pre, code, .katex, svg, textarea, script, style, .z-glue, .t-ui, button, input, .xp-overlay")) ts.push(n); }
    ts.forEach(function (t) {
      var frag = document.createDocumentFragment(), last = 0, m; UNIT.lastIndex = 0;
      while ((m = UNIT.exec(t.data))) { frag.appendChild(document.createTextNode(t.data.slice(last, m.index))); frag.appendChild(make("span", "z-glue", m[0])); last = m.index + m[0].length; }
      frag.appendChild(document.createTextNode(t.data.slice(last)));
      t.parentNode.replaceChild(frag, t);
    });
  }
  window.DOCGLUE = function () { glueMath(); keepMathWhole(); glueUnits(); };
  safe("glue math", glueMath);
  safe("keep math whole", keepMathWhole);
  safe("glue heads", glueHeads);
  safe("glue units", glueUnits);

  // Display math wider than its box is shrunk (to 82% at most). If it still does not fit it scrolls
  // inside its own box, and a fade shows on the side that holds more.
  function fitMath() {
    $$(".katex-display, .xm-d").forEach(function (box) {
      if (box.classList.contains("xm-d") && box.querySelector(".katex-display")) box = box.querySelector(".katex-display");
      var inner = box.querySelector(".katex"); if (!inner || !box.clientWidth) return;
      box.style.fontSize = ""; box.classList.remove("z-wide");
      var room = box.clientWidth, need = inner.scrollWidth;
      if (need <= room + 1) return;
      var k = Math.max(0.82, (room - 2) / need);
      box.style.fontSize = (k * 100).toFixed(1) + "%";
      if (inner.scrollWidth > box.clientWidth + 1) {
        box.classList.add("z-wide");
        if (!box._fade) { box._fade = true; box.addEventListener("scroll", function () { box.classList.toggle("z-end", box.scrollLeft + box.clientWidth >= box.scrollWidth - 2); }, { passive: true }); }
      }
    });
  }
  window.DOCFIT = fitMath;
  safe("fit math", fitMath);
  addEventListener("resize", function () { safe("fit math", fitMath); });

  /* ---------- code: colors, line numbers, Copy ---------- */
  safe("code", function () {
    $$("pre > code[class*='language-']").forEach(function (code) {
      if (/language-mermaid/.test(code.className) || code.closest("figure.z-code")) return;
      if (window.hljs) { try { window.hljs.highlightElement(code); } catch (e) {} }
    });
    // Line numbers for live code, drawn by CSS counters so no number enters the page's text.
    // Each line is its own row (number + text), so a long line wraps under itself and keeps its number.
    $$("figure.z-code pre").forEach(codeRows);
  });
  // one row per line (number + text); the tutor's "Show the code" panels use it too
  function codeRows(pre) {
      var code = pre.querySelector("code"); if (!code || code.classList.contains("rows")) return;
      var lang = (code.className.match(/language-([\w-]+)/) || [])[1], start = Number(pre.getAttribute("data-start")) || 1;
      var lines = code.textContent.replace(/\n$/, "").split("\n");
      code.textContent = ""; code.classList.add("rows");
      lines.forEach(function (ln, i) {
        var row = make("span", "ln"), no = make("span", "no"), tx = make("span", "tx");
        no.setAttribute("aria-hidden", "true"); no.setAttribute("data-n", start + i);
        var html = null;
        if (window.hljs && lang && lang !== "plaintext") { try { html = window.hljs.highlight(ln, { language: lang, ignoreIllegals: true }).value; } catch (e) {} }
        if (html != null) tx.innerHTML = html || " "; else tx.textContent = ln || " ";
        row.style.setProperty("--ind", Math.min((ln.match(/^\s*/) || [""])[0].length, 10) + 2);
        row.appendChild(no); row.appendChild(tx); code.appendChild(row);
      });
  }
  window.DocCodeRows = codeRows;
  safe("copy", function () {
    $$("pre").forEach(function (pre) {
      var b = make("button", "copy", "Copy"); b.type = "button";
      b.addEventListener("click", function () {
        var text = (pre.querySelector("code") || pre).innerText;
        var done = function (label) { b.textContent = label; setTimeout(function () { b.textContent = "Copy"; }, 1200); };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done("Select and copy"); });
        else done("Select and copy");
      });
      pre.classList.add("has-copy");
      pre.appendChild(b);
    });
    // a line that runs past the box would slide under the button: then Copy gets its own row on top
    var underCopy = function (pre) {
      var b = pre.querySelector(".copy"), c = pre.querySelector("code") || pre; if (!b) return false;
      var br = b.getBoundingClientRect(); if (!br.width) return false;
      if (pre.scrollWidth > pre.clientWidth + 1) return true;
      var rg = document.createRange(), w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        rg.selectNodeContents(n);
        var qs = rg.getClientRects();
        for (var i = 0; i < qs.length; i++) { var q = qs[i]; if (q.top > br.bottom) return false; if (q.width && q.right > br.left - 4 && q.bottom > br.top) return true; }
      }
      return false;
    };
    var copyRow = function () { $$("pre.has-copy").forEach(function (pre) { pre.classList.remove("copy-top"); if (underCopy(pre)) pre.classList.add("copy-top"); }); };
    copyRow(); addEventListener("resize", copyRow);
    if (window.ResizeObserver) { var cro = new ResizeObserver(function () { clearTimeout(cro.t); cro.t = setTimeout(copyRow, 120); }); $$("pre.has-copy").forEach(function (p) { cro.observe(p); }); }
    // phone: the comment pill sits in the bottom bar's row, level with its buttons
    var pillRow = function () {
      var az = document.querySelector("az-annotate"), btn = document.querySelector(".z-bar .z-seg, .z-bar button");
      if (!az) return; az.style.removeProperty("--az-bottom");
      if (innerWidth >= 720 || !btn) return;
      var r = btn.getBoundingClientRect(); if (!r.height) return;
      az.style.setProperty("--az-bottom", Math.max(0, Math.round(innerHeight - (r.top + r.height / 2) - 22)) + "px");   // centred on the bar row (the pill is 44px)
    };
    setTimeout(pillRow, 300); addEventListener("resize", pillRow); if (document.fonts && document.fonts.ready) document.fonts.ready.then(copyRow);
  });

  /* ---------- hand-drawn SVG figures never grow past their drawing size ---------- */
  // A plain doc's first paragraph is its answer: when it is short (60 words or fewer), it shows as large as
  // a zoom doc's answer. A long opening paragraph in an older doc stays body text.
  safe("lead", function () {
    if (!main.classList.contains("plain")) return;
    var p = main.firstElementChild;
    while (p && (p.matches("h1, .meta, .t-resume-slot, .t-resume, .z-bar, nav, script, template") || !p.textContent.trim())) p = p.nextElementSibling;
    if (p && p.tagName === "P" && !p.querySelector(".katex-display, img, svg") && p.textContent.trim().split(/\s+/).length <= 60) p.classList.add("z-lead");
  });

  safe("figures", function () {
    $$("figure > svg, .z-map svg").forEach(function (svg) {
      var w = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width;
      if (w && !svg.hasAttribute("width")) svg.style.maxWidth = "min(100%, " + Math.round(w * (svg.closest(".z-map") ? 1.25 : 1)) + "px)";
    });
  });

  /* ---------- blocks that went wrong are labelled, never hidden ---------- */
  safe("notes", function () {
    $$("[data-unclosed]").forEach(function (b) { b.setAttribute("data-note", "This block was not closed with a ::: line, so it runs to the end of its section."); });
    $$(".z-unknown").forEach(function (b) { b.setAttribute("data-note", "Unknown block “" + b.getAttribute("data-block") + "”, shown as plain text."); });
  });

  /* ---------- :::deep : full detail, folded ---------- */
  var deeps = [];
  safe("deep", function () {
    $$(".z-deep").forEach(function (d, i) {
      var head = d.querySelector(":scope > .z-head");
      var body = make("div", "z-deep-body");
      Array.prototype.slice.call(d.childNodes).forEach(function (n) { if (n !== head) body.appendChild(n); });
      var btn = make("button", "z-deep-toggle"); btn.type = "button";
      if (head) { while (head.firstChild) { var c = head.firstChild; if (c.nodeType === 1 && c.tagName === "P") { while (c.firstChild) btn.appendChild(c.firstChild); head.removeChild(c); } else btn.appendChild(c); } head.remove(); }
      else btn.appendChild(document.createTextNode("More detail"));
      d.appendChild(btn); d.appendChild(body);
      var item = { el: d, btn: btn, body: body, user: null };
      btn.addEventListener("click", function () { item.user = !isOpen(item); applyDeep(item); });
      deeps.push(item);
    });
  });
  var thinDeep = false;
  function deepForced(item) { var idea = item.el.closest(".idea"); return isZoom && idea ? ideaLevel(idea) >= (thinDeep ? 2 : 3) : false; }
  function isOpen(item) { return item.user != null ? item.user : deepForced(item); }
  function applyDeep(item) {
    var open = isOpen(item);
    var was = !item.body.hidden;
    item.body.hidden = !open; item.btn.setAttribute("aria-expanded", String(open));
    item.el.classList.toggle("open", open);
    if (open && !was) enter(item.body);
  }
  function enter(el) { if (reduced()) return; el.classList.remove("z-enter"); void el.offsetWidth; el.classList.add("z-enter"); }

  /* ---------- Sources at Overview: one line, the list one tap away (round 8) ---------- */
  safe("sources", function () {
    if (!isZoom) return;
    $$(".z-sources").forEach(function (sec) {
      var list = sec.querySelector("ol, ul"); if (!list) return;
      var n = list.querySelectorAll(":scope > li").length;
      var b = make("button", "z-src-more"); b.type = "button";
      b.textContent = n + " source" + (n === 1 ? "" : "s") + " \u00b7 show the list";
      b.setAttribute("aria-expanded", "false");
      var show = function () { sec.classList.add("open"); b.setAttribute("aria-expanded", "true"); };
      b.addEventListener("click", show);
      list.parentNode.insertBefore(b, list);
      var toHash = function () { var t = location.hash && document.getElementById(location.hash.slice(1)); if (t && sec.contains(t)) show(); };
      addEventListener("hashchange", toHash); toHash();
    });
    // a source number tapped anywhere shows the list it points to
    main.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[href^='#src-']"); if (!a) return; var t = document.getElementById(a.getAttribute("href").slice(1)); var sc = t && t.closest(".z-sources"); if (sc) { sc.classList.add("open"); var bb = sc.querySelector(".z-src-more"); if (bb) bb.setAttribute("aria-expanded", "true"); } }, true);
  });

  /* ---------- :::check : answer before you look ---------- */
  var checks = [];
  safe("check", function () {
    $$(".z-check").forEach(function (c) {
      var head = c.querySelector(":scope > .z-head");
      var ans = make("div", "z-answer");
      Array.prototype.slice.call(c.childNodes).forEach(function (n) { if (n !== head) ans.appendChild(n); });
      var btn = make("button", "z-btn"); btn.type = "button"; btn.setAttribute("data-label", "Show the answer"); btn.setAttribute("aria-label", "Show the answer");
      c.appendChild(btn); c.appendChild(ans);
      var item = { el: c, ans: ans, btn: btn, shown: false };
      btn.addEventListener("click", function () { item.shown = true; applyCheck(item); enter(ans); });
      checks.push(item);
    });
  });
  function applyCheck(item) {
    var idea = item.el.closest(".idea");
    var show = item.shown;
    item.ans.hidden = !show; item.btn.hidden = show;
  }

  /* ---------- :::steps : a worked example, one step at a time ---------- */
  var steppers = [];
  safe("steps", function () {
    $$(".z-steps").forEach(function (s) {
      var kids = Array.prototype.slice.call(s.children);
      var problem = make("div", "z-problem"), list = make("ol", "z-step-list"), cur = null, steps = [];
      kids.forEach(function (k) {
        if (k.classList.contains("z-head")) return;
        if (k.tagName === "H4") {
          cur = { li: make("li", "z-step"), body: make("div", "z-step-body") };
          cur.li.appendChild(k); cur.li.appendChild(cur.body); list.appendChild(cur.li); steps.push(cur);
        } else if (cur) cur.body.appendChild(k);
        else problem.appendChild(k);
      });
      if (!steps.length) return;
      if (problem.childNodes.length) s.appendChild(problem);
      s.appendChild(list);
      var ctl = make("div", "z-step-ctl");
      var next = make("button", "z-btn primary"); next.type = "button";
      var all = make("button", "z-btn quiet"); all.type = "button"; all.setAttribute("data-label", "Show all steps"); all.setAttribute("aria-label", "Show all steps");
      var again = make("button", "z-btn quiet"); again.type = "button"; again.setAttribute("data-label", "Start over"); again.setAttribute("aria-label", "Start over");
      ctl.appendChild(next); ctl.appendChild(all); ctl.appendChild(again);
      s.appendChild(ctl);
      var item = { el: s, steps: steps, shown: 0, next: next, all: all, again: again };
      next.addEventListener("click", function () { reveal(item, item.shown + 1, true); });
      all.addEventListener("click", function () { reveal(item, steps.length, false); });
      again.addEventListener("click", function () { item.shown = 0; applySteps(item); item.el.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" }); });
      steps.forEach(function (st, i) { st.li.querySelector("h4").addEventListener("click", function () { if (i >= item.shown) reveal(item, i + 1, true); }); });
      steppers.push(item);
    });
  });
  function reveal(item, k, focus) {
    var before = item.shown;
    item.shown = Math.max(item.shown, Math.min(k, item.steps.length));
    applySteps(item);
    for (var i = before; i < item.shown; i++) enter(item.steps[i].body);
    if (focus && item.shown > before) {
      var li = item.steps[item.shown - 1].li, r = li.getBoundingClientRect();
      if (r.bottom > innerHeight - 90) window.scrollBy({ top: r.bottom - innerHeight + 120, behavior: reduced() ? "auto" : "smooth" });
    }
  }
  function applySteps(item) {
    var idea = item.el.closest(".idea");
    var shown = item.shown;
    item.steps.forEach(function (st, i) {
      st.body.hidden = i >= shown;
      st.li.classList.toggle("done", i < shown);
      st.li.classList.toggle("next", i === shown);
    });
    var left = item.steps.length - shown;
    item.next.hidden = !left; item.all.hidden = left < 2; item.again.hidden = shown === 0;
    var label = shown === 0 ? "Show step 1" : "Show step " + (shown + 1);
    item.next.setAttribute("data-label", label); item.next.setAttribute("aria-label", label);
    item.el.classList.toggle("finished", !left);
  }

  /* ---------- :::formula : symbols light up with their meaning ---------- */
  safe("formula", function () {
    $$(".z-formula").forEach(function (f) {
      $$("p", f).forEach(function (p) {
        var first = p.firstChild;
        if (!first || first.nodeType !== 3) return;
        var m = first.nodeValue.match(/^\s*(Say it|In words|Numbers|With numbers)\s*:\s*/i);
        if (!m) return;
        first.nodeValue = first.nodeValue.slice(m[0].length).replace(/^./, function (c) { return c.toUpperCase(); });
        p.className = /number/i.test(m[1]) ? "z-numbers" : "z-sayit";
      });
      var list = f.querySelector(":scope > ul");
      if (!list) return;
      list.className = "z-legend";
      $$(":scope > li", list).forEach(function (li) {
        var k = li.querySelector(".katex");
        if (!k) return;
        var top = k; while (top.parentElement && top.parentElement !== li) top = top.parentElement;
        if (top.parentElement !== li) return;
        var ann = k.querySelector("annotation");
        // the page sets word subscripts upright (_{\text{ctrl}}); the formula's marks were keyed on the source as written
        var key = null;
        if (ann) [ann.textContent, ann.textContent.replace(/_\{\\text\{([A-Za-z]{3,})\}\}/g, "_{$1}")].some(function (t) { var kk = symKey(t); if (f.querySelector(".zv-" + kk)) { key = kk; return true; } });
        var sym = make("span", "sym"), def = make("span", "def");
        li.insertBefore(sym, top); sym.appendChild(top);
        while (sym.nextSibling) def.appendChild(sym.nextSibling);
        if (def.firstChild && def.firstChild.nodeType === 3) def.firstChild.nodeValue = def.firstChild.nodeValue.replace(/^\s*[:—–-]\s*/, "");
        li.appendChild(def);
        if (!key) return;
        var targets = $$(".zv-" + key, f);
        if (!targets.length) return;
        li.setAttribute("data-v", key); li.tabIndex = 0;
        var on = function (v) { li.classList.toggle("lit", v); targets.forEach(function (t) { t.classList.toggle("lit", v); }); };
        li.addEventListener("mouseenter", function () { on(true); });
        li.addEventListener("mouseleave", function () { if (!li.classList.contains("pin")) on(false); });
        li.addEventListener("focus", function () { on(true); });
        li.addEventListener("blur", function () { li.classList.remove("pin"); on(false); });
        li.addEventListener("click", function () { var p = !li.classList.contains("pin"); $$(".z-legend li.pin", f).forEach(function (o) { if (o !== li) { o.classList.remove("pin"); o.dispatchEvent(new Event("mouseleave")); } }); li.classList.toggle("pin", p); on(p); });
        targets.forEach(function (t) {
          t.addEventListener("mouseenter", function () { on(true); });
          t.addEventListener("mouseleave", function () { if (!li.classList.contains("pin")) on(false); });
        });
      });
    });
  });

  /* ---------- :::terms + [[word]] : definitions where the word is ---------- */
  safe("terms", function () {
    var defs = {};
    $$(".z-terms li").forEach(function (li) {
      var s = li.querySelector("strong"); if (!s) return;
      var key = s.textContent.trim().toLowerCase();
      var c = li.cloneNode(true); c.querySelector("strong").remove();
      defs[key] = { term: s.textContent.trim(), html: c.innerHTML.replace(/^\s*[:—–-]\s*/, "") };
    });
    var dfns = $$("dfn.z-term");
    if (!dfns.length) return;
    var pop = make("div", "z-pop"); pop.setAttribute("role", "tooltip"); pop.id = "z-pop"; pop.hidden = true;
    document.body.appendChild(pop);
    var owner = null, lastTouch = 0, shownAt = 0;
    // A tap fires mouseenter too; on touch the definition toggles on tap instead of on hover.
    var touched = function () { return Date.now() - lastTouch < 800; };
    document.addEventListener("pointerdown", function (e) { if (e.pointerType === "touch") lastTouch = Date.now(); }, true);
    var find = function (k) { return defs[k] || defs[k.replace(/s$/, "")] || defs[k.replace(/es$/, "")] || defs[k + "s"] || null; };
    var show = function (d) {
      var def = find(d.getAttribute("data-term")); if (!def) return;
      if (owner !== d || pop.hidden) shownAt = Date.now();
      owner = d;
      pop.innerHTML = "<b></b><div></div>"; pop.firstChild.textContent = def.term; pop.lastChild.innerHTML = def.html;
      pop.hidden = false;
      var r = d.getBoundingClientRect(), w = Math.min(320, innerWidth - 24);
      pop.style.width = w + "px";
      var x = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
      var h = pop.offsetHeight, y = r.top - h - 8;
      // above the word, unless that would cover a heading or the top of the screen: then below it
      var coversHead = $$("h2, h3, .idea-head", document.body).some(function (hd) { var b = hd.getBoundingClientRect(); return b.bottom > y && b.top < y + h && b.right > x && b.left < x + w; });
      if (y < 64 || coversHead) y = r.bottom + 8;
      if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - (innerWidth < 720 ? 84 : 12));
      pop.style.left = x + "px"; pop.style.top = y + "px";
    };
    var hide = function () { pop.hidden = true; owner = null; };
    dfns.forEach(function (d) {
      if (!find(d.getAttribute("data-term"))) { d.classList.add("nodef"); return; }
      d.tabIndex = 0; d.setAttribute("role", "button"); d.setAttribute("aria-describedby", "z-pop");
      d.addEventListener("mouseenter", function () { if (!touched()) show(d); });
      // The page can scroll a word under a still pointer; the first move over it shows the definition too.
      d.addEventListener("pointermove", function (e) { if (e.pointerType !== "touch" && owner !== d) show(d); });
      d.addEventListener("mouseleave", function () { if (!touched()) hide(); });
      d.addEventListener("focus", function () { show(d); });
      d.addEventListener("blur", hide);
      d.addEventListener("click", function (e) { if (getSelection && String(getSelection()).length) return; e.stopPropagation(); owner === d && !pop.hidden && Date.now() - shownAt > 500 ? hide() : show(d); });
    });
    addEventListener("scroll", function () { if (owner) hide(); }, { passive: true });
    document.addEventListener("click", function (e) { if (owner && !pop.contains(e.target)) hide(); });
    addEventListener("keydown", function (e) { if (e.key === "Escape" && owner) hide(); });
  });

  /* ============================== zoom ============================== */
  var ideas = isZoom ? $$(".idea") : [];
  var state = load();
  state.open = state.open || {}; state.seen = state.seen || {};
  // What the helper saved about this reader (<doc>.reader.json, handed back in the page): ideas read and time
  // spent count on a return visit, also from a new browser. Read ideas join; time spent keeps the larger value.
  safe("saved reader", function () {
    var el = document.getElementById("tutor-data"), z = el && (JSON.parse(el.textContent).state || {}).zoom;
    if (!z) return;
    var fresh = !Object.keys(state.seen).length && !state.level;
    Object.keys(z.seen || {}).forEach(function (id) { if (z.seen[id]) state.seen[id] = 1; });
    state.dwell = state.dwell || {};
    Object.keys(z.dwell || {}).forEach(function (id) { state.dwell[id] = Math.max(state.dwell[id] || 0, z.dwell[id] || 0); });
    if (fresh && z.level) state.level = z.level;
    save(state);
  });
  // a short plain doc (a two-minute answer, about 1,000 words or fewer) opens at Overview, as a zoom doc does;
  // a long plain doc (most older docs) opens in full. A level the reader chose is kept (round 8)
  // Only a doc written for that (its front matter names a reader:); an older short doc opens in full, as it always did.
  var plainShort = !isZoom && main.hasAttribute("data-made-short") && countWords(main) <= 1000;
  // round 14: the front matter may set the opening depth (open: explain): a reference opens with its tables shown
  var openAt = Number(main.getAttribute("data-open")) || 0;
  var level = isZoom ? (state.level || openAt || 1) : (state.level === 1 || state.level === 2 ? state.level : (openAt ? Math.min(2, openAt) : plainShort ? 1 : 2));
  var byId = {};
  ideas.forEach(function (s) { byId[s.getAttribute("data-idea")] = s; });
  // an idea the reader opened never drops below the whole doc's depth (one opened at Everything keeps its folds
  // unfolded); one the reader folded stays folded
  function ideaLevel(s) { var o = state.open[s.getAttribute("data-idea")]; return o === 1 ? 1 : Math.max(o || 0, level); }
  function isTool(s) { return s.hasAttribute("data-tool"); }
  var bar = null, sheet = null, mini = null, drawDiagrams = null;

  function applyAll() {
    if (isZoom) {
      main.setAttribute("data-level", String(level));
      ideas.forEach(function (s) {
        var L = ideaLevel(s), was = s.getAttribute("data-z");
        s.setAttribute("data-z", String(L));
        var head = s.querySelector(".idea-head");
        head.setAttribute("aria-expanded", String(L > 1));
        if (L > 1 && was === "1") enter(s.querySelector(".idea-body"));
        s.classList.toggle("seen", !!state.seen[s.getAttribute("data-idea")]);
      });
      deeps.forEach(applyDeep); checks.forEach(applyCheck); steppers.forEach(applySteps);
    } else {
      root.classList.toggle("z-outline", level === 1);
      deeps.forEach(applyDeep); checks.forEach(applyCheck); steppers.forEach(applySteps);
    }
    updateBar(); markMap(); placeMini(); tell();
    safe("fit math", fitMath); if (drawDiagrams) drawDiagrams();
    safe("keep math whole", keepMathWhole);
  }
  // Keep what the reader was looking at in the same place while the page grows or shrinks around it.
  // A change of depth keeps the line the reader is on where it is, at every width: the anchor is the first
  // block of text at the top of the window (not its idea, whose folds above that line may open or shut).
  function lineAnchor() {
    var bar = document.querySelector(".z-bar"), top = 70;
    if (bar) { var br = bar.getBoundingClientRect(); if (br.top < 8 && br.height < 160) top = br.bottom + 4; }
    var list = main.querySelectorAll("p, li, h2, h3, h4, figure, pre, table, .katex-display, .z-formula, .t-check");
    for (var i = 0; i < list.length; i++) { var r = list[i].getBoundingClientRect(); if (r.height && r.bottom > top && r.top > top - r.height) return list[i]; }
    return null;
  }
  function keepPlace(anchor, fn) {
    var line = anchor ? null : lineAnchor(), a = anchor || pickAnchor();
    var before = a ? a.getBoundingClientRect().top : 0, lineBefore = line ? line.getBoundingClientRect().top : 0;
    fn();
    if (line && line.getClientRects().length) { var la = line.getBoundingClientRect().top; if (Math.abs(la - lineBefore) > 1) window.scrollBy(0, la - lineBefore); }
    else if (a && a.offsetParent !== null) { var after = a.getBoundingClientRect().top; if (Math.abs(after - before) > 1) window.scrollBy(0, after - before); }
    // the rail and the bar follow the corrected place at once
    window.dispatchEvent(new Event("scroll"));
  }
  function pickAnchor() {
    var list = isZoom ? ideas : $$("h2, h3");
    for (var i = 0; i < list.length; i++) { var r = list[i].getBoundingClientRect(); if (r.bottom > 70 && r.height) return list[i]; }
    return null;
  }
  // round 10: a change of depth carries the idea the reader is in (the one the header names). Going to Overview
  // puts that idea's row in the middle of the screen; going deeper from Overview lands on its heading (or on the
  // row the reader scrolled to in the Overview). Between Explain and Everything the line being read stays put,
  // and when that line folds away the idea's heading is the landing place.
  var carried = null;
  function units() { return isZoom ? ideas : $$(":scope > h2"); }
  function viewArea() {
    var top = 0, bottom = innerHeight, bar = document.querySelector(".z-bar");
    if (bar && bar.getClientRects().length) { var br = bar.getBoundingClientRect(); if (br.top < 8 && br.height < 160) top = br.bottom; else if (br.top > innerHeight / 2) bottom = br.top; }
    return { top: top, bottom: bottom };
  }
  function unitHere() {
    var y = innerHeight * 0.35, cur = null, list = units();
    list.forEach(function (u) { if (u.getClientRects().length && u.getBoundingClientRect().top <= y) cur = u; });
    return cur || list[0] || null;
  }
  function unitNearMiddle() {
    var a = viewArea(), mid = (a.top + a.bottom) / 2, best = null, bd = 1e9;
    if (carried && carried.getClientRects().length) { var cr = carried.getBoundingClientRect(); if (cr.bottom > a.top + 8 && cr.top < a.bottom - 8) return carried; }
    units().forEach(function (u) { if (!u.getClientRects().length) return; var r = u.getBoundingClientRect(), d = Math.abs((r.top + Math.min(r.height, 160) / 2) - mid); if (d < bd) { bd = d; best = u; } });
    return best;
  }
  function headOf(u) { return isZoom ? (u.querySelector(".idea-head") || u) : u; }
  // the row sits in the middle band, its top just above the reading line (35% down), so the header names it too
  function centerOn(u) { holdBar();
    var a = viewArea(), r = u.getBoundingClientRect(), want = Math.max(a.top + 8, innerHeight * 0.33);
    window.scrollBy(0, r.top - want);
  }
  function landOn(u) { holdBar(); var a = viewArea(); window.scrollBy(0, headOf(u).getBoundingClientRect().top - a.top - 12); }
  function setLevel(L) {
    if (L === level) return;
    holdBar(1200);
    var from = level, target = from === 1 ? unitNearMiddle() : unitHere();
    var line = from === 1 ? null : lineAnchor(), lineBefore = line ? line.getBoundingClientRect().top : 0;
    level = L; state.level = L; state.open = {}; save(state); applyAll();
    // a reader still at the top of the page (title, answer, stage) stays there: no idea is theirs yet
    var atTop = scrollY < 4;
    var place = function () {
      if (atTop) { if (scrollY) window.scrollTo(0, 0); return; }
      if (L === 1) { if (target) centerOn(target); }
      else if (line && line.getClientRects().length && (!target || !isZoom || target.contains(line))) { var la = line.getBoundingClientRect().top; if (Math.abs(la - lineBefore) > 1) window.scrollBy(0, la - lineBefore); }
      else if (target) landOn(target);
    };
    place();
    carried = L === 1 ? target : null;
    // figures and math may settle a frame later: place once more if the page moved under the reader (and not if
    // the reader, or a script, has scrolled since)
    var placedAt = scrollY;
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (Math.abs(scrollY - placedAt) > 1 || level !== L) return; place(); window.dispatchEvent(new Event("scroll")); }); });
    window.dispatchEvent(new Event("scroll"));
  }
  function openIdea(id, L, scroll) {
    var s = byId[id]; if (!s) return;
    keepPlace(s, function () { state.open[id] = Math.max(L || 2, state.open[id] || 0); save(state); applyAll(); });
    if (scroll) { holdBar(1500); s.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); }
  }
  function foldIdea(id) {
    var s = byId[id]; if (!s) return;
    keepPlace(s, function () { state.open[id] = 1; save(state); applyAll(); });
  }
  // "Read" means the reader spent real time in the open idea (about a third of its reading time, 10 s
  // at least, 2 min at most) or answered one of its checks. Scrolling past an idea marks nothing.
  state.dwell = state.dwell || {};
  function needFor(s) { return Math.max(10, Math.min(120, (Number(s.getAttribute("data-min")) || 1) * 60 * 0.35)); }
  // round 15: a mark that came from time alone does not stand while the idea's last check result is wrong, and time
  // alone sets none then; a right answer sets it (and clears the wrong flag).
  state.seenBy = state.seenBy || {}; state.lastWrong = state.lastWrong || {};
  function markSeen(id, by) {
    if (by !== "time") delete state.lastWrong[id];
    if (state.seen[id]) { if (by !== "time" && state.seenBy[id] === "time") { state.seenBy[id] = "check"; save(state); } return; }
    state.seen[id] = 1; state.seenBy[id] = by || "check"; save(state);
    var s = byId[id]; if (s) s.classList.add("seen");
    updateBar(); markMap(); tell();
  }
  function checkWrong(id) {
    if (!byId[id]) return;
    state.lastWrong[id] = 1;
    if (state.seen[id] && state.seenBy[id] === "time") {
      delete state.seen[id]; delete state.seenBy[id];
      var s = byId[id]; if (s) s.classList.remove("seen");
      updateBar(); markMap(); tell();
    }
    save(state);
  }
  var lastActive = Date.now();
  ["scroll", "pointerdown", "pointermove", "keydown", "touchstart"].forEach(function (ev) { addEventListener(ev, function () { lastActive = Date.now(); }, { passive: true, capture: true }); });
  function dwell(id, sec) {
    var s = byId[id]; if (!s || state.seen[id]) return;
    state.dwell[id] = (state.dwell[id] || 0) + sec;
    if (state.dwell[id] >= needFor(s) && !state.lastWrong[id]) markSeen(id, "time");
  }
  if (isZoom) setInterval(function () {
    if (document.visibilityState !== "visible" || !current || ideaLevel(current) < 2 || Date.now() - lastActive > 45000) return;
    var id = current.getAttribute("data-idea");
    dwell(id, 1);
    if ((state.dwell[id] | 0) % 5 === 0) save(state);
  }, 1000);
  // Tells the other scripts (figure.js, tutor.js) that where the reader is, or what is read, changed.
  function tell() { try { document.dispatchEvent(new CustomEvent("z-doc")); } catch (e) {} }

  /* ---------- the top bar (a bottom bar on phones) ---------- */
  function countWords(el) { if (!el) return 0; var c = el.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll("script, template, style, .katex-mathml, .xp-controls, .xp-show"), function (n) { n.remove(); }); var t = c.textContent; return (t.match(/[A-Za-z0-9]+/g) || []).length; }
  function mins(n) { return Math.max(1, Math.round(n / 200)) + " min"; }
  function buildBar() {
    bar = make("div", "z-bar"); bar.setAttribute("role", "navigation"); bar.setAttribute("aria-label", "Detail and map");
    var inner = make("div", "z-bar-in");
    var seg = make("div", "z-seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "How much detail");
    var levels;
    if (isZoom) {
      var intro = main.querySelector(".z-intro"), gists = $$(".gist");
      var gw = countWords(main.querySelector("h1")) + countWords(intro); gists.forEach(function (g) { gw += countWords(g); });
      // each idea's minutes are worked out once, and the switch adds those same numbers up
      var explain = 0, deep = 0;
      ideas.forEach(function (s) {
        var dw = 0; deeps.forEach(function (d) { if (s.contains(d.el) && !d.el.parentElement.closest(".z-deep")) dw += countWords(d.body); });
        var m = Math.max(1, Math.round((countWords(s.querySelector(".idea-body")) - dw) / 200));
        s.setAttribute("data-min", m); var meta = s.querySelector(".idea-meta"); if (meta) meta.setAttribute("data-min", m + " min");
        explain += m; deep += dw;
      });
      // round 16: the folds' words are added up before rounding, and Everything always shows at least 1 more minute
      // than Explain when it has folds to read (per-idea rounding made a 90-word fold count as 0)
      deep = deep >= 80 ? Math.max(1, Math.round(deep / 200)) : Math.round(deep / 200);
      levels = [[1, "Overview", "Overview", mins(gw)], [2, "Explain", "Explain", explain + " min"], [3, "Everything", "Everything", (explain + deep) + " min"]];
      // Everything that adds (almost) nothing is no choice: Explain then opens the few folds there are
      var deepWords = 0; deeps.forEach(function (d) { if (!d.el.parentElement.closest(".z-deep")) deepWords += countWords(d.body); });
      if (deepWords < 80) { thinDeep = true; levels = [levels[0], [2, "Explain", "Explain", (explain + deep) + " min"]]; if (level === 3) { level = 2; state.level = 2; } }
    } else {
      var ow = 0; $$("h1, h2, h3").forEach(function (h) { ow += countWords(h); });
      $$("h2").forEach(function (h) { var p = h.nextElementSibling; if (p && p.tagName === "P") ow += countWords(p); });
      levels = [[1, "Overview", "Overview", mins(ow)], [2, "Everything", "Everything", mins(countWords(main))]];
    }
    levels.forEach(function (l) {
      var b = make("button", "z-seg-b"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("data-level", l[0]);
      var t = make("span", "t"); t.appendChild(make("span", "long", l[1])); t.appendChild(make("span", "short", l[2]));
      b.appendChild(t); b.appendChild(make("span", "m", l[3]));
      b.addEventListener("click", function () { setLevel(l[0]); });
      seg.appendChild(b);
    });
    seg.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      var max = levels.length, L = Math.min(max, Math.max(1, level + (e.key === "ArrowRight" ? 1 : -1)));
      setLevel(L); var b = seg.querySelector('[data-level="' + L + '"]'); if (b) b.focus(); e.preventDefault();
    });
    inner.appendChild(seg);
    if (isZoom && ideas.length) {
      // Chapter progress: one segment per idea, filled as the reader moves through it, solid once read.
      var track = make("div", "z-track"); track.setAttribute("aria-hidden", "true");
      ideas.forEach(function (s) { var seg2 = make("span"); seg2.appendChild(make("i")); seg2.setAttribute("data-id", s.getAttribute("data-idea")); track.appendChild(seg2); });
      bar.appendChild(track);
      var here = make("span", "z-here"); inner.appendChild(here);
      var right = make("div", "z-bar-r");
      var prog = make("span", "z-prog"); right.appendChild(prog);
      var mapB = make("button", "z-map-b", "Map"); mapB.type = "button"; mapB.setAttribute("aria-haspopup", "dialog");
      mapB.addEventListener("click", function () { toggleSheet(true); });
      right.appendChild(mapB);
      inner.appendChild(right);
    }
    bar.appendChild(inner);
    document.body.insertBefore(bar, document.body.firstChild);
    root.classList.add("z-has-bar");
    // On a phone the bar sits at the bottom and gets out of the way while the reader scrolls down.
    var lastY = scrollY;
    addEventListener("scroll", function () {
      var y = scrollY, down = y > lastY + 4, up = y < lastY - 4;
      if (Date.now() < barHoldUntil) { lastY = y; bar.classList.remove("tucked"); return; }
      // round 10: the comment tools ride in the bar on a phone and move with it as one piece (annotate.js follows
      // this class, the same distance and the same timing)
      if (down && y > 240) { root.style.setProperty("--az-tuck", (bar.offsetHeight + 20) + "px"); bar.classList.add("tucked"); } else if (up || y < 240) bar.classList.remove("tucked");
      if (down || up) lastY = y;
    }, { passive: true });
  }
  function paintTrack() {
    if (!bar) return;
    var track = bar.querySelector(".z-track"); if (!track) return;
    ideas.forEach(function (s, i) {
      var seg2 = track.children[i]; if (!seg2) return;
      seg2.classList.toggle("seen", !!state.seen[s.getAttribute("data-idea")]);
      seg2.classList.toggle("now", current === s);
    });
    var here = bar.querySelector(".z-here");
    if (here) {
      // "3 · Score one beam": the idea's number and the short name before its colon. When even that is cut,
      // the label hides (a lone word with an ellipsis tells the reader nothing)
      var h2 = current && current.querySelector("h2"), full = h2 ? h2.textContent.trim() : "";
      var short = full.split(/:\s/)[0], k = 0, n = 0;
      ideas.forEach(function (s) { if (!isTool(s)) k++; if (s === current) n = isTool(s) ? 0 : k; });
      var tries = [(n ? n + " · " : "") + short, short];
      here.style.visibility = "";
      for (var ti = 0; ti < tries.length; ti++) { if (here.textContent !== tries[ti]) here.textContent = tries[ti]; if (here.scrollWidth <= here.clientWidth + 1) break; }
      if (full && here.scrollWidth > here.clientWidth + 1) here.style.visibility = "hidden";
      here.title = full;
    }
  }
  function updateBar() {
    if (!bar) return;
    paintTrack();
    $$(".z-seg-b", bar).forEach(function (b) { var on = Number(b.getAttribute("data-level")) === level; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
    var prog = bar.querySelector(".z-prog");
    if (prog) { var n = ideas.filter(function (s) { return state.seen[s.getAttribute("data-idea")]; }).length; prog.textContent = n + " of " + ideas.length + " read"; prog.title = "An idea counts as read after some time with it open, or when you answer one of its checks"; }
  }

  /* ---------- the map: doors into ideas, "you are here", what you have read ---------- */
  var current = null;
  function doorsIn(el) { return Array.prototype.slice.call(el.querySelectorAll("a[href^='#']")).filter(function (a) { return byId[a.getAttribute("href").slice(1)] || byHeading(a.getAttribute("href").slice(1)); }); }
  function byHeading(id) { var h = document.getElementById(id); var s = h && h.closest && h.closest(".idea"); return s || null; }
  function ideaFor(id) { return byId[id] || byHeading(id); }
  function wireDoors(el, after) {
    doorsIn(el).forEach(function (a) {
      a.classList.add("door");
      a.addEventListener("click", function (e) {
        var s = ideaFor(a.getAttribute("href").slice(1)); if (!s) return;
        e.preventDefault(); if (after) after();
        openIdea(s.getAttribute("data-idea"), 2, true);
      });
    });
  }
  // round 14: a link in the text to an idea (a "Find it" table, "see Limits") opens that idea and goes to the spot
  if (isZoom) main.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href^='#']");
    if (!a || a.classList.contains("door") || e.defaultPrevented) return;
    var id = decodeURIComponent(a.getAttribute("href").slice(1)), s = ideaFor(id);
    if (!s) return;
    e.preventDefault();
    openIdea(s.getAttribute("data-idea"), Math.max(2, level), true);
    var t = document.getElementById(id);
    if (t && t !== s && !t.matches("h2")) setTimeout(function () { t.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); }, 60);
    try { history.replaceState(history.state, "", "#" + encodeURIComponent(id)); } catch (er) {}
  });
  function markMap() {
    if (!isZoom) return;
    $$("a.door", document.body).forEach(function (a) {
      var s = ideaFor(a.getAttribute("href").slice(1)); if (!s) return;
      var id = s.getAttribute("data-idea");
      a.classList.toggle("seen", !!state.seen[id]);
      a.classList.toggle("here", current === s);
      var n = isTool(s) ? "" : String(ideas.filter(function (x) { return !isTool(x); }).indexOf(s) + 1);
      Array.prototype.forEach.call(a.querySelectorAll("text"), function (t) { if (/^\d+$/.test(t.textContent.trim()) && n && t.textContent.trim() !== n) t.textContent = n; });
    });
    $$(".z-sheet li, .z-mini li", document.body).forEach(function (li) {
      var id = li.getAttribute("data-id");
      li.classList.toggle("seen", !!state.seen[id]); li.classList.toggle("here", current && current.getAttribute("data-idea") === id);
    });
  }
  function ideaList(onPick) {
    var ol = make("ol", "z-idx");
    ideas.forEach(function (s) {
      var id = s.getAttribute("data-idea"), li = make("li"); li.setAttribute("data-id", id);
      if (isTool(s)) li.setAttribute("data-tool", "");
      var a = make("a"); a.href = "#" + id;
      var h = s.querySelector("h2").cloneNode(true); var n = h.querySelector(".idea-n"); if (n) n.remove();
      a.appendChild(make("span", "dot")); a.appendChild(make("span", "tt", h.textContent.trim()));
      a.addEventListener("click", function (e) { e.preventDefault(); if (onPick) onPick(); openIdea(id, 2, true); });
      li.appendChild(a); ol.appendChild(li);
    });
    return ol;
  }
  function buildSheet() {
    sheet = make("div", "z-sheet"); sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Map of this doc"); sheet.hidden = true;
    var box = make("div", "z-sheet-box");
    var top = make("div", "z-sheet-top"); top.appendChild(make("span", "z-sheet-t", "Map"));
    var x = make("button", "z-x", "Close"); x.type = "button"; x.addEventListener("click", function () { toggleSheet(false); });
    top.appendChild(x); box.appendChild(top);
    var map = main.querySelector(".z-map > svg, .z-map > figure:not(.xp) > svg");
    if (map) { var c = map.cloneNode(true); c.removeAttribute("id"); c.style.maxWidth = "100%"; var w = make("div", "z-sheet-map"); w.appendChild(c); box.appendChild(w); wireDoors(w, function () { toggleSheet(false); }); }
    else box.appendChild(ideaList(function () { toggleSheet(false); }));
    box.appendChild(viewsBox());
    sheet.appendChild(box);
    sheet.addEventListener("click", function (e) { if (e.target === sheet) toggleSheet(false); });
    addEventListener("keydown", function (e) { if (e.key === "Escape" && !sheet.hidden) toggleSheet(false); });
    document.body.appendChild(sheet);
  }
  // Plain view and Print, folded under "Other ways to read it": in the Map sheet, and at the foot of the rail
  // (the Map button is hidden while the rail shows).
  function viewsBox() {
    var views = make("details", "z-sheet-views");
    views.appendChild(make("summary", null, "Other ways to read it"));
    var plainB = make("button", "z-btn quiet", "Plain view"); plainB.type = "button"; plainB.title = "Everything open, no controls: every stepped figure as still pictures";
    plainB.addEventListener("click", function () { toggleSheet(false); setPlain(true); });
    var printB = make("button", "z-btn quiet", "Print"); printB.type = "button";
    printB.addEventListener("click", function () { toggleSheet(false); window["pri" + "nt"](); });
    views.appendChild(plainB); views.appendChild(printB);
    return views;
  }
  function toggleSheet(open) { if (!sheet) return; sheet.hidden = !open; root.classList.toggle("z-sheet-open", open); markMap(); if (open) { var x = sheet.querySelector(".z-x"); if (x) x.focus(); } }
  // On a wide screen with room on the left, the map stays in view as a mini-map.
  function buildMini() {
    mini = make("nav", "z-mini"); mini.setAttribute("aria-label", "Where you are");
    mini.appendChild(ideaList());
    mini.appendChild(viewsBox());
    document.body.appendChild(mini);
    placeMini();
    addEventListener("resize", placeMini);
    if (window.ResizeObserver) new ResizeObserver(placeMini).observe(root);
  }
  function placeMini() {
    if (!mini) return;
    var left = main.getBoundingClientRect().left;
    var inside = level > 1 || ideas.some(function (s) { return ideaLevel(s) > 1; });
    var fits = left >= 250 && inside;
    mini.classList.toggle("on", fits);
    root.classList.toggle("z-mini-on", fits);
    if (fits && sheet && !sheet.hidden) toggleSheet(false);
    // round 11: on a wide screen the rail (and the stage copy in it) grows with the free width, from 260px at
    // 1440 to 440px at 1800 and wider, so the doc's main picture is never a stamp beside an empty margin
    if (fits) {
      var w = Math.round(Math.min(Math.max(260, 260 + (innerWidth - 1440) / 2), 440, left - 48));
      mini.style.width = w + "px"; mini.style.left = Math.max(16, (left - w) / 2 - 8) + "px";
      var ms = mini.querySelector(".z-mini-stage .xp-stage");
      if (ms) { if (!ms.dataset.h0) ms.dataset.h0 = parseFloat(ms.style.getPropertyValue("--h")) || 0; if (+ms.dataset.h0) ms.style.setProperty("--h", Math.round(+ms.dataset.h0 * Math.max(w, 260) / 260) + "px"); }   // grows, never shrinks below its base
    }
  }
  function spy() {
    if (!isZoom) return;
    var y = innerHeight * 0.35, cur = null;
    ideas.forEach(function (s) { if (s.getBoundingClientRect().top <= y) cur = s; });
    if (cur && cur.getBoundingClientRect().bottom < 60) cur = null;
    if (cur !== current) { current = cur; markMap(); tell(); }
    paintTrack();
  }

  /* ---------- boot the engine ---------- */
  safe("zoom", function () {
    var plainHeads = isZoom ? [] : $$(":scope > h2");
    if (!isZoom && plainHeads.length < 3) { deeps.forEach(applyDeep); checks.forEach(applyCheck); steppers.forEach(applySteps); return; }
    if (isZoom) {
      ideas.forEach(function (s) {
        var id = s.getAttribute("data-idea"), head = s.querySelector(".idea-head");
        head.tabIndex = 0; head.setAttribute("role", "button");
        var meta = make("span", "idea-meta"); meta.setAttribute("aria-hidden", "true"); meta.setAttribute("data-min", s.getAttribute("data-min") + " min");
        head.appendChild(meta);
        var fold = make("button", "idea-fold"); fold.type = "button"; fold.setAttribute("aria-label", "Fold this idea");
        fold.addEventListener("click", function (e) { e.stopPropagation(); foldIdea(id); });
        head.appendChild(fold);
        var go = function (e) {
          if (e.target.closest("a, dfn")) return;
          if (getSelection && String(getSelection()).length) return;   // selecting words to comment on them
          if (ideaLevel(s) === 1) openIdea(id, 2, false);
        };
        head.addEventListener("click", go);
        head.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ideaLevel(s) === 1 ? openIdea(id, 2, false) : foldIdea(id); } });
      });
      var mapEl = main.querySelector(".z-map");
      if (mapEl) wireDoors(mapEl);
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (es) {
          es.forEach(function (e) {
            if (!e.isIntersecting) return;
            var s = e.target.closest(".idea"); if (s) s.classList.add("met");
          });
        }, { threshold: [0.25] });
        ideas.forEach(function (s) { io.observe(s.querySelector(".idea-body")); });
      }
      var h = decodeURIComponent(location.hash.slice(1));
      if (h && ideaFor(h)) state.open[ideaFor(h).getAttribute("data-idea")] = 2;
    } else {
      // A plain doc's outline: headings, the opening paragraphs and each section's first paragraph. The doc's first
      // figure (with its caption line) and first table stay too: a short decision doc's one chart and one table are
      // its case (round 9). Each section that still folds a figure, table or check away says so in one line.
      var past = false, src = false, keptFig = false, keptTab = false, secs = [], cur = null, isRef = main.getAttribute("data-kind") === "reference";
      var isFig = function (el) { return el.tagName === "FIGURE" || (el.tagName === "P" && el.children.length === 1 && el.firstElementChild.tagName.toLowerCase() === "svg"); };
      Array.prototype.slice.call(main.children).forEach(function (el) {
        if (el.tagName === "H2") { cur = { h: el, hid: { figure: 0, table: 0, check: 0 }, last: el }; secs.push(cur); }
      });
      Array.prototype.slice.call(main.children).forEach(function (el, i, all) {
        var tag = el.tagName, prev = all[i - 1], nx = all[i + 1], nx2 = all[i + 2];
        if (tag === "H2") { past = true; src = /^(sources|references|bibliography|works cited|further reading)\b/i.test(el.textContent.trim()); }
        // a glossary section: its list stays folded at Overview, so its heading would dangle with nothing under it
        if (tag === "H2" && nx && nx.classList.contains("z-terms") && (!nx2 || nx2.tagName === "H2")) return;
        if (src || /^H[123]$/.test(tag) || el.classList.contains("meta") || (!past && tag === "P") || (tag === "P" && prev && prev.tagName === "H2")) el.setAttribute("data-ol", "");
        // a list right after a kept lead-in line ("Tonight's order:") is part of what that line says
        else if ((/^(UL|OL)$/.test(tag) || (tag === "P" && el.querySelector(".katex-display"))) && prev && prev.hasAttribute("data-ol") && prev.tagName === "P" && /:\s*$/.test(prev.textContent)) el.setAttribute("data-ol", "");
        else if (past && !src && !keptFig && isFig(el)) { keptFig = true; el.setAttribute("data-ol", ""); if (nx && nx.tagName === "P" && nx.children.length === 1 && nx.firstElementChild.tagName === "EM" && nx.textContent.trim() === nx.firstElementChild.textContent.trim()) nx.setAttribute("data-ol", ""); }
        else if (past && !src && !keptTab && el.classList.contains("table")) { keptTab = true; el.setAttribute("data-ol", ""); }
        // round 15: a reference (kind: reference) is looked up, not read: every table stays at Overview, the lookup
        // index before the first section too, with the line that leads into it
        else if (isRef && !src && el.classList.contains("table")) { el.setAttribute("data-ol", ""); if (prev && prev.tagName === "P") prev.setAttribute("data-ol", ""); }
      });
      var secOf = function (el) { var s0 = null; secs.forEach(function (x) { if (x.h.compareDocumentPosition(el) & 4) s0 = x; }); return s0; };
      Array.prototype.slice.call(main.children).forEach(function (el) {
        if (el.tagName === "H2") return;
        var x = secOf(el); if (!x || /^(sources|references|bibliography|works cited|further reading)\b/i.test(x.h.textContent.trim())) return;
        if (el.hasAttribute("data-ol")) { x.last = el; return; }
        x.hid.figure += isFig(el) ? 1 : el.querySelectorAll("figure").length;
        x.hid.table += el.classList.contains("table") ? 1 : el.querySelectorAll(".table").length;
        x.hid.check += el.querySelectorAll(".t-check, .z-check").length + (el.matches(".t-check, .z-check") ? 1 : 0);
      });
      secs.forEach(function (x) {
        var parts = [];
        [["figure", "figures"], ["table", "tables"], ["check", "checks"]].forEach(function (w) { var n = x.hid[w[0]]; if (n) parts.push(n + " " + (n > 1 ? w[1] : w[0])); });
        if (!parts.length) return;
        var cue = make("p", "z-ol-more t-ui"); cue.setAttribute("data-ol", "");
        var b = make("button"); b.type = "button"; b.textContent = "Show " + (parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0]);
        b.addEventListener("click", function () { level = 2; state.level = 2; save(state); applyAll(); x.h.scrollIntoView({ block: "start" }); });
        cue.appendChild(b); x.last.parentNode.insertBefore(cue, x.last.nextSibling);
      });
      $$(":scope > h2, :scope > h3").forEach(function (h) {
        h.addEventListener("click", function () { if (level === 1 && !(getSelection && String(getSelection()).length)) { level = 2; state.level = 2; save(state); applyAll(); h.scrollIntoView({ block: "start" }); } });
      });
    }
    if (isZoom) { root.classList.add("z-zoomdoc"); if (main.querySelector(".z-map")) main.classList.add("has-map"); }
    buildBar();
    if (isZoom && ideas.length) { buildSheet(); buildMini(); }
    // round 18: a paragraph or list item that ends with ":" introduces the next block (a formula, a list, a table):
    // on paper the two stay together (print rule .z-leadin)
    Array.prototype.forEach.call(main.querySelectorAll("p, li"), function (e) {
      var own = ""; e.childNodes.forEach(function (c) { if (!(c.nodeType === 1 && /^(UL|OL|DIV|TABLE|PRE|FIGURE)$/.test(c.tagName))) own += c.textContent; });
      if (!/:\s*$/.test(own)) return;
      if (e.tagName === "LI") { if (!e.nextElementSibling && e.parentElement && e.parentElement.nextElementSibling) { e.classList.add("z-leadin"); e.parentElement.classList.add("z-leadin"); } else if (e.querySelector("ul, ol, div, table, pre, figure") || e.nextElementSibling) e.classList.add("z-leadin"); return; }
      if (e.nextElementSibling) e.classList.add("z-leadin");
    });
    root.classList.add("z-ready");
    applyAll();
    addEventListener("scroll", function () { requestAnimationFrame(spy); }, { passive: true });
    spy();
  });

  // A comment on words in a folded layer: open the layer so the comment can show.
  main.addEventListener("az-reveal", function (e) {
    var t = e.target;
    if (!root.classList.contains("z-ready")) return;
    if (!isZoom) { if (level === 1) { level = 2; state.level = 2; save(state); applyAll(); } }
    var s = t.closest && t.closest(".idea");
    if (s && ideaLevel(s) === 1) { state.open[s.getAttribute("data-idea")] = 2; }
    deeps.forEach(function (d) { if (d.el.contains(t)) d.user = true; });
    checks.forEach(function (c) { if (c.el.contains(t)) c.shown = true; });
    steppers.forEach(function (st) { st.steps.forEach(function (x, i) { if (x.li.contains(t)) st.shown = Math.max(st.shown, i + 1); }); });
    applyAll();
  });
  // Printing shows everything; stepped figures become still pictures (figure.js).
  var printOpened = [];
  addEventListener("beforeprint", function () {
    root.classList.add("z-print");
    $$("details:not([open])").forEach(function (d) { d.open = true; printOpened.push(d); });
    safe("fit math", fitMath);
  });
  // round 11: a block kept whole on paper (a code panel, a worked example, a check) that is taller than about half
  // a page may break between its lines, so the page before it is never left mostly blank
  var markTall = function () {
    $$("main figure.xp:not(.is-stage), main .z-formula, main .z-check, main .t-check, main .z-steps, main .z-code, main .xp-code").forEach(function (e) {
      e.classList.toggle("z-pbreak", e.getBoundingClientRect().height > 460);
    });
  };
  addEventListener("load", function () {
    addEventListener("beforeprint", function () { safe("tall blocks", markTall); });
    var mq = matchMedia("print"); if (mq.addEventListener) mq.addEventListener("change", function (e) { if (e.matches) safe("tall blocks", markTall); });
  });
  addEventListener("afterprint", function () {
    root.classList.remove("z-print");
    printOpened.forEach(function (d) { d.open = false; }); printOpened = [];
  });
  // Plain view: the whole doc open in one column, no bar, no controls, still pictures instead of motion.
  var plainExit = null;
  function setPlain(on) {
    root.classList.toggle("z-plain", on);
    if (on) {
      if (!plainExit) { plainExit = make("button", "z-plain-exit", "Back to the interactive page"); plainExit.type = "button"; plainExit.addEventListener("click", function () { setPlain(false); }); document.body.appendChild(plainExit); }
      deeps.forEach(function (d) { d.user = true; }); checks.forEach(function (c) { c.shown = true; }); steppers.forEach(function (st) { st.shown = st.steps.length; });
    } else {
      deeps.forEach(function (d) { d.user = null; }); checks.forEach(function (c) { c.shown = false; }); steppers.forEach(function (st) { st.shown = 0; });
      if (plainExit) { plainExit.remove(); plainExit = null; }
    }
    applyAll();
    if (window.FIGS) window.FIGS.frames(on);
    try { history.replaceState(history.state, "", location.pathname + (on ? "?view=plain" : "") + location.hash); } catch (e) {}
  }
  if (/[?&]view=plain\b/.test(location.search)) setTimeout(function () { setPlain(true); }, 0);
  window.ZOOM = { isZoom: isZoom,
    // where the reader is, what is read, and each idea's number, for figures (the `doc` value) and the tutor
    // order: each idea's place; num: the number it shows (tool ideas show none, so moving one renumbers nothing)
    info: function () { var order = {}, read = {}, num = {}, tool = {}, k = 0; ideas.forEach(function (s, i) { var id = s.getAttribute("data-idea"); order[id] = i + 1; if (isTool(s)) tool[id] = true; else num[id] = ++k; if (state.seen[id]) read[id] = true; }); return { here: current ? current.getAttribute("data-idea") : "", read: read, order: order, num: num, tool: tool, level: level, count: ideas.length }; },
    markRead: function (id) { markSeen(id); }, checkWrong: function (id) { checkWrong(id); }, dwell: function (id, sec) { dwell(id, sec); },
    openIdea: function (id, L, scroll) { openIdea(id, L, scroll); }, foldIdea: function (id) { foldIdea(id); }, setLevel: function (L) { setLevel(L); }, setPlain: setPlain, renumber: function () {
      // an idea moved (a primer put a prerequisite first): follow the page's order in the track and lists
      ideas.sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
      var order = ideas.map(function (s) { return s.getAttribute("data-idea"); });
      $$(".z-track", document.body).forEach(function (t) { order.forEach(function (id) { var x = t.querySelector('[data-id="' + id + '"]'); if (x) t.appendChild(x); }); });
      $$(".z-idx", document.body).forEach(function (l) { order.forEach(function (id) { var x = l.querySelector('[data-id="' + id + '"]'); if (x) l.appendChild(x); }); });
      markMap(); paintTrack(); tell();
    }, get level() { return level; } };

  /* ---------- section rail for long plain docs ---------- */
  safe("rail", function () {
    if (isZoom) return;
    var heads = $$("h2");
    if (heads.length < 4) return;
    var rail = make("nav", "doc-rail"); rail.setAttribute("aria-label", "Sections");
    var ticks = make("div", "ticks"); ticks.setAttribute("aria-hidden", "true");
    var list = make("ol"), links = [], marks = [];
    heads.forEach(function (h, i) {
      if (!h.id) h.id = "s-" + (h.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || i);
      var mk = make("span"); ticks.appendChild(mk); marks.push(mk);
      var li = make("li"), a = make("a", null, h.textContent.trim()); a.href = "#" + h.id;
      li.appendChild(a); list.appendChild(li); links.push(a);
    });
    rail.appendChild(ticks); rail.appendChild(list);
    document.body.appendChild(rail);
    var cur = -1, lockUntil = 0;
    var mark = function (idx) {
      if (idx === cur) return;
      if (cur >= 0) { marks[cur].classList.remove("on"); links[cur].classList.remove("on"); }
      marks[idx].classList.add("on"); links[idx].classList.add("on"); cur = idx;
    };
    links.forEach(function (a, i) { a.addEventListener("click", function () { if (level === 1) { level = 2; state.level = 2; save(state); applyAll(); } mark(i); lockUntil = Date.now() + 1000; }); });
    var update = function () {
      if (Date.now() < lockUntil) return;
      var y = innerHeight * 0.3, idx = 0;
      for (var i = 0; i < heads.length; i++) if (heads[i].getBoundingClientRect().top <= y) idx = i;
      mark(idx);
    };
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    update();
    // the rail lives in the left gutter: hidden when the gutter is too narrow to hold it off the text
    var room = function () { rail.hidden = main.getBoundingClientRect().left < 56; };
    addEventListener("resize", room); if (window.ResizeObserver) new ResizeObserver(room).observe(root); room();
  });

  /* ---------- tables wider than their box: a faded edge and a swipe line say they scroll ---------- */
  safe("table swipe", function () {
    var cueTables = function () {
      $$(".table").forEach(function (box) {
        var t = box.querySelector("table"); if (!t) return;
        var cue = box.nextElementSibling && box.nextElementSibling.classList.contains("z-swipe") ? box.nextElementSibling : null;
        var wide = box.getClientRects().length && t.scrollWidth > box.clientWidth + 2;
        box.classList.toggle("z-tab-scroll", !!wide);
        if (wide && !cue) { cue = make("p", "z-swipe t-ui"); cue.textContent = "Swipe the table sideways to see all of it"; box.parentNode.insertBefore(cue, box.nextSibling); }
        if (cue) cue.hidden = !wide;
        if (wide && !box._sw) { box._sw = 1; box.addEventListener("scroll", function () { box.classList.toggle("at-end", box.scrollLeft + box.clientWidth >= box.scrollWidth - 4); }, { passive: true }); }
      });
    };
    // code that is wider than its box (a phone never wraps code, round 9): the same faded edge and a swipe line.
    // The line goes after the block (after the whole panel for repo code); a stage's code panel gets only the fade,
    // so the stage keeps its height.
    var cueCode = function () {
      $$("main pre:not(.xp-pre) > code, main .xp-pre").forEach(function (sc) {
        var host = sc.closest("figure.z-code") || (sc.classList.contains("xp-pre") ? (sc.closest(".is-stage") ? null : sc.closest(".xp-code")) : sc.parentElement);
        var wide = sc.getClientRects().length && sc.scrollWidth > sc.clientWidth + 2;
        sc.classList.toggle("z-code-scroll", !!wide);
        if (!wide) sc.classList.toggle("at-end", false);
        if (host) {
          var cue = host.nextElementSibling && host.nextElementSibling.classList.contains("z-swipe") ? host.nextElementSibling : null;
          if (wide && !cue) { cue = make("p", "z-swipe t-ui"); cue.textContent = "Swipe the code sideways to see all of it"; host.parentNode.insertBefore(cue, host.nextSibling); }
          if (cue) cue.hidden = !wide;
        }
        if (wide && !sc._sw) { sc._sw = 1; sc.addEventListener("scroll", function () { sc.classList.toggle("at-end", sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 4); }, { passive: true }); }
      });
    };
    var tablesOnly = cueTables;
    cueTables = function () { tablesOnly(); cueCode(); };
    cueTables(); addEventListener("resize", cueTables); document.addEventListener("z-doc", function () { setTimeout(cueTables, 60); });
    var tt = 0, m = document.querySelector("main");
    if (window.ResizeObserver && m) new ResizeObserver(function () { clearTimeout(tt); tt = setTimeout(cueTables, 150); }).observe(m);
  });

  /* ---------- still drawings on a phone: labels never smaller than 12px ---------- */
  // A hand-drawn <svg> shrinks with the column. When its smallest label would drop under 12px, it keeps
  // a size where the label is 12px and scrolls sideways inside its own box instead.
  safe("still text floor", function () {
    var floor = function () {
      $$("figure > svg[viewBox], .z-map > svg[viewBox], p > svg[viewBox]").forEach(function (svg) {
        if (svg.closest(".xp")) return;
        // on a phone, a drawing with empty sides is first cropped to what it draws (8 units of margin),
        // so its labels stay large; the wide view gets the drawing as written
        if (!svg.hasAttribute("data-vb")) svg.setAttribute("data-vb", svg.getAttribute("viewBox"));
        svg.setAttribute("viewBox", svg.getAttribute("data-vb"));
        var vb = svg.viewBox.baseVal; if (!vb || !vb.width) return;
        if (innerWidth < 720 && svg.getClientRects().length) {
          var bb = null; try { bb = svg.getBBox(); } catch (e) {}
          if (bb && bb.width > 20 && bb.width < vb.width - 24) {
            var x0 = Math.max(vb.x, bb.x - 8), x1 = Math.min(vb.x + vb.width, bb.x + bb.width + 8);
            svg.setAttribute("viewBox", [x0, vb.y, x1 - x0, vb.height].map(function (v) { return Math.round(v * 10) / 10; }).join(" "));
            vb = svg.viewBox.baseVal;
          }
        }
        var sizes = Array.prototype.map.call(svg.querySelectorAll("text"), function (t) { return parseFloat(t.getAttribute("font-size") || getComputedStyle(t).fontSize) || 16; });
        if (!sizes.length) return;
        var minSize = Math.min.apply(null, sizes), box = svg.parentElement;
        svg.style.minWidth = "";
        box.classList.remove("z-svg-scroll", "at-end");
        var cue = box.nextElementSibling && box.nextElementSibling.classList.contains("z-swipe") ? box.nextElementSibling : null;
        if (cue) cue.hidden = true;
        if (innerWidth >= 720) return;
        var shown = svg.getBoundingClientRect().width, need = vb.width * 11.5 / minSize;   // 11.5px floor: a cropped drawing keeps its labels readable
        if (shown && shown < need - 1 && need / shown > 1.1) {
          svg.style.minWidth = Math.ceil(need) + "px"; box.classList.add("z-svg-scroll");
          // the drawing scrolls sideways in its own box: a faded right edge and a word say so
          if (!cue) { cue = make("p", "z-swipe t-ui"); cue.textContent = "Swipe the drawing sideways to see all of it"; box.parentNode.insertBefore(cue, box.nextSibling); }
          var edge = box.getBoundingClientRect().right;
          cue.hidden = !Array.prototype.some.call(svg.querySelectorAll("text"), function (t) { return t.getBoundingClientRect().right > edge + 1; });
          if (!box._sw) { box._sw = 1; box.addEventListener("scroll", function () { box.classList.toggle("at-end", box.scrollLeft + box.clientWidth >= box.scrollWidth - 4); }, { passive: true }); }
        }
      });
    };
    floor(); addEventListener("resize", floor);
    // a drawing inside a folded idea has no size at load: measure again when the page grows or shrinks
    var ft = 0, mainEl = document.querySelector("main");
    if (window.ResizeObserver && mainEl) new ResizeObserver(function () { clearTimeout(ft); ft = setTimeout(floor, 150); }).observe(mainEl);
  });

  /* ---------- inline code on a phone (round 14, round 15) ---------- */
  // Round 15: decided from the room a chip has, at load and on resize. A chip stays whole only when it is short for
  // its line (16 characters or fewer, or under 40% of the line's width), and never in a table cell, where a whole
  // command would squeeze the other columns. A longer chip breaks at its spaces, or inside a long run (see below). A bracket
  // or punctuation mark that touches a whole chip stays on its line, close against it (no "per_page=100 ." gap).
  // Done here, not in the page's HTML, so an older doc's HTML stays as it was.
  safe("inline code", function () {
    var OPEN = /[(\[“"']$/, CLOSE = /^[.,;:!?)\]”"']+/;
    var chips = Array.prototype.filter.call(main.querySelectorAll("code"), function (c) { return !c.closest("pre, figure.z-code, .xp-pre, .katex, svg, .xp-overlay"); });
    chips.forEach(function (c) {
      var len = c.textContent.length, cell = !!c.closest("td, th");
      // round 16: the browser itself breaks after any "-", so "--force-with-lease" split between its two dashes.
      // Now each run between spaces is one unbreakable piece (z-cseg) and the chip breaks at its spaces. A long run
      // (over 16 characters; over 18 in a table cell, so "--force-with-lease" stays whole) may also break after "/" or "." (not a leading one) and after a "-" between two letters;
      // never after a leading dash or between two dashes.
      if (/[\s\-\/.]/.test(c.textContent)) {
        var tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT), ts = [], n;
        while ((n = tw.nextNode())) ts.push(n);
        ts.forEach(function (t) {
          var frag = document.createDocumentFragment();
          t.data.split(/(\s+)/).forEach(function (run) {
            if (!run) return;
            if (/^\s+$/.test(run)) { frag.appendChild(document.createTextNode(run)); return; }
            var pieces = run.length > (cell ? 18 : 16) ? run.split(/(?<=[A-Za-z0-9]-)(?=[A-Za-z0-9{(<*])|(?<=.[\/.])(?=.)/) : [run];
            pieces.forEach(function (p, i) { if (i) frag.appendChild(document.createElement("wbr")); var sp = document.createElement("span"); sp.className = "z-cseg"; sp.textContent = p; frag.appendChild(sp); });
          });
          t.parentNode.replaceChild(frag, t);
        });
      }
      if (len > 32 || c.closest("td, th")) return;
      var prev = c.previousSibling, next = c.nextSibling;
      var pm = prev && prev.nodeType === 3 && prev.data.match(OPEN), nm = next && next.nodeType === 3 && next.data.match(CLOSE);
      if (!pm && !nm) return;
      var w = document.createElement("span"); w.className = "z-cpunct";
      c.parentNode.insertBefore(w, c);
      if (pm) { prev.data = prev.data.slice(0, -1); w.appendChild(document.createTextNode(pm[0])); }
      w.appendChild(c);
      if (nm) { next.data = next.data.slice(nm[0].length); w.appendChild(document.createTextNode(nm[0])); }
    });
    var fit = function () {
      chips.forEach(function (c) {
        var keep = false;
        if (!c.closest("td, th") && c.textContent.length <= 32) {
          if (c.textContent.length <= 16) keep = true;
          else {
            var blk = c.parentElement && c.parentElement.closest("p, li, dd, dt, blockquote, figcaption, h1, h2, h3, h4, div");
            c.classList.add("z-nobr");
            var cw = c.getBoundingClientRect().width, bw = blk ? blk.clientWidth : 0;
            keep = bw > 0 && cw <= 0.4 * bw;
          }
        }
        c.classList.toggle("z-nobr", keep);
        var w = c.parentElement && c.parentElement.classList.contains("z-cpunct") ? c.parentElement : null;
        if (w) w.classList.toggle("on", keep);
      });
    };
    fit();
    var t0 = null;
    addEventListener("resize", function () { clearTimeout(t0); t0 = setTimeout(fit, 150); });
    document.addEventListener("z-doc", function () { clearTimeout(t0); t0 = setTimeout(fit, 60); });
  });

  /* ---------- diagrams ---------- */
  var nodes = main.querySelectorAll(".mermaid");
  if (!nodes.length) return;

  var css = getComputedStyle(root);
  var v = function (name) { return css.getPropertyValue(name).trim(); };
  var forced = root.getAttribute("data-theme");
  var dark = forced ? forced === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;

  // A diagram a little wider than the column shrinks to fit. A much wider one keeps
  // its size and scrolls sideways, so its labels stay readable.
  var fit = function () {
    main.querySelectorAll(".mermaid svg").forEach(function (svg) {
      if (svg.parentElement.closest("svg")) return;
      svg.style.maxWidth = "none";
      var natural = svg.viewBox.baseVal && svg.viewBox.baseVal.width;
      var room = svg.parentElement.clientWidth;
      if (!room) return;
      if (natural && natural > room && room / natural >= 0.7) svg.style.width = room + "px";
      else if (natural) svg.style.width = natural + "px";
      svg.style.height = "auto";
      // a diagram that scrolls sideways says so under it, as hand-drawn ones do
      // round 15: one hint per diagram, after its paper copy when it has one (a re-fit never adds a second); the paper
      // copy itself never gets one (it is hidden on screen and fits the page on paper)
      var host = svg.closest(".mermaid") || svg.parentElement;
      var after = host.nextElementSibling && host.nextElementSibling.classList.contains("z-mm-paper") ? host.nextElementSibling : host;
      var sib = [host.nextElementSibling, after.nextElementSibling], cue = null;
      sib.forEach(function (e) { if (e && e.classList.contains("z-swipe")) { if (!cue) cue = e; else e.remove(); } });
      var wide = natural && natural > room + 1 && room / natural < 0.7;
      if (wide && !cue) { cue = document.createElement("p"); cue.className = "z-swipe t-ui"; cue.textContent = "Swipe the diagram sideways to see all of it"; after.parentNode.insertBefore(cue, after.nextSibling); }
      if (cue) cue.hidden = !wide;
    });
  };

  var imp = function (url) { return import(url).then(function (m) { return m.default; }); };
  Promise.all([imp(MERMAID), imp(ELK)]).then(function (mods) {
    var mermaid = mods[0];
    mermaid.registerLayoutLoaders(mods[1]);
    var cfg = {
      startOnLoad: false, theme: "base", darkMode: dark, look: "classic", forceLegacyMathML: true,
      fontFamily: v("--sans"),
      elk: { nodePlacementStrategy: "NETWORK_SIMPLEX", mergeEdges: false, considerModelOrder: "NODES_AND_EDGES" },
      flowchart: { useMaxWidth: false, curve: "linear", padding: 12, nodeSpacing: 28, rankSpacing: 40, htmlLabels: true },
      // on a phone, narrower actor boxes and gaps, so three actors fit the column (a wider one gets the swipe line)
      sequence: innerWidth < 720 ? { useMaxWidth: false, mirrorActors: false, actorMargin: 18, width: 92, boxMargin: 6, noteMargin: 6, messageMargin: 30 } : { useMaxWidth: false, mirrorActors: false, actorMargin: 48 },
      themeVariables: {
        fontFamily: v("--sans"), fontSize: "14px", background: v("--bg"),
        primaryColor: v("--tint"), primaryTextColor: v("--ink"), primaryBorderColor: v("--muted"),
        secondaryColor: v("--tint"), tertiaryColor: v("--bg"), lineColor: v("--muted"), textColor: v("--ink"),
        clusterBkg: v("--bg"), clusterBorder: v("--rule"), edgeLabelBackground: v("--bg"),
        noteBkgColor: v("--tint"), noteBorderColor: v("--rule"), noteTextColor: v("--ink"),
        actorBkg: v("--tint"), actorBorder: v("--muted"), actorTextColor: v("--ink"), actorLineColor: v("--rule"),
        signalColor: v("--muted"), signalTextColor: v("--ink")
      },
      themeCSS:
        ".node rect, .node polygon, .node circle, .node path { stroke-width: 1px; }" +
        ".node rect { rx: 6px; ry: 6px; }" +
        ".cluster rect { rx: 10px; ry: 10px; stroke-dasharray: 0; }" +
        ".cluster-label, .cluster .nodeLabel { color: " + v("--muted") + "; fill: " + v("--muted") + "; }" +
        ".edgePath path, .flowchart-link { stroke-width: 1.25px; }" +
        ".edgeLabel { font-size: 13px; color: " + v("--muted") + "; }"
    };
    nodes.forEach(function (n) {
      if (n.getAttribute("data-src")) return;
      var t = document.createElement("textarea");
      t.innerHTML = n.innerHTML.replace(/<br\s*\/?>/gi, " / ").replace(/<[^>]+>/g, "");
      n.setAttribute("data-src", t.value.trim());
    });
    // round 12: the colors Mermaid writes into a diagram are the theme's tokens at draw time; they are written back
    // as var(--token), so the diagram follows a theme switch and prints light from a dark screen
    var TOKENS = ["--bg", "--card", "--ink", "--ink-2", "--muted", "--rule", "--tint", "--accent"];
    var tokenize = function (svg) {
      var pairs = TOKENS.map(function (t) { return [v(t).trim(), "var(" + t + ")"]; }).filter(function (p) { return /^#[0-9a-f]{6}$/i.test(p[0]); });
      var swap = function (txt) {
        pairs.forEach(function (p) {
          var h = p[0].slice(1), rgb = [0, 2, 4].map(function (k) { return parseInt(h.substr(k, 2), 16); }).join("\\s*,\\s*");
          txt = txt.replace(new RegExp(p[0] + "(?![0-9a-f])", "gi"), p[1])
            .replace(new RegExp("rgba\\(\\s*" + rgb + "\\s*,\\s*([\\d.]+)\\s*\\)", "g"), function (m, a) { return "color-mix(in srgb, " + p[1] + " " + Math.round(parseFloat(a) * 100) + "%, transparent)"; })
            .replace(new RegExp("rgb\\(\\s*" + rgb + "\\s*\\)", "g"), p[1]);
        });
        return txt;
      };
      svg.querySelectorAll("style").forEach(function (st) { st.textContent = swap(st.textContent); });
      svg.querySelectorAll("[fill], [stroke], [style]").forEach(function (e) { ["fill", "stroke", "style"].forEach(function (a) { var x = e.getAttribute(a); if (x && /#/.test(x)) e.setAttribute(a, swap(x)); }); });
    };
    // round 13: paper gets its own copy of each diagram, drawn once in the light colors with the wide-screen layout.
    // Print hides the screen copy and shows this one, scaled to the column (CSS). A dark screen then never prints
    // dark actor boxes or pale message labels, and a diagram that scrolls sideways on screen fits the page.
    var LIGHT = { bg: "#ffffff", ink: "#1d1c1a", muted: "#6d6a64", rule: "#d9d5ce", tint: "#f4f1ec" };
    var paperCfg = Object.assign({}, cfg, {
      darkMode: false,
      sequence: { useMaxWidth: false, mirrorActors: false, actorMargin: 48 },
      themeVariables: {
        fontFamily: v("--sans"), fontSize: "14px", background: LIGHT.bg,
        primaryColor: LIGHT.tint, primaryTextColor: LIGHT.ink, primaryBorderColor: LIGHT.muted,
        secondaryColor: LIGHT.tint, tertiaryColor: LIGHT.bg, lineColor: LIGHT.muted, textColor: LIGHT.ink,
        clusterBkg: LIGHT.bg, clusterBorder: LIGHT.rule, edgeLabelBackground: LIGHT.bg,
        noteBkgColor: LIGHT.tint, noteBorderColor: LIGHT.rule, noteTextColor: LIGHT.ink,
        actorBkg: LIGHT.tint, actorBorder: LIGHT.muted, actorTextColor: LIGHT.ink, actorLineColor: LIGHT.rule,
        signalColor: LIGHT.muted, signalTextColor: LIGHT.ink
      },
      themeCSS: cfg.themeCSS.split(v("--muted")).join(LIGHT.muted)
    });
    var paperN = 0;
    var paperCopies = function (list) {
      var q = Promise.resolve();
      list.forEach(function (n) {
        // round 14: every diagram gets its paper copy at load, also one in a folded idea that the screen has not drawn
        // yet (mermaid.render lays it out off screen): printing at once never leaves a blank gap
        if (n.classList.contains("z-has-paper") || n.classList.contains("failed") || n._paperTried) return;
        n._paperTried = true;
        q = q.then(function () {
          mermaid.initialize(Object.assign({}, paperCfg, { layout: boxes.indexOf(n) >= 0 ? "elk" : "dagre" }));
          var src = n.getAttribute("data-src");
          return mermaid.render("z-mm-paper-" + (++paperN), src).then(function (r) {
            // round 15: too wide for the paper column, left to right: the paper copy is drawn top-down
            if (!LR.test(src) || !tooWide(svgW(r.svg), 680)) return r;
            return mermaid.render("z-mm-paper-" + (++paperN), turnSrc(src)).then(function (r2) { r2.turned = true; return r2; });
          });
        }).then(function (r) {
          var old = n.nextElementSibling && n.nextElementSibling.classList.contains("z-mm-paper") ? n.nextElementSibling : null;
          var d = old || document.createElement("div");
          d.className = "z-mm-paper"; d.setAttribute("aria-hidden", "true"); d.innerHTML = r.svg;
          if (r.turned) d.setAttribute("data-turned", "td");
          var sv = d.querySelector("svg"); if (sv) { sv.removeAttribute("height"); sv.style.maxWidth = ""; }
          // round 15: the paper copy sits right after its diagram, before any swipe hint
          if (!old) n.parentNode.insertBefore(d, n.nextSibling);
          n.classList.add("z-has-paper");
        }).catch(function () { n._paperTried = false; });
      });
      return q;
    };
    var ELK_KINDS = /^\s*(%%\{[\s\S]*?\}%%\s*)?(flowchart|graph|stateDiagram(-v2)?|classDiagram|erDiagram)\b/;
    // round 15: a left-to-right flowchart that needs more than about 1.3 columns scrolls on a wide screen and prints
    // small. It is drawn top-down instead, on screen (judged against its column) and on paper (against the 680px
    // paper column). The writer's source is kept in data-src-lr.
    var LR = /^(\s*(?:%%\{[\s\S]*?\}%%\s*)?(?:flowchart|graph))\s+(LR|RL)\b/;
    var tooWide = function (w, room) { return w && room && w > 1.3 * room; };
    // round 16: a turned chart is two boxes wide. Each decision is a rounded box (a diamond is as tall as it is
    // wide), each decision's "no" edge comes first so the "no" path runs straight down and each "yes" steps to the
    // side; in a narrow column the labels wrap at 130px (set where it is drawn).
    var turnSrc = function (src) {
      var lines = src.replace(LR, "$1 TD").split("\n"), NO = /(?:--|==|-\.)\s*(?:no|false)\s*(?:-->|==>|\.->)|-->\s*\|\s*(?:no|false)\s*\|/i;
      lines = lines.map(function (l, i) { return i && !/^\s*%%/.test(l) ? l.replace(/(^|[^\w{])([\w-]+)\{([^{}\n]+)\}/g, "$1$2($3)") : l; });
      for (var i = 1; i < lines.length; i++) {
        if (!NO.test(lines[i])) continue;
        var from = (lines[i].match(/^\s*([\w-]+)/) || [])[1]; if (!from) continue;
        for (var j = 1; j < i; j++) if ((lines[j].match(/^\s*([\w-]+)/) || [])[1] === from && /-->|==>|\.->/.test(lines[j])) { lines.splice(j, 0, lines.splice(i, 1)[0]); break; }
      }
      return lines.join("\n");
    };
    var svgW = function (txt) { var m = String(txt).match(/viewBox="[-\d.]+\s+[-\d.]+\s+([\d.]+)/); return m ? +m[1] : 0; };
    var turnTall = function (list) {
      var flip = list.filter(function (n) {
        var sv = n.querySelector("svg"), src = n.getAttribute("data-src") || "";
        if (!sv || !LR.test(src) || n.hasAttribute("data-src-lr")) return false;
        return tooWide(sv.viewBox.baseVal && sv.viewBox.baseVal.width, n.clientWidth);
      });
      if (!flip.length) return Promise.resolve();
      flip.forEach(function (n) {
        var src = n.getAttribute("data-src");
        n.setAttribute("data-src-lr", src); n.setAttribute("data-turned", "td");
        n.setAttribute("data-src", turnSrc(src));
        n.removeAttribute("data-processed"); n.textContent = n.getAttribute("data-src");
        var pc = n.nextElementSibling && n.nextElementSibling.classList.contains("z-mm-paper") ? n.nextElementSibling : null;
        if (pc) { pc.remove(); n.classList.remove("z-has-paper"); n._paperTried = false; }
      });
      var narrow = flip.some(function (n) { return n.clientWidth < 500; });
      // round 17: on a phone the words stay at full size (14px): the labels wrap narrower until the chart fits its
      // column, never shrink. A word with a hyphen inside (x-ratelimit-reset) never breaks at the hyphen.
      if (narrow) flip.forEach(function (n) { n._nb = n.getAttribute("data-src").replace(/(\w)-(?=\w)/g, "$1\u2011"); n.textContent = n._nb; });   // data-src keeps the plain source
      var widths = narrow ? [130, 112, 96, 84] : [null];
      var tryW = function (k) {
        var w = widths[k];
        return pass(flip, "elk", w ? { flowchart: Object.assign({}, cfg.flowchart, { wrappingWidth: w, nodeSpacing: 18, padding: 8 }) } : null).then(function () {
          var over = flip.filter(function (n) { var sv = n.querySelector("svg"); return sv && sv.viewBox.baseVal && sv.viewBox.baseVal.width > n.clientWidth + 1; });
          if (!over.length || k >= widths.length - 1) return;
          over.forEach(function (n) { n.removeAttribute("data-processed"); n.textContent = n._nb || n.getAttribute("data-src"); });
          flip = over;
          return tryW(k + 1);
        });
      };
      var all0 = flip.slice();
      return tryW(0).then(function () { all0.forEach(function (n) { if (n.querySelector("svg")) tokenize(n.querySelector("svg")); }); fit(); });
    };
    var all = Array.prototype.slice.call(nodes);
    var boxes = all.filter(function (n) { return ELK_KINDS.test(n.getAttribute("data-src")); });
    var others = all.filter(function (n) { return boxes.indexOf(n) < 0; });
    var pass = function (list, layout, extra) {
      if (!list.length) return Promise.resolve();
      mermaid.initialize(Object.assign({}, cfg, { layout: layout }, extra || {}));
      return mermaid.run({ nodes: list, suppressErrors: true });
    };
    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    // A diagram is drawn only once it can be seen. One laid out inside a folded idea (or a hidden
    // outline section) has no width, and comes out as a speck.
    var queue = Promise.resolve(), drawn = [];
    var canSee = function (n) { return n.getClientRects().length > 0 && n.clientWidth > 40; };
    drawDiagrams = function () {
      var todo = all.filter(function (n) { return drawn.indexOf(n) < 0 && canSee(n); });
      if (!todo.length) return queue;
      todo.forEach(function (n) { drawn.push(n); });
      queue = queue.then(function () { return ready; })
        .then(function () { return pass(todo.filter(function (n) { return boxes.indexOf(n) >= 0; }), "elk"); })
        .then(function () { return pass(todo.filter(function (n) { return others.indexOf(n) >= 0; }), "dagre"); })
        .then(function () { todo.forEach(function (n) { if (!n.querySelector("svg")) n.classList.add("failed"); else tokenize(n.querySelector("svg")); }); fit(); })
        .then(function () { return turnTall(todo); })
        .then(function () { return paperCopies(todo); })
        .catch(function (err) { todo.forEach(function (n) { n.classList.add("failed"); }); console.warn("doc.js: a diagram failed to render", err); });
      return queue;
    };
    // round 14: then the paper copies of all the others, folded or not; html[data-mm-paper] says when they are in
    return drawDiagrams().then(function () { return paperCopies(all); }).then(function () { root.setAttribute("data-mm-paper", "done"); });
  }).then(fit).catch(function (err) {
    nodes.forEach(function (n) { n.classList.add("failed"); });
    console.warn("doc.js: diagrams failed to render", err);
  });
  addEventListener("resize", function () { if (main.querySelector(".mermaid svg")) fit(); });
  // A diagram inside a folded layer had no width when it was drawn: fit it when it opens.
  if (window.ResizeObserver) new ResizeObserver(function () { if (drawDiagrams) drawDiagrams(); if (main.querySelector(".mermaid svg")) fit(); }).observe(main);
})();
