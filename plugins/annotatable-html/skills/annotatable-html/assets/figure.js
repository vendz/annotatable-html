/*!
 * figure.js: runs the :::figure blocks of a doc. Each figure has its own values (sliders, number
 * boxes, toggles, choices, steps, drag handles) and redraws its picture, readouts, step caption and
 * lit code lines whenever one changes. {{expr}} values in the text follow the figure above them.
 *
 * Names are per figure: two figures may both use `z`. A figure reads another one's values as
 * `otherId.name`. Every figure also sees `doc` (doc.here = the idea being read, doc.read = what is
 * read, doc.order = each idea's number). The format is in references/blocks.md.
 *
 * The stage. One figure per doc may say `stage: yes`. It is the doc's one living picture: it sits at
 * the top, and the same scene is drawn again for every idea whose heading says stage="name=value"
 * (a still strip at the head of an idea that has no picture of its own, or one pinned copy in the left
 * rail on a wide screen that follows the idea being read). All copies share the stage's values, so what the reader sets carries on.
 *
 * Every figure is isolated: one that fails to parse or throws shows a short notice and its fallback,
 * and the rest of the page keeps working. The author's code runs in the page (error isolation, not a
 * security sandbox: docs come from the user's own agent).
 */
(function () {
  'use strict';
  var main = document.querySelector('main') || document.body;
  var X = window.DocExpr;
  if (!X) return;
  var fmt = X.fmt, format = X.format;
  var figs = [], byId = {}, scheduled = false, hoverLink = null, framesOn = false, printOn = false;
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';
  var escHTML = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var noop = function () {};

  /* ------------------------------------------------------------------ what the doc knows */
  // doc.here, doc.read, doc.order and doc.level come from doc.js (window.ZOOM) and follow the reader.
  // doc.num is the number an idea shows (tool ideas, the ones with a primer or titled "Tool:", have none).
  var DOCV = { here: '', read: {}, order: {}, num: {}, tool: {}, level: 1 };
  function readDoc() { var z = window.ZOOM; if (z && z.info) { var i = z.info(); DOCV.here = i.here || ''; DOCV.read = i.read || {}; DOCV.order = i.order || {}; DOCV.num = i.num || i.order || {}; DOCV.tool = i.tool || {}; DOCV.level = i.level || 1; } }

  /* ------------------------------------------------------------------ values and scopes */
  // The namespace of one figure, as other figures and the text see it.
  function ns(f) { return Object.assign({}, f.state, f.derived); }
  function spaces(except) { var o = {}; figs.forEach(function (f) { if (f !== except && f.ok) o[f.id] = ns(f); }); return o; }
  function scopeOf(f, extra) { return X.scope(spaces(f), { doc: DOCV }, f ? f.state : null, f ? f.derived : null, extra); }
  // `set` is the figure's setter, unless the figure has a value of its own called `set`: then that value wins.
  function setFor(f, fn) { return f && ((f.state && 'set' in f.state) || (f.derived && 'set' in f.derived)) ? {} : { set: fn }; }
  // The let lines and the compute section, worked out for the figure's values (or for a copy of them
  // with a few changed: that is how the stage is drawn for one idea without touching the stage itself).
  function derive(f, patch) {
    var state = patch ? Object.assign({}, f.state, patch) : f.state, derived = {};
    var sc = function (extra) { return X.scope(spaces(f), { doc: DOCV }, state, derived, extra); };
    f.def.lets.forEach(function (l) { derived[l.name] = X.evaluate(l.expr, sc()); });
    if (f.compute) {
      var r = X.run(f.compute.code, sc(setFor({ state: state, derived: derived }, patch ? noop : f.set)));
      if (r && typeof r === 'object') for (var k in r) derived[k] = r[k];
    }
    return { state: state, derived: derived };
  }

  // set('z', 5), set({ x: 1, y: 2 }), set('other.z', 5)
  function setter(f) {
    return function (name, value) {
      var patch = typeof name === 'object' ? name : (function () { var o = {}; o[name] = value; return o; })();
      for (var k in patch) {
        var target = f, key = k;
        var dot = k.indexOf('.');
        if (dot > 0 && byId[k.slice(0, dot)]) { target = byId[k.slice(0, dot)]; key = k.slice(dot + 1); }
        target.state[key] = clampTo(target, key, patch[k]);
        target.touched = true;
      }
      schedule();
    };
  }
  function clampTo(f, key, v) {
    var m = f.meta[key];
    if (m && typeof v === 'number' && m.kind !== 'steps') {
      if (m.min !== undefined) v = Math.max(m.min, v);
      if (m.max !== undefined) v = Math.min(m.max, v);
      // a typed number keeps its full precision (round 9: -0.785398 stayed -0.785398, not -0.8); a drag or a
      // slider snaps to the step
      if (m.step && !(m.kind === 'number' && f._typing === key)) v = Math.round((v - (m.min || 0)) / m.step) * m.step + (m.min || 0);
      if (m.max !== undefined) v = Math.min(m.max, v);
      v = +v.toFixed(10);
    }
    if (m && m.kind === 'steps') v = Math.max(0, Math.min(m.count - 1, Math.round(v)));
    return v;
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () { scheduled = false; update(); });
  }

  /* ------------------------------------------------------------------ text with math and live values */
  function tex(el, src, display) {
    if (!window.katex) { el.textContent = src; return; }
    try { window.katex.render(window.DocTexWords ? window.DocTexWords(src) : src, el, { displayMode: !!display, throwOnError: false, trust: function (c) { return c.command === '\\htmlClass'; }, strict: false, macros: { '\\lk': '\\htmlClass{xl xl-#1}{#2}' } }); }
    catch (e) { el.textContent = src; }
  }
  // Text that may hold \( … \) math, {{expr}} values, **bold**, `code` and [words](~link) → HTML.
  // Math is set aside first, so bold or a link may wrap it: **Raise \(e\) to each score.**
  function richHTML(s, sc) {
    if (s == null) return '';
    var maths = [];
    var t = String(s).replace(/\\\(([\s\S]+?)\\\)/g, function (m, body) {
      var span = document.createElement('span'); tex(span, X.fill(body, sc, true), false);
      maths.push('<span class="xp-m">' + span.innerHTML + '</span>');
      return '\u0001' + (maths.length - 1) + '\u0002';
    });
    t = escHTML(X.fill(t, sc, false))
      // round 12: {try: …} marks a sentence that asks the reader to use a control; paper leaves it out
      .replace(/\{try:\s*([^{}]*?)\}/g, '<span class="xp-try">$1</span>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>')
      // round 13: *italics* (a foreign word, a title); a lone star as in "z*" stays a star
      .replace(/(^|[\s(\u201c"'>])\*(?![\s*])([^*\n]+?)(?<![\s*])\*(?=[\s.,;:!?)\u201d"'<]|$)/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\(~([A-Za-z][\w-]*)\)/g, '<span class="xl xl-$2" data-link="$2">$1</span>');
    // round 11: an opening bracket before a formula and the punctuation after it stay on the formula's line
    return t.replace(/([(\[]?)\u0001(\d+)\u0002([.,;:!?)\]]*)/g, function (m, a, i, b) { return a || b ? '<span class="z-glue">' + a + maths[+i] + b + '</span>' : maths[+i]; });
  }

  /* ------------------------------------------------------------------ the drawing API */
  function makeFig(W, Hh, sc) {
    var parts = [], labels = [], handles = [], clicks = [], doors = [], paperDoors = [];
    var view = { x0: 0, x1: W, y0: 0, y1: Hh, pad: [12, 12, 12, 12] };
    var sx = function (x) { return view.pad[3] + (x - view.x0) / (view.x1 - view.x0) * (W - view.pad[1] - view.pad[3]); };
    var sy = function (y) { return Hh - view.pad[2] - (y - view.y0) / (view.y1 - view.y0) * (Hh - view.pad[0] - view.pad[2]); };
    var r2 = function (v) { return Math.round(v * 10) / 10; };
    var cls = function (o, base) { var c = [base]; if (o.class) c.push(o.class); if (o.link) c.push('xl xl-' + o.link); if (o.on) c.push('on'); return c.join(' '); };
    var attrs = function (o, base) {
      var a = ' class="' + cls(o, base) + '"';
      if (o.link) a += ' data-link="' + o.link + '"';
      if (o.key !== undefined) a += ' data-key="' + escHTML(String(o.key)) + '"';
      if (o.w) a += ' stroke-width="' + o.w + '"';
      if (o.dash) a += ' stroke-dasharray="' + (o.dash === true ? '5 4' : o.dash) + '"';
      if (o.opacity !== undefined) a += ' opacity="' + o.opacity + '"';
      if (o.fill === true) a += ' data-fill="1"';
      else if (o.fill === 'tint') a += ' data-fill="tint"';
      else if (o.fill === 'bg') a += ' data-fill="bg"';
      // round 12: real objects whose own colors matter (piano keys, a page, a chalkboard) keep them in both themes
      else if (o.fill === 'paper' || o.fill === 'ink') a += ' data-fill="' + o.fill + '"';
      // round 13: the lit side and the dark side of a real object (a planet's day and night, a shadow) keep their
      // light and dark in both themes, so night is never drawn lighter than day on a dark screen
      else if (o.fill === 'lit' || o.fill === 'shade') a += ' data-fill="' + o.fill + '"';
      return a;
    };
    var title = function (o) { return o.title ? '<title>' + escHTML(o.title) + '</title>' : ''; };
    var rich = function (s) { return richHTML(s, sc); };
    var nice = function (a, b, want) { var span = b - a, step = Math.pow(10, Math.floor(Math.log10(span / want))), err = span / want / step; if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2; var t = []; for (var v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9; v += step) t.push(+v.toFixed(10)); return t; };
    var fig = {
      W: W, H: Hh, width: W, height: Hh, phone: W < 520,
      // x: [a, b], y: [c, d] set the units. fit: [[x, y], …] sets them from the points drawn, with
      // room around them (margin, default 12%), so the drawing always fills the stage and never leaves it.
      view: function (o) {
        o = o || {};
        if (o.fit && o.fit.length) {
          var xs = o.fit.map(function (p) { return p[0]; }), ys = o.fit.map(function (p) { return p[1]; });
          var ax = Math.min.apply(null, xs), bx = Math.max.apply(null, xs), ay = Math.min.apply(null, ys), by = Math.max.apply(null, ys);
          var mg = o.margin === undefined ? 0.12 : o.margin;
          // nothing moved (all points in one place): keep a span of 1 unit, or 5% of the other side, never a speck
          var big = Math.max(bx - ax, by - ay), least = o.min || (big > 1e-9 ? big * 0.05 : 1);
          var wx = Math.max(bx - ax, least), wy = Math.max(by - ay, least);
          var cx0 = (ax + bx) / 2, cy0 = (ay + by) / 2;
          o = Object.assign({}, o, { x: [cx0 - wx / 2 - wx * mg, cx0 + wx / 2 + wx * mg], y: [cy0 - wy / 2 - wy * mg, cy0 + wy / 2 + wy * mg] });
        }
        if (o.x) { view.x0 = o.x[0]; view.x1 = o.x[1]; }
        if (o.y) { view.y0 = o.y[0]; view.y1 = o.y[1]; }
        if (o.pad !== undefined) view.pad = typeof o.pad === 'number' ? [o.pad, o.pad, o.pad, o.pad] : o.pad;
        else if (o.axes !== false && (o.x || o.y)) view.pad = [16, 18, 48, 48];
        if (o.equal) {
          var pw = W - view.pad[1] - view.pad[3], ph = Hh - view.pad[0] - view.pad[2];
          var k = Math.min(pw / (view.x1 - view.x0), ph / (view.y1 - view.y0)), c;
          // the share of the free width the shape can use: under 1 when the height limits it
          fig._equal = Math.min(1, k * (view.x1 - view.x0) / pw);
          c = (view.x0 + view.x1) / 2; view.x0 = c - pw / k / 2; view.x1 = c + pw / k / 2;
          c = (view.y0 + view.y1) / 2; view.y0 = c - ph / k / 2; view.y1 = c + ph / k / 2;
        }
        return fig;
      },
      X: function (x) { return sx(x); }, Y: function (y) { return sy(y); },
      scale: function () { return (W - view.pad[1] - view.pad[3]) / (view.x1 - view.x0); },
      inv: function (px, py) {
        return [view.x0 + (px - view.pad[3]) / (W - view.pad[1] - view.pad[3]) * (view.x1 - view.x0),
                view.y0 + (Hh - view.pad[2] - py) / (Hh - view.pad[0] - view.pad[2]) * (view.y1 - view.y0)];
      },
      bounds: function () { return { x: [view.x0, view.x1], y: [view.y0, view.y1] }; },
      axes: function (o) {
        o = o || {};
        // at: 'bottom' keeps the x axis under the plot even when the y range spans zero (a wave, a signed value)
        var y0 = Math.max(view.y0, Math.min(view.y1, o.at === 'bottom' ? view.y0 : o.yAt !== undefined ? o.yAt : (view.y0 <= 0 && view.y1 >= 0 ? 0 : view.y0)));
        var x0 = Math.max(view.x0, Math.min(view.x1, o.xAt !== undefined ? o.xAt : view.x0));
        parts.push('<line class="xp-axis" x1="' + r2(sx(view.x0)) + '" y1="' + r2(sy(y0)) + '" x2="' + r2(sx(view.x1)) + '" y2="' + r2(sy(y0)) + '"/>');
        if (o.y !== false) parts.push('<line class="xp-axis" x1="' + r2(sx(x0)) + '" y1="' + r2(sy(view.y0)) + '" x2="' + r2(sx(x0)) + '" y2="' + r2(sy(view.y1)) + '"/>');
        var xt = Array.isArray(o.xticks) ? o.xticks : nice(view.x0, view.x1, o.xticks || (W < 520 ? 4 : 7));
        // years: an axis whose ticks are all whole numbers from 1000 to 2999 prints them with no comma
        // (2008, not 2,008); `years: true` forces that, `years: false` keeps the commas
        var yearish = function (ts, force) { if (force !== undefined) return !!force; return ts.length > 0 && ts.every(function (t) { var v = typeof t === 'object' ? t[0] : t; return Number.isInteger(v) && v >= 1000 && v <= 2999; }); };
        var xYears = yearish(xt, o.years), yYears = false;
        xt.forEach(function (t) {
          var v = typeof t === 'object' ? t[0] : t, lab = typeof t === 'object' ? t[1] : (o.xfmt ? o.xfmt(v) : xYears ? String(v) : fmt(v));
          parts.push('<line class="xp-axis" x1="' + r2(sx(v)) + '" y1="' + r2(sy(y0)) + '" x2="' + r2(sx(v)) + '" y2="' + r2(sy(y0) + 4) + '"/>');
          // the number sits clear of a drag handle on the axis
          // a number at either end of the axis is moved inside the stage, so the edge never cuts it
          var tx = sx(v), half = String(lab).length * 3.6, anc = 'middle';
          if (tx + half > W - 2) { tx = W - 2; anc = 'end'; } else if (tx - half < 2) { tx = 2; anc = 'start'; }
          parts.push('<text class="xp-tick" x="' + r2(tx) + '" y="' + r2(sy(y0) + 25) + '" text-anchor="' + anc + '">' + escHTML(lab) + '</text>');
        });
        if (o.y !== false && o.yticks !== false) {
          var yt = Array.isArray(o.yticks) ? o.yticks : nice(view.y0, view.y1, o.yticks || 4);
          yYears = yearish(yt, o.yyears);
          yt.forEach(function (t) {
            var v = typeof t === 'object' ? t[0] : t, lab = typeof t === 'object' ? t[1] : (o.yfmt ? o.yfmt(v) : yYears ? String(v) : fmt(v));
            if (o.grid) parts.push('<line class="xp-grid" x1="' + r2(sx(view.x0)) + '" y1="' + r2(sy(v)) + '" x2="' + r2(sx(view.x1)) + '" y2="' + r2(sy(v)) + '"/>');
            parts.push('<text class="xp-tick" x="' + r2(sx(x0) - 7) + '" y="' + r2(sy(v) + 5) + '" text-anchor="end">' + escHTML(lab) + '</text>');
          });
        }
        if (o.x) labels.push({ x: sx(view.x1), y: sy(y0) + 30, html: rich(o.x), anchor: 'end', base: 'top', cls: 'xp-axlabel', fixed: true });
        if (o.y && o.y !== true) labels.push({ x: sx(x0) + 8, y: view.pad[0] - 6, html: rich(o.y), anchor: 'start', base: 'top', cls: 'xp-axlabel', fixed: true });
        return fig;
      },
      // A map-like grid with its numbers: light lines at round steps, numbered along the bottom and left edges.
      grid: function (o) {
        o = o || {};
        var want = o.lines || (W < 520 ? 4 : 6);
        var xt = nice(view.x0, view.x1, want), step = xt.length > 1 ? xt[1] - xt[0] : 1, yt = [];
        for (var v = Math.ceil(view.y0 / step - 1e-9) * step; v <= view.y1 + 1e-9; v += step) yt.push(+v.toFixed(10));
        var bottom = Hh - 4, left = 5;
        xt.forEach(function (t) {
          parts.push('<line class="xp-grid" x1="' + r2(sx(t)) + '" y1="0" x2="' + r2(sx(t)) + '" y2="' + Hh + '"/>');
          // the number sits right of its line; near the right edge it moves to the left of the line
          var gl = fmt(t) + (o.unit && t === xt[xt.length - 1] ? ' ' + o.unit : ''), gw = gl.length * 6.6, gx = sx(t);
          if (gx > 22 && gx < W - 10) parts.push('<text class="xp-tick xp-gridn" x="' + r2(gx + 3 + gw > W - 2 ? gx - 3 : gx + 3) + '" y="' + bottom + '"' + (gx + 3 + gw > W - 2 ? ' text-anchor="end"' : '') + '>' + escHTML(gl) + '</text>');
        });
        yt.forEach(function (t) {
          parts.push('<line class="xp-grid" x1="0" y1="' + r2(sy(t)) + '" x2="' + W + '" y2="' + r2(sy(t)) + '"/>');
          if (sy(t) > 14 && sy(t) < Hh - 18) parts.push('<text class="xp-tick xp-gridn" x="' + left + '" y="' + r2(sy(t) - 3) + '">' + escHTML(fmt(t)) + '</text>');
        });
        return fig;
      },
      line: function (x1, y1, x2, y2, o) { o = o || {}; parts.push('<line' + attrs(o, 'xp-line') + ' x1="' + r2(sx(x1)) + '" y1="' + r2(sy(y1)) + '" x2="' + r2(sx(x2)) + '" y2="' + r2(sy(y2)) + '">' + title(o) + '</line>'); return fig; },
      arrow: function (x1, y1, x2, y2, o) {
        o = o || {};
        var a = sx(x1), b = sy(y1), c = sx(x2), d = sy(y2), ang = Math.atan2(d - b, c - a), L = Math.hypot(c - a, d - b), h = Math.min(10, L * 0.45);
        // round 11: { vector: true } marks a force, a velocity or a field arrow: it is a quantity in the scene, not
        // a step from box to box, so the checker's box-to-box rule skips it (its other rules still apply)
        // round 17: { path: true } marks a motion or a path (a pass, a run, a ball's flight): drawn to scale in the scene,
        // so the checker skips both the box-to-box rule and the force rule's 24px length for it
        parts.push('<g' + attrs(o, 'xp-arrow' + (o.vector ? ' xp-vector' : '') + (o.path ? ' xp-motion' : '')) + (o.vector ? ' data-vector="1"' : '') + (o.path ? ' data-path="1"' : '') + '>' + title(o) + '<line x1="' + r2(a) + '" y1="' + r2(b) + '" x2="' + r2(c - Math.cos(ang) * h * 0.6) + '" y2="' + r2(d - Math.sin(ang) * h * 0.6) + '"/>' +
          '<path class="head" d="M' + r2(c) + ',' + r2(d) + ' L' + r2(c - h * Math.cos(ang - 0.42)) + ',' + r2(d - h * Math.sin(ang - 0.42)) + ' L' + r2(c - h * Math.cos(ang + 0.42)) + ',' + r2(d - h * Math.sin(ang + 0.42)) + ' Z"/></g>');
        return fig;
      },
      path: function (pts, o) {
        o = o || {}; if (!pts.length) return fig;
        var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + r2(sx(p[0])) + ',' + r2(sy(p[1])); }).join(' ') + (o.close ? ' Z' : '');
        parts.push('<path' + attrs(o, 'xp-path') + ' d="' + d + '">' + title(o) + '</path>'); return fig;
      },
      curve: function (f, o) {
        o = o || {}; var a = o.from !== undefined ? o.from : view.x0, b = o.to !== undefined ? o.to : view.x1, n = o.n || 160, pts = [];
        for (var i = 0; i <= n; i++) { var x = a + (b - a) * i / n, y = f(x); if (isFinite(y)) pts.push([x, Math.max(view.y0 - (view.y1 - view.y0), Math.min(view.y1 + (view.y1 - view.y0), y))]); }
        if (o.fill) { var base = o.base || 0; pts = [[a, base]].concat(pts, [[b, base]]); }
        return fig.path(pts, Object.assign({}, o, { close: !!o.fill }));
      },
      circle: function (x, y, r, o) { o = o || {}; var rr = o.data ? r * fig.scale() : r; parts.push('<circle' + attrs(o, 'xp-shape') + ' cx="' + r2(sx(x)) + '" cy="' + r2(sy(y)) + '" r="' + r2(Math.max(0, rr)) + '">' + title(o) + '</circle>'); return fig; },
      dot: function (x, y, o) { o = o || {}; return fig.circle(x, y, o.r || 4.5, Object.assign({ fill: true }, o)); },
      ellipse: function (cx, cy, rx, ry, ang, o) {
        o = o || {}; var k = fig.scale(), ky = (Hh - view.pad[0] - view.pad[2]) / (view.y1 - view.y0);
        parts.push('<ellipse' + attrs(o, 'xp-shape') + ' cx="' + r2(sx(cx)) + '" cy="' + r2(sy(cy)) + '" rx="' + r2(Math.abs(rx * k)) + '" ry="' + r2(Math.abs(ry * ky)) + '" transform="rotate(' + r2(-(ang || 0) * 180 / Math.PI) + ' ' + r2(sx(cx)) + ' ' + r2(sy(cy)) + ')">' + title(o) + '</ellipse>');
        return fig;
      },
      rect: function (x, y, w, h, o) {
        o = o || {}; var X1 = sx(x), X2 = sx(x + w), Y1 = sy(y), Y2 = sy(y + h);
        parts.push('<rect' + attrs(o, 'xp-shape') + ' x="' + r2(Math.min(X1, X2)) + '" y="' + r2(Math.min(Y1, Y2)) + '" width="' + r2(Math.abs(X2 - X1)) + '" height="' + r2(Math.abs(Y2 - Y1)) + '" rx="' + (o.r || 0) + '">' + title(o) + '</rect>');
        if (o.click || o.door) clicks.push({ x: Math.min(X1, X2), y: Math.min(Y1, Y2), w: Math.abs(X2 - X1), h: Math.abs(Y2 - Y1), click: o.click, door: o.door, label: o._label });
        // round 16: a value chip (stepper) takes a tap anywhere in a 44 x 44 px area around it: left half lowers, right raises
        if (o.stepper) { var cw = Math.abs(X2 - X1), ch = Math.abs(Y2 - Y1), hw = Math.max(44, cw), hh = Math.max(44, ch); clicks.push({ x: Math.min(X1, X2) - (hw - cw) / 2, y: Math.min(Y1, Y2) - (hh - ch) / 2, w: hw, h: hh, stepper: o.stepper, value: o._value, label: o._label }); }
        return fig;
      },
      bar: function (x, h, w, o) { o = o || {}; return fig.rect(x - w / 2, Math.min(0, h), w, Math.abs(h), Object.assign({ fill: true }, o)); },
      text: function (x, y, s, o) {
        o = o || {};
        var a = o.anchor || 'middle', px = sx(x) + (o.dx || 0), py = sy(y) + (o.dy || 0);
        labels.push({ ax: sx(x), ay: sy(y), x: px, y: py, html: rich(s), anchor: a, base: o.base || 'middle', cls: 'xp-lab ' + (o.class || '') + (o.link ? ' xl xl-' + o.link : '') + (o.small ? ' small' : '') + (o.bold ? ' bold' : ''), link: o.link, fixed: !!o.fixed, rail: !!o.rail, noRail: o.rail === false });
        return fig;
      },
      // A pose (position + heading): an arrowhead pointing along theta.
      pose: function (x, y, th, o) {
        o = o || {}; var s = o.size || 12, cx = sx(x), cy = sy(y), c = Math.cos(-th), sn = Math.sin(-th);
        var p = [[s, 0], [-s * 0.7, s * 0.6], [-s * 0.35, 0], [-s * 0.7, -s * 0.6]].map(function (q) { return r2(cx + q[0] * c - q[1] * sn) + ',' + r2(cy + q[0] * sn + q[1] * c); }).join(' ');
        parts.push('<polygon' + attrs(o, 'xp-pose') + ' points="' + p + '">' + title(o) + '</polygon>'); return fig;
      },
      // A labeled box for maps and code tours. x, y = the box's lower-left corner in view units.
      // door: 'idea-id' makes it a door into that idea: it shows the idea's number, lights while that
      // idea is being read, and gets a check mark once it is read.
      box: function (x, y, w, h, label, o) {
        o = o || {};
        // round 12: paper (print and plain view) draws no empty placeholder ("the swing is traced here"): a box with
        // placeholder: true, or a dashed, muted box that is no door or button. fig._ph says the step drew one, so print
        // picks a step that shows real parts. A door on paper is a plain box: a part of the scene (a file, an organ)
        // keeps its name and place, with no lit look and no button outline. Round 13: it keeps its number, so a
        // caption's "(box 5)" still points at a box on paper. A row of doors prints the same way: numbered, named boxes.
        var ph = o.placeholder === true || (o.placeholder === undefined && o.dash && o.muted && !o.door && !o.click);
        if (ph) fig._ph = true;
        // round 13: the idea strips and the rail copy skip it too: a copy repeats the scene, not its "comes later" notes
        if ((fig.paper || fig.copy) && ph) return fig;
        // a door on paper still counts as a door name (a caption may name it without naming a part)
        if (fig.paper && o.door) paperDoors.push({ label: String(label).replace(/<[^>]+>|\\\(|\\\)/g, '') });
        var paperNum = fig.paper && o.door ? DOCV.num[o.door] : null, wasDoor = fig.paper && !!o.door;
        if (fig.paper && (o.door || o.click || o.stepper)) o = Object.assign({}, o, { door: undefined, click: undefined, stepper: undefined, on: false });
        var stp = o.stepper && !fig.copy ? o.stepper : null;
        if (o.stepper && !stp) o = Object.assign({}, o, { stepper: undefined });
        var here = o.door && DOCV.here === o.door, done = o.door && DOCV.read[o.door], num = paperNum || (o.door && DOCV.num[o.door]);
        var on = fig.print ? false : (o.on !== undefined ? o.on : here);   // paper lights nothing
        if (o.door && DOCV.tool[o.door] && o.dash === undefined) o = Object.assign({}, o, { dash: '4 3' });
        if (o.door) doors.push({ x: Math.min(sx(x), sx(x + w)), y: Math.min(sy(y), sy(y + h)), w: Math.abs(sx(x + w) - sx(x)), h: Math.abs(sy(y + h) - sy(y)), door: o.door, label: String(label).replace(/<[^>]+>|\\\(|\\\)/g, '') });
        // class: 'accent', 'warn', 'good' or 'alt' colors the outline and tints the fill; muted: true dims the box
        var tinted = on || /\b(accent|warn|good|alt)\b/.test(o.class || '');
        fig.rect(x, y, w, h, Object.assign({ r: 9, fill: tinted ? 'tint' : 'bg' }, o, { _label: String(label).replace(/<[^>]+>|\\\(|\\\)/g, ''), _value: label, on: on, opacity: o.muted && tinted ? 0.45 : o.opacity, class: 'xp-box ' + (o.class || (on ? 'accent' : '')) + (o.muted ? ' dim' : '') + ((o.click || o.door || stp) && !fig.paper ? ' clickable' : '') + (stp ? ' xp-stepbox' : '') + (done ? ' done' : '') + (ph ? ' xp-ph' : '') }));
        labels.push({ x: sx(x + w / 2), y: sy(y + h / 2), html: '<span class="t">' + (stp ? '<span class="xp-stp" aria-hidden="true">−</span>' : '') + (num ? '<span class="n">' + num + '</span>' : '') + rich(String(label).replace(/ (?=[%°&+#]|\d+\b(?![^<]*>)$)/g, '\u00a0')) + (stp ? '<span class="xp-stp" aria-hidden="true">+</span>' : '') + (done ? '<span class="ok" aria-label="read"></span>' : '') + '</span>' + (o.sub ? '<span class="s">' + rich(o.sub) + '</span>' : ''), anchor: 'middle', base: 'middle', cls: 'xp-boxlab' + (on ? ' on' : '') + (o.class ? ' ' + o.class : '') + (o.muted ? ' dim' : '') + (ph ? ' xp-ph' : '') + (wasDoor ? ' xp-pdoor' + (paperNum ? '' : ' tool') : ''), width: Math.abs(sx(x + w) - sx(x)) - 10, bh: Math.abs(sy(y + h) - sy(y)), link: o.link, key: o.key, fixed: true });
        return fig;
      },
      handle: function (o) {
        o = o || {};
        var px = sx(o.x), py = sy(o.y), id = handles.length;
        handles.push({ o: o, px: px, py: py });
        // round 17: label is the handle's visible name, drawn beside it (it moves with it, and stays in copies and on
        // paper, where the knob stays as a plain dot). aria is a screen-reader name only, for a handle that rides on a
        // mark the figure already names (a dot on an axis or a curve). A handle with neither is unnamed: the checker fails it.
        var nm = o.label != null && o.label !== false && o.label !== '' ? String(o.label) : '';
        var sr = nm || (o.aria ? String(o.aria) : '');
        parts.push('<g class="xp-handle ' + (o.class || 'accent') + (o.ghost ? ' ghost' : '') + (nm ? ' named' : '') + '" data-h="' + id + '"' + (sr ? '' : ' data-noname="1"') + ' tabindex="0" role="slider" aria-label="' + escHTML(sr || ('drag ' + (o.bind || ''))) + '">' +
          '<circle class="hit" cx="' + r2(px) + '" cy="' + r2(py) + '" r="24"/><circle class="halo" cx="' + r2(px) + '" cy="' + r2(py) + '" r="11"/><circle class="knob" cx="' + r2(px) + '" cy="' + r2(py) + '" r="' + (o.r || 7) + '"/></g>');
        if (nm) {
          var at = o.labelAt || 'above', kr = (o.r || 7) + 5;
          var lx = px + (at === 'right' ? kr : at === 'left' ? -kr : 0) + (o.dx || 0), ly = py + (at === 'above' ? -kr : at === 'below' ? kr : 0) + (o.dy || 0);
          labels.push({ x: lx, y: ly, html: rich(nm), anchor: at === 'right' ? 'start' : at === 'left' ? 'end' : 'middle', base: at === 'above' ? 'bottom' : at === 'below' ? 'top' : 'middle', cls: 'xp-lab xp-hname ' + (o.class || 'accent'), rail: true, hname: true, ax: px, ay: py });
        }
        if (o.text) labels.push({ x: px, y: py - 22, html: rich(o.text), anchor: 'middle', base: 'bottom', cls: 'xp-lab small ' + (o.class || 'accent') });
        return fig;
      },
      raw: function (svg) { parts.push(svg); return fig; }
    };
    fig._out = function () { return { svg: parts.join(''), labels: labels, handles: handles, clicks: clicks, doors: doors, paperDoors: paperDoors, equal: fig._equal || 0, placeholder: !!fig._ph }; };
    return fig;
  }

  /* ------------------------------------------------------------------ code listings (read live by the renderer) */
  function codeRows(c) {
    var lines = (c.code || c.fallback || '').split('\n'), start = c.a || 1;
    return lines.map(function (ln, i) {
      var html = escHTML(ln) || ' ';
      if (window.hljs && c.lang && c.lang !== 'plaintext') { try { html = window.hljs.highlight(ln, { language: c.lang, ignoreIllegals: true }).value || ' '; } catch (e) {} }
      return { n: start + i, text: ln, html: html };
    });
  }

  /* ------------------------------------------------------------------ building a figure */
  function build(el, i) {
    var holder = el.querySelector('script[type="text/x-figure"]');
    var dataEl = el.querySelector('script.xp-data');
    var src = holder ? holder.textContent.replace(/<\\\/script/gi, '</script') : '';
    var data = {}; try { data = dataEl ? JSON.parse(dataEl.textContent) : {}; } catch (e) {}
    var f = { el: el, index: i, id: el.getAttribute('data-fig') || ('fig' + (i + 1)), src: src, ok: false, state: {}, derived: {}, meta: {}, defaults: {}, misses: {} };
    figs.push(f); byId[f.id] = f;
    f.set = setter(f);
    if (el.hasAttribute('data-broken')) { f.failed = true; el.classList.add('broken'); return; }
    try { f.def = X.parseFigure(src); } catch (e) { return fail(f, e); }
    var d = f.def, o = d.opts;
    d.controls.forEach(function (c) {
      f.meta[c.name] = { kind: c.kind, min: c.min, max: c.max, step: c.step, count: c.captions ? c.captions.length : 0, label: c.label };
      f.state[c.name] = c.value; f.defaults[c.name] = c.value;
    });
    var parts = document.createDocumentFragment();
    var head = document.createElement('div'); head.className = 'xp-head';
    var title = data.title || o.title;
    if (title) { var t = document.createElement('div'); t.className = 'xp-title'; t.innerHTML = richHTML(title, X.scope()); head.appendChild(t); }
    var restoredNote = document.createElement('button'); restoredNote.type = 'button'; restoredNote.className = 'xp-restored'; restoredNote.hidden = true;
    restoredNote.textContent = 'Set as in the question · reset';
    restoredNote.addEventListener('click', function () { reset(f); restoredNote.hidden = true; });
    head.appendChild(restoredNote); f.restoredNote = restoredNote;
    // Back to the doc's own example: shown as soon as any value differs from what the doc set
    var resetB = document.createElement('button'); resetB.type = 'button'; resetB.className = 'xp-reset'; resetB.hidden = true;
    resetB.textContent = 'Back to the example';
    resetB.addEventListener('click', function () { reset(f); });
    head.appendChild(resetB); f.resetB = resetB;
    // a figure the reader can change keeps the button's room from the start (on a phone it is a small round
    // button), so the title does not re-wrap and push the drawing down under the finger when it appears
    if ((d.controls || []).some(function (c) { return c.kind !== 'steps'; }) || /\.handle\s*\(/.test(src || '')) head.classList.add('xp-can-reset');
    parts.appendChild(head);
    var draw = d.sections.filter(function (s) { return s.kind === 'draw'; })[0];
    f.compute = d.sections.filter(function (s) { return s.kind === 'compute'; })[0];
    f.draw = draw;
    var codes = data.code || [];
    var body = document.createElement('div'); body.className = 'xp-body' + (codes.length && draw ? ' has-code' : '') + (o.layout === 'stack' ? ' stack' : '');
    if (draw) {
      var stage = document.createElement('div'); stage.className = 'xp-stage';
      stage.style.setProperty('--h', (parseInt(o.height, 10) || 280) + 'px');
      if (o['phone-height']) stage.style.setProperty('--hp', parseInt(o['phone-height'], 10) + 'px');
      // round 11: wide-height: N is the height on a wide screen (900px and up), for a drawing that keeps its shape
      // (view equal: true) and would otherwise be a small picture in a wide card
      if (o['wide-height']) stage.style.setProperty('--hw', parseInt(o['wide-height'], 10) + 'px');
      var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'xp-svg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', String(title || 'interactive figure').replace(/\\\(|\\\)/g, ''));
      var overlay = document.createElement('div'); overlay.className = 'xp-overlay';
      stage.appendChild(svg); stage.appendChild(overlay);
      body.appendChild(stage);
      f.stage = stage; f.svg = svg; f.overlay = overlay;
      wireDrag(f);
    }
    f.codeEls = codes.map(function (c) {
      var box = document.createElement('div'); box.className = 'xp-code';
      var hd = document.createElement('div'); hd.className = 'xp-codehead';
      hd.innerHTML = '<span></span>' + (c.error ? '<span class="xp-gone">saved copy</span>' : '<span class="z-live" title="Read from the repo when this page loaded">live</span>');
      hd.firstChild.textContent = c.rel + (c.what ? ' · ' + c.what : '') + (c.a ? ' · ' : '');
      if (c.a) { var gl = document.createElement('span'); gl.className = 'z-glue'; gl.textContent = c.a + '–' + c.b; hd.firstChild.appendChild(gl); }   // the range never breaks (round 9)
      var pre = document.createElement('pre'); pre.className = 'xp-pre';
      if (o['code-height']) pre.style.maxHeight = parseInt(o['code-height'], 10) + 'px';
      var rows = codeRows(c).map(function (r) {
        var row = document.createElement('span'); row.className = 'ln'; row.setAttribute('data-n', r.n);
        row.innerHTML = '<span class="no" aria-hidden="true" data-n="' + r.n + '"></span><span class="tx">' + r.html + '</span>';
        row.style.setProperty('--ind', Math.min((r.text.match(/^\s*/) || [''])[0].length, 10) + 2);
        pre.appendChild(row); return { el: row, n: r.n, text: r.text };
      });
      box.appendChild(hd); box.appendChild(pre); body.appendChild(box);
      return { box: box, pre: pre, rows: rows, hl: c.hl, last: null, shown: false, rel: c.rel };
    });
    // layout: stack puts the code last, so the drawing and the controls that change it stay together
    var codeBox = null;
    if (o.layout === 'stack' && draw && f.codeEls.length) {
      codeBox = document.createElement('div'); codeBox.className = 'xp-body stack has-code xp-codes';
      f.codeEls.forEach(function (c) { codeBox.appendChild(c.box); });
    }
    if (body.childNodes.length) parts.appendChild(body);
    var ctl = d.controls.filter(function (c) { return /^(slider|number|toggle|choice|button|sound)$/.test(c.kind); });
    // `more: a, b` puts those inputs in a folded "More inputs" row (start values an exam may change)
    var moreNames = String(o.more || '').split(/[\s,]+/).filter(Boolean);
    f.inputs = [];
    // round 10: on the stage, a number the reader types (their own day, their longest run) sits above the steps,
    // so it is on a phone's first screen with step 1; other controls stay under the steps
    var own = el.hasAttribute('data-stage') ? ctl.filter(function (c) { return c.kind === 'number' && moreNames.indexOf(c.name) < 0; }) : [];
    if (own.length) {
      var row0 = document.createElement('div'); row0.className = 'xp-controls xp-own';
      own.forEach(function (c) { addCtl(row0, buildControl(f, c)); });
      parts.appendChild(row0);
    }
    f.steps = d.controls.filter(function (c) { return c.kind === 'steps'; }).map(function (c) { return buildSteps(f, c, parts); });
    var main1 = ctl.filter(function (c) { return moreNames.indexOf(c.name) < 0 && own.indexOf(c) < 0; }), extra = ctl.filter(function (c) { return moreNames.indexOf(c.name) >= 0; });
    if (main1.length) {
      var row = document.createElement('div'); row.className = 'xp-controls';
      main1.forEach(function (c) { addCtl(row, buildControl(f, c)); });
      parts.appendChild(row);
    }
    if (extra.length) {
      var more = document.createElement('details'); more.className = 'xp-more';
      var names = extra.map(function (c) { return String(c.label || c.name).replace(/\\\(|\\\)|\(.*?\)$/g, '').replace(/\\[a-z]+\s*/gi, '').trim(); });
      var sum = document.createElement('summary'); sum.textContent = 'More inputs: ' + (names.length > 3 ? names.slice(0, 2).join(', ') + ' and ' + (names.length - 2) + ' more' : names.join(', '));
      more.appendChild(sum);
      var row2 = document.createElement('div'); row2.className = 'xp-controls';
      extra.forEach(function (c) { addCtl(row2, buildControl(f, c)); });
      more.appendChild(row2); parts.appendChild(more);
      f.moreEl = more;
    }
    if (d.shows.length) {
      var sh = document.createElement('dl'); sh.className = 'xp-show';
      f.showEls = d.shows.map(function (s) {
        var w = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.innerHTML = richHTML(s.label, X.scope()); w.appendChild(dt); w.appendChild(dd); sh.appendChild(w); return dd;
      });
      parts.appendChild(sh);
    }
    if (o.caption) { var cap = document.createElement('figcaption'); cap.className = 'xp-cap'; parts.appendChild(cap); f.capEl = cap; }
    if (codeBox) parts.appendChild(codeBox);
    var err = document.createElement('div'); err.className = 'xp-error'; err.hidden = true; parts.appendChild(err); f.errEl = err;
    var fb = el.querySelector('.xp-fallback'); if (fb) fb.hidden = true;
    el.appendChild(parts);
    printLast(f);
    el.classList.add('live');
    f.isStage = el.hasAttribute('data-stage');
    f.ok = true;
  }
  function fail(f, e) {
    f.failed = true;
    console.warn('figure ' + f.id + ' could not run: ' + e.message);
    var n = document.createElement('div'); n.className = 'xp-error'; n.textContent = 'This figure could not run (' + e.message + '). The text around it explains the same idea.';
    f.el.classList.add('broken');
    f.el.insertBefore(n, f.el.firstChild);
  }
  function reset(f) { for (var k in f.defaults) f.state[k] = f.defaults[k]; f.touched = false; schedule(); }

  // round 13: a sound's "| apart" partner plays the same notes one after the other: it sits right after its partner,
  // in the same grid cell, so the two read as one pair of buttons, not as two unrelated controls
  function addCtl(row, w) {
    var prev = row.lastElementChild;
    if (w.hasAttribute('data-apart') && prev && prev.classList.contains('xp-sound') && !prev.hasAttribute('data-apart') && !prev.classList.contains('xp-pair')) {
      prev.classList.add('xp-pair'); prev.appendChild(w);
    } else row.appendChild(w);
  }
  function buildControl(f, c) {
    var sc = X.scope();
    var w = document.createElement('label'); w.className = 'xp-ctl xp-' + c.kind + (c.link ? ' xl xl-' + c.link : '');
    if (c.link) w.setAttribute('data-link', c.link);
    // round 10: a control always carries a written label; its code name ("clim", "t") never shows. One with no label
    // (or one that only repeats its name) shows none, and the page lists it for the checker to fail.
    // (a label that only repeats a code-like name, such as "s" or "t_ms", counts as none; "laser" is a word and stays)
    var noLab = !String(c.label || '').trim() || (String(c.label).trim() === c.name && (c.name.length <= 2 || /[_\d]|[a-z][A-Z]/.test(c.name)));
    if (noLab) { X.at('figure "' + f.id + '"'); X.noteFail('label', c.kind + ' ' + c.name); X.at(''); }
    var lab = document.createElement('span'); lab.className = 'xp-lab2'; lab.innerHTML = noLab || /\{\{/.test(c.label) ? '' : richHTML(c.label, sc); if (noLab) lab.hidden = true; // a label with {{…}} is filled by the live pass, once the values exist
    var val = document.createElement('output'); val.className = 'xp-val';
    // round 14: a slider whose label shows its value ({{…}}) shows no second, raw copy of it
    if (c.kind === 'slider' && /\{\{/.test(c.label || '') && !c.fmt) val.hidden = true;
    var input;
    if (c.kind === 'slider') {
      input = document.createElement('input'); input.type = 'range'; input.min = c.min; input.max = c.max; input.step = c.step; input.value = c.value;
      input.setAttribute('aria-label', lab.textContent);
      input.addEventListener('input', function () { f.set(c.name, +input.value); });
      // one slider layout everywhere: label, a track that fills the row (filled up to the thumb, with a
      // small mark where the value started), then the value
      var track = document.createElement('span'); track.className = 'xp-track';
      var mark = document.createElement('i'); mark.className = 'xp-def'; mark.style.setProperty('--d', String((c.value - c.min) / (c.max - c.min)));
      track.appendChild(input); track.appendChild(mark);
      w.appendChild(lab); w.appendChild(track); w.appendChild(val);
    } else if (c.kind === 'number') {
      input = document.createElement('input'); input.type = 'number'; input.inputMode = 'decimal'; input.value = c.value;
      if (c.step) input.step = c.step; if (c.min !== undefined) input.min = c.min; if (c.max !== undefined) input.max = c.max;
      // round 10: a typed number outside the figure's range is never changed in silence: a note says which value
      // the figure uses ("This covers 3 to 12; using 3"), and the box shows that value when the reader leaves it
      var clampNote = document.createElement('span'); clampNote.className = 'xp-clamp'; clampNote.hidden = true; clampNote.setAttribute('role', 'status');
      var sayClamp = function (typed, left) {
        var used = f.state[c.name], off = isFinite(typed) && Math.abs(typed - used) > 1e-9 && (typed < c.min || typed > c.max);
        clampNote.hidden = !off;
        if (off) clampNote.textContent = (left ? 'Set to ' + format(used) + ': this' : 'This') + ' figure covers ' + format(c.min) + ' to ' + format(c.max) + (left ? '.' : '; it uses ' + format(used) + '.');
      };
      input.addEventListener('input', function () { var v = parseFloat(input.value); if (isFinite(v)) { f._typing = c.name; try { f.set(c.name, v); } finally { f._typing = null; } sayClamp(v, false); } else clampNote.hidden = true; });
      input.addEventListener('blur', function () { var v = parseFloat(input.value); input.value = f.state[c.name]; sayClamp(v, true); });
      w.appendChild(lab); w.appendChild(input); w.appendChild(clampNote); val = null;
    } else if (c.kind === 'toggle') {
      input = document.createElement('input'); input.type = 'checkbox'; input.checked = !!c.value; input.setAttribute('role', 'switch');
      input.addEventListener('change', function () { f.set(c.name, input.checked); });
      w.appendChild(input); w.appendChild(lab); val = null;
    } else if (c.kind === 'choice') {
      w = document.createElement('div'); w.className = 'xp-ctl xp-choice'; w.setAttribute('role', 'radiogroup');
      // round 12: a long name ("second note (used at steps 3 to 5)") goes above its buttons, so the row keeps the full width
      var whn = f.def.whens && f.def.whens[c.name] ? f.def.whens[c.name].note || '' : '';
      if (((lab.textContent || '').trim() + whn).length > 24) w.classList.add('xp-long');
      w.appendChild(lab);
      var seg = document.createElement('div'); seg.className = 'xp-seg';
      c.options.forEach(function (op) {
        var b = document.createElement('button'); b.type = 'button'; b.innerHTML = richHTML(op.label, sc); b.setAttribute('data-v', op.value); b.setAttribute('role', 'radio');
        b.addEventListener('click', function () { f.set(c.name, op.value); });
        seg.appendChild(b);
      });
      w.appendChild(seg); input = seg; val = null;
    } else if (c.kind === 'sound') {
      // round 12: a play button. Nothing sounds until the reader taps it (no sound on load); a second tap stops it
      w = document.createElement('div'); w.className = 'xp-ctl xp-button xp-sound'; if (c.mode === 'apart') w.setAttribute('data-apart', '');
      var pb = document.createElement('button'); pb.type = 'button'; pb.className = 'xp-play'; pb.setAttribute('aria-pressed', 'false');
      pb.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="pl" d="M5 3.2v9.6L12.6 8z" fill="currentColor"/><path class="st" d="M4.5 4.5h7v7h-7z" fill="currentColor"/></svg><span>' + (noLab ? '' : richHTML(c.label, sc)) + '</span>';
      pb.addEventListener('click', function () { playSound(f, c, pb); });
      w.appendChild(pb); input = pb; val = null;
    } else if (c.kind === 'button') {
      w = document.createElement('div'); w.className = 'xp-ctl xp-button';
      var b = document.createElement('button'); b.type = 'button'; b.innerHTML = noLab ? '' : richHTML(c.label, sc);
      b.addEventListener('click', function () { f.set(c.name, (f.state[c.name] || 0) + 1); });
      w.appendChild(b); input = b; val = null;
    }
    var wh = f.def.whens && f.def.whens[c.name], note = null;
    if (wh && wh.note) { note = document.createElement('span'); note.className = 'xp-when'; note.textContent = '(' + wh.note + ')'; note.hidden = true; lab.appendChild(document.createTextNode(' ')); lab.appendChild(note); }
    f.inputs.push({ c: c, input: input, val: val, w: w, when: wh, note: note, lab: /\{\{/.test(c.label || '') ? lab : null });
    return w;
  }

  // round 12: sound. One audio context for the page, made on the first tap only (browsers allow sound after a tap,
  // and a doc must never make a sound by itself). Each tone is short (about 1 s) and quiet, with a soft start and end.
  var AUDIO = { ctx: null, made: 0, plays: 0, now: null };
  function stopSound() {
    var p = AUDIO.now; if (!p) return; AUDIO.now = null; clearTimeout(p.tm);
    if (p.speech) { try { window.speechSynthesis.cancel(); } catch (e) {} p.btn.classList.remove('playing'); p.btn.setAttribute('aria-pressed', 'false'); return; }
    try { var t = AUDIO.ctx.currentTime; p.master.gain.cancelScheduledValues(t); p.master.gain.setValueAtTime(p.master.gain.value, t); p.master.gain.linearRampToValueAtTime(0, t + 0.05); p.nodes.forEach(function (o) { try { o.stop(t + 0.06); } catch (e) {} }); } catch (e) {}
    p.btn.classList.remove('playing'); p.btn.setAttribute('aria-pressed', 'false');
  }
  // round 13: a spoken example. The browser's own voice for the language (speechSynthesis); a second tap stops it.
  // Round 14: it speaks only with a voice for that language. Browsers load their voices late, so the first tap waits
  // for them (once, at most 1.5 s). With no such voice it says so in a note beside the button, which a phone shows
  // too (a hover title never does), and makes no sound: a Spanish sentence in an English voice teaches the wrong sounds.
  var VOICES = null;
  function voicesReady(S) {
    if (VOICES) return VOICES;
    VOICES = new Promise(function (res) {
      var vs = S.getVoices ? S.getVoices() : [];
      if (vs.length) return res(vs);
      var t = setTimeout(function () { res(S.getVoices ? S.getVoices() : []); }, 1500);
      try { S.addEventListener('voiceschanged', function on() { S.removeEventListener('voiceschanged', on); clearTimeout(t); res(S.getVoices()); }); } catch (e) {}
    });
    return VOICES;
  }
  function voiceNote(btn, text) {
    var n = btn.parentNode && btn.parentNode.querySelector('.xp-voice-note');
    if (!text) { if (n) n.hidden = true; return; }
    if (!n) { n = document.createElement('span'); n.className = 'xp-voice-note'; n.setAttribute('role', 'status'); btn.insertAdjacentElement('afterend', n); }
    n.textContent = text; n.hidden = false;
  }
  function langName(lc) { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(lc.split('-')[0]); } catch (e) { return lc; } }
  function speak(c, btn, text) {
    var S = window.speechSynthesis;
    if (!S || !window.SpeechSynthesisUtterance || !String(text).trim()) { voiceNote(btn, 'This browser cannot read text aloud.'); return; }
    S.cancel();
    var lc = String(c.lang || '').toLowerCase();
    var p = { btn: btn, nodes: [], master: null, speech: true, tm: 0 };
    var done = function () { if (AUDIO.now === p) { AUDIO.now = null; btn.classList.remove('playing'); btn.setAttribute('aria-pressed', 'false'); } };
    AUDIO.now = p; btn.classList.add('playing'); btn.setAttribute('aria-pressed', 'true');
    voicesReady(S).then(function (vs) {
      if (AUDIO.now !== p) return;          // stopped while the voices loaded
      var vo = !lc ? null : vs.filter(function (x) { return String(x.lang).toLowerCase().replace('_', '-') === lc; })[0] || vs.filter(function (x) { return String(x.lang).toLowerCase().split(/[-_]/)[0] === lc.split('-')[0]; })[0];
      if (lc && !vo) { done(); voiceNote(btn, 'No ' + langName(lc) + ' voice on this device, so nothing plays.'); return; }
      voiceNote(btn, '');
      var u = new SpeechSynthesisUtterance(String(text)); if (c.lang) u.lang = c.lang; u.rate = 0.9; if (vo) u.voice = vo;
      u.onend = done; u.onerror = done;
      AUDIO.plays++;
      S.speak(u);
    });
  }
  function playSound(f, c, btn) {
    var again = AUDIO.now && AUDIO.now.btn === btn;
    stopSound(); if (again) return;
    var v; try { v = X.evaluate(c.expr, scopeOf(f)); } catch (e) { return; }
    if (c.mode === 'speak') return speak(c, btn, [].concat(v).join(' '));
    var fr = [].concat(v).map(Number).filter(function (x) { return isFinite(x) && x >= 20 && x <= 8000; });
    if (!fr.length) return;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { btn.title = 'This browser cannot play sound.'; return; }
    if (!AUDIO.ctx) { AUDIO.ctx = new Ctx(); AUDIO.made++; }
    var ac = AUDIO.ctx; if (ac.state === 'suspended' && ac.resume) ac.resume();
    var apart = c.mode === 'apart', dur = 1.1, gap = apart ? 0.85 : 0, t0 = ac.currentTime + 0.03;
    var master = ac.createGain(); master.gain.value = 0.12 / (apart ? 1 : Math.sqrt(fr.length)); master.connect(ac.destination);
    var nodes = [], ks = c.pure ? [1] : [1, 2, 3, 4, 5, 6];
    fr.forEach(function (hz, i) {
      var st = t0 + i * gap, g = ac.createGain();
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(1, st + 0.025); g.gain.setValueAtTime(1, st + dur - 0.4); g.gain.exponentialRampToValueAtTime(0.001, st + dur);
      g.connect(master);
      ks.forEach(function (k) { if (hz * k > 12000) return; var o = ac.createOscillator(), a = ac.createGain(); o.frequency.value = hz * k; a.gain.value = c.pure ? 1 : 0.5 / k; o.connect(a); a.connect(g); o.start(st); o.stop(st + dur + 0.05); nodes.push(o); });
    });
    var end = (fr.length - 1) * gap + dur;
    AUDIO.plays++;
    btn.classList.add('playing'); btn.setAttribute('aria-pressed', 'true');
    AUDIO.now = { btn: btn, nodes: nodes, master: master, hz: fr, tm: setTimeout(function () { if (AUDIO.now && AUDIO.now.btn === btn) { AUDIO.now = null; btn.classList.remove('playing'); btn.setAttribute('aria-pressed', 'false'); } }, end * 1000 + 120) };
  }

  var ICON = {
    prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    again: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 2.5v2.6h2.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  // Steps: back, a scrubber (tap or drag along it), the count, next. The caption says what this step does.
  function buildSteps(f, c, parts) {
    var box = document.createElement('div'); box.className = 'xp-steps';
    var bar = document.createElement('div'); bar.className = 'xp-stepbar';
    var mk = function (cls, html, label) { var b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = html; b.setAttribute('aria-label', label); return b; };
    var prev = mk('xp-prev', ICON.prev, 'Previous step'), next = mk('xp-next', '<span>Next</span>' + ICON.next, 'Next step');
    var dots = document.createElement('div'); dots.className = 'xp-dots'; dots.setAttribute('role', 'slider'); dots.setAttribute('aria-label', 'Step'); dots.tabIndex = -1;
    c.captions.forEach(function () {
      var d = document.createElement('span'); d.className = 'xp-dot'; d.setAttribute('aria-hidden', 'true');
      dots.appendChild(d);
    });
    // Scrubbing: the step under the finger or pointer, while it is down.
    var pick = function (e) { var r = dots.getBoundingClientRect(); var k = Math.floor((e.clientX - r.left) / r.width * c.captions.length); f.set(c.name, Math.max(0, Math.min(c.captions.length - 1, k))); };
    var scrub = false;
    dots.addEventListener('pointerdown', function (e) { if (commenting()) return; stop(); scrub = true; dots.setPointerCapture(e.pointerId); pick(e); e.preventDefault(); });
    dots.addEventListener('pointermove', function (e) { if (scrub) pick(e); });
    dots.addEventListener('pointerup', function () { scrub = false; });
    dots.addEventListener('pointercancel', function () { scrub = false; });
    var count = document.createElement('span'); count.className = 'xp-count';
    bar.appendChild(prev); bar.appendChild(dots); bar.appendChild(count); bar.appendChild(next);
    var cap = document.createElement('div'); cap.className = 'xp-stepcap'; cap.setAttribute('aria-live', 'polite');
    box.appendChild(bar); box.appendChild(cap);
    parts.appendChild(box);
    // nothing ever steps on its own: the reader drives every stepper (stop is kept for older callers)
    var stop = function () {};
    // On a phone, a step's text that ends under the bottom bar is scrolled into view after the tap, as far as the
    // picture's top allows (round 9): each tap changes text the reader must be able to see.
    var showCap = function () {
      if (innerWidth >= 720) return;
      requestAnimationFrame(function () {
        var bar = document.querySelector('.z-bar'), br = bar && bar.getBoundingClientRect();
        var lim = br && br.top > innerHeight / 2 && br.height ? br.top : innerHeight;
        var over = cap.getBoundingClientRect().bottom - (lim - 12);
        if (over <= 0) return;
        var room = f.el.getBoundingClientRect().top - 8;
        var by = Math.min(over, Math.max(0, room));
        if (by > 0) window.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    };
    prev.addEventListener('click', function () { stop(); f.set(c.name, f.state[c.name] - 1); showCap(); });
    next.addEventListener('click', function () { stop(); if (f.state[c.name] >= c.captions.length - 1) f.set(c.name, 0); else f.set(c.name, f.state[c.name] + 1); showCap(); });
    f.el.tabIndex = f.el.tabIndex >= 0 ? f.el.tabIndex : -1;
    f.el.addEventListener('keydown', function (e) {
      if (e.target.closest('input,textarea,select,[role=slider]:not(.xp-dots)')) return;
      if (e.key === 'ArrowRight') { stop(); f.set(c.name, f.state[c.name] + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); f.set(c.name, f.state[c.name] - 1); e.preventDefault(); }
    });
    return { c: c, prev: prev, next: next, dots: dots, count: count, cap: cap, last: -1, stop: stop };
  }

  /* ------------------------------------------------------------------ dragging and clicks */
  // While the reader draws a comment box or picks a block, a figure stands still: no drag, no door, no step.
  function commenting() { return /\baz-mode-(region|element)\b/.test(document.documentElement.className); }
  function stepBy(f, st, d) {
    var v = Number(f.state[st.name]) + d * (st.by || 1);
    v = Math.max(st.min == null ? -Infinity : st.min, Math.min(st.max == null ? Infinity : st.max, v));
    var patch = {}; patch[st.name] = v; f.set(patch);
  }
  function clickAt(f, out, q) {
    for (var s0 = out.clicks.length - 1; s0 >= 0; s0--) {
      var cs = out.clicks[s0];
      if (cs.stepper && q[0] >= cs.x && q[0] <= cs.x + cs.w && q[1] >= cs.y && q[1] <= cs.y + cs.h) { stepBy(f, cs.stepper, q[0] < cs.x + cs.w / 2 ? -1 : 1); return true; }
    }
    for (var i = out.clicks.length - 1; i >= 0; i--) {
      var c = out.clicks[i];
      if (c.stepper) continue;
      if (q[0] >= c.x && q[0] <= c.x + c.w && q[1] >= c.y && q[1] <= c.y + c.h) {
        if (c.door && window.ZOOM && window.ZOOM.openIdea) window.ZOOM.openIdea(c.door, 2, true);
        if (typeof c.click === 'function') c.click(); else if (c.click) f.set(c.click);
        return true;
      }
    }
    // round 12: on a touch screen every box takes a tap within a 40px band around it (a 28px box still gets a 40px
    // target); when two bands meet, the nearest box wins
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) {
      var best = null, bd = 1e9;
      out.clicks.forEach(function (c) {
        if (c.stepper) return;
        var px = Math.max(0, (40 - c.w) / 2), py = Math.max(0, (40 - c.h) / 2);
        if (q[0] < c.x - px || q[0] > c.x + c.w + px || q[1] < c.y - py || q[1] > c.y + c.h + py) return;
        var d = Math.abs(q[0] - (c.x + c.w / 2)) / Math.max(1, c.w) + Math.abs(q[1] - (c.y + c.h / 2)) / Math.max(1, c.h);
        if (d < bd) { bd = d; best = c; }
      });
      if (best) {
        if (best.door && window.ZOOM && window.ZOOM.openIdea) window.ZOOM.openIdea(best.door, 2, true);
        if (typeof best.click === 'function') best.click(); else if (best.click) f.set(best.click);
        return true;
      }
    }
    return false;
  }
  function wireClicks(f, svg, getOut) {
    var local = function (e) { var r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    svg.addEventListener('mousemove', function (e) {
      var out = getOut(); if (!out) return;
      var q = local(e), on = false;
      for (var i = 0; i < out.clicks.length; i++) { var c = out.clicks[i]; if (q[0] >= c.x && q[0] <= c.x + c.w && q[1] >= c.y && q[1] <= c.y + c.h) on = true; }
      svg.style.cursor = on ? 'pointer' : '';
    });
    return local;
  }
  // round 18: the one value a handle moves: its bind, or the one key its drag: function returns
  function handleKey(f, h) {
    var o = h.o;
    if (typeof o.bind === 'string') return o.bind;
    if (o.drag) { try { var p = f.fig.inv(h.px, h.py), r = o.drag(p[0], p[1]), ks = r ? Object.keys(r) : []; if (ks.length === 1 && ks[0] in f.state) return ks[0]; } catch (e) {} }
    return null;
  }
  // round 18: a screen reader hears the handle's value (aria-valuenow, aria-valuetext) and its range
  function handleAria(f, svg, out) {
    svg.querySelectorAll('.xp-handle').forEach(function (g) {
      var h = out.handles[+g.getAttribute('data-h')]; if (!h) return;
      var key = handleKey(f, h), v = key ? f.state[key] : undefined, m = key ? f.meta[key] : null;
      if (typeof v !== 'number') return;
      g.setAttribute('aria-valuenow', +v.toFixed(6));
      if (m && m.min !== undefined) g.setAttribute('aria-valuemin', m.min);
      if (m && m.max !== undefined) g.setAttribute('aria-valuemax', m.max);
      var vt = h.o.valueText != null ? String(h.o.valueText) : X.fmt(v, m && m.step && m.step >= 1 ? 0 : 2);
      g.setAttribute('aria-valuetext', vt + (m && m.label ? ' ' + String(m.label).replace(/<[^>]+>/g, '') : ''));
    });
  }
  function wireDrag(f) {
    var svg = f.svg, drag = null;
    var local = wireClicks(f, svg, function () { return f.out; });
    var apply = function (h, px, py) {
      var p = f.fig.inv(px, py), o = h.o, patch;
      if (o.axis === 'x') p[1] = o.y; else if (o.axis === 'y') p[0] = o.x;
      if (o.drag) patch = o.drag(p[0], p[1]);
      else if (Array.isArray(o.bind)) { patch = {}; patch[o.bind[0]] = p[0]; patch[o.bind[1]] = p[1]; }
      else if (o.bind) { patch = {}; patch[o.bind] = o.axis === 'y' ? p[1] : p[0]; }
      if (patch) f.set(patch);
    };
    svg.addEventListener('pointerdown', function (e) {
      if (commenting()) return;
      var g = e.target.closest && e.target.closest('.xp-handle');
      if (g && f.out) {
        var h = f.out.handles[+g.getAttribute('data-h')];
        if (!h) return;
        drag = { id: +g.getAttribute('data-h'), dx: 0, dy: 0 };
        var p = local(e); drag.dx = h.px - p[0]; drag.dy = h.py - p[1];
        svg.setPointerCapture(e.pointerId); f.el.classList.add('dragging'); e.preventDefault();
        return;
      }
      if (f.out && clickAt(f, f.out, local(e))) e.preventDefault();
    });
    svg.addEventListener('pointermove', function (e) {
      if (!drag || !f.out) return;
      var h = f.out.handles[drag.id]; if (!h) return;
      var p = local(e); apply(h, p[0] + drag.dx, p[1] + drag.dy);
    });
    var end = function () { if (drag) { drag = null; f.el.classList.remove('dragging'); } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('keydown', function (e) {
      var g = e.target.closest && e.target.closest('.xp-handle'); if (!g || !f.out) return;
      var h = f.out.handles[+g.getAttribute('data-h')]; if (!h) return;
      var o = h.o, key = handleKey(f, h), m = key ? f.meta[key] : null;
      // round 19: a handle tied to a value with limits takes the slider keys too: Home and End go to the limits,
      // Page Up and Page Down move ten steps
      if (m && typeof f.state[key] === 'number' && /^(Home|End|PageUp|PageDown)$/.test(e.key) && isFinite(m.min) && isFinite(m.max)) {
        var st1 = m.step || (m.max - m.min) / 20;
        f.set(key, e.key === 'Home' ? m.min : e.key === 'End' ? m.max : Math.min(m.max, Math.max(m.min, f.state[key] + (e.key === 'PageUp' ? 10 : -10) * st1)));
        e.preventDefault(); e.stopPropagation(); f.refocus = +g.getAttribute('data-h'); return;
      }
      var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!k) return;
      // a handle tied to a value with a step moves one step per key press (ten with Shift). round 18: that holds
      // for a drag: function too (its one value: hidden g = 72 in 0..72 step 1); up and right raise the value.
      if (m && m.step && typeof f.state[key] === 'number') {
        var dir = o.axis === 'y' ? k[1] : o.axis === 'x' ? k[0] : (o.drag ? (k[0] || k[1]) : k[0]);
        if (dir) f.set(key, f.state[key] + dir * m.step * (e.shiftKey ? 10 : 1));
      } else {
        // no step: nudge by pixels, and keep going until the value moves (a drag that rounds once snapped back)
        var stepPx = e.shiftKey ? 20 : 4, st0 = JSON.stringify(f.state), n = 1;
        do { apply(h, h.px + k[0] * stepPx * n, h.py - k[1] * stepPx * n); n++; } while (JSON.stringify(f.state) === st0 && n <= 12);
      }
      e.preventDefault(); e.stopPropagation();
      f.refocus = +g.getAttribute('data-h');
    });
  }

  /* ------------------------------------------------------------------ the update pass */
  var fitTimer = null;
  function update() {
    readDoc();
    // 1. derived values, figure by figure, in page order (a later figure may read an earlier one)
    figs.forEach(function (f) {
      if (!f.ok) return;
      try { f.derived = derive(f, null).derived; f.computeError = null; }
      catch (e) { f.derived = {}; f.computeError = e; }
    });
    // 2. every figure's view, then the stage's other copies
    figs.forEach(function (f) { if (f.ok) render(f); });
    views.forEach(renderView);
    // 3. live text and live math (the ones that belong to figures; checks are the tutor's)
    var changed = false;
    main.querySelectorAll('.xv[data-x]').forEach(function (el) {
      var sc = textScope(el); if (!sc) return;
      X.at('the text near ' + ((el.closest('[data-idea]') || {}).getAttribute ? 'idea "' + el.closest('[data-idea]').getAttribute('data-idea') + '"' : 'the doc'));
      var v = X.fill('{{' + el.getAttribute('data-x') + '}}', sc, false);
      if (el.textContent !== v) el.textContent = v;
    });
    main.querySelectorAll('.xm[data-tex]').forEach(function (el) {
      var sc = textScope(el); if (!sc) return;
      var src = X.fill(el.getAttribute('data-tex'), sc, true);
      if (el._src !== src) { el._src = src; tex(el, src, el.getAttribute('data-display') === '1'); changed = true; }
    });
    X.at('');
    // a re-set formula may have a new width: let the page fit it to its box again
    if (changed && window.DOCFIT) { clearTimeout(fitTimer); fitTimer = setTimeout(function () { window.DOCFIT(); if (window.DOCGLUE) window.DOCGLUE(); }, 60); }
    if (hoverLink) lightLink(hoverLink, true);
    if (framesOn) figs.forEach(frames);
  }
  function textScope(el) {
    var s = el.getAttribute('data-scope') || '';
    if (/^c:/.test(s)) return null;
    var f = byId[s.slice(2)];
    return f && f.ok ? scopeOf(f) : X.scope(spaces(null), { doc: DOCV });
  }

  function render(f) { X.at('figure "' + f.id + '"'); try { render1(f); } finally { X.at(''); } }
  function render1(f) {
    var sc = scopeOf(f, setFor(f, f.set));
    var showErr = function (e) { f.errEl.hidden = false; f.errEl.textContent = 'This figure hit an error (' + e.message + '). Try another setting; the text still explains the idea.'; console.warn('figure ' + f.id + ': ' + e.message); };
    f.errEl.hidden = true;
    if (f.computeError) showErr(f.computeError);
    f.inputs.forEach(function (x) {
      var v = f.state[x.c.name];
      // a label with {{…}} follows the value (a second unit: "your kitchen in °C ({{temp * 1.8 + 32|0}} °F)")
      if (x.lab) { var lh = richHTML(x.c.label, sc); if (x.lab.innerHTML !== lh) x.lab.innerHTML = lh; }
      // a control that does nothing at this step is dimmed and switched off, with its note saying when it works
      var live = true;
      if (x.when) {
        try { live = !!X.evaluate(x.when.expr, sc); } catch (e) {}
        x.w.classList.toggle('xp-off', !live);
        (x.input.tagName === 'DIV' ? x.input.querySelectorAll('button') : [x.input]).forEach(function (i) { i.disabled = !live; });
        if (x.note) { x.note.hidden = live; if (/\{\{/.test(x.when.note)) { var nt = '(' + X.fill(x.when.note, sc, false) + ')'; if (x.note.textContent !== nt) x.note.textContent = nt; } }
      }
      if (x.c.kind === 'slider') {
        if (+x.input.value !== v && document.activeElement !== x.input) x.input.value = v;
        x.input.style.setProperty('--p', ((v - x.c.min) / (x.c.max - x.c.min) * 100).toFixed(2) + '%');
        x.val.textContent = format(v, x.c.fmt);
      }
      else if (x.c.kind === 'number') { if (document.activeElement !== x.input && parseFloat(x.input.value) !== v) x.input.value = v; }
      else if (x.c.kind === 'toggle') x.input.checked = !!v;   // round 12: a switch that does nothing now keeps its true position, dimmed (its note says why)
      else if (x.c.kind === 'choice') x.input.querySelectorAll('button').forEach(function (bt) { var on = bt.getAttribute('data-v') === String(v); bt.classList.toggle('on', on); bt.setAttribute('aria-checked', on); });
    });
    if (f.resetB) {
      var differs = false;
      for (var key in f.defaults) if (f.meta[key] && f.meta[key].kind !== 'steps' && f.state[key] !== f.defaults[key]) differs = true;
      f.resetB.hidden = !differs || !f.restoredNote.hidden;
    }
    f.steps.forEach(function (s) {
      var k = f.state[s.c.name], n = s.c.captions.length;
      s.prev.disabled = k <= 0;
      var atEnd = k >= n - 1;
      if (s.atEnd !== atEnd) { s.atEnd = atEnd; s.next.innerHTML = atEnd ? ICON.again + '<span>Again</span>' : '<span>Next</span>' + ICON.next; s.next.setAttribute('aria-label', atEnd ? 'Back to the first step' : 'Next step'); s.next.classList.toggle('again', atEnd); }
      s.count.textContent = (k + 1) + ' / ' + n;
      s.dots.setAttribute('aria-valuenow', k + 1); s.dots.setAttribute('aria-valuemax', n);
      Array.prototype.forEach.call(s.dots.children, function (d, i) { d.classList.toggle('on', i === k); d.classList.toggle('done', i < k); });
      var html = noBox(richHTML(s.c.captions[k], sc), f.isStage && f._noDoors);
      if (s.lastHTML !== html) { s.cap.innerHTML = html; s.lastHTML = html; if (s.last !== k && !reduced) { s.cap.classList.remove('in'); void s.cap.offsetWidth; s.cap.classList.add('in'); } s.last = k; }
    });
    if (f.showEls) f.def.shows.forEach(function (s, i) {
      var v; try { v = format(X.evaluate(s.expr, sc), s.how); } catch (e) { v = '–'; X.noteFail('value', s.expr + ' (' + e.message + ')'); }
      if (f.showEls[i].textContent !== v) f.showEls[i].textContent = v;
    });
    // round 12: a play button whose frequencies cannot be read (or fall outside 20 to 8,000 Hz) is dimmed and listed for the checker
    f.inputs.forEach(function (x) {
      if (x.c.kind !== 'sound') return;
      var ok = false, sp = x.c.mode === 'speak';
      try { var v = [].concat(X.evaluate(x.c.expr, sc)); ok = sp ? v.join(' ').trim().length > 0 : v.some(function (h) { h = Number(h); return isFinite(h) && h >= 20 && h <= 8000; }); } catch (e) {}
      if (!ok) X.noteFail('value', 'sound ' + x.c.name + ' = ' + x.c.expr + (sp ? ' (no text to say)' : ' (no frequency from 20 to 8,000 Hz)'));
      if (x.input.disabled === ok) x.input.disabled = !ok;
    });
    if (f.capEl) { var ch = richHTML(f.def.opts.caption, sc); if (f.capEl._h !== ch) { f.capEl.innerHTML = ch; f.capEl._h = ch; } }
    f.codeEls.forEach(function (c) { lightCode(f, c, sc); });
    if (!f.draw) return;
    var W = Math.round(f.stage.clientWidth) || 600, Hh = Math.round(f.stage.clientHeight) || 280;
    if (!f.stage.clientWidth) return;            // folded away: drawn when it opens (a ResizeObserver watches)
    var d = drawOut(f, sc, W, Hh);
    if (!d) return;
    f.out = d.out; f.fig = d.fig;
    // round 18: a stage drawn with no doors (a phone stage that leaves them off) drops "(box N)" from its step text
    if (f.isStage) { var nd = !(d.out.doors || []).length && !printOn; if (f._noDoors !== nd) { var was = f._noDoors; f._noDoors = nd; if (was !== undefined || nd) schedule(); } }
    var key = f.def.controls.filter(function (c) { return /^(steps|toggle|choice)$/.test(c.kind); }).map(function (c) { return String(f.state[c.name]); }).join('|');
    var tw = f.isStage && f._key !== undefined && f._key !== key && !f.el.classList.contains('dragging');
    f._key = key;
    paint(f.svg, f.overlay, d.out, W, Hh, f, tw);
    if (f.isStage) { f._prevC = f._prevC || {}; markNew(f.svg, f.overlay, d.out, stepOuts(f, null, W, Hh, f._prevC), tw && !reduced); }
    if (f.isStage) {
      paintDoors(f.overlay, d.out);
      // round 19: with no boxes on this stage (a phone that leaves its doors off), "or tap a box" goes from the try line
      var noD = !(d.out.doors || []).length, mp = f.el.closest('.z-map') || f.el.parentNode;
      if (mp) Array.prototype.forEach.call(mp.querySelectorAll('.z-doorhint'), function (e) { e.hidden = noD; });
    }
    paintPicks(f, d.out);
    if (d.out.equal) f.svg.setAttribute('data-equal', (+d.out.equal).toFixed(2)); else f.svg.removeAttribute('data-equal');
  }
  // round 11: boxes drawn with click: { name: value } are buttons for the keyboard too (Tab, Enter), like doors. A
  // choice whose every option is such a box is not drawn a second time as a row of buttons under the picture.
  function paintPicks(f, out) {
    var host = f.overlay.parentNode; if (!host) return;
    var ks = (out.clicks || []).filter(function (k) { return k.click && typeof k.click === 'object' && !k.door; });
    f.inputs.forEach(function (x) {
      if (x.c.kind !== 'choice') return;
      var have = {}; ks.forEach(function (k) { if (x.c.name in k.click) have[String(k.click[x.c.name])] = 1; });
      x.w.classList.toggle('xp-dup', x.c.options.length > 1 && x.c.options.every(function (op) { return have[String(op.value)]; }));
    });
    var box = host.querySelector(':scope > .xp-picks');
    var sp = (out.clicks || []).filter(function (k) { return k.stepper; });
    ks = ks.concat(sp);
    var key = JSON.stringify(ks.map(function (k) { return [k.click || k.stepper.name, k.stepper ? f.state[k.stepper.name] : 0, Math.round(k.x), Math.round(k.y), Math.round(k.w), Math.round(k.h)]; }));
    if (box && box._k === key) { syncPicks(f, box); return; }
    if (!ks.length) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div'); box.className = 'xp-doors xp-picks'; host.appendChild(box);
      box.addEventListener('click', function (e) { var b = e.target.closest('.xp-door'); if (b && e.detail === 0 && b.hasAttribute('data-set')) f.set(JSON.parse(b.getAttribute('data-set'))); });
      box.addEventListener('keydown', function (e) {
        var b = e.target.closest('.xp-stepper'); if (!b) return;
        var d = /^(ArrowUp|ArrowRight|\+|=)$/.test(e.key) ? 1 : /^(ArrowDown|ArrowLeft|-)$/.test(e.key) ? -1 : 0; if (!d) return;
        e.preventDefault(); stepBy(f, JSON.parse(b.getAttribute('data-step')), d);
        var nm = b.getAttribute('data-name'); setTimeout(function () { var nb = box.querySelector('.xp-stepper[data-name="' + nm + '"]'); if (nb) nb.focus(); }, 0);
      });
    }
    box._k = key;
    // round 13: a box's keyboard button is named by the box's own words ("ser"), else by the choice it sets
    var nameOf = function (k) { if (k.label && String(k.label).trim()) return String(k.label).trim(); var n = Object.keys(k.click)[0], c = f.def.controls.filter(function (c) { return c.name === n; })[0], op = c && c.options ? c.options.filter(function (o) { return String(o.value) === String(k.click[n]); })[0] : null; return op ? String(op.label).replace(/<[^>]+>|\\\(|\\\)/g, '') : n + ' ' + k.click[n]; };
    box.innerHTML = ks.map(function (k) {
      if (k.stepper) { var sv = f.state[k.stepper.name], nm = (k.stepper.label || k.stepper.name) + ': ' + sv; return '<span class="xp-door xp-stepper" role="spinbutton" tabindex="0" data-name="' + escHTML(k.stepper.name) + '" data-step="' + escHTML(JSON.stringify(k.stepper)) + '" aria-label="' + escHTML(nm) + '" aria-valuenow="' + escHTML(String(sv)) + '"' + (k.stepper.min != null ? ' aria-valuemin="' + k.stepper.min + '"' : '') + (k.stepper.max != null ? ' aria-valuemax="' + k.stepper.max + '"' : '') + ' style="left:' + Math.round(k.x) + 'px;top:' + Math.round(k.y) + 'px;width:' + Math.round(k.w) + 'px;height:' + Math.round(k.h) + 'px"></span>'; }
      return '<button type="button" class="xp-door" data-set="' + escHTML(JSON.stringify(k.click)) + '" aria-label="' + escHTML(nameOf(k)) + '" style="left:' + Math.round(k.x) + 'px;top:' + Math.round(k.y) + 'px;width:' + Math.round(k.w) + 'px;height:' + Math.round(k.h) + 'px"></button>';
    }).join('');
    syncPicks(f, box);
  }
  function syncPicks(f, box) {
    Array.prototype.forEach.call(box.children, function (b) { if (!b.hasAttribute('data-set')) return; var s = JSON.parse(b.getAttribute('data-set')), on = Object.keys(s).every(function (n) { return String(f.state[n]) === String(s[n]); }); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  // Lit lines: find('text') → the number of the first line in this listing that holds the text.
  function lightCode(f, c, sc) {
    if (!c.hl) return;
    var find = function (t) { for (var i = 0; i < c.rows.length; i++) if (c.rows[i].text.indexOf(t) >= 0) return c.rows[i].n; f.misses[c.rel + ': ' + t] = 1; return -1; };
    var span = function (a, b) { var o = []; for (var n = a; n <= b; n++) o.push(n); return o; };
    var lines; try { lines = X.evaluate(c.hl, X.scope(sc, { find: find, span: span })); } catch (e) { lines = []; f.misses[c.rel + ': ' + e.message] = 1; }
    // null hides the listing: a code tour shows only the stop it is at
    c.box.hidden = lines === null;
    if (!Array.isArray(lines)) lines = lines == null || lines === false ? [] : [lines];
    lines = [].concat.apply([], lines);
    var key = lines.join(',');
    if (key !== c.last) {
      c.last = key; c.shown = false;
      var on1 = {};
      lines.forEach(function (n) { on1[n] = 1; });
      c.rows.forEach(function (r) { r.el.classList.toggle('on', !!on1[r.n]); });
      c.box.classList.toggle('dim', lines.length > 0);
    }
    // Keep the lit lines in view. Scroll inside the listing only, never the page. The place is
    // measured against the listing itself, and again when a folded figure first shows.
    if (c.shown || c.box.hidden) return;
    var lit = c.rows.filter(function (r) { return r.el.classList.contains('on'); });
    var pr = c.pre.getBoundingClientRect();
    if (!pr.height) return;
    c.shown = true;
    if (!lit.length) return;
    var a = lit[0].el.getBoundingClientRect(), b = lit[lit.length - 1].el.getBoundingClientRect();
    if (a.top >= pr.top + 4 && b.bottom <= pr.bottom - 4) return;
    var room = pr.height - (b.bottom - a.top);
    c.pre.scrollTop = Math.max(0, c.pre.scrollTop + (a.top - pr.top) - (room > 0 ? Math.min(room / 2, 60) : 4));
  }
  function paint(svg, overlay, out, W, Hh, f, tw) {
    var sizeSame = svg.getAttribute('width') === String(W) && svg.getAttribute('height') === String(Hh);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    svg.setAttribute('width', W); svg.setAttribute('height', Hh);
    var focusIdx = null;
    if (f) focusIdx = document.activeElement && document.activeElement.closest && svg.contains(document.activeElement) ? +document.activeElement.getAttribute('data-h') : (f.refocus !== undefined ? f.refocus : null);
    // the same picture again (a re-render for another reason) keeps the marks, so a move in progress finishes
    if (!(sizeSame && svg._src === out.svg)) {
      // round 18: the "carried over" and "new" marks are not part of a mark's look: cleared before the old picture is read
      Array.prototype.forEach.call(svg.querySelectorAll(':scope > [data-age]'), function (e) { e.removeAttribute('data-age'); e.removeAttribute('data-pulse'); });
      var before = tw && sizeSame && !reduced ? grab(svg) : null;
      if (svg._tw) { cancelAnimationFrame(svg._tw); svg._tw = null; }
      svg.innerHTML = out.svg; svg._src = out.svg;
      if (before) tween(svg, before, 420);
    }
    if (f && out.handles && out.handles.length) handleAria(f, svg, out);
    if (f && focusIdx !== null && !isNaN(focusIdx)) { var g = svg.querySelector('[data-h="' + focusIdx + '"]'); if (g) g.focus({ preventScroll: true }); }
    if (f) f.refocus = undefined;
    var html = labelsHTML(out.labels);
    if (overlay._h !== html || overlay._w !== W) {
      // round 9: while the marks move, the words move with them: a new or moved label fades in over the same
      // time as a new box (the first half of the move), and a label that is gone fades out (no words before shapes)
      var olds = before && overlay._w === W ? Array.prototype.slice.call(overlay.children).filter(function (e) { return !e.classList.contains('xp-lab-gone'); }) : null;
      var keyOf = function (e) { return e.textContent + '|' + Math.round(parseFloat(e.style.left) || 0) + '|' + Math.round(parseFloat(e.style.top) || 0); };
      var oldKeys = olds ? olds.map(keyOf) : null, oldRects = olds ? olds.map(function (o) { return o.getBoundingClientRect(); }) : null;
      overlay.innerHTML = html; overlay._h = html; overlay._w = W; settle(overlay, svg, W, Hh);
      if (olds) {
        // round 10: a label that keeps its words and only changes place slides there over the move (one copy, never
        // two); only words that are new fade in, and only words that are gone fade out
        // round 16: a step taken before the last move ended cancels that move's clean-up (it would clear this move's slides)
        (overlay._tm || []).forEach(clearTimeout); overlay._tm = [];
        var later = function (f, t) { overlay._tm.push(setTimeout(f, t)); };
        var LAB_MS = 210, MOVE_MS = 420, newKeys = {}, used = {}, slides = [];
        // round 16: the words follow the stage's plan (tween): the subject's label rides on top, a row-changer's
        // label fades out and back in after the subject lands, and the other bystanders' labels slide late
        var plan = svg._plan, inP = function (L, k) { return !!(plan && k !== null && plan[L].indexOf(k) >= 0); };
        // round 15: settle() marks a label that sits inside a shape (inshape); that mark is not part of its look here
        var bareCls = function (e) { return e.className.replace(/\s*\binshape\b/g, '').trim(); };
        var kids = Array.prototype.slice.call(overlay.children);
        kids.forEach(function (e) { newKeys[keyOf(e)] = 1; });
        oldKeys.forEach(function (k, i) { if (newKeys[k]) used[i] = 1; });
        kids.forEach(function (e) {
          if (oldKeys.indexOf(keyOf(e)) >= 0) return;
          // round 12: a box's own label never travels alone. Boxes do not move (one at a new place fades in), so
          // its label fades out and in with it ("$2,000" no longer glides 286px outside an empty box)
          var j = -1, dk = e.getAttribute('data-key');
          // round 14: a keyed box's label travels with its box
          if (inP('fade', dk) || inP('under', dk)) { e.style.transition = 'none'; e.style.opacity = '0'; e.setAttribute('data-fadein', '1'); e.setAttribute('data-late', '1'); return; }
          if (dk !== null && !window.XP_LABEL_FADE) olds.forEach(function (o, i) { if (j < 0 && !used[i] && o.getAttribute('data-key') === dk && o.textContent === e.textContent) j = i; });
          if (j < 0 && !window.XP_LABEL_FADE && !/\bxp-boxlab\b/.test(e.className)) olds.forEach(function (o, i) { if (j < 0 && !used[i] && o.textContent === e.textContent && bareCls(o) === bareCls(e)) j = i; });
          if (j >= 0) { used[j] = 1; var r = e.getBoundingClientRect(); slides.push({ e: e, o: oldRects[j], dx: oldRects[j].left + oldRects[j].width / 2 - r.left - r.width / 2, dy: oldRects[j].top + oldRects[j].height / 2 - r.top - r.height / 2 }); return; }   // round 16: centre to centre (a card that grows keeps its words centred on it)
          e.style.transition = 'none'; e.style.opacity = '0'; e.setAttribute('data-fadein', '1');
          // a box label whose words were in the old picture comes in after the old copy has gone: one copy at a time
          if (!window.XP_LABEL_FADE && /\bxp-boxlab\b/.test(e.className) && olds.some(function (o) { return o.textContent === e.textContent; })) e.setAttribute('data-wait', '1');
        });
        slides.forEach(function (m) { m.e.style.transition = 'none'; m.e.style.translate = m.dx.toFixed(1) + 'px ' + m.dy.toFixed(1) + 'px'; });
        olds.forEach(function (o, i) { if (used[i]) return; o.classList.add('xp-lab-gone'); o.style.pointerEvents = 'none'; o.style.transition = 'opacity ' + LAB_MS + 'ms linear'; overlay.appendChild(o); });
        void overlay.offsetWidth;
        // round 15: the label of the box that travels furthest rides on top with the card's ground under it; labels that
        // only close a gap wait until it has left their row (the same STAG as their boxes)
        var keyed = slides.filter(function (m) { return m.e.hasAttribute('data-key') && /\bxp-boxlab\b/.test(m.e.className); }).map(function (m) { m.d = Math.hypot(m.dx, m.dy); return m; });
        var farL = plan ? null : keyed.length > 1 ? keyed.reduce(function (a, b) { return b.d > a.d ? b : a; }) : null;
        var riders = plan ? keyed.filter(function (m) { return inP('subj', m.e.getAttribute('data-key')); }) : farL ? [farL] : [];
        var tail = plan ? plan.LATE : 0;
        // round 16: a rider whose card grows or shrinks (pile chip to bin row) grows with it, so its ground covers
        // the card's width all the way (the words it passes over never show through)
        riders.forEach(function (m) {
          m.e.classList.add('xp-travel');
          var w1 = parseFloat(m.e.style.width); if (!(w1 > 0) || Math.abs(m.o.width - w1) < 2) return;
          m.w1 = w1; m.e.style.translate = '0px 0px'; m.e.style.width = m.o.width + 'px';
          var r2 = m.e.getBoundingClientRect();
          m.e.style.translate = (m.o.left + m.o.width / 2 - r2.left - r2.width / 2).toFixed(1) + 'px ' + (m.o.top + m.o.height / 2 - r2.top - r2.height / 2).toFixed(1) + 'px';
        });
        if (riders.some(function (m) { return m.w1; })) void overlay.offsetWidth;
        if (riders.length) later(function () { riders.forEach(function (m) { m.e.classList.remove('xp-travel'); }); }, MOVE_MS + 40);
        slides.forEach(function (m) {
          if (plan) {
            var lateP = inP('late', m.e.getAttribute('data-key'));
            m.e.style.transition = 'translate ' + (lateP ? tail : MOVE_MS) + 'ms cubic-bezier(.455,.03,.515,.955)' + (lateP ? ' ' + MOVE_MS + 'ms' : '') + (m.w1 ? ', width ' + MOVE_MS + 'ms cubic-bezier(.455,.03,.515,.955)' : ''); m.e.style.translate = '0px 0px'; if (m.w1) m.e.style.width = m.w1 + 'px'; return;
          }
          var late = farL && m !== farL && m.d !== undefined && m.d < 0.6 * farL.d;
          m.e.style.transition = 'translate ' + (late ? MOVE_MS - STAG : MOVE_MS) + 'ms cubic-bezier(.455,.03,.515,.955)' + (late ? ' ' + STAG + 'ms' : ''); m.e.style.translate = '0px 0px';
        });
        // round 12: new words in the place of words that are going ("empty" → "row 0") wait until the old words are
        // gone, so the two never show on top of each other
        var goneR = olds.map(function (o, i) { return used[i] ? null : oldRects[i]; }).filter(Boolean);
        var onGone = function (e) { var r = e.getBoundingClientRect(); return goneR.some(function (g) { return r.left < g.right && g.left < r.right && r.top < g.bottom && g.top < r.bottom; }); };
        Array.prototype.forEach.call(overlay.children, function (e) { if (e.classList.contains('xp-lab-gone')) e.style.opacity = '0'; else if (e.hasAttribute('data-fadein')) { e.removeAttribute('data-fadein'); e.style.transition = e.hasAttribute('data-late') ? 'opacity ' + plan.FADE + 'ms linear ' + (MOVE_MS + tail) + 'ms' : 'opacity ' + LAB_MS + 'ms linear' + (onGone(e) || e.hasAttribute('data-wait') ? ' ' + LAB_MS + 'ms' : ''); e.removeAttribute('data-wait'); e.removeAttribute('data-late'); e.style.opacity = ''; } });
        later(function () { Array.prototype.forEach.call(overlay.querySelectorAll(':scope > .xp-lab-gone'), function (e) { e.remove(); }); }, LAB_MS + 40);
        later(function () { Array.prototype.forEach.call(overlay.children, function (e) { e.style.transition = ''; e.style.translate = ''; }); }, MOVE_MS + tail + (plan ? plan.FADE : 0) + 40);
      }
    }
  }
  /* ------------------------------------------------------------------ smooth changes on the stage */
  // When the stage moves to another step (or a copy to another idea), every mark that is in both
  // pictures travels from its old place to its new one, as itself. A mark is found by its name first
  // (its key:, its link:, a label's words), then as the same unchanged mark, then as the nearest mark of
  // its kind that is about its own size and within its own size of where it was, then (for a group of like
  // marks that all moved, such as a particle cloud) in drawing order when both pictures have as many left. Lighting or dimming a
  // mark never changes which mark it is. A mark with no match fades; marks never swap bodies. Boxes never travel: a box is the box at the same place,
  // and when it lights or dims its old look fades out under its new one. A path that only grows (or
  // shrinks) is drawn along its length. Marks that exist in only one picture fade in or out.
  var TW_ATTRS = ['points', 'd', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'opacity', 'transform'];
  var NUMS = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
  var isBox = function (e) { return e.tagName === 'rect' && /\bxp-box\b/.test(e.getAttribute('class') || ''); };
  var boxKey = function (e) { return Math.round(+e.getAttribute('x')) + ',' + Math.round(+e.getAttribute('y')) + ',' + Math.round(+e.getAttribute('width')) + ',' + Math.round(+e.getAttribute('height')); };
  var opOf = function (e) { var o = e.getAttribute('opacity'); return o === null ? 1 : +o; };
  // a mark's look and place, all of it: two marks with one signature are the same mark, wherever they sit in order
  var sigOf = function (e) { return TW_ATTRS.map(function (n) { return e.getAttribute(n) || ''; }).join('|') + '|' + e.textContent; };
  // a mark's kind is its shape (an ellipse, a line, a label), never its look: a cell that lights or turns
  // accent is still the cell
  var kindOf = function (e) { return e.tagName + '.' + (e.getAttribute('class') || '').split(/\s+/).filter(function (c) { return /^xp-/.test(c); }).sort().join('.'); };
  // its name: the writer's key:, its link:, or a label's own words
  var nameOf = function (e) { var k = e.getAttribute('data-key'); if (k !== null) return 'k:' + k; var l = e.getAttribute('data-link'); if (l) return 'l:' + l; if (e.tagName === 'text') { var t = e.textContent.trim(); if (t) return 't:' + t; } return null; };
  // where it sits and how big it is, from its own numbers (the picture may be hidden, so no getBBox)
  var geomOf = function (a) {
    var xs = [], ys = [], add = function (x, y) { if (isFinite(x) && isFinite(y)) { xs.push(x); ys.push(y); } }, n = function (k) { return parseFloat(a[k]); };
    if ('cx' in a) { var r = n('r') || 0; add(n('cx') - r, n('cy') - r); add(n('cx') + r, n('cy') + r); }
    if ('x1' in a) { add(n('x1'), n('y1')); add(n('x2'), n('y2')); }
    if ('width' in a) { add(n('x'), n('y')); add(n('x') + n('width'), n('y') + n('height')); }
    else if ('x' in a && !('x1' in a)) add(n('x'), n('y'));
    ['points', 'd'].forEach(function (k) { if (!(k in a)) return; var v = (a[k].match(NUMS) || []).map(Number); for (var i = 0; i + 1 < v.length; i += 2) add(v[i], v[i + 1]); });
    if (!xs.length) return null;
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  };
  var attrsOf = function (e) { var a = {}; TW_ATTRS.forEach(function (n) { if (e.hasAttribute(n)) a[n] = e.getAttribute(n); }); return a; };
  function grab(svg) {
    var m = {}, boxes = {};
    Array.prototype.forEach.call(svg.querySelectorAll('*'), function (e) {
      if (e.closest('g.xp-fading')) return;
      var top = e.parentNode === svg ? e.outerHTML : null;
      // round 14: a box with a key: is also found by its key, so a card can travel from a pile into a bin
      if (isBox(e)) { var be = { cls: e.getAttribute('class'), html: top, used: false, a: attrsOf(e), k: boxKey(e), key: e.getAttribute('data-key') }; boxes[boxKey(e)] = be; if (e.getAttribute('data-key') !== null) boxes['key:' + e.getAttribute('data-key')] = be; return; }
      var k = window.XP_LEGACY_TWEEN ? e.tagName + '.' + (e.getAttribute('class') || '') : kindOf(e), a = attrsOf(e);
      (m[k] = m[k] || []).push({ a: a, html: top, used: false, key: e.getAttribute('data-key'), name: nameOf(e), sig: sigOf(e), g: geomOf(a), look: e.getAttribute('class') || '' });
    });
    return { m: m, boxes: boxes };
  }
  // "M1,2 L3,4 …" → [[1,2],[3,4]] (null for any other path)
  function polyPts(d) { if (!/^M[\d.,\s-]+(?:\s*L[\d.,\s-]+)*$/.test(d)) return null; return d.split(/[ML]/).filter(function (x) { return x.trim(); }).map(function (x) { return x.trim().split(',').map(Number); }); }
  function prefixOf(a, b) { if (a.length > b.length) return false; for (var i = 0; i < a.length; i++) if (Math.abs(a[i][0] - b[i][0]) > 0.6 || Math.abs(a[i][1] - b[i][1]) > 0.6) return false; return true; }
  function partD(pts, L) {
    var d = 'M' + pts[0].join(','), run = 0;
    for (var i = 1; i < pts.length; i++) {
      var seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (run + seg >= L) { var t = seg ? (L - run) / seg : 0; return d + ' L' + (Math.round((pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t) * 10) / 10) + ',' + (Math.round((pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t) * 10) / 10); }
      run += seg; d += ' L' + pts[i].join(',');
    }
    return d;
  }
  function lenOf(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
  var STAG = 140;
  function tween(svg, before, ms) {
    if (svg._tw) cancelAnimationFrame(svg._tw);
    var old = svg.querySelector(':scope > g.xp-fading'); if (old) old.remove();
    var jobs = [], fades = [], grows = [], movers = [];
    var gone = document.createElementNS(NS, 'g'); gone.setAttribute('class', 'xp-fading');
    var fadeOut = function (html) { if (!html) return; var t = document.createElementNS(NS, 'g'); t.innerHTML = html; var e = t.firstElementChild; if (!e) return; gone.appendChild(e); fades.push({ e: e, from: opOf(e), to: 0 }); };
    var fadeIn = function (e) { if (e.parentNode !== svg) return; fades.push({ e: e, from: 0, to: opOf(e), had: e.getAttribute('opacity') }); e.setAttribute('opacity', 0); };
    // Which old mark is this new one? First a mark with the same key: (the writer's stable name), then a mark
    // that has not changed at all (a connector, an axis: it must not travel), then the next unpaired mark of
    // the same kind in order. Done in that order over the whole picture, so a mark added early in the list
    // does not shift every later mark onto its neighbour's place.
    var all = Array.prototype.filter.call(svg.querySelectorAll('*'), function (e) { return !isBox(e) && !e.closest('g.xp-fading'); });
    var match = new Map();
    var take = function (list, test) { for (var i = 0; i < list.length; i++) if (!list[i].used && test(list[i])) { list[i].used = true; return list[i]; } return null; };
    var legacy = !!window.XP_LEGACY_TWEEN;   // the round 6 matching (by order), kept only so the checker can prove it catches a swap
    var kind = legacy ? function (e) { return e.tagName + '.' + (e.getAttribute('class') || ''); } : kindOf;
    if (legacy) {
      all.forEach(function (e) { var key = e.getAttribute('data-key'), L = before.m[kind(e)]; if (key !== null && L) { var it = take(L, function (x) { return x.key === key; }); if (it) match.set(e, it); } });
      all.forEach(function (e) { if (match.has(e)) return; var L = before.m[kind(e)], sg = sigOf(e); if (L) { var it = take(L, function (x) { return x.key === null && x.sig === sg; }); if (it) match.set(e, it); } });
      all.forEach(function (e) { if (match.has(e) || e.getAttribute('data-key') !== null) return; var L = before.m[kind(e)]; if (L) { var it = take(L, function (x) { return x.key === null; }); if (it) match.set(e, it); } });
    } else {
      // 1. by name; 2. the same unchanged mark; 3. the nearest unnamed mark of its kind, if it stays about its
      // own size and moves no more than its own size; 4. a moved group of like marks, in drawing order.
      // Anything else fades out and in.
      all.forEach(function (e) { var nm = nameOf(e), L = before.m[kind(e)]; if (nm && L) { var it = take(L, function (x) { return x.name === nm; }); if (it) match.set(e, it); } });
      all.forEach(function (e) { if (match.has(e)) return; var L = before.m[kind(e)], sg = sigOf(e); if (L) { var it = take(L, function (x) { return x.sig === sg; }); if (it) match.set(e, it); } });
      // 3 and 4 run first among marks of the same look (so a faded copy left behind does not take the place of
      // the mark that moved on), then among marks of the same shape whose look changed (a cell that lights up)
      var near = function (same) {
        all.forEach(function (e) {
          if (match.has(e) || nameOf(e)) return;
          var L = before.m[kind(e)], g = geomOf(attrsOf(e)), lk = e.getAttribute('class') || ''; if (!L || !g) return;
          var best = null, bd = Infinity;
          L.forEach(function (x) {
            if (x.used || x.name || !x.g || (same && x.look !== lk)) return;
            var size = Math.max(g.w, g.h, x.g.w, x.g.h, 16), d = Math.hypot(x.g.cx - g.cx, x.g.cy - g.cy);
            var ratio = (Math.max(g.w, g.h, 1)) / Math.max(x.g.w, x.g.h, 1);
            if (d <= size && ratio > 0.6 && ratio < 1.67 && d < bd) { bd = d; best = x; }
          });
          if (best) { best.used = true; match.set(e, best); }
        });
      };
      // 4. a group of like marks that all moved (a cloud of particles, a row of bars): when as many are left
      // over in both pictures, they pair in drawing order and travel, if each stays about its size
      var group = function (same) {
        var left = new Map();
        all.forEach(function (e) { if (match.has(e) || nameOf(e)) return; var k = kind(e) + (same ? '|' + (e.getAttribute('class') || '') : ''); if (!left.has(k)) left.set(k, []); left.get(k).push(e); });
        left.forEach(function (es, k) {
          var L = (before.m[kind(es[0])] || []).filter(function (x) { return !x.used && !x.name && (!same || x.look === (es[0].getAttribute('class') || '')); });
          if (L.length !== es.length || es.length < 2) return;
          es.forEach(function (e, i) {
            var x = L[i], g = geomOf(attrsOf(e)), ratio = g && x.g ? Math.max(g.w, g.h, 1) / Math.max(x.g.w, x.g.h, 1) : 1;
            if (ratio > 0.5 && ratio < 2) { x.used = true; match.set(e, x); }
          });
        });
      };
      near(true); group(true); near(false); group(false);
    }
    var pair = function (k, e) { return match.get(e) || null; };
    Array.prototype.forEach.call(svg.querySelectorAll('*'), function (e) {
      if (isBox(e)) {
        // round 14: a keyed box that moved travels to its new place as itself (a sentence card into its bin); its
        // look changes at once (lit, dimmed), and its label slides with it
        var bkey = e.getAttribute('data-key'), kb = bkey !== null ? before.boxes['key:' + bkey] : null;
        if (kb && !kb.used && kb.k !== boxKey(e)) {
          kb.used = true;
          var dist = Math.hypot((+e.getAttribute('x') || 0) - (+kb.a.x || 0), (+e.getAttribute('y') || 0) - (+kb.a.y || 0));
          if (dist > 0) movers.push({ e: e, d: dist, kb: kb });
          ['x', 'y', 'width', 'height', 'opacity'].forEach(function (n) {
            var from = kb.a[n] === undefined ? (n === 'opacity' ? '1' : null) : kb.a[n], to = e.hasAttribute(n) ? e.getAttribute(n) : (n === 'opacity' ? '1' : null);
            if (from === null || to === null || from === to || !isFinite(+from) || !isFinite(+to)) return;
            jobs.push({ e: e, n: n, sk: ['', ''], f: [+from], t: [+to] });
          });
          return;
        }
        var ob = before.boxes[boxKey(e)];
        // round 18: a keyed box is only ever its own card: a new card drawn where another card was (the phone's pile
        // row) fades in, and the old card stays free to travel to its bin as itself, outline and words together
        if (ob && ob.key !== null && ob.key !== undefined && ob.key !== bkey) ob = null;
        if (!ob) fadeIn(e);
        else { ob.used = true; if (ob.cls !== e.getAttribute('class')) { fadeOut(ob.html); fadeIn(e); } }
        return;
      }
      var it = pair(null, e);
      if (!it) { fadeIn(e); return; }
      var a = it.a, swap = false;
      TW_ATTRS.forEach(function (n) {
        if (swap || !(n in a) || !e.hasAttribute(n)) return;
        var to = e.getAttribute(n), from = a[n]; if (to === from) return;
        var fn = from.match(NUMS) || [], tn = to.match(NUMS) || [];
        if (fn.length === tn.length && from.replace(NUMS, '#') === to.replace(NUMS, '#')) { jobs.push({ e: e, n: n, sk: to.split(NUMS), f: fn.map(Number), t: tn.map(Number) }); return; }
        if (n === 'd') { var pa = polyPts(from), pb = polyPts(to); if (pa && pb && (prefixOf(pa, pb) || prefixOf(pb, pa))) { var lng = pa.length > pb.length ? pa : pb; grows.push({ e: e, pts: lng, a: lenOf(pa), b: lenOf(pb), to: to }); return; } }
        swap = true;
      });
      if (swap && e.parentNode === svg) { fadeOut(it.html); fadeIn(e); }
    });
    for (var k in before.m) before.m[k].forEach(function (it) { if (!it.used) fadeOut(it.html); });
    var fadedB = [];
    for (var bk in before.boxes) if (!before.boxes[bk].used && fadedB.indexOf(before.boxes[bk]) < 0) { fadedB.push(before.boxes[bk]); fadeOut(before.boxes[bk].html); }
    if (gone.firstChild) svg.insertBefore(gone, svg.firstChild);
    // round 16: a stage move is about its subject: the keyed card whose container changes (pile to bin). The
    // subject is drawn on top and moves first, over the whole move. A bystander that must change rows fades out and
    // back in at its new place once the others have settled (it never slides across a row); every other bystander
    // settles after the subject lands. No card changed container: the card that travels furthest is the subject (the round 15 rule).
    var LATE = Math.round(ms * 0.6), FADE = Math.round(ms * 0.45), plan = null;
    if (movers.length) {
      var num = function (o, n) { return +(o[n] || 0); };
      var frames = Array.prototype.filter.call(svg.querySelectorAll(':scope > rect'), function (r) { return !movers.some(function (m) { return m.e === r; }); });
      var contOf = function (cx, cy, area) {
        var best = null, ba = Infinity;
        frames.forEach(function (r) { var x = +r.getAttribute('x') || 0, y = +r.getAttribute('y') || 0, w = +r.getAttribute('width') || 0, h = +r.getAttribute('height') || 0; if (w * h > area * 1.2 && cx >= x && cx <= x + w && cy >= y && cy <= y + h && w * h < ba) { ba = w * h; best = r; } });
        return best;
      };
      movers.forEach(function (m) {
        var a = m.kb.a, w = +m.e.getAttribute('width') || 0, h = +m.e.getAttribute('height') || 0;
        var ox = num(a, 'x') + num(a, 'width') / 2, oy = num(a, 'y') + num(a, 'height') / 2, nx = (+m.e.getAttribute('x') || 0) + w / 2, ny = (+m.e.getAttribute('y') || 0) + h / 2;
        m.moved = contOf(ox, oy, w * h) !== contOf(nx, ny, w * h); m.row = Math.abs(ny - oy) > Math.max(h, num(a, 'height')) / 2;
      });
      var subj = movers.filter(function (m) { return m.moved; });
      if (!subj.length) { if (movers.length < 2) subj = []; else subj = [movers.reduce(function (a, b) { return b.d > a.d ? b : a; })]; }
      if (subj.length) {
        plan = { subj: [], fade: [], late: [], under: [], ms: ms, LATE: LATE, FADE: FADE };
        // round 19: a card whose straight path crosses a card that stays put (a card already in the bin) travels
        // under it, and its words fade out at the start and back in on landing: it never covers the card it passes
        var still = Array.prototype.filter.call(svg.querySelectorAll(':scope > rect'), function (r) { return isBox(r) && !movers.some(function (m) { return m.e === r; }) && before.boxes[boxKey(r)] && !/\bclickable\b/.test(r.getAttribute('class') || ''); });
        var boxOf = function (o) { return { x: +(o.x || 0), y: +(o.y || 0), w: +(o.width || 0), h: +(o.height || 0) }; };
        // only on a narrow stage (a phone), where the bins stack and a card's path runs over the bin's cards; on a wide
        // stage the sorted card rides on top with its words (round 16)
        var narrow = (+svg.getAttribute('width') || 1e4) < 600;
        subj.forEach(function (m) {
          var A = boxOf(m.kb.a), B = boxOf(attrsOf(m.e)), sx0 = Math.min(A.x, B.x), sy0 = Math.min(A.y, B.y), sx1 = Math.max(A.x + A.w, B.x + B.w), sy1 = Math.max(A.y + A.h, B.y + B.h);
          var hit = still.filter(function (r) { var R = boxOf(attrsOf(r)); return R.w * R.h < A.w * A.h * 4 && R.x < sx1 - 2 && R.x + R.w > sx0 + 2 && R.y < sy1 - 2 && R.y + R.h > sy0 + 2 && !(R.y + R.h <= Math.min(A.y, B.y) + 2) && !(R.y >= Math.max(A.y + A.h, B.y + B.h) - 2); });
          if (hit.length && narrow) { svg.insertBefore(m.e, hit[0]); plan.under.push(m.e.getAttribute('data-key')); }
          else svg.appendChild(m.e);
          m.e.setAttribute('data-travel', '1'); plan.subj.push(m.e.getAttribute('data-key'));
        });
        movers.forEach(function (m) {
          if (subj.indexOf(m) >= 0) return;
          var key = m.e.getAttribute('data-key');
          if (m.row) {
            jobs = jobs.filter(function (j) { return j.e !== m.e; });
            fadeOut(m.kb.html); fades.push({ e: m.e, from: 0, to: opOf(m.e), had: m.e.getAttribute('opacity'), delay: ms + LATE, dur: FADE }); m.e.setAttribute('opacity', 0);
            plan.fade.push(key);
          } else { jobs.forEach(function (j) { if (j.e === m.e) { j.delay = ms; j.dur = LATE; } }); plan.late.push(key); }
        });
      }
    }
    svg._plan = plan;
    if (!jobs.length && !fades.length && !grows.length) { gone.remove(); return; }
    var t0 = performance.now(), end = ms;
    jobs.concat(fades).forEach(function (j) { if (j.delay) end = Math.max(end, j.delay + (j.dur || ms - j.delay)); });
    var step = function (t) {
      var p = Math.min(1, Math.max(0, (t - t0) / ms)), q = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      // a box lights in the first half of the move, so the eye goes to it at once
      var qf = Math.min(1, p * 2);
      jobs.forEach(function (j) {
        var qq = q;
        if (j.delay) { var pj = Math.min(1, Math.max(0, (t - t0 - j.delay) / (j.dur || ms - j.delay))); qq = pj < 0.5 ? 2 * pj * pj : 1 - Math.pow(-2 * pj + 2, 2) / 2; }
        var out = j.sk[0]; for (var i = 0; i < j.f.length; i++) out += (Math.round((j.f[i] + (j.t[i] - j.f[i]) * qq) * 100) / 100) + j.sk[i + 1]; j.e.setAttribute(j.n, out);
      });
      fades.forEach(function (j) { var qj = j.dur ? Math.min(1, Math.max(0, (t - t0 - j.delay) / j.dur)) : qf; j.e.setAttribute('opacity', Math.round((j.from + (j.to - j.from) * qj) * 1000) / 1000); });
      grows.forEach(function (j) { j.e.setAttribute('d', p >= 1 ? j.to : partD(j.pts, j.a + (j.b - j.a) * q)); });
      if (t - t0 < end) { svg._tw = requestAnimationFrame(step); return; }
      svg._tw = null;
      Array.prototype.forEach.call(svg.querySelectorAll('[data-travel]'), function (e) { e.removeAttribute('data-travel'); });
      fades.forEach(function (j) { if (j.to === 0) return; if (j.had === null) j.e.removeAttribute('opacity'); else j.e.setAttribute('opacity', j.had); });
      gone.remove();
    };
    step(t0);
  }
  // Doors on the stage are also buttons for the keyboard: Tab reaches each one, Enter opens its idea.
  function paintDoors(overlay, out) {
    var host = overlay.parentNode; if (!host) return;
    var box = host.querySelector(':scope > .xp-doors');
    var key = JSON.stringify((out.doors || []).map(function (d) { return [d.door, Math.round(d.x), Math.round(d.y), Math.round(d.w), Math.round(d.h)]; }));
    if (box && box._k === key) return;
    if (!box) {
      box = document.createElement('div'); box.className = 'xp-doors'; host.appendChild(box);
      box.addEventListener('keydown', function (e) {
        var b = e.target.closest('.xp-door'); if (!b || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault(); if (window.ZOOM && window.ZOOM.openIdea) window.ZOOM.openIdea(b.getAttribute('data-door'), 2, true);
      });
      box.addEventListener('click', function (e) { var b = e.target.closest('.xp-door'); if (b && e.detail === 0 && window.ZOOM) window.ZOOM.openIdea(b.getAttribute('data-door'), 2, true); });
    }
    box._k = key;
    box.innerHTML = (out.doors || []).map(function (d) {
      return '<button type="button" class="xp-door" data-door="' + escHTML(d.door) + '" aria-label="Open the idea: ' + escHTML(d.label) + '" style="left:' + Math.round(d.x) + 'px;top:' + Math.round(d.y) + 'px;width:' + Math.round(d.w) + 'px;height:' + Math.round(d.h) + 'px"></button>';
    }).join('');
  }
  // round 19: what is new at this step comes from the two steps' final drawings, matched mark by mark, never from the
  // marks on screen while they move (so normal and reduced motion agree). A mark that is added, moved, redrawn, newly
  // lit or lit another color is new: full color, and it pulses once when the reader moves to the step (not with
  // reduced motion). A mark the step before drew the same is carried over and fades. A mark that only lost its light
  // is back to its plain look and stays plain (it is not new). The ground never fades: a mark already muted, a mark
  // every step draws the same (the scene: a pitch, a frame, a plain syllable), a big fill behind the rest. Doors,
  // buttons, handles and placeholders keep their own look. Paper never dims.
  var TINTS = /\b(accent|warn|good|alt|bad)\b/;
  var tintOf = function (cls) { return (String(cls || '').match(TINTS) || [])[1] || ''; };
  var clsOf = function (h) { return (String(h).match(/^<\w+[^>]*?\sclass="([^"]*)"/) || [, ''])[1]; };
  // a mark with its light taken off: the same mark, lit or plain
  var identOf = function (h) { return String(h).replace(/^(<\w+[^>]*?\sclass=")([^"]*)"/, function (m, a, c) { return a + c.replace(/\b(accent|warn|good|alt|bad|on)\b/g, '').replace(/\s+/g, ' ').trim() + '"'; }).replace(/^(<\w+[^>]*?)\sdata-fill="tint"/, '$1 data-fill="bg"'); };
  var labIdent = function (l) { return String(l.html) + '|' + Math.round(l.x) + '|' + Math.round(l.y) + '|' + String(l.cls).replace(/\b(accent|warn|good|alt|bad|on)\b/g, '').replace(/\s+/g, ' ').trim(); };
  var labSig = function (l) { return String(l.html) + '|' + Math.round(l.x) + '|' + Math.round(l.y) + '|' + l.cls; };
  function marksOf(out) {
    if (out._marks) return out._marks;
    var t = document.createElementNS(NS, 'svg'); t.innerHTML = out.svg;
    out._marks = Array.prototype.filter.call(t.children, function (e) { return e.tagName !== 'defs'; }).map(function (e) { return { h: e.outerHTML, e: e }; });
    return out._marks;
  }
  // the stage drawn at every step, at this size and with every other setting as it is now (drawn when first asked)
  function stepOuts(f, patch, W, Hh, cache) {
    var step = f.steps[0]; if (!step) return null;
    var nm = step.c.name, n = (step.c.captions || []).length, k = patch && nm in patch ? patch[nm] : f.state[nm];
    if (!(n > 1)) return null;
    var st = Object.assign({}, f.state); delete st[nm];
    var pt = Object.assign({}, patch || {}); delete pt[nm];
    var ck = JSON.stringify(pt) + '|' + JSON.stringify(st) + '|' + W + 'x' + Hh + '|' + (DOCV.here || '');
    if (cache._ck !== ck) { cache._ck = ck; cache.outs = {}; cache.all = null; }
    var get = function (i) {
      if (i in cache.outs) return cache.outs[i];
      var out = null;
      try {
        var p = Object.assign({}, patch || {}); p[nm] = i;
        var d = derive(f, p), sc = X.scope(spaces(f), { doc: DOCV }, d.state, d.derived, setFor(d, noop));
        var fig = makeFig(W, Hh, sc); fig.copy = !!patch;
        X.run(f.draw.code, X.scope(sc, { fig: fig })); out = fig._out();
      } catch (e) { out = null; }
      cache.outs[i] = out; return out;
    };
    // what every step draws the same (the scene), and which plain marks some step lights
    var all = function () {
      if (cache.all) return cache.all;
      var every = null, everyL = null, lit = {}, litL = {};
      for (var i = 0; i < n; i++) {
        var o = get(i); if (!o) return (cache.all = { every: {}, everyL: {}, lit: {}, litL: {} });
        var here = {}, hereL = {};
        marksOf(o).forEach(function (m) { here[m.h] = 1; if (tintOf(clsOf(m.h))) lit[identOf(m.h)] = 1; });
        (o.labels || []).forEach(function (l) { hereL[labSig(l)] = 1; if (tintOf(l.cls)) litL[labIdent(l)] = 1; });
        if (every === null) { every = here; everyL = hereL; }
        else { Object.keys(every).forEach(function (h) { if (!here[h]) delete every[h]; }); Object.keys(everyL).forEach(function (h) { if (!hereL[h]) delete everyL[h]; }); }
      }
      return (cache.all = { every: every || {}, everyL: everyL || {}, lit: lit, litL: litL });
    };
    return { k: k, n: n, get: get, all: all };
  }
  // 'new', 'old' (carried over: fades) or '' (stays as it is: the ground, or a mark back to its plain look)
  function ageOf(h, how, plainIdent, all, isLab) {
    if (how === 'new') return 'new';
    if (how === 'rest') return '';
    var A = all();
    if (isLab ? A.everyL[h] : A.every[h]) return '';
    if (!tintOf(isLab ? h.split('|').pop() : clsOf(h)) && (isLab ? A.litL : A.lit)[plainIdent]) return '';
    return 'old';
  }
  function matchMarks(cur, pre, sig, ident, tint) {
    var ex = {}, id = {}, how = new Array(cur.length);
    pre.forEach(function (x) { var s = sig(x); ex[s] = (ex[s] || 0) + 1; });
    cur.forEach(function (x, i) { var s = sig(x); if (ex[s]) { ex[s]--; how[i] = 'kept'; } });
    // what is left of the step before, by the mark with its light taken off
    var left = {}; pre.forEach(function (x) { var s = sig(x); if (ex[s]) { ex[s]--; var k = ident(x); (left[k] = left[k] || []).push(x); } });
    cur.forEach(function (x, i) {
      if (how[i]) return;
      var L = left[ident(x)];
      if (L && L.length) { var p = L.shift(), tc = tint(x), tp = tint(p); how[i] = !tc && tp ? 'rest' : tc && tc !== tp ? 'new' : 'kept'; }
      else how[i] = 'new';
    });
    return how;
  }
  function markNew(svg, overlay, out, so, pulse) {
    var skip = function (e) { var c = e.getAttribute('class') || ''; return /\b(clickable|xp-handle|xp-ph|xp-hcopy)\b/.test(c); };
    var kids = Array.prototype.filter.call(svg.children, function (e) { return e.tagName !== 'defs' && !(e.tagName === 'g' && /\bxp-fading\b/.test(e.getAttribute('class') || '')); });
    kids.forEach(function (e) { e.removeAttribute('data-age'); var p0 = e.getAttribute('data-pulse'); if (p0) e._p0 = 1; e.removeAttribute('data-pulse'); });
    var labs = Array.prototype.filter.call(overlay.children, function (e) { return !e.classList.contains('xp-lab-gone'); });
    labs.forEach(function (e) { e.removeAttribute('data-age'); });
    svg.classList.remove('xp-has-new');
    var prev = so && so.k > 0 ? so.get(so.k - 1) : null;
    if (!prev || printOn) return;
    var cur = marksOf(out), pre = marksOf(prev);
    if (cur.length !== kids.length) return;   // the picture on screen is not this drawing: mark nothing
    // the round 18 way (the marks as they stand mid-move), kept only so the proof can show its audit catches it
    if (window.XP_LEGACY_DIM) cur = kids.map(function (e) { return { h: e.outerHTML, e: e }; });
    var hs = function (m) { return m.h; }, tintM = function (m) { return tintOf(clsOf(m.h)); };
    var how = matchMarks(cur, pre, hs, function (m) { return identOf(m.h); }, tintM);
    var area = (+svg.getAttribute('width') || 1) * (+svg.getAttribute('height') || 1), anyNew = false;
    cur.forEach(function (m, i) {
      var e = kids[i], c = clsOf(m.h), p0 = e._p0; e._p0 = 0;
      if (skip(e)) return;
      // the ground: already muted or faint, or a big fill behind the rest
      var op = m.e.getAttribute('opacity');
      if (/\b(muted|dim)\b/.test(c) || (op !== null && +op < 0.7)) return;
      var fill = m.e.getAttribute('data-fill');
      if (fill && fill !== '0' && !/\bxp-box\b/.test(c)) { var g = geomOf(attrsOf(m.e)); if (g && g.w * g.h >= 0.35 * area) return; }
      var age = ageOf(m.h, how[i], identOf(m.h), so.all, false);
      // a mark the author drew faint (its own opacity under 1) does not fade again: faint times faded falls under 3:1
      if (age === 'old' && op !== null && +op < 1) return;
      if (!age) return;
      if (age === 'new') { e.setAttribute('data-age', 'new'); anyNew = true; if (pulse || p0) e.setAttribute('data-pulse', '1'); }
      else e.setAttribute('data-age', e.tagName === 'text' || e.querySelector('text') ? 'oldt' : 'old');
    });
    var L = out.labels || [];
    if (labs.length === L.length) {
      var lhow = matchMarks(L, prev.labels || [], labSig, labIdent, function (l) { return tintOf(l.cls); });
      L.forEach(function (l, i) {
        var e = labs[i]; if (/\bxp-boxlab\b/.test(l.cls) && /class="n"/.test(String(l.html))) return;
        if (/\b(muted|dim)\b/.test(l.cls)) return;
        var age = ageOf(labSig(l), lhow[i], labIdent(l), so.all, true);
        if (age) e.setAttribute('data-age', age);
      });
    }
    svg.classList.toggle('xp-has-new', anyNew);
  }
  function noBox(html, drop) { return drop ? String(html).replace(/\s*\((?:box|boxes)\s+\d+(?:\s*(?:,|and|to|–|-)\s*\d+)*\)/g, '') : html; }
  function drawOut(f, sc, W, Hh) {
    var fig = makeFig(W, Hh, sc);
    fig.paper = printOn;   // round 12: a live figure printed as it stands draws no doors and no placeholder
    try { X.run(f.draw.code, X.scope(sc, { fig: fig })); }
    catch (e) { f.errEl.hidden = false; f.errEl.textContent = 'This figure hit an error (' + e.message + '). Try another setting; the text still explains the idea.'; console.warn('figure ' + f.id + ': ' + e.message); return null; }
    return { out: fig._out(), fig: fig };
  }
  function labelsHTML(labels) {
    return labels.map(function (l) {
      var tx = l.anchor === 'middle' ? '-50%' : l.anchor === 'end' ? '-100%' : '0';
      var ty = l.base === 'middle' ? '-50%' : l.base === 'bottom' ? '-100%' : '0';
      return '<div class="' + l.cls + '"' + (l.fixed ? ' data-fixed="1"' : '') + (l.link ? ' data-link="' + l.link + '"' : '') + (l.key !== undefined && l.key !== null ? ' data-key="' + escHTML(String(l.key)) + '"' : '') + ' style="left:' + Math.round(l.x) + 'px;top:' + Math.round(l.y) + 'px;transform:translate(' + tx + ',' + ty + ')' + (l.width ? ';width:' + Math.round(l.width) + 'px' : '') + '"' + (l.bh ? ' data-bh="' + Math.round(l.bh) + '"' : '') + (l.ax !== undefined && isFinite(l.ax) ? ' data-ax="' + Math.round(l.ax) + '" data-ay="' + Math.round(l.ay) + '"' : '') + '>' + l.html + '</div>';
    }).join('');
  }
  // Labels never sit on each other or on a dot, and never leave the stage: a movable label that
  // overlaps something is nudged up or down (a few tries), then pulled back inside the edges.
  function settle(overlay, svg, W, Hh) {
    var base = overlay.getBoundingClientRect();
    var rect = function (el) { var r = el.getBoundingClientRect(); return { l: r.left - base.left, t: r.top - base.top, r: r.right - base.left, b: r.bottom - base.top }; };
    var hit = function (a, b) { return a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1; };
    var fixed = [];
    Array.prototype.forEach.call(svg.querySelectorAll('.xp-tick:not(.xp-gridn), .xp-handle .knob, circle[data-fill="1"], .xp-pose, rect.xp-shape[data-fill="1"]'), function (e) { var q = rect(e); q.mark = 1; fixed.push(q); });
    // lines, arrows, curves and box edges: points along each stroke, so a label is not laid across one
    var o0 = svg.getBoundingClientRect();
    // round 11: axis lines too, so a nudged label never lands on an axis (where it reads as the axis's name)
    Array.prototype.forEach.call(svg.querySelectorAll('line.xp-line, .xp-arrow line, path.xp-path, rect.xp-box, circle.xp-shape:not([data-fill="1"]), ellipse.xp-shape:not([data-fill="1"]), line.xp-axis'), function (e) {
      var len = 0; try { len = e.getTotalLength ? e.getTotalLength() : 0; } catch (er) { len = 0; }
      if (!len) return;
      var fading = !!e.closest('g.xp-fading');   // the old picture, on its way out mid-move
      var n = Math.min(160, Math.max(2, Math.round(len / 6))), m = e.getScreenCTM();
      for (var i = 0; i <= n; i++) {
        var q = e.getPointAtLength(len * i / n), X1 = m ? m.a * q.x + m.c * q.y + m.e : q.x, Y1 = m ? m.b * q.x + m.d * q.y + m.f : q.y;
        var x = X1 - base.left, y = Y1 - base.top; fixed.push({ l: x - 1, r: x + 1, t: y - 1, b: y + 1, fading: fading, mark: 1 });
      }
    });
    var labs = Array.prototype.slice.call(overlay.children);
    labs.filter(function (l) { return l.hasAttribute('data-fixed'); }).forEach(function (l) { fixed.push(rect(l)); });
    labs.filter(function (l) { return !l.hasAttribute('data-fixed'); }).forEach(function (l) {
      var r = rect(l), w = r.r - r.l;
      // inside the left and right edges first
      var shift = r.l < 2 ? 2 - r.l : (r.r > W - 2 ? W - 2 - r.r : 0);
      if (shift && w < W) { l.style.left = (parseFloat(l.style.left) + shift) + 'px'; r.l += shift; r.r += shift; }
      var h = r.b - r.t, top0 = parseFloat(l.style.top), tries = [0, h * 0.8, -h * 0.8, h * 1.6, -h * 1.6, h * 2.4, -h * 2.4];
      var onText = fixed.some(function (o) { return !o.mark && hit(r, o); });
      for (var i = 0; i < tries.length; i++) {
        var c = { l: r.l, r: r.r, t: r.t + tries[i], b: r.b + tries[i] };
        if (c.t < 0 || c.b > Hh) continue;
        // round 17: the author's anchor and dx/dy hold: a label moves only a little (within the drift limit). With no
        // free place that near, it stays where the author put it and says "no room", never off to another mark
        // (text on text is the one thing worse than a far label: then the old far places still count, marked as drift)
        if (Math.abs(tries[i]) > Math.max(20, h * 1.5) && !onText) continue;
        if (!fixed.some(function (o) { return hit(c, o); })) {
          if (tries[i]) l.style.top = (top0 + tries[i]) + 'px';
          // pushed far from the point it names: say so, so the checker can ask the writer to place it
          if (Math.abs(tries[i]) > Math.max(20, h * 1.5)) l.setAttribute('data-drift', Math.round(Math.abs(tries[i])));
          fixed.push(c); return;
        }
      }
      // no free place: at least keep it on the stage
      var dy = r.t < 0 ? -r.t : (r.b > Hh ? Hh - r.b : 0);
      if (dy) l.style.top = (top0 + dy) + 'px';
      // round 14: it now sits on a mark (a bar, a line): say so, so the checker can ask the writer for room
      var fr = { l: r.l, r: r.r, t: r.t + dy, b: r.b + dy };
      if (fixed.some(function (o) { return !o.fading && hit(fr, o); })) { l.setAttribute('data-crowded', '1'); l.setAttribute('data-noroom', '1'); } else l.removeAttribute('data-crowded');
      fixed.push(fr);
    });
    fitBoxLabels(overlay);
    // round 15: a label that sits wholly inside a filled or tinted shape (a matrix cell, a lane) needs no slab behind
    // it: the shape is its ground. The slab stays for labels over lines and open space.
    var grounds = Array.prototype.map.call(svg.querySelectorAll('rect[data-fill], circle[data-fill], ellipse[data-fill], polygon[data-fill], rect.xp-box[data-fill]'), function (e) { return rect(e); });
    labs.forEach(function (l) {
      if (!/\bxp-lab\b/.test(l.className)) return;
      var r = rect(l), inside = grounds.some(function (g) { return r.l >= g.l - 1 && r.r <= g.r + 1 && r.t >= g.t - 1 && r.b <= g.b + 1; });
      l.classList.toggle('inshape', inside);
    });
    // round 14: box names shrink after the test above (the rail's 11px fit), so a "crowded" flag is checked again
    // against the marks and the other labels as they now stand, and dropped when nothing is under the label
    var cr = labs.filter(function (l) { return l.hasAttribute('data-crowded'); });
    if (cr.length) {
      var marks = fixed.filter(function (o) { return o.mark && !o.fading; });
      cr.forEach(function (l) {
        var r = rect(l);
        var on = marks.some(function (o) { return hit(r, o); }) || labs.some(function (o) { return o !== l && !o.hidden && hit(r, rect(o)); });
        if (!on) l.removeAttribute('data-crowded');
      });
    }
  }
  // A box label that does not fit its box gets a smaller size (down to 80%), then loses its second line.
  // Box labels fit their box: the name may shrink a little, and the second line (sub) is dropped when the box
  // has no room for it, across or down (a 3px margin above and below, so no line touches an edge).
  // Every box in one picture uses one layout (number inline, or number on its own line) and one size.
  function fitBoxLabels(overlay) {
    var ls = Array.prototype.slice.call(overlay.querySelectorAll('.xp-boxlab[data-bh]')).filter(function (l) { return l.querySelector('.t'); });
    if (!ls.length) return;
    var over = function (l) { var t = l.querySelector('.t'), rg = document.createRange(); rg.selectNodeContents(t); var r = rg.getBoundingClientRect(), d = l.getBoundingClientRect(); return r.width > d.width + 1 || l.offsetHeight > +l.getAttribute('data-bh') - (l.classList.contains('two') ? 1 : 6); };
    var rail = !!(overlay.closest && overlay.closest('.z-mini-stage'));
    var ks = rail ? [1, 0.92, 0.84, 0.78, 0.72] : [1, 0.92, 0.84, 0.78];
    // one try: every label in the given layout, each at the largest size that fits; returns how many still spill
    var tryLayout = function (stack) {
      var fails = 0, kmin = 1;
      ls.forEach(function (l) {
        var s2 = l.querySelector('.s'); if (s2) s2.hidden = false;
        l.classList.toggle('stack', !!(stack && l.querySelector('.n')));
        var i = 0; l.style.setProperty('--k', ks[0]);
        while (over(l) && i < ks.length - 1) l.style.setProperty('--k', ks[++i]);
        if (ks[i] < kmin) kmin = ks[i];
        if (over(l)) fails++;
      });
      return { fails: fails, k: kmin };
    };
    // round 9: the layout and size are chosen per row of boxes (boxes whose centers line up), so one long name
    // stacks only its own row ("1 / Start" no longer stacks because "Taper week" in another row must)
    var all = ls, rows = [];
    all.forEach(function (l) { var r = l.getBoundingClientRect(), cy = r.top + r.height / 2, row = null; rows.forEach(function (w) { if (Math.abs(w.cy - cy) < 6) row = w; }); if (!row) rows.push(row = { cy: cy, ls: [] }); row.ls.push(l); });
    if (rail) rows = [{ ls: all }];   // the rail keeps one layout for the whole picture (round 8)
    rows.forEach(function (row) {
    ls = row.ls;
    var hasN = ls.some(function (l) { return l.querySelector('.n'); });
    var inl = tryLayout(false), stk = hasN ? tryLayout(true) : null;
    var useStack = stk && (stk.fails < inl.fails || (stk.fails === inl.fails && stk.k > inl.k));
    var best = useStack ? stk : inl;
    if (!useStack && stk) tryLayout(false);
    ls.forEach(function (l) {
      l.style.setProperty('--k', best.k);
      var s2 = l.querySelector('.s'); if (s2) { s2.hidden = false; s2.style.removeProperty('font-size'); }
      // round 10: the read mark after a door's name goes first when the name has no room for it (the green outline still says read)
      var okm = l.querySelector('.ok'); if (okm) { okm.hidden = false; if (s2) s2.hidden = true; if (over(l)) okm.hidden = true; if (s2) s2.hidden = false; }
      // round 10: the second line is 12.5px or more; one too wide for its box at that size steps down to 12px
      // (the round 8 floor) before it is dropped, and a line wider than its box never spills out of it
      var wide = function () { var rg = document.createRange(); rg.selectNodeContents(s2); return rg.getBoundingClientRect().width > l.getBoundingClientRect().width + 1; };
      if (s2 && wide()) s2.style.fontSize = '12px';
      if (s2 && (over(l) || wide())) s2.hidden = true;
      // round 9: the checker warns when a box loses its second line (key numbers can vanish with it)
      if (s2 && s2.hidden && s2.textContent.trim()) l.setAttribute('data-sub-dropped', s2.textContent.trim()); else l.removeAttribute('data-sub-dropped');
      if (best.k >= 1) l.style.removeProperty('--k');
      l.classList.remove('clip', 'two');
      // the rail: a name that does not fit on one line at 11px goes to two tight lines ("Bulk / rise"), and is cut only if that fails too
      // (a numbered name in a tall box first puts its number on a line of its own)
      if (rail) {
        var shrink = function () { var i = 0; l.style.setProperty('--k', ks[0]); while (over(l) && i < ks.length - 1) l.style.setProperty('--k', ks[++i]); };
        shrink();
        // a name a few pixels too wide may use the box's inner padding (2px a side) before it breaks onto two lines
        if (over(l) && parseFloat(l.style.width)) { var w0 = parseFloat(l.style.width); l.style.width = (w0 + 6) + 'px'; if (over(l)) l.style.width = w0 + 'px'; }
        if (over(l) && l.querySelector('.n') && !l.classList.contains('stack')) { l.classList.add('stack'); shrink(); if (over(l)) { l.classList.remove('stack'); shrink(); } }
        if (over(l)) { l.classList.add('two'); if (over(l)) { l.classList.remove('two'); l.classList.add('clip'); } }
        // the kept-together space ("Baker's %") gives way only when the name would be cut otherwise
        if (l.classList.contains('clip') && /\u00a0/.test(l.textContent)) {
          var tw = document.createTreeWalker(l, NodeFilter.SHOW_TEXT), tn; while ((tn = tw.nextNode())) tn.nodeValue = tn.nodeValue.replace(/\u00a0/g, ' ');
          l.classList.remove('clip'); l.classList.add('two'); if (over(l)) { l.classList.remove('two'); l.classList.add('clip'); }
        }
      }
    });
    });
    ls = all;
    // the rail: every numbered name in one picture uses one layout (round 8: "7 / Settings" beside "6 Trace" read as a
    // fault). When some stacked their number and others did not, stack them all if that leaves none cut.
    if (rail) {
      var numd = ls.filter(function (l) { return l.querySelector('.n'); });
      var nst = numd.filter(function (l) { return l.classList.contains('stack'); }).length;
      if (nst && nst < numd.length) {
        var before = numd.map(function (l) { return [l.className, l.style.getPropertyValue('--k')]; });
        numd.forEach(function (l) { l.classList.remove('clip', 'two'); l.classList.add('stack'); var i = 0; l.style.setProperty('--k', ks[0]); while (over(l) && i < ks.length - 1) l.style.setProperty('--k', ks[++i]); if (over(l)) l.classList.add('two'); });
        if (numd.some(function (l) { return over(l); })) numd.forEach(function (l, i) { l.className = before[i][0]; l.style.setProperty('--k', before[i][1]); });
      }
      // round 9: one size in a row ("7 Settings" was drawn smaller than "6 Trace" beside it): each row takes the
      // smallest size any of its names needed
      var rrows = [];
      ls.forEach(function (l) { var r = l.getBoundingClientRect(), cy = r.top + r.height / 2, row = null; rrows.forEach(function (w) { if (Math.abs(w.cy - cy) < 6) row = w; }); if (!row) rrows.push(row = { cy: cy, ls: [] }); row.ls.push(l); });
      rrows.forEach(function (w) {
        var kk = w.ls.map(function (l) { return parseFloat(l.style.getPropertyValue('--k')) || 1; }), km = Math.min.apply(null, kk);
        if (km < 1) w.ls.forEach(function (l) { l.style.setProperty('--k', km); });
      });
    }
  }

  /* ------------------------------------------------------------------ the stage: one picture for the whole doc */
  var stageFig = null, views = [], patches = {}, lastPatch = null;
  function parsePatch(spec) {
    var o = {};
    String(spec || '').split(/\s*;\s*/).forEach(function (a) {
      var m = a.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/); if (!m) return;
      o[m[1]] = /[A-Za-z_]\w*\.[A-Za-z_]/.test(m[2]) ? { expr: m[2] } : X.parseValue(m[2]);
    });
    return o;
  }
  function addView(host, getPatch, height, withCap) {
    var st = document.createElement('div'); st.className = 'xp-stage';
    st.style.setProperty('--h', height + 'px');
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'xp-svg'); svg.setAttribute('role', 'img');
    var overlay = document.createElement('div'); overlay.className = 'xp-overlay';
    st.appendChild(svg); st.appendChild(overlay); host.appendChild(st);
    var v = { host: host, stage: st, svg: svg, overlay: overlay, getPatch: getPatch, out: null, cap: null };
    if (withCap) { v.cap = document.createElement('figcaption'); v.cap.className = 'xp-viewcap'; host.appendChild(v.cap); }
    var local = wireClicks(stageFig, svg, function () { return v.out; });
    svg.addEventListener('click', function (e) { if (v.out && !commenting()) clickAt(stageFig, v.out, local(e)); });
    views.push(v);
    return v;
  }
  function renderView(v) {
    var f = stageFig;
    if (!f || !f.ok || !v.stage.clientWidth) return;
    var W = Math.round(v.stage.clientWidth), Hh = Math.round(v.stage.clientHeight) || 160;
    var patch = v.getPatch() || {}, clean = {};
    for (var k in patch) if (k in f.state) {
      var pv = patch[k];
      // a value may name another figure's value (stage="ph=2; sig=beam.sig"): the copy follows that figure
      if (pv && typeof pv === 'object' && pv.expr) { try { pv = X.evaluate(pv.expr, X.scope(spaces(f), { doc: DOCV })); } catch (e) { continue; } }
      clean[k] = clampTo(f, k, pv);
    }
    // the rail copy follows a value of the idea's own figure (stage="sig=beam.sig"): when that value moves,
    // the rail's frame pulses once, so the reader looks at it
    if (v.rail) {
      var ek = JSON.stringify(Object.keys(patch).filter(function (k) { return patch[k] && typeof patch[k] === 'object'; }).map(function (k) { return [k, clean[k]]; }));
      if (v._ek !== undefined && v._ek !== ek && ek !== '[]' && v._ekHere === DOCV.here && !reduced) { v.host.classList.remove('pulse'); void v.host.offsetWidth; v.host.classList.add('pulse'); }
      v._ek = ek; v._ekHere = DOCV.here;
    }
    var d;
    try { d = derive(f, clean); } catch (e) { return; }
    var sc = X.scope(spaces(f), { doc: DOCV }, d.state, d.derived, setFor(d, noop));
    var fig = makeFig(W, Hh, sc);
    fig.copy = true;                        // the draw code can leave things out of a copy (the doors, say)
    fig.rail = !!v.rail;                    // the small copy in the left rail: draw it plainer still
    try { X.run(f.draw.code, X.scope(sc, { fig: fig })); } catch (e) { return; }
    v.out = fig._out();
    v.out.handles = [];
    // the rail copy is small: only the box labels stay, plus any text drawn with { rail: true } (a lane's name)
    // round 8: a copy keeps its names. A short name in full-size text (a bar's row name, a place) stays too; small
    // notes, values and sentences drop. A doc can still drop one with { rail: false }.
    // round 16: the names a doc hid from the rail ({ rail: false }) are listed on the copy, so the checker can see them
    if (v.rail) { var hid = v.out.labels.filter(function (l) { return l.noRail; }).map(function (l) { return String(l.html || '').replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim(); }); try { v.svg.setAttribute('data-rail-hidden', JSON.stringify(hid)); } catch (e) {} }
    // round 17: rail-key: yes. A scene with many named marks (a pitch, a map) that cannot fit its names in the rail
    // copy shows a number at each name's place and a key under the copy ("1 keeper, 2 attacker"): every name stays
    var rkey = v.rail && /^(yes|true|1|on)$/i.test(String((f.def.opts || {})['rail-key'] || '').trim()), keyUsed = [];
    var plainT = function (h) { return String(h || '').replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim(); };
    if (rkey) {
      v._keyMap = {};
      v.out.labels = v.out.labels.map(function (l) {
        if (/xp-boxlab/.test(l.cls) || l.noRail || (/\bsmall\b/.test(l.cls) && l.rail !== true)) return l;
        var t = plainT(l.html);
        if (!/[A-Za-z]{2}/.test(t) || t.length > 24) return l;
        // round 18: letters, never numbers: sections and stage boxes are numbered, and "4" must not mean two things.
        // The key's marker takes the mark's color (warn, accent, alt…), so it reads as a legend.
        // round 19: lettered afresh at each step, in the order the names come, so the key runs a, b, c with no gap
        var n = v._keyMap[t] || (v._keyMap[t] = String.fromCharCode(97 + Object.keys(v._keyMap).length % 26));
        var tint = (String(l.cls).match(/\b(accent|warn|alt|good|bad|muted)\b/) || [])[1] || '';
        if (!keyUsed.some(function (k) { return k[0] === n; })) keyUsed.push([n, t, tint]);
        return Object.assign({}, l, { html: '<span class="xp-keyn" aria-label="' + escHTML(t) + '">' + n + '</span>', cls: l.cls.replace(/\bsmall\b/, '') + ' xp-keyed', rail: true });
      });
    }
    if (v.rail) {
      if (rkey && !v.key) { v.key = document.createElement('ol'); v.key.className = 'xp-railkey'; v.host.appendChild(v.key); }
      if (v.key) { keyUsed.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); var kh = keyUsed.map(function (k) { return '<li data-name="' + escHTML(k[1]) + '"><span class="n' + (k[2] ? ' ' + k[2] : '') + '">' + k[0] + '</span>' + escHTML(k[1]) + '</li>'; }).join(''); if (v.key._h !== kh) { v.key.innerHTML = kh; v.key._h = kh; } v.key.hidden = !keyUsed.length; }
    }
    // round 19: a timeline's years are its scale: the rail keeps the first and the last year label (a four-digit
    // number), so the bars still say when; the years between drop like other axis numbers
    var yrs = v.rail ? v.out.labels.filter(function (l) { return /^(1\d|20)\d\d$/.test(plainT(l.html)); }) : [];
    if (yrs.length > 1) { var byX = yrs.slice().sort(function (a, b) { return a.x - b.x; }); byX[0].rail = true; byX[byX.length - 1].rail = true; }
    if (v.rail) v.out.labels = v.out.labels.filter(function (l) {
      if (/xp-boxlab/.test(l.cls) || l.rail === true) return true;
      if (l.noRail || /\bsmall\b/.test(l.cls)) return false;
      var t = String(l.html || '').replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim();
      // round 15: a bold full-size label is the value the step is about (a node's distance, "4, true 3"): it stays
      if (/\bbold\b/.test(l.cls)) return t.length > 0 && t.length <= 20;
      return /[A-Za-z]/.test(t) && t.length <= 16 && t.split(/\s+/).length <= 2;
    });
    // and no axis numbers: at rail size they shrink into a smudge (the shape and the lit box are the point)
    if (v.rail) {
      // (an axis of years keeps its first and last tick, as above)
      var tk = v.out.svg.match(/<text class="xp-tick[^"]*"[^>]*>[\s\S]*?<\/text>/g) || [], yk = tk.filter(function (t) { return /^(1\d|20)\d\d$/.test(plainT(t)); });
      var keepT = yk.length > 1 ? [yk[0], yk[yk.length - 1]] : [];
      v.out.svg = v.out.svg.replace(/<text class="xp-tick[^"]*"[^>]*>[\s\S]*?<\/text>/g, function (t) { var i = keepT.indexOf(t); if (i >= 0) { keepT.splice(i, 1); return t; } return ''; });
    }
    var vkey = JSON.stringify(clean) + '|' + (f._key || '');
    var tw = v._k !== undefined && v._k !== vkey;
    v._k = vkey;
    paint(v.svg, v.overlay, v.out, W, Hh, null, tw);
    if (!v.rail) { v._prevC = v._prevC || {}; markNew(v.svg, v.overlay, v.out, stepOuts(f, clean, W, Hh, v._prevC), false); }
    // round 17: a named handle is a part of the scene (a player, a ball): the copy keeps its knob as a plain dot
    v.svg.querySelectorAll('.xp-handle').forEach(function (h) {
      var k = h.querySelector('.knob');
      if (h.classList.contains('named') && k) { var c = k.cloneNode(); c.setAttribute('class', 'xp-shape xp-hcopy ' + (h.getAttribute('class') || '').replace(/\b(xp-handle|named|ghost)\b/g, '').trim()); c.setAttribute('data-fill', '1'); h.parentNode.replaceChild(c, h); }
      else h.remove();
    });
    var step = f.steps[0];
    v.svg.setAttribute('aria-label', 'The scene' + (step ? ': ' + String(step.c.captions[d.state[step.c.name]] || '').replace(/[*`\\(){}]/g, '').slice(0, 120) : ''));
    if (v.cap && step) { var h = noBox(richHTML(step.c.captions[d.state[step.c.name]], sc), !(v.out.doors || []).length); if (v.cap._h !== h) { v.cap.innerHTML = h; v.cap._h = h; } }
  }
  function setupStage() {
    stageFig = figs.filter(function (f) { return f.ok && f.isStage && f.draw; })[0] || null;
    if (!stageFig) return;
    var o = stageFig.def.opts, h0 = parseInt(o.height, 10) || 280;
    var stripH = parseInt(o['strip-height'], 10) || Math.round(h0 * 0.6);
    stageFig.el.classList.add('is-stage');
    // the map's one-line how-to ("Press Next …") joins the stage under its title: no band of its own
    var mapEl = stageFig.el.closest('.z-map');
    if (mapEl) Array.prototype.forEach.call(mapEl.querySelectorAll(':scope > p'), function (p) {
      if (p.children.length !== 1 || p.firstElementChild.tagName !== 'EM' || p.textContent.trim() !== p.firstElementChild.textContent.trim()) return;
      if (!(stageFig.el.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
      p.className = 'xp-hint'; var t = stageFig.el.querySelector('.xp-title');
      if (t) t.parentNode.insertBefore(p, t.nextSibling); else stageFig.el.insertBefore(p, stageFig.el.firstChild);
    });
    // one still strip at the head of each idea that names what the stage shows for it and has no picture of its own
    var stepName = ((stageFig.def.controls || []).filter(function (c) { return c.kind === 'steps'; })[0] || {}).name;
    var secs = Array.prototype.slice.call(main.querySelectorAll('section.idea[data-stage]'));
    secs.forEach(function (sec) { patches[sec.getAttribute('data-idea')] = parsePatch(sec.getAttribute('data-stage')); });
    // a Tool idea that names no step shows the step of the first idea that needs it (never step 1 by default)
    if (stepName) secs.forEach(function (sec) {
      var id = sec.getAttribute('data-idea'), p = patches[id];
      if (p[stepName] !== undefined) return;
      var user = secs.filter(function (o) { return o !== sec && (' ' + (o.getAttribute('data-needs') || '') + ' ').indexOf(' ' + id + ' ') >= 0 && patches[o.getAttribute('data-idea')][stepName] !== undefined; })[0];
      if (user) { p[stepName] = patches[user.getAttribute('data-idea')][stepName]; sec.setAttribute('data-stage-from', user.getAttribute('data-idea')); }
    });
    secs.forEach(function (sec) {
      var id = sec.getAttribute('data-idea'), body = sec.querySelector('.idea-body');
      if (!body) return;
      var host = document.createElement('figure'); host.className = 'xp-strip t-ui';
      // an idea with a picture of its own (a figure, a drawing, a diagram) in its open text shows that, not
      // the stage again; the copy is still built (hidden) so the checker can hold every step against the stage
      if (Array.prototype.some.call(body.querySelectorAll('figure.xp, svg, .mermaid, img'), function (e) { return !e.closest('.z-deep, details, .t-check, .xp-strip, .katex, .katex-display, .z-code, .t-ui, button'); })) { host.classList.add('own'); sec.setAttribute('data-own-fig', ''); }
      body.insertBefore(host, body.firstChild);
      addView(host, function () { return patches[id]; }, stripH, true);
    });
    // on a wide screen, one copy pinned in the left rail follows the idea being read
    var mini = document.querySelector('.z-mini');
    if (mini) {
      var mh = document.createElement('div'); mh.className = 'z-mini-stage';
      mini.insertBefore(mh, mini.firstChild);
      // an idea with no stage= shows the stage as it is, never the last idea's picture
      var rv = addView(mh, function () { if (DOCV.here) lastPatch = patches[DOCV.here] || {}; return lastPatch; }, Math.round(stripH * 0.9), false);
      rv.rail = true;
      document.documentElement.classList.add('z-has-stage');
    }
    // The reader drives the stage: it opens still on step 1 and moves only on Next, the scrubber, a door
    // or the arrow keys. "play: once" in older docs is read and ignored. The one cue: when the stage first
    // comes into view, its Next button pulses once (not with reduced motion).
    var step = stageFig.steps[0];
    if (step && !reduced && window.IntersectionObserver) {
      var io = new IntersectionObserver(function (es) {
        if (!es.some(function (e) { return e.isIntersecting; })) return;
        io.disconnect(); step.next.classList.add('cue');
        setTimeout(function () { step.next.classList.remove('cue'); }, 1600);
      }, { threshold: 0.6 });
      io.observe(stageFig.el);
    }
  }

  /* ------------------------------------------------------------------ hover links (mouse) and taps (phone) */
  function lightLink(name, on) {
    main.querySelectorAll('.xl-' + name).forEach(function (el) { el.classList.toggle('lit', on); });
    main.classList.toggle('xl-active', on);
    // only a figure that holds the named part dims its other marks; every other figure stays as it is
    main.querySelectorAll('figure.xp').forEach(function (fg) { fg.classList.toggle('xl-has', on && !!fg.querySelector('.xp-svg .xl-' + name)); });
  }
  function linkOf(t) {
    var el = t && t.closest && t.closest('[data-link], [class*="xl-"]');
    if (!el) return null;
    var d = el.getAttribute('data-link'); if (d) return d;
    var m = (el.getAttribute('class') || '').match(/(?:^|\s)xl-([A-Za-z][\w-]*)/); return m ? m[1] : null;
  }
  var lastTouch = 0;
  main.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') lastTouch = Date.now(); }, true);
  var touched = function () { return Date.now() - lastTouch < 900; };
  main.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch' || touched()) return;
    var n = linkOf(e.target);
    if (n === hoverLink) return;
    if (hoverLink) lightLink(hoverLink, false);
    hoverLink = n; if (n) lightLink(n, true);
  });
  main.addEventListener('pointerleave', function (e) { if (e.pointerType === 'touch' || touched()) return; if (hoverLink) lightLink(hoverLink, false); hoverLink = null; });
  // On a phone a tap lights a linked word, symbol or figure part until the next tap elsewhere.
  main.addEventListener('click', function (e) {
    if (!touched()) return;
    var n = linkOf(e.target);
    if (hoverLink) lightLink(hoverLink, false);
    hoverLink = n && n !== hoverLink ? n : null;
    if (hoverLink) lightLink(hoverLink, true);
  });
  main.addEventListener('focusin', function (e) { if (touched()) return; var n = linkOf(e.target); if (n) { if (hoverLink) lightLink(hoverLink, false); hoverLink = n; lightLink(n, true); } });

  // round 12: a sentence that asks the reader to use a control is marked by the writer, {try: …} (doc text and
  // figure captions alike); the kit no longer guesses from words, so "Drag barely changes the beat" stays on paper.

  /* ------------------------------------------------------------------ still frames (plain view, print) */
  // A figure with steps shows one still picture per step, each with its caption, so it reads on paper.
  // round 18: a figure's "--- print" notes print under its picture (and its printed frames), never above them
  function printLast(f) { var pr = f.el && f.el.querySelector(':scope > .xp-print'); if (pr && pr !== f.el.lastElementChild) { var tail = pr.nextElementSibling; while (tail && tail.tagName === 'SCRIPT') tail = tail.nextElementSibling; if (tail) f.el.appendChild(pr); } }
  function frames(f) {
    var old = f.el.querySelector('.xp-frames'); if (old) old.remove();
    if (framesOn && f.ok && f.draw && !f.steps.length && !f.isStage) return choiceFrames(f);
    if (!framesOn || !f.ok || !f.draw || !f.steps.length) return;
    var s = f.steps[0], name = s.c.name;
    var W = Math.round(f.stage.clientWidth) || 600, Hh = Math.round(f.stage.clientHeight) || 280;
    // on paper the column is narrower than the screen: draw at a width every page fits (labels sit in pixels)
    // (beforeprint still has the screen's layout; once the print rules apply, the page's own column is measured,
    // so the printed stage fills the card's width)
    if (printOn) {
      var cs = getComputedStyle(f.el), inner = f.el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      // round 13: printing sets the paper column (html.z-print, at most 680px: it fits A4 and Letter), so the card's
      // inner width is the paper width; a frame is never wider than its card
      W = inner > 300 ? Math.min(Math.round(inner), 680) : Math.min(W, 620);
    }
    // the stage prints once, at the step the writer names (print-step: N) or else the step with the most
    // distinct parts (kinds of mark and different words; 48 arrows of one kind count once), with nothing lit.
    // Under it: that step's caption and its readout, then the other steps as a list (each idea's own strip
    // prints its step's picture at the head of the idea). data-vocab and data-shown let the checker test
    // that the caption under the picture names only what is on paper.
    if (f.isStage) {
      var unlit = function (h) { return h.replace(/class="([^"]*)"/g, function (m, c) { return 'class="' + c.split(/\s+/).filter(function (t) { return t !== 'on'; }).join(' ') + '"'; }); };
      // a part's name is a whole label as drawn ("shaded hill", "z*", "5 Hz: 0"), lower case
      var norm = function (h) { return String(h).replace(/<span class="n">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s.,:;]+|[\s.,:;]+$/g, ''); };
      var words = function (labs) { var w = {}; (labs || []).forEach(function (l) { var t = norm(/xp-boxlab/.test(l.cls) ? String(l.html).replace(/<span class="s">[\s\S]*?<\/span>/g, '') : l.html); if (t.length > 2) w[t] = 1; }); return w; };
      var drawn = [], vocab = {}, doorWords = {};
      var readerNames = [];
      Array.prototype.forEach.call(document.querySelectorAll('section[data-stage], h2[data-stage]'), function (sec) {
        (sec.getAttribute('data-stage') || '').split(/\s*;\s*/).forEach(function (a) { var m = a.match(/^\s*([A-Za-z_]\w*)\s*=\s*[A-Za-z_][\w-]*\.[A-Za-z_]\w*\s*$/); if (m && readerNames.indexOf(m[1]) < 0 && m[1] !== name) readerNames.push(m[1]); });
      });
      s.c.captions.forEach(function (cap, k) {
        var pk = {}; pk[name] = k;
        var dk; try { dk = derive(f, pk); } catch (e) { drawn.push(null); return; }
        var sck = X.scope(spaces(f), { doc: DOCV }, dk.state, dk.derived, setFor(dk, noop));
        var fgk = makeFig(W, Hh, sck); fgk.print = true; fgk.paper = true;
        try { X.run(f.draw.code, X.scope(sck, { fig: fgk })); } catch (e) { drawn.push(null); return; }
        var ok = fgk._out();
        (ok.doors || []).concat(ok.paperDoors || []).forEach(function (d) { doorWords[norm(d.label)] = 1; });
        var kinds = {}; (ok.svg.match(/<(path|line|rect|circle|ellipse|polygon|g|text)\b[^>]*>/g) || []).forEach(function (t) { var c = (t.match(/class="([^"]*)"/) || [, ''])[1].split(/\s+/).filter(function (x) { return !/^(on|accent|muted|dim|good|warn|alt|clickable|done)$/.test(x); }).join('.'); kinds[t.match(/^<(\w+)/)[1] + '.' + c] = 1; });
        var lw = words(ok.labels); for (var t in lw) vocab[t] = 1;
        // round 15: a step whose caption or labels change with a value the reader sets in another figure (a heading's
        // stage="sw=you.sw") says something about the reader ("your answers fit …"): paper has no reader, so print never
        // picks it by itself (print-step: N still can)
        var dep = false, same = null;
        if (readerNames.length) {
          var fp = {}; fp[name] = k;
          readerNames.forEach(function (rn) { var v = dk.state[rn]; fp[rn] = typeof v === 'boolean' ? !v : typeof v === 'number' ? v + 1 : String(v) + '~'; });
          try {
            var dk2 = derive(f, fp), sc2 = X.scope(spaces(f), { doc: DOCV }, dk2.state, dk2.derived, setFor(dk2, noop));
            var fg2 = makeFig(W, Hh, sc2); fg2.print = true; fg2.paper = true; X.run(f.draw.code, X.scope(sc2, { fig: fg2 }));
            var c1 = richHTML(cap, sck), c2 = richHTML(cap, sc2);
            dep = c2 !== c1 || JSON.stringify(words(fg2._out().labels)) !== JSON.stringify(lw);
            // round 16: the printed step list keeps only the caption's sentences that do not change with the reader
            if (c2 !== c1) { var sn = function (h) { return h.split(/(?<=[.!?])\s+(?=[A-Z<])/); }, b2 = sn(c2); same = sn(c1).filter(function (x) { return b2.indexOf(x) >= 0; }).join(' '); }
          } catch (e) { dep = false; }
        }
        drawn.push({ out: ok, sc: sck, n: Object.keys(kinds).length + Object.keys(lw).length, words: lw, ph: ok.placeholder, dep: dep, same: same });
      });
      var named = parseInt(f.def.opts['print-step'], 10), pick = -1;
      if (named >= 1 && named <= drawn.length && drawn[named - 1]) pick = named - 1;
      // a step that draws a placeholder (an empty area waiting for later steps) is never the printed one
      else drawn.forEach(function (d, k) { if (d && (pick < 0 || (drawn[pick].dep && !d.dep) || (d.dep === drawn[pick].dep && ((drawn[pick].ph && !d.ph) || (d.ph === drawn[pick].ph && d.n >= drawn[pick].n))))) pick = k; });
      if (pick < 0) return;
      var o0 = drawn[pick].out, sc0 = drawn[pick].sc;
      var lab0 = unlit(labelsHTML(o0.labels));
      var shows = f.def.shows.length ? '<dl class="xp-show">' + f.def.shows.map(function (sh) { var v; try { v = format(X.evaluate(sh.expr, sc0), sh.how); } catch (e) { v = '–'; } return '<div><dt>' + richHTML(sh.label, X.scope()) + '</dt><dd>' + escHTML(v) + '</dd></div>'; }).join('') + '</dl>' : '';
      var capOf = function (k) { var pk = {}; pk[name] = k; var dk; try { dk = derive(f, pk); } catch (e) { return ''; } return richHTML(s.c.captions[k], X.scope(spaces(f), { doc: DOCV }, dk.state, dk.derived, setFor(dk, noop))); };
      for (var dw in doorWords) delete vocab[dw];
      var bx = document.createElement('div'); bx.className = 'xp-frames one';
      bx.setAttribute('data-vocab', JSON.stringify(Object.keys(vocab))); bx.setAttribute('data-shown', JSON.stringify(Object.keys(drawn[pick].words))); bx.setAttribute('data-step', String(pick + 1));
      var rest = s.c.captions.map(function (c, k) { return k === pick ? '' : '<li value="' + (k + 1) + '">' + (drawn[k] && drawn[k].same !== null && drawn[k].same !== undefined ? drawn[k].same : capOf(k)) + '</li>'; }).join('');
      bx.innerHTML = '<div class="xp-frame"><div class="xp-stage" style="--h:' + Hh + 'px;width:' + W + 'px"><svg class="xp-svg" viewBox="0 0 ' + W + ' ' + Hh + '" width="' + W + '" height="' + Hh + '">' + unlit(o0.svg) + '</svg><div class="xp-overlay">' + lab0 + '</div></div>' +
        '<p class="xp-framecap"><span>' + (pick + 1) + '</span>' + capOf(pick) + '</p>' + shows + '</div>' +
        (rest ? '<p class="xp-framenote">The other steps:</p><ol class="xp-framelist">' + rest + '</ol>' : '');
      f.el.appendChild(bx); printLast(f);
      cropPaper(bx.querySelector('.xp-frame > .xp-stage'));
      return;
    }
    // frames go two to a row (paper and plain view), so a printed guide does not spend a page per step
    // round 11: a panel keeps the figure's own height: a drawing places its bands in pixels from the top and the
    // bottom (a number line over a strip), and a shorter panel laid one band on the other
    var two = W > 400 && (f.isStage || s.c.captions.length > 2);
    if (two) W = Math.floor((W - 18) / 2);
    var box = document.createElement('div'); box.className = 'xp-frames' + (two ? ' two' : '');
    s.c.captions.forEach(function (cap, k) {
      var patch = {}; patch[name] = k;
      var d; try { d = derive(f, patch); } catch (e) { return; }
      var sc = X.scope(spaces(f), { doc: DOCV }, d.state, d.derived, setFor(d, noop));
      var fig = makeFig(W, Hh, sc);
      fig.copy = true; fig.paper = true;
      try { X.run(f.draw.code, X.scope(sc, { fig: fig })); } catch (e) { return; }
      var out = fig._out();
      var fr = document.createElement('div'); fr.className = 'xp-frame';
      fr.innerHTML = '<div class="xp-stage" style="--h:' + Hh + 'px;width:' + W + 'px"><svg class="xp-svg" viewBox="0 0 ' + W + ' ' + Hh + '" width="' + W + '" height="' + Hh + '">' + out.svg + '</svg><div class="xp-overlay">' + labelsHTML(out.labels) + '</div></div><p class="xp-framecap"><span>' + (k + 1) + '</span>' + richHTML(cap, sc) + '</p>';
      box.appendChild(fr);
    });
    // round 18: two panels to a row are laid out as rows of two (blocks), not one grid: on paper a row never splits,
    // and the figure's title can stay with the first row (Chrome broke before a whole grid and left the title alone)
    if (two) { var frs = Array.prototype.slice.call(box.children); box.innerHTML = ''; box.classList.add('rows'); for (var ri = 0; ri < frs.length; ri += 2) { var row = document.createElement('div'); row.className = 'xp-frow'; row.appendChild(frs[ri]); if (frs[ri + 1]) row.appendChild(frs[ri + 1]); box.appendChild(row); } }
    f.el.appendChild(box); printLast(f);
    // round 11: the panels' labels are settled like the screen's (nudged off each other and off the marks)
    Array.prototype.forEach.call(box.querySelectorAll('.xp-frame > .xp-stage'), function (st) { try { if (st.getClientRects().length) settle(st.querySelector('.xp-overlay'), st.querySelector('svg'), st.clientWidth, st.clientHeight); } catch (e) {} });
  }
  // round 15: a small choice figure (one choice of 2 to 4 options, no steps) exists to show a contrast: paper prints one
  // panel per option, each with the option's name, its caption and its readout, two to a row. A figure whose
  // --- print section already says what paper shows keeps that instead.
  // a caption's sentences, split only outside {…} and {{…}} (an expression may hold a full stop)
  function capParts(src) {
    var out = [], cur = '', d = 0;
    for (var i = 0; i < src.length; i++) {
      var ch = src[i]; cur += ch;
      if (ch === '{') d++;
      else if (ch === '}') {
        d = Math.max(0, d - 1);
        // an expression that ends its own sentence ({{a ? 'One.' : 'Two.'}} Next…) ends one part
        if (!d && src[i - 1] === '}' && /^\s+[A-Z]/.test(src.slice(i + 1, i + 4)) && /[.!?]['"]\s*\}\}$/.test(cur.replace(/\s+$/, ''))) { out.push(cur.trim()); cur = ''; }
      }
      else if (!d && /[.!?]/.test(ch) && (i + 1 >= src.length || /\s/.test(src[i + 1]))) { if (cur.trim()) out.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function choiceFrames(f) {
    var chs = f.def.controls.filter(function (c) { return c.kind === 'choice'; });
    if (chs.length !== 1 || chs[0].options.length < 2 || chs[0].options.length > 4 || f.el.querySelector('.xp-print')) return;
    var c = chs[0];
    var W = Math.round(f.stage.clientWidth) || 600, Hh = Math.round(f.stage.clientHeight) || 280;
    if (printOn) { var cs = getComputedStyle(f.el), inner = f.el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); W = inner > 300 ? Math.min(Math.round(inner), 680) : Math.min(W, 620); }
    var two = W > 400;
    if (two) W = Math.floor((W - 18) / 2);
    var box = document.createElement('div'); box.className = 'xp-frames xp-choiceframes' + (two ? ' two' : '');
    // round 15: the caption prints once, under the panels; a panel carries only the caption sentences that change
    // with its option, so paper keeps every sentence and repeats none
    var parts = capParts(f.def.opts.caption || ''), common = parts.map(function () { return true; }), first = null;
    c.options.forEach(function (op) {
      var patch = {}, d0; patch[c.name] = op.value;
      try { d0 = derive(f, patch); } catch (e) { return; }
      var sc0 = X.scope(spaces(f), { doc: DOCV }, d0.state, d0.derived, setFor(d0, noop));
      var r = parts.map(function (pt) { try { return richHTML(pt, sc0); } catch (e) { return pt; } });
      if (!first) first = r; else r.forEach(function (h, j) { if (h !== first[j]) common[j] = false; });
    });
    c.options.forEach(function (op) {
      var patch = {}; patch[c.name] = op.value;
      var d; try { d = derive(f, patch); } catch (e) { return; }
      var sc = X.scope(spaces(f), { doc: DOCV }, d.state, d.derived, setFor(d, noop));
      var fig = makeFig(W, Hh, sc); fig.copy = true; fig.paper = true;
      try { X.run(f.draw.code, X.scope(sc, { fig: fig })); } catch (e) { return; }
      var out = fig._out();
      var shows = f.def.shows.length ? '<dl class="xp-show">' + f.def.shows.map(function (sh) { var v; try { v = format(X.evaluate(sh.expr, sc), sh.how); } catch (e) { v = '–'; } return '<div><dt>' + richHTML(sh.label, X.scope()) + '</dt><dd>' + escHTML(v) + '</dd></div>'; }).join('') + '</dl>' : '';
      var cap = parts.length ? ' ' + parts.map(function (pt, j) { return common[j] ? '' : richHTML(pt, sc); }).filter(Boolean).join(' ') : '';
      var fr = document.createElement('div'); fr.className = 'xp-frame';
      fr.innerHTML = '<div class="xp-stage" style="--h:' + Hh + 'px;width:' + W + 'px"><svg class="xp-svg" viewBox="0 0 ' + W + ' ' + Hh + '" width="' + W + '" height="' + Hh + '">' + out.svg + '</svg><div class="xp-overlay">' + labelsHTML(out.labels) + '</div></div><p class="xp-framecap"><strong>' + richHTML(op.label, sc) + '.</strong>' + cap + '</p>' + shows;
      box.appendChild(fr);
    });
    if (!box.children.length) return;
    if (first && common.some(Boolean)) { var cm = document.createElement('p'); cm.className = 'xp-framecap xp-choicecommon'; cm.innerHTML = first.filter(function (h, j) { return common[j]; }).join(' '); box.appendChild(cm); }
    f.el.appendChild(box); printLast(f);
    // round 18: a choice's panels that fit on part of a page never split on paper (a taller set may break between rows)
    try { if (box.getBoundingClientRect().height < 560) box.classList.add('xp-keep'); } catch (e) {}
    Array.prototype.forEach.call(box.querySelectorAll('.xp-frame > .xp-stage'), function (st) { try { if (st.getClientRects().length) settle(st.querySelector('.xp-overlay'), st.querySelector('svg'), st.clientWidth, st.clientHeight); } catch (e) {} });
  }
  // round 12: with its doors left off, the printed stage may have an empty band (where the doors were): the panel
  // is cut to what it draws, plus a margin, so paper shows no empty strip
  function cropPaper(st) {
    if (!st || !st.getClientRects().length) return;
    var svg = st.querySelector('svg'), ov = st.querySelector('.xp-overlay'); if (!svg) return;
    var H0 = st.clientHeight, top = Infinity, bot = -Infinity, sr = st.getBoundingClientRect();
    Array.prototype.forEach.call(svg.children, function (c) { var b; try { b = c.getBBox(); } catch (e) { return; } if (!b || (!b.width && !b.height)) return; top = Math.min(top, b.y); bot = Math.max(bot, b.y + b.height); });
    Array.prototype.forEach.call(ov ? ov.children : [], function (c) { var r = c.getBoundingClientRect(); if (!r.height) return; top = Math.min(top, r.top - sr.top); bot = Math.max(bot, r.bottom - sr.top); });
    if (!isFinite(top)) return;
    top = Math.max(0, Math.floor(top - 10)); bot = Math.min(H0, Math.ceil(bot + 10));
    if (H0 - (bot - top) < 28) return;
    var h = bot - top, W = svg.viewBox.baseVal.width;
    svg.setAttribute('viewBox', '0 ' + top + ' ' + W + ' ' + h); svg.setAttribute('height', h);
    st.style.setProperty('--h', h + 'px'); st.style.height = h + 'px';
    if (ov) { ov.style.top = -top + 'px'; ov.style.bottom = 'auto'; ov.style.height = H0 + 'px'; }
    st.setAttribute('data-cropped', top + ',' + h);
  }
  function setFrames(on) { framesOn = !!on; figs.forEach(frames); }

  /* ------------------------------------------------------------------ saved with a comment, and described to the model */
  // The settings the reader changed, per figure: saved with a question so the answer's numbers match.
  function snapshot() {
    var o = null;
    figs.forEach(function (f) {
      if (!f.ok) return;
      var diff = null;
      for (var k in f.state) if (f.state[k] !== f.defaults[k]) { diff = diff || {}; diff[k] = f.state[k]; }
      if (diff) { o = o || {}; o[f.id] = diff; }
    });
    return o;
  }
  function restore(snap) {
    if (!snap) return;
    for (var id in snap) {
      var f = byId[id]; if (!f || !f.ok) continue;
      reset(f);
      for (var k in snap[id]) if (k in f.state) f.state[k] = snap[id][k];
      f.touched = true;
      if (f.restoredNote) f.restoredNote.hidden = false;
    }
    schedule();
  }
  function describe(which) {
    var f = typeof which === 'string' ? byId[which] : figs.filter(function (x) { return x.el === which; })[0]; if (!f) return null;
    var lines = ['Interactive figure' + (f.def && f.def.opts.title ? ': ' + f.def.opts.title : '') + (f.isStage ? ' (the doc\'s stage: the same scene is shown again at each idea)' : '') + '.'];
    if (f.def) {
      var vals = f.def.controls.map(function (c) { return c.name + ' = ' + (c.kind === 'steps' ? (f.state[c.name] + 1) + ' of ' + c.captions.length + ' ("' + c.captions[f.state[c.name]] + '")' : JSON.stringify(f.state[c.name])); });
      if (vals.length) lines.push('The reader\'s current settings: ' + vals.join(', ') + '.');
      var sc = scopeOf(f), shown = f.def.shows.map(function (s) { var v; try { v = format(X.evaluate(s.expr, sc), s.how); } catch (e) { v = '?'; } return s.label + ' = ' + v; });
      if (shown.length) lines.push('It currently shows: ' + shown.join('; ') + '.');
    }
    lines.push('Its source:\n' + f.src);
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ start */
  function start() {
    readDoc();
    Array.prototype.forEach.call(main.querySelectorAll('figure.xp'), function (el, i) { build(el, i); });
    setupStage();

    update();
    var ro = new ResizeObserver(function () { schedule(); });
    figs.forEach(function (f) { if (f.stage) ro.observe(f.stage); f.codeEls && f.codeEls.forEach(function (c) { ro.observe(c.pre); }); });
    views.forEach(function (v) { ro.observe(v.stage); });
    document.addEventListener('z-doc', schedule);
    var mq = matchMedia('print');
    // round 13: the paper column is set first (the same class doc.js sets on beforeprint), so a print that starts
    // without beforeprint (a PDF made by a browser tool) still draws its frames at the paper's width
    var onPrint = function (on) { document.documentElement.classList.toggle('z-print', !!on); printOn = !!on; setFrames(on || document.documentElement.classList.contains('z-plain')); try { update(); } catch (e) {} };
    if (mq.addEventListener) mq.addEventListener('change', function (e) { onPrint(e.matches); });
    addEventListener('beforeprint', function () { onPrint(true); });
    addEventListener('afterprint', function () { onPrint(false); });
  }
  window.FIGS = { figs: figs, byId: byId, views: views, snapshot: snapshot, restore: restore, describe: describe, frames: setFrames, update: schedule,
    get stage() { return stageFig; },
    // for the checker and the proof: how many audio contexts were made (none before a tap) and how many sounds played
    audio: function () { return { made: AUDIO.made, plays: AUDIO.plays, playing: AUDIO.now ? AUDIO.now.hz.slice() : null }; },
    get: function (id) { var f = byId[id]; return f ? ns(f) : null; }, set: function (id, name, v) { var f = byId[id]; if (f) f.set(name, v); },
    // for the checker: find('text') calls that matched no line, per figure
    misses: function (id) { var f = byId[id]; return f ? Object.keys(f.misses) : []; } };
  start();
})();
