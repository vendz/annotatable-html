// Shared script for reference docs. Load it once, after the content.
// 1. Builds the section rail at the left edge from the h2 headings.
// 2. Renders math, when the page loads KaTeX in its <head> (the layout does it for docs with math).
//    It runs right away, before annotate.js, so comments anchored in math stay in place.
// 3. Adds a Copy button to code blocks.
// 4. Renders Mermaid diagrams with the ELK layout (aligned nodes, straight edges)
//    in the colors and fonts of doc.css. Mermaid loads only when the doc has a diagram.
(function () {
  var MERMAID = "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs";
  var ELK = "https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.2.3/dist/mermaid-layout-elk.esm.min.mjs";
  var main = document.querySelector("main") || document.body;

  /* ---------- section rail ---------- */
  var heads = Array.prototype.slice.call(main.querySelectorAll("h2"));
  if (heads.length >= 4) {
    var rail = document.createElement("nav");
    rail.className = "doc-rail";
    rail.setAttribute("aria-label", "Sections");
    var ticks = document.createElement("div");
    ticks.className = "ticks";
    ticks.setAttribute("aria-hidden", "true");
    var list = document.createElement("ol");
    var links = [], marks = [];
    heads.forEach(function (h, i) {
      if (!h.id) h.id = "s-" + (h.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || i);
      var mark = document.createElement("span");
      ticks.appendChild(mark); marks.push(mark);
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "#" + h.id; a.textContent = h.textContent.trim();
      li.appendChild(a); list.appendChild(li); links.push(a);
    });
    rail.appendChild(ticks); rail.appendChild(list);
    document.body.appendChild(rail);

    var current = -1, lockUntil = 0;
    var mark = function (idx) {
      if (idx === current) return;
      if (current >= 0) { marks[current].classList.remove("on"); links[current].classList.remove("on"); }
      marks[idx].classList.add("on"); links[idx].classList.add("on"); current = idx;
    };
    // A clicked section stays marked even when the page is too short to scroll it to the top.
    links.forEach(function (a, i) { a.addEventListener("click", function () { mark(i); lockUntil = Date.now() + 1000; }); });
    var update = function () {
      if (Date.now() < lockUntil) return;
      var y = innerHeight * 0.3, idx = 0;
      for (var i = 0; i < heads.length; i++) if (heads[i].getBoundingClientRect().top <= y) idx = i;
      mark(idx);
    };
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    update();
  }

  /* ---------- math ---------- */
  if (window.renderMathInElement) {
    window.renderMathInElement(main, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false }
      ],
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
      ignoredClasses: ["mermaid"],
      throwOnError: false
    });
  }

  /* ---------- copy buttons on code blocks ---------- */
  main.querySelectorAll("pre").forEach(function (pre) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "copy"; b.textContent = "Copy";
    b.addEventListener("click", function () {
      var text = (pre.querySelector("code") || pre).innerText;
      var done = function (label) { b.textContent = label; setTimeout(function () { b.textContent = "Copy"; }, 1200); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done("Select and copy"); });
      else done("Select and copy");
    });
    pre.classList.add("has-copy");
    pre.appendChild(b);
  });

  /* ---------- hand-drawn SVG figures ---------- */
  // Never draw them larger than their own drawing size; they still shrink on narrow screens.
  main.querySelectorAll("figure > svg").forEach(function (svg) {
    var w = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width;
    if (w && !svg.hasAttribute("width")) svg.style.maxWidth = "min(100%, " + Math.round(w) + "px)";
  });

  /* ---------- diagrams ---------- */
  var nodes = main.querySelectorAll(".mermaid");
  if (!nodes.length) return;

  var css = getComputedStyle(document.documentElement);
  var v = function (name) { return css.getPropertyValue(name).trim(); };
  var forced = document.documentElement.getAttribute("data-theme");
  var dark = forced ? forced === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;

  // A diagram a little wider than the column shrinks to fit. A much wider one keeps
  // its size and scrolls sideways, so its labels stay readable.
  var fit = function () {
    main.querySelectorAll(".mermaid svg").forEach(function (svg) {
      // Only the diagram itself. A drawing inside a label (KaTeX's square root) keeps its own size.
      if (svg.parentElement.closest("svg")) return;
      svg.style.maxWidth = "none";
      var natural = svg.viewBox.baseVal && svg.viewBox.baseVal.width;
      var room = svg.parentElement.clientWidth;
      if (natural && natural > room && room / natural >= 0.7) svg.style.width = room + "px";
      else if (natural) svg.style.width = natural + "px";
      svg.style.height = "auto";
    });
  };

  var load = function (url) { return import(url).then(function (m) { return m.default; }); };
  Promise.all([load(MERMAID), load(ELK)]).then(function (mods) {
    var mermaid = mods[0];
    mermaid.registerLayoutLoaders(mods[1]);
    var cfg = {
      startOnLoad: false,
      theme: "base",
      darkMode: dark,
      look: "classic",
      // Math in a label ("$$W_Q$$") is drawn by KaTeX, like the math in the text.
      // The layout loads KaTeX whenever the doc holds $$, diagram labels included.
      forceLegacyMathML: true,
      fontFamily: v("--sans"),
      elk: { nodePlacementStrategy: "NETWORK_SIMPLEX", mergeEdges: false, considerModelOrder: "NODES_AND_EDGES" },
      flowchart: { useMaxWidth: false, curve: "linear", padding: 12, nodeSpacing: 28, rankSpacing: 40, htmlLabels: true },
      sequence: { useMaxWidth: false, mirrorActors: false, actorMargin: 48 },
      themeVariables: {
        fontFamily: v("--sans"),
        fontSize: "14px",
        background: v("--bg"),
        primaryColor: v("--tint"),
        primaryTextColor: v("--ink"),
        primaryBorderColor: v("--muted"),
        secondaryColor: v("--tint"),
        tertiaryColor: v("--bg"),
        lineColor: v("--muted"),
        textColor: v("--ink"),
        clusterBkg: v("--bg"),
        clusterBorder: v("--rule"),
        edgeLabelBackground: v("--bg"),
        noteBkgColor: v("--tint"),
        noteBorderColor: v("--rule"),
        noteTextColor: v("--ink"),
        actorBkg: v("--tint"),
        actorBorder: v("--muted"),
        actorTextColor: v("--ink"),
        actorLineColor: v("--rule"),
        signalColor: v("--muted"),
        signalTextColor: v("--ink")
      },
      themeCSS:
        ".node rect, .node polygon, .node circle, .node path { stroke-width: 1px; }" +
        ".node rect { rx: 6px; ry: 6px; }" +
        ".cluster rect { rx: 10px; ry: 10px; stroke-dasharray: 0; }" +
        ".cluster-label, .cluster .nodeLabel { color: " + v("--muted") + "; fill: " + v("--muted") + "; }" +
        ".edgePath path, .flowchart-link { stroke-width: 1.25px; }" +
        ".edgeLabel { font-size: 13px; color: " + v("--muted") + "; }"
    };
    // Keep each diagram's source, so a question about it can send the model the real diagram.
    // Labels may hold <br>, which the browser turned into elements; keep them as " / ".
    nodes.forEach(function (n) {
      if (n.getAttribute("data-src")) return;
      var t = document.createElement("textarea");
      t.innerHTML = n.innerHTML.replace(/<br\s*\/?>/gi, " / ").replace(/<[^>]+>/g, "");
      n.setAttribute("data-src", t.value.trim());
    });
    // The aligned ELK layout serves box-and-arrow diagrams only; mind maps, timelines, charts and
    // sequences use Mermaid's own layout. One broken diagram must not take the others down.
    var ELK_KINDS = /^\s*(%%\{[\s\S]*?\}%%\s*)?(flowchart|graph|stateDiagram(-v2)?|classDiagram|erDiagram)\b/;
    var all = Array.prototype.slice.call(nodes);
    var boxes = all.filter(function (n) { return ELK_KINDS.test(n.getAttribute("data-src")); });
    var others = all.filter(function (n) { return boxes.indexOf(n) < 0; });
    var pass = function (list, layout) {
      if (!list.length) return Promise.resolve();
      mermaid.initialize(Object.assign({}, cfg, { layout: layout }));
      return mermaid.run({ nodes: list, suppressErrors: true });
    };
    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return ready.then(function () { return pass(boxes, "elk"); }).then(function () { return pass(others, "dagre"); }).then(function () {
      all.forEach(function (n) { if (!n.querySelector("svg")) n.classList.add("failed"); });
    });
  }).then(fit).catch(function (err) {
    nodes.forEach(function (n) { n.classList.add("failed"); });
    console.error("doc.js: diagrams failed to render", err);
  });
  addEventListener("resize", function () { if (main.querySelector(".mermaid svg")) fit(); });
})();
