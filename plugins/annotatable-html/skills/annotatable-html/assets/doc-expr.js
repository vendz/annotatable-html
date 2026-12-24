/*!
 * doc-expr.js: the one number engine every doc shares. It runs in the page (figures, checks, live
 * values) and in Node (render-doc.js fills the default numbers in, so the page reads with no script).
 *
 * One syntax everywhere: {{expr}} shows a value, {{expr|frac}} as a fraction, {{expr|2}} with two
 * decimals, {{expr|%}} as a percent, {{expr|deg}} radians as degrees, {{expr|,}} with commas, {{expr|$}} as money. Inside math the value is
 * written the TeX way (a fraction becomes \tfrac, the minus sign stays plain).
 *
 * Expressions are JavaScript run with the doc's own values in scope. Docs are the user's own files
 * written by their own agent: this isolates errors, it is not a security sandbox.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DocExpr = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------------------------------------------------------- helpers authors can use */
  const H = {
    PI: Math.PI, TAU: 2 * Math.PI, E: Math.E,
    abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, pow: Math.pow,
    // round 17: base-10 and base-2 logs (pH, decibels, bits) and their constants
    log10: Math.log10, log2: Math.log2, LN10: Math.LN10, LN2: Math.LN2,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, sign: Math.sign, hypot: Math.hypot,
    round: function (x, places) { const p = Math.pow(10, places == null ? 0 : places); return Math.round(x * p) / p; },
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    range: function (a, b, s) { if (b === undefined) { b = a; a = 0; } s = s || 1; const o = []; for (let v = a; s > 0 ? v < b - 1e-12 : v > b + 1e-12; v += s) o.push(v); return o; },
    sum: function (xs, f) { let t = 0; for (let i = 0; i < xs.length; i++) t += f ? f(xs[i], i) : xs[i]; return t; },
    mean: function (xs, f) { return xs.length ? H.sum(xs, f) / xs.length : NaN; },
    gauss: function (x, mu, s) { return Math.exp(-((x - mu) * (x - mu)) / (2 * s * s)) / Math.sqrt(2 * Math.PI * s * s); },
    deg: function (r) { return r * 180 / Math.PI; },
    rad: function (d) { return d * Math.PI / 180; },
    wrap: function (a) { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; },
    // A seeded random source: a figure looks the same on every load until the reader asks for new noise.
    rng: function (seed) {
      let s = (Math.abs(Math.floor(seed || 1)) % 2147483646) + 1;
      const next = function () { s = (s * 48271) % 2147483647; return (s - 1) / 2147483646; };
      next.normal = function () { let u = 0; while (u === 0) u = next(); const v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
      next.pick = function (xs) { return xs[Math.floor(next() * xs.length)]; };
      return next;
    },
    // Which slice of a line cut into weights holds `mark` (low-variance resampling, roulette wheels).
    slice: function (mark, weights) { let c = 0; for (let i = 0; i < weights.length; i++) { c += weights[i]; if (mark < c - 1e-12) return i; } return weights.length - 1; }
  };
  H.fmt = function (v, d) { return fmt(v, d); };
  H.frac = function (v, maxDen) { return frac(v, maxDen); };
  // round 12: the word that agrees with a count: {{prev}} {{plural(prev, 'is', 'are')}} sick (never "1 are sick")
  H.plural = function (n, one, many) { return Math.abs(Number(n)) === 1 ? one : many; };

  /* ---------------------------------------------------------------- how a value prints */
  function fmt(v, d) {
    // round 12: fmt(v, '~1'), fmt(v, '$'), fmt(v, ',') take the same formats as {{expr|fmt}}
    if (typeof d === 'string' && d) return format(v, d);
    if (v === undefined || v === null) return '–';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (Array.isArray(v)) return '(' + v.map(function (x) { return fmt(x, d); }).join(', ') + ')';
    if (typeof v !== 'number') return String(v);
    if (!isFinite(v)) return isNaN(v) ? '–' : (v > 0 ? '∞' : '−∞');
    let s;
    if (typeof d === 'number') {
      s = Math.abs(v) < 0.5 * Math.pow(10, -d) ? (0).toFixed(d) : v.toFixed(d);
      // round 17: a value that is not zero never prints as zero at 1 or 2 places: one more place (0.001, not 0.00)
      if (d >= 1 && d <= 2 && /^-?0\.0+$/.test(s) && Math.abs(v) >= 0.5 * Math.pow(10, -d - 1)) s = v.toFixed(d + 1);
    }
    else {
      const a = Math.abs(v);
      s = a === 0 ? '0' : a >= 1000 ? Math.round(v).toLocaleString('en-US') : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 0.01 ? v.toFixed(2) : v.toPrecision(2);
      if (s.indexOf('.') >= 0 && s.indexOf('e') < 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    }
    if (/^-0(\.0+)?$/.test(s)) s = s.slice(1);
    return s.replace(/^-/, '−');
  }
  // 0.1666 → "1/6". Falls back to a decimal when no small fraction is close.
  function frac(v, maxDen) {
    if (Array.isArray(v)) return '(' + v.map(function (x) { return frac(x, maxDen); }).join(', ') + ')';
    if (typeof v !== 'number' || !isFinite(v)) return fmt(v);
    // round 19: denominators up to 1000 (Bernoulli's 5/66 is a fraction, not "0.08"); a value that is no fraction
    // shows four significant digits, never a rounded two-place decimal, and is listed for the checker
    maxDen = maxDen || 1000;
    if (Math.abs(v - Math.round(v)) < 1e-9) return fmt(Math.round(v));
    for (let d = 2; d <= maxDen; d++) { const n = Math.round(v * d); if (Math.abs(v - n / d) < 1e-9 * Math.max(1, Math.abs(v))) return (n < 0 ? '−' : '') + Math.abs(n) + '/' + d; }
    if (typeof window !== 'undefined') (window.XP_FRAC_FALLBACK = window.XP_FRAC_FALLBACK || []).push(v);
    return fmt(v, Math.max(2, Math.min(6, 3 - Math.floor(Math.log10(Math.abs(v) || 1)))));
  }
  function format(v, how) {
    how = (how || '').trim();
    if (!how) return fmt(v);
    if (how === 'frac') return frac(v);
    if (how === '%') return typeof v === 'number' ? fmt(v * 100, Math.abs(v) < 0.1 ? 1 : 0) + '%' : fmt(v);
    if (how === 'deg') return typeof v === 'number' ? fmt(v * 180 / Math.PI, 0) + '°' : fmt(v);
    if (/^\d$/.test(how)) return fmt(v, +how);
    // "~1": at most that many decimals, trailing zeros dropped (100%, 99.4%); "%~1" the same for a percent
    const tz = function (t) { return t.indexOf('.') >= 0 ? t.replace(/0+$/, '').replace(/\.$/, '') : t; };
    if (/^~\d$/.test(how)) return typeof v === 'number' ? tz(fmt(v, +how[1])) : fmt(v);
    if (/^%~\d$/.test(how)) return typeof v === 'number' ? tz(fmt(v * 100, +how[2])) + '%' : fmt(v);
    // "," whole number with commas (21,911); ",2" two decimals with commas; "$" money: $21,911, or $9.03 under 100
    const g = function (x, d) { const t = fmt(x, d), m = t.match(/^(−?)(\d+)(\.\d+)?$/); return m ? m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (m[3] || '') : t; };
    if (typeof v === 'number' && /^,\d?$/.test(how)) return g(v, how.length > 1 ? +how[1] : 0);
    // round 16: a whole amount has no cents ($0, $5, not $0.00), so axis ticks read $0, $500, $1,000
    if (typeof v === 'number' && how === '$') { const a = Math.abs(v), t = g(a, a < 100 && Math.abs(a - Math.round(a)) > 1e-9 ? 2 : 0); return (v < 0 ? '−' : '') + '$' + t; }
    return fmt(v);
  }
  // The same, inside TeX: fractions become \tfrac, minus signs stay TeX-friendly.
  function texFormat(v, how) {
    let s = format(v, how).replace(/−/g, '-');
    s = s.replace(/(-?)(\d+)\/(\d+)/g, function (m, sg, a, b) { return sg + '\\tfrac{' + a + '}{' + b + '}'; });
    if (/%$/.test(s)) s = s.replace(/%$/, '\\%');
    if (/°$/.test(s)) s = s.replace(/°$/, '^\\circ');
    s = s.replace(/\$/g, '\\$');
    return s.replace(/,(?=\d{3})/g, '{,}');
  }
  // "expr|frac" → { expr, how }. Only a known format after the last bar counts, so "a || b" stays one expression.
  function splitFmt(body) {
    const m = body.match(/^([\s\S]*?)\|\s*(frac|%~\d|~\d|%|deg|\d|,\d?|\$)\s*$/);
    return m && !/\|$/.test(m[1]) ? { expr: m[1], how: m[2] } : { expr: body, how: '' };
  }

  /* ---------------------------------------------------------------- running expressions */
  const cache = new Map();
  function compile(expr, code) {
    const k = (code ? 'c:' : 'e:') + expr;
    let fn = cache.get(k);
    if (!fn) {
      fn = code ? new Function('__s', 'with (__s) {\n' + expr + '\n}') : new Function('__s', 'with (__s) { return (' + expr + '\n); }');
      cache.set(k, fn);
    }
    return fn;
  }
  function evaluate(expr, scope) { return compile(expr, false)(scope); }
  function run(code, scope) { return compile(code, true)(scope); }
  function scope(extra) {
    const s = Object.create(null);
    for (const k in H) s[k] = H[k];
    for (let i = 0; i < arguments.length; i++) { const o = arguments[i]; if (o) for (const k in o) s[k] = o[k]; }
    return s;
  }
  // round 11: in "\sqrt{{{L}}/g}" the first brace is TeX's: a {{ followed by another { is not where a value starts
  const EXPR = /\{\{(?!\{)([\s\S]+?)\}\}/g;
  // round 10: a value that could not be read shows "–" (or "?" in math). The page keeps a list of each one, with
  // where it shows, so the checker can fail it; a control drawn with no label is listed the same way.
  const fails = []; let failWhere = '';
  function at(w) { failWhere = w || ''; }
  function noteFail(kind, text) { const k = { kind: kind, where: failWhere, text: String(text).trim().slice(0, 90) }; if (fails.length < 200 && !fails.some(function (x) { return x.kind === k.kind && x.where === k.where && x.text === k.text; })) fails.push(k); }
  function takeFails() { return fails.splice(0); }
  function fill(text, sc, inTex) {
    return String(text).replace(EXPR, function (m, body) {
      const f = splitFmt(body);
      try {
        const v = evaluate(f.expr, sc);
        // round 18: a value with nothing in it (undefined, NaN) or one that is not a value (a page element, a
        // function) shows "–" or "[object …]": list it, so the checker fails the figure that shows it
        if (v === undefined || v === null || (typeof v === 'number' && isNaN(v)) || typeof v === 'function' || (v && typeof v === 'object' && !Array.isArray(v))) noteFail('value', body + ' (it has no value: ' + (v && typeof v === 'object' ? Object.prototype.toString.call(v) : String(v)) + ')');
        return inTex ? texFormat(v, f.how) : format(v, f.how);
      } catch (e) { noteFail('value', body + ' (' + e.message + ')'); return inTex ? '?' : '–'; }
    });
  }

  /* ---------------------------------------------------------------- checks: var / let lines */
  function literal(s) {
    s = String(s).trim().replace(/−/g, '-');
    if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    try { const v = Number(evaluate(s.replace(/\bpi\b/gi, 'PI'), scope())); return isFinite(v) ? v : NaN; } catch (e) { return NaN; }
  }
  // var name = default | min..max step s | label      let name = expression
  function parseDecls(lines) {
    const vars = [], lets = [], errors = [];
    for (const raw of lines) {
      const line = raw.trim(); if (!line) continue;
      let m = line.match(/^var\s+([A-Za-z_]\w*)\s*=\s*([^|]+?)\s*(?:\|\s*([^|]*?)\s*)?(?:\|\s*(.*?)\s*)?$/);
      if (m) {
        const v = { name: m[1], def: literal(m[2]), label: m[4] || m[1] };
        if (isNaN(v.def)) errors.push('var ' + m[1] + ': the default "' + m[2] + '" is not a number');
        const r = (m[3] || '').match(/^(.+?)\.\.(.+?)(?:\s+step\s+(.+))?$/);
        if (r) {
          v.min = literal(r[1]); v.max = literal(r[2]); v.step = r[3] ? literal(r[3]) : 1;
          if ([v.min, v.max, v.step].some(isNaN) || v.min >= v.max || v.step <= 0) { errors.push('var ' + m[1] + ': bad range "' + m[3] + '"'); delete v.min; delete v.max; delete v.step; }
        } else if (m[3]) { if (!m[4]) v.label = m[3]; else errors.push('var ' + m[1] + ': the range must look like 1..5 or 0..1 step 0.1'); }
        vars.push(v); continue;
      }
      m = line.match(/^let\s+([A-Za-z_]\w*)\s*=\s*(.+)$/);
      if (m) { lets.push({ name: m[1], expr: m[2] }); continue; }
      errors.push('not a var or let line: "' + line + '"');
    }
    return { vars: vars, lets: lets, errors: errors };
  }
  function scopeFor(decl, values) {
    const S = scope();
    for (const v of decl.vars) S[v.name] = values && values[v.name] != null ? values[v.name] : v.def;
    const errors = [];
    for (const l of decl.lets) { try { S[l.name] = evaluate(l.expr, S); } catch (e) { S[l.name] = NaN; errors.push('let ' + l.name + ': ' + e.message); } }
    S.__errors = errors;
    return S;
  }
  // New values inside each var's range (vars with no range keep their value).
  function reroll(decl, rand) {
    rand = rand || Math.random;
    const out = {};
    for (const v of decl.vars) {
      if (v.min == null) { out[v.name] = v.def; continue; }
      const n = Math.round((v.max - v.min) / v.step);
      out[v.name] = Math.round((v.min + Math.floor(rand() * (n + 1)) * v.step) * 1e6) / 1e6;
    }
    return out;
  }
  // What a reader typed, in any form the page itself prints: "5/6", "0.83", "(5, 11, 2)", "3 3 4.5 6",
  // "15,500", "$15,500", "40%", "$5 million", "3,822 letters", "4.5 m". Returns the numbers read the first
  // way, with .alts: the other fair readings (40% as 0.4, "1,240" as the list 1, 240, "5 million" as 5).
  // A unit word after a number is dropped; any other text makes it unreadable (null).
  const SCALE = { thousand: 1e3, k: 1e3, million: 1e6, mn: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12 };
  // Written arithmetic ("3*16/2", "sqrt(169)", "12 × 4", "5²", "2^10", "√2/2", "(3 + 4) / 2") is worked out
  // first, as a whole: a number is never pulled out of a larger expression. Returns the value, or NaN when
  // the input looks like arithmetic but cannot be read (the page then asks for the format), or null when it
  // is not arithmetic at all (the plain reader below takes it).
  const ARITH = /[+*×·÷^²³√]|sqrt|(?<![a-z])(?:pi|log|ln|exp|sin|cos|tan)\b|\d\s*[x-]\s*[\d(]|[)]\s*[-/(\d]|\d\s*\(|\/.*\//i;
  function arith(src) {
    let s = String(src).replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/²/g, '^2').replace(/³/g, '^3')
      .replace(/√/g, 'sqrt ').replace(/(\d)\s*x\s*(?=[\d(])/gi, '$1*').replace(/[$€£]/g, '').replace(/(\d),(?=\d{3}\b)/g, '$1').trim();
    let pct = false;
    const um = s.match(/^(.*?[\d)])\s*(%|percent|per cent|[A-Za-z]+(?:\s+[A-Za-z]+)?)$/i);
    if (um && !/^(sqrt|pi)$/i.test(um[2])) { s = um[1]; pct = /%|cent/i.test(um[2]); }
    const toks = s.match(/\d*\.?\d+(?:e-?\d+)?|sqrt|pi|[-+*/^()]|\S/gi) || [];
    let i = 0;
    const peek = () => toks[i], take = () => toks[i++];
    const prim = () => {
      const t = take();
      if (t === undefined) throw 0;
      if (t === '(') { const v = sum(); if (take() !== ')') throw 0; return v; }
      if (t === '-') return -pow();
      if (t === '+') return pow();
      if (/^sqrt$/i.test(t)) { const v = peek() === '(' ? prim() : pow(); if (v < 0) throw 0; return Math.sqrt(v); }
      if (/^pi$/i.test(t)) return Math.PI;
      if (/^\d*\.?\d+(e-?\d+)?$/i.test(t)) return parseFloat(t);
      throw 0;
    };
    const pow = () => { const b = prim(); if (peek() === '^') { take(); return Math.pow(b, pow()); } return b; };
    const prod = () => {
      let v = pow();
      for (;;) {
        const t = peek();
        if (t === '*' || t === '/') { take(); const r = pow(); v = t === '*' ? v * r : v / r; }
        else if (t === '(' || (t && /^sqrt$|^pi$/i.test(t))) v = v * pow();   // 2(3+4), 2 sqrt 3
        else return v;
      }
    };
    const sum = () => { let v = prod(); while (peek() === '+' || peek() === '-') { const t = take(); const r = prod(); v = t === '+' ? v + r : v - r; } return v; };
    try { const v = sum(); if (i !== toks.length || !isFinite(v)) return NaN; return { v: v, pct: pct }; } catch (e) { return NaN; }
  }
  // Unit families: each unit's size in its family's base unit. A typed unit in the check's family is converted to
  // the check's unit before grading; a typed unit of another family is never graded as the check's unit.
  const UNIT_LIST = [
    // round 10: speeds before lengths, so "40 km/h" is a speed and not "40 km" then "/h"; miles and feet are lengths
    ['speed', 1, 'm/s'], ['speed', 1 / 3.6, 'km/h|kph|kmh'], ['speed', 0.44704, 'mph|mi/h'],
    ['vol', 1, 'ml|mL|millilit(?:re|er)s?'], ['vol', 10, 'cl'], ['vol', 100, 'dl'], ['vol', 1000, 'l|L|lit(?:re|er)s?|ltr'],
    ['mass', 0.001, 'mg'], ['mass', 1, 'g|grams?|gr'], ['mass', 1000, 'kg|kilos?|kilograms?'], ['mass', 453.592, 'lbs?|pounds?'], ['mass', 28.3495, 'oz|ounces?'],
    ['data', 1, 'B|bytes?'], ['data', 1e3, 'kB|KB|kilobytes?'], ['data', 1e6, 'MB|megabytes?'], ['data', 1e9, 'GB|gigabytes?'], ['data', 1e12, 'TB|terabytes?'],
    ['data', 1024, 'KiB'], ['data', 1048576, 'MiB'], ['data', 1073741824, 'GiB'],
    ['time', 1e-9, 'ns'], ['time', 1e-6, 'µs|us'], ['time', 1e-3, 'ms|millisec(?:ond)?s?'], ['time', 1, 's|secs?|seconds?'], ['time', 60, 'mins?|minutes?'],
    ['time', 3600, 'h|hrs?|hours?'], ['time', 86400, 'days?'], ['time', 604800, 'weeks?'],
    ['len', 0.001, 'mm|millimet(?:re|er)s?'], ['len', 0.01, 'cm|centimet(?:re|er)s?'], ['len', 1, 'm|met(?:re|er)s?'], ['len', 1000, 'km|kilomet(?:re|er)s?'], ['len', 1609.344, 'mi|miles?'], ['len', 0.3048, 'ft|feet|foot'], ['len', 0.9144, 'yds?|yards?'],
    // round 17: inches ("in" only at the end of an answer or before a list mark, so "5 in total" is not inches)
    ['len', 0.0254, 'inch(?:es)?|in(?=\\s*(?:$|[,;)]))|″'],
    ['freq', 1, 'Hz|hz'], ['freq', 1e3, 'kHz|khz'], ['freq', 1e6, 'MHz'], ['freq', 1e9, 'GHz'],
    ['temp', 'C', '°\\s?C|ºC|C|celsius|degrees? C'], ['temp', 'F', '°\\s?F|ºF|F|fahrenheit|degrees? F']
  ];
  const unitOf = function (w) {
    w = String(w || '').trim();
    for (let i = 0; i < UNIT_LIST.length; i++) { const u = UNIT_LIST[i]; if (new RegExp('^(?:' + u[2] + ')$', /[A-Z]/.test(u[2].replace(/\\./g, '')) && u[0] !== 'temp' ? '' : 'i').test(w)) return { fam: u[0], f: u[1], word: w }; }
    return null;
  };
  const UNIT_ALT = UNIT_LIST.map(function (u) { return u[2]; }).join('|');
  const NUMU = new RegExp('(^|[^\\w.])([-−]?)((?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+)(?:\\s*\\/\\s*(\\d+(?:\\.\\d+)?))?\\s*(' + UNIT_ALT + ')(?![A-Za-z])', 'g');
  const tidy = function (v) { return String(Number(v.toPrecision(12))); };
  const conv = function (v, from, to) {
    if (from.fam === 'temp') return from.f === to.f ? v : to.f === 'C' ? (v - 32) * 5 / 9 : v * 9 / 5 + 32;
    return v * from.f / to.f;
  };
  // "x = 5, y: 0" → "5, 0"; "65% of 600" → "(65/100)*600"; "2/3 of 900" → "(2/3)*900"; then units → the check's unit.
  // Returns the rewritten text, or { refuse: typed unit } when a typed unit cannot be put in the check's unit.
  function normalize(text, unit) {
    let t = String(text).trim();
    t = t.replace(/(^|[,;(]\s*|\s)[A-Za-zα-ωΑ-Ω_][\w′'’]*\s*(?:=|:(?!\d))\s*(?=[-−+$€£.\d(√])/g, '$1');
    t = t.replace(/(\d[\d,]*(?:\.\d+)?)\s*(?:%|percent\b|per cent\b)\s+of\s+/gi, '($1/100)*');
    t = t.replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s+of\s+/gi, '($1/$2)*');
    t = t.replace(/\bhalf of\s+/gi, '0.5*').replace(/\ba (?:third|quarter) of\s+/gi, function (m) { return /third/i.test(m) ? '(1/3)*' : '0.25*'; });
    // round 10: clock times. "1:16" is 1 h 16 min when the answer is in minutes or hours, and 1 min 16 s when it is in
    // seconds or is a pace (min/km); "1:02:30" is always h:mm:ss
    {
      const wt = unitOf(unit), pace = /^min(?:utes?)?\s*(?:\/|per)\s*(?:km|mi|miles?)\b/i.test(String(unit || '').trim());
      t = t.replace(/(^|[^\d:.])(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(?![\d:])/g, function (all, pre, a, b, c) {
        if (c !== undefined) return pre + (a * 3600 + b * 60 + +c) + ' s';
        if (pace) return pre + tidy(+a + b / 60);
        if (wt && wt.fam === 'time') return pre + (wt.f >= 60 ? a * 3600 + b * 60 : a * 60 + +b) + ' s';
        return all;
      });
    }
    // a compound time ("1 h 16 min", "1h16m", "2 min 30 s") is one value: its parts add up in seconds (round 9)
    t = t.replace(/(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|mins?|minutes?|m)(?:\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*(mins?|minutes?|m|s|secs?|seconds?)\b)+/gi, function (all) {
      const parts = []; all.replace(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi, function (x, v, w) { parts.push([parseFloat(v), /^h/i.test(w) ? 3600 : /^m/i.test(w) ? 60 : 1]); });
      if (parts.length < 2 || parts.some(function (p, i) { return i && p[1] >= parts[i - 1][1]; })) return all;
      return tidy(parts.reduce(function (a, p) { return a + p[0] * p[1]; }, 0)) + ' s';
    });
    t = t.replace(/^(\d+)\s*(?:h|hrs?|hours?)\s+(\d{1,2})$/i, function (a, h, m) { return (h * 3600 + m * 60) + ' s'; });   // "1 h 16"
    const want = unitOf(unit);
    const loose = !unit || /^(%|percent|\$|million)$/i.test(String(unit).trim());
    let refuse = null;
    // a unit after a whole sum or a bracket: "(900*1.5) ml", "900*1.5 L"
    t = t.split(/(;|,(?!\d{3}\b))/).map(function (item) {
      const m = item.match(new RegExp('^(.*?[\\d)])\\s*(' + UNIT_ALT + ')\\s*$'));
      if (!m || !ARITH.test(m[1])) return item;
      const u = unitOf(m[2]); if (!u) return item;
      if (!want) { if (!loose) refuse = u.word; return loose ? m[1] : item; }
      if (u.fam !== want.fam || u.fam === 'temp') { if (u.fam !== want.fam || u.f !== want.f) refuse = u.word; return m[1]; }
      return '(' + m[1].trim() + ')*' + tidy(u.f / want.f);
    }).join('');
    t = t.replace(NUMU, function (all, pre, sign, a, b, w) {
      const u = unitOf(w); if (!u) return all;
      if (!want) { if (!loose) refuse = u.word; return all; }
      if (u.fam !== want.fam) { refuse = u.word; return all; }
      let v = parseFloat(a.replace(/,/g, '')); if (b) v = v / parseFloat(b);
      const neg = sign && (u.fam === 'temp' || !pre || /[\s,;(]/.test(pre));
      if (neg) v = -v;
      const out = tidy(conv(v, u, want));
      return pre + (sign && !neg ? sign : '') + out;
    });
    return refuse ? { refuse: refuse } : t;
  }
  // "1305-1620", "1400 – 1500 ml", "1350 to 1400": two numbers of zero or more, the second larger, nothing else.
  // That shape is a range the reader gives, never a subtraction (round 8). Returns [lo, hi], or null.
  const RANGE_SIDE = '([$€£]?\\s*(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+)\\s*(%|' + UNIT_ALT + ')?';
  const RANGE_RX = new RegExp('^\\s*(?:from\\s+|between\\s+)?' + RANGE_SIDE + '\\s*(?:-|–|—|to|and)\\s*' + RANGE_SIDE + '\\s*$', 'i');
  function rangeAnswer(text, unit) {
    const m = String(text).match(RANGE_RX);
    if (!m) return null;
    if (/\band\b/i.test(text) && !/^\s*between\b/i.test(text)) return null;   // "3 and 4" is a list
    const side = function (n, u) { const r = parseAnswer(n + (u ? ' ' + u : ''), unit, true); return r && !r.refuse && r.length === 1 ? r : r && r.refuse ? r : null; };
    const a = side(m[1], m[2] || m[4]), b = side(m[3], m[4] || m[2]);
    if (!a || !b) return null;
    if (a.refuse || b.refuse) return { refuse: (a.refuse || b.refuse) };
    if (!(a[0] >= 0 && b[0] > a[0])) return null;   // "0-10000" is a range too: nobody types zero minus a number
    return [a[0], b[0]];
  }
  // A labeled list ("theta=2, x=5, y=0", "(x, y, θ) = (5, 0, 2)") is put in the order of the question's own labels
  // before it is read, so labels in any order grade the same (round 9). labels: the question's names, in answer order.
  const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', th: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', psi: 'ψ', omega: 'ω', rho: 'ρ', tau: 'τ' };
  const LBL = '\\\\?[A-Za-zα-ωΑ-Ω][A-Za-z0-9_]*[′\'’]*';
  const canonLabel = function (s) { s = String(s || '').trim().replace(/^\\/, '').replace(/[′'’]+$/, '').replace(/_\{?([\w]+)\}?$/, '$1'); const g = GREEK[s.toLowerCase()]; return (g || s).toLowerCase(); };
  // the labels a question names for its list answer: the last "(x, y, θ)" in its text with n names
  function labelsFrom(text, n) {
    const rx = /\(\s*([^()]*?)\s*\)/g; let m, last = null;
    while ((m = rx.exec(String(text || '')))) {
      const items = m[1].split(',').map(function (x) { return x.trim(); });
      if (items.length === n && items.every(function (x) { return new RegExp('^' + LBL + '$').test(x); })) last = items.map(canonLabel);
    }
    return last && new Set(last).size === n ? last : null;
  }
  function relabel(text, labels) {
    let t = String(text).trim();
    const n = labels ? labels.length : 0;
    // "(x, y, θ) = (5, 0, 2)": names on the left, values on the right
    const lhs = t.match(new RegExp('^\\(?\\s*(' + LBL + '(?:\\s*,\\s*' + LBL + ')+)\\s*\\)?\\s*=\\s*(.+)$'));
    if (lhs) {
      const names = lhs[1].split(',').map(canonLabel), vals = lhs[2].replace(/^\(\s*|\s*\)$/g, '').split(/\s*[,;]\s*(?!\d{3}\b)/);
      if (names.length === vals.length) t = names.map(function (k, i) { return k + '=' + vals[i]; }).join(', ');
      else return lhs[2];
    }
    if (!n) return t;
    const items = t.replace(/^\(\s*|\s*\)$/g, '').split(/\s*[,;]\s*(?!\d{3}\b)|\s+(?=(?:\\?[A-Za-zα-ωΑ-Ω]\w*[′'’]*)\s*[=:])/).filter(Boolean);
    const got = {};
    for (let i = 0; i < items.length; i++) {
      const m = items[i].match(new RegExp('^(' + LBL + ')\\s*(?:=|:)\\s*(.+)$'));
      if (!m) return t;
      const k = canonLabel(m[1]);
      if (got[k] != null) return t;
      got[k] = m[2].trim();
    }
    if (Object.keys(got).length !== n || !labels.every(function (k) { return got[k] != null; })) return t;
    return labels.map(function (k) { return got[k]; }).join(', ');
  }
  function parseAnswer(text, unit, noRange, labels) {
    text = relabel(text, labels);
    if (!noRange) {
      const rg = rangeAnswer(text, unit);
      if (rg && rg.refuse) return rg;
      if (rg) { const out = [(rg[0] + rg[1]) / 2]; out.range = rg; out.alts = []; return out; }
    }
    // arithmetic, one value or a list of them ("3*4, 2^3"); a list splits on ; or on a comma not followed by 3 digits
    const norm = normalize(text, unit);
    if (norm && norm.refuse) return { refuse: norm.refuse };
    // round 17: a check in a measured unit (cm, kg, s …) never grades a number with a unit word the kit does not know
    // ("7 furlongs"): it asks for the check's unit instead. Words that are part of the check's own unit, scale words
    // and list words are not units.
    { const wu = unitOf(unit);
      if (wu && typeof norm === 'string') {
        const own = String(unit).toLowerCase().split(/[^a-zµ°]+/).filter(Boolean);
        const OK = /^(and|or|of|to|by|per|each|times|plus|minus|over|out|is|are|the|an?|about|roughly|approx(?:imately)?|ish|thousand|million|billion|trillion|mn|bn|percent|cent|degrees?)$/i;
        const RW = /(\d)\s*([A-Za-zµ]{2,})(?![\w\-.\/])/g; let mm;
        while ((mm = RW.exec(norm))) {
          const w = mm[2], lw = w.toLowerCase(), stem = lw.replace(/e?s$/, '');
          if (OK.test(w) || unitOf(w) || own.some(function (o) { return o === lw || o.replace(/e?s$/, '') === stem; })) continue;
          return { refuse: w };
        }
      }
    }
    text = norm;
    const raw = String(text).trim();
    if (ARITH.test(raw.replace(/^\s*-/, ''))) {
      const items = raw.split(/;|,(?!\d{3}\b)/).map(function (x) { return x.trim(); }).filter(Boolean);
      const vals = items.map(arith);
      if (!vals.length || vals.some(function (v) { return !v || typeof v !== 'object'; })) return null;
      const out = vals.map(function (k) { return k.v; });
      const alts = [];
      const a1 = vals.map(function (k) { return k.pct ? k.v / 100 : k.v; }); if (a1.join() !== out.join()) alts.push(a1);
      alts.push(vals.map(function (k) { return k.v * 100; }));
      out.alts = alts; out.arith = true;
      return out;
    }
    let t = String(text).replace(/[−–]/g, '-').replace(/[()\[\]{}]/g, ' ').replace(/\s*\/\s*/g, '/').trim();
    const NUM = /(-?)\s*[$€£]?\s*(-?)((?:\d{1,3}(?:,\d{3})+|\d*\.?\d+)(?:\.\d+)?(?:e-?\d+)?)(?:\/(-?\d*\.?\d+))?(?:\s*(%|percent\b|per cent\b|thousand\b|million\b|billion\b|trillion\b|mn\b|bn\b|k\b))?/gi;
    const toks = []; let m, last = 0, junk = '';
    while ((m = NUM.exec(t))) {
      if (!m[3]) { NUM.lastIndex++; continue; }
      junk += t.slice(last, m.index); last = NUM.lastIndex;
      const neg = (m[1] || m[2]) ? -1 : 1, grouped = /,/.test(m[3]);
      let v = parseFloat(m[3].replace(/,/g, '')); if (m[4] != null) v = v / parseFloat(m[4]);
      const suf = (m[5] || '').toLowerCase().replace(/\s+/g, ' ');
      toks.push({ v: neg * v, grouped: grouped, parts: grouped && m[4] == null ? m[3].split(',').map(Number).map(function (x) { return neg * x; }) : null, pct: suf === '%' || /cent/.test(suf), scale: SCALE[suf] || 1 });
    }
    junk += t.slice(last);
    // what is left may hold list marks and unit words ("letters", "m", "MB", "dollars", "and"), nothing else
    if (!toks.length || /[^\sA-Za-z,;:.&*×'’-]/.test(junk.replace(/\band\b|\bor\b/gi, ' '))) return null;
    if (toks.some(function (k) { return !isFinite(k.v); })) return null;
    const out = toks.map(function (k) { return k.v * k.scale; });
    const alts = [];
    const add = function (a) { if (!alts.some(function (x) { return x.join() === a.join(); }) && a.join() !== out.join()) alts.push(a); };
    add(toks.map(function (k) { return k.v; }));                                         // "5 million" read as 5
    add(toks.map(function (k) { return k.pct ? k.v / 100 * k.scale : k.v * k.scale; }));   // "40%" read as 0.4
    add(toks.map(function (k) { return k.v * k.scale * 100; }));                           // 0.4 read as 40 (a percent question)
    if (toks.some(function (k) { return k.parts; })) add([].concat.apply([], toks.map(function (k) { return k.parts || [k.v * k.scale]; })));   // "1,240" as a list
    out.alts = alts;
    return out;
  }
  // tol: "3%" (of the answer) or "0.5" (plus or minus that much, in the answer's own unit); the default is 0.6%
  const near = function (a, b, tol) {
    const t = String(tol || '').trim(), m = t.match(/^(\d*\.?\d+)\s*(%?)$/);
    if (m) return Math.abs(a - b) <= (m[2] ? Math.abs(b) * parseFloat(m[1]) / 100 : parseFloat(m[1])) + 1e-9;
    return Math.abs(a - b) <= Math.max(0.006, 0.006 * Math.abs(b));
  };
  // unit '%': the answer is a percent, so 0.4 also counts for 40. Other readings of what was typed count too,
  // except the "times 100" one, which only a percent question allows.
  function matches(typed, value, tol, unit) {
    const want = (Array.isArray(value) ? value : [value]).map(Number);
    const one = function (a) { return a.length === want.length && a.every(function (v, i) { return near(v, want[i], tol); }); };
    if (!typed) return false;
    if (one(typed)) return true;
    const pct = unit === '%';
    return (typed.alts || []).some(function (a, i) {
      const x100 = a.join() === typed.map(function (v) { return v * 100; }).join() && typed.join() !== a.join();
      return (!x100 || pct) && one(a);
    });
  }

  // The answer box's example and the format message, both in the check's own unit. The example is never the
  // answer (or within the check's tolerance of it, in any reading the grader accepts): each candidate that would
  // pass as the answer is skipped. shape: the answer (a number, or a list for a list answer).
  const EXAMPLES = {
    '%': [['25', '25%'], ['35', '35%'], ['60', '60%'], ['15', '15%']],
    million: [['7.5'], ['2.5'], ['12'], ['40']],
    '$big': [['12,000'], ['30,000'], ['4,500'], ['75,000']], '$': [['12.50'], ['3.75'], ['40'], ['8.20']],
    big: [['1,200'], ['2,500'], ['4,800'], ['9,600']], small: [['12'], ['7'], ['30'], ['3.5']],
    plain: [['0.25', '1/4'], ['2.5'], ['12'], ['0.6', '3/5']], plainBig: [['1,200'], ['2,500'], ['4,800'], ['9,600']]
  };
  // "lo .. hi": a band of right answers (a value anywhere in it counts), else null
  function rangeOf(expr, sc) {
    const m = String(expr).match(/^(.+?)\s*\.\.\s*(.+)$/);
    if (!m) return null;
    const lo = Number(evaluate(m[1], sc)), hi = Number(evaluate(m[2], sc));
    return isFinite(lo) && isFinite(hi) ? [Math.min(lo, hi), Math.max(lo, hi)] : null;
  }
  function inRange(typed, r, unit) {
    if (!typed || !r) return false;
    const pct = unit === '%';
    const reads = [typed].concat((typed.alts || []).filter(function (a) { return pct || a.join() !== typed.map(function (v) { return v * 100; }).join(); }));
    return reads.some(function (a) { return a.length === 1 && a[0] >= r[0] - 1e-9 && a[0] <= r[1] + 1e-9; });
  }
  // a typed range is right when it sits inside an accepted band, or holds the answer and is narrow
  // (no wider than half the answer, so "0 to 10,000" never passes)
  function rangeRight(typed, want, bandsList) {
    if (!typed || !typed.range || Array.isArray(want)) return false;
    const r = typed.range;
    if ((bandsList || []).some(function (b) { return r[0] >= b[0] - 1e-9 && r[1] <= b[1] + 1e-9; })) return true;
    return r[0] <= want + 1e-9 && r[1] >= want - 1e-9 && (r[1] - r[0]) <= Math.abs(want) * 0.5 + 1e-9;
  }
  // an accept: line, either one value ("start * 1.75") or a band ("start * 1.45 .. start * 1.8")
  function accepts(typed, expr, sc, tol, unit) {
    const r = rangeOf(expr, sc);
    return r ? inRange(typed, r, unit) : matches(typed, evaluate(expr, sc), tol, unit);
  }
  function example(shape, unit, tol, avoid) {
    if (Array.isArray(shape)) {
      for (let k = 1; k < 5; k++) { const ex = shape.map(function (v, j) { return String(j + k); }); if (!matches(parseAnswer(ex.join(', ')), shape, tol, unit)) return { text: shape.length + ' numbers, like ' + ex.join(', '), forms: [ex.join(', ')] }; }
      return { text: shape.length + ' numbers, separated by commas', forms: [] };
    }
    const big = typeof shape === 'number' && Math.abs(shape) >= 1000;
    const list = unit === '%' ? EXAMPLES['%'] : unit === 'million' ? EXAMPLES.million : unit === '$' ? (big ? EXAMPLES['$big'] : EXAMPLES['$'])
      : unit || Number.isInteger(shape) ? (big ? EXAMPLES.big : EXAMPLES.small) : (big ? EXAMPLES.plainBig : EXAMPLES.plain);
    const pick = list.find(function (c) { return c.every(function (f) { return !matches(parseAnswer(f), shape, tol, unit) && !(avoid || []).some(function (r) { return inRange(parseAnswer(f), r, unit); }); }) && c.every(function (f) { return Math.abs(parseFloat(f.replace(/,/g, '')) - shape) > Math.max(1e-9, Math.abs(shape) * 0.05); }); }) || null;
    if (!pick) return { text: unit === '%' ? 'A percent' : unit === 'million' ? 'In millions' : unit === '$' ? 'A dollar amount' : unit ? 'A number of ' + unit : 'A number', forms: [] };
    const lead = unit === '%' ? 'A percent, like ' : unit === 'million' ? 'In millions, like ' : unit === '$' ? 'A dollar amount, like ' : unit ? 'A number of ' + unit + ', like ' : 'A number, like ';
    return { text: lead + pick.join(' or '), forms: pick };
  }
  // what the page says when it cannot read the answer: forms in this check's unit, and a sum it may write out
  function formatHelp(shape, unit, tol, avoid) {
    const ex = example(shape, unit, tol, avoid);
    if (Array.isArray(shape)) return 'Type ' + shape.length + ' numbers, separated by commas' + (ex.forms[0] ? ', like ' + ex.forms[0] : '') + '.';
    const f = ex.forms[0] || '12', n = f.replace(/[%,$]/g, '');
    const forms = unit === '%' ? [n, n + '%'] : unit === '$' ? [f, '$' + f] : unit === 'million' ? [n, n + ' million'] : unit ? [f, f + ' ' + unit] : ex.forms.length ? ex.forms : [f];
    return 'Type just the number, like ' + forms.join(' or ') + '. You may also write a sum, like 3*4/2 or sqrt(2).';
  }

  /* ---------------------------------------------------------------- :::figure source */
  // The header is one declaration per line; then --- compute / --- draw / --- code sections.
  // Returns { opts, controls, lets, shows, sections }. Throws with a line number on a bad line.
  function parseValue(s) {
    s = s.trim();
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return +s;
    if (/^["'].*["']$/.test(s)) return s.slice(1, -1);
    // round 18: a value that evaluates to anything but a number, string or true/false (a page element whose id
    // matches the word, a function) is not a value: keep the words as written
    try { const v = evaluate(s, scope()); return (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') ? v : s; } catch (e) { return s; }
  }
  // round 18: a choice default is a word, never code ("choice w = gold" in a doc with an idea {#gold} once read the
  // heading element). Quotes are dropped; a plain number keeps its old form (1.50 → "1.5").
  function choiceValue(s) {
    s = String(s).trim();
    if (/^["'].*["']$/.test(s)) return s.slice(1, -1);
    if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return String(+s);
    return s;
  }
  function splitLabel(rest) {
    rest = ' ' + rest + ' ';
    const i = rest.indexOf(' : ');
    let body = rest, label = '', link = null;
    if (i >= 0) { body = rest.slice(0, i); label = rest.slice(i + 3).trim(); }
    const lm = label.match(/\s@([A-Za-z][\w-]*)$/) || label.match(/^@([A-Za-z][\w-]*)$/);
    if (lm) { link = lm[1]; label = label.slice(0, label.length - lm[0].length).trim(); }
    return { body: body.trim(), label: label, link: link };
  }
  // round 15: a control, let or hidden name is a variable in the draw code, so a JavaScript word ("case", "new",
  // "default") breaks the figure at run time. It is refused here, with the line and a way out.
  const RESERVED = /^(break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield|await|arguments|eval|undefined|NaN|Infinity)$/;
  function nameOk(name, what, i) {
    if (RESERVED.test(name)) throw new Error('line ' + (i + 1) + ': "' + name + '" is a JavaScript word and cannot name a ' + what + ' (the draw code reads it as a variable): use another name, such as "' + name + 'X" or "my' + name.charAt(0).toUpperCase() + name.slice(1) + '"');
  }
  function parseFigure(src) {
    const lines = String(src).replace(/\r/g, '').split('\n');
    const b = { opts: {}, controls: [], lets: [], shows: [], sections: [], whens: {} };
    let cur = null, lastSteps = null;
    const NUM = '(-?[\\d.]+(?:\\/[\\d.]+)?)', RANGE = new RegExp('\\bin\\s+' + NUM + '\\s*\\.\\.\\s*' + NUM), STEP = new RegExp('\\bstep\\s+' + NUM);
    const num = function (t) { const q = t.split('/'); return q.length > 1 ? +q[0] / +q[1] : +t; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const sec = line.match(/^---\s*(compute|draw|code|print)\b\s*(.*)$/);
      if (sec) { cur = { kind: sec[1], args: sec[2].trim(), lines: [] }; b.sections.push(cur); continue; }
      if (cur) { cur.lines.push(line); continue; }
      const t = line.trim();
      if (!t || /^\/\//.test(t)) continue;
      const cap = line.match(/^\s+(\d+)[.)]\s+(.*)$/);
      if (cap && lastSteps) { lastSteps.captions.push(cap[2]); continue; }
      let m;
      if ((m = t.match(/^(title|caption|height|phone-height|wide-height|layout|id|fallback|code-height|stage|play|strip-height|rail-key|more|print-step)\s*:\s*(.*)$/))) { b.opts[m[1]] = m[2]; continue; }
      if ((m = t.match(/^let\s+([A-Za-z_]\w*)\s*=\s*(.+)$/))) { nameOk(m[1], 'let value', i); b.lets.push({ name: m[1], expr: m[2] }); continue; }
      // when laser: ph >= 2 | the laser scores from step 3  → the control is dimmed and off while the test is false
      if ((m = t.match(/^when\s+([A-Za-z_]\w*)\s*:\s*(.+?)(?:\s+\|\s*(.+))?$/))) { b.whens[m[1]] = { expr: m[2], note: m[3] || '' }; continue; }
      if ((m = t.match(/^show\s+(.+?)\s+=\s+(.+)$/))) {
        const fm = m[2].match(/^(.*?)\s*\|\s*(frac|%~\d|~\d|%|deg|\d|,\d?|\$)\s*$/);
        b.shows.push({ label: m[1], expr: fm ? fm[1] : m[2], how: fm ? fm[2] : '' }); continue;
      }
      if ((m = t.match(/^(slider|number|toggle|choice|hidden|button|steps|sound)\s+([A-Za-z_]\w*)\s*(.*)$/))) {
        const kind = m[1], name = m[2], sp = splitLabel(m[3]);
        nameOk(name, kind === 'hidden' ? 'hidden value' : kind, i);
        let body = sp.body;
        const c = { kind: kind, name: name, label: sp.label, link: sp.link };
        if (kind === 'button') c.value = 0;
        else if (kind === 'sound') {
          // round 12: sound hear = [f1, f2] | apart : Hear the two notes  → a play button; the frequencies (Hz) are read
          // when the reader taps it. "together" (the default) sounds them as a chord, "apart" one after another; "sine"
          // plays pure tones (the default adds a few overtones, as an instrument does)
          const eq = body.match(/^=\s*(.*)$/);
          if (!eq) throw new Error('line ' + (i + 1) + ': "sound ' + name + '" needs "= frequencies in Hz"');
          // round 13: "| speak es-ES" reads a text aloud in the browser's own voice for that language (a spoken
          // example in a language doc); the value is then the text, not frequencies. Only a tap starts it.
          const fl = eq[1].match(/^(.*?)\s+\|\s*((?:apart|together|sine|speak(?:\s+[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?)?|\s)+)$/);
          c.expr = (fl ? fl[1] : eq[1]).trim(); c.mode = fl && /\bapart\b/.test(fl[2]) ? 'apart' : 'together'; c.pure = !!(fl && /\bsine\b/.test(fl[2])); c.value = 0;
          const sp = fl && fl[2].match(/\bspeak(?:\s+([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?))?/);
          if (sp) { c.mode = 'speak'; c.lang = sp[1] || ''; }
        }
        else if (kind === 'steps') { c.value = 0; c.captions = []; lastSteps = c; }
        else {
          const eq = body.match(/^=\s*(.*)$/);
          if (!eq) throw new Error('line ' + (i + 1) + ': "' + kind + ' ' + name + '" needs "= value"');
          body = eq[1];
          if (kind === 'choice') {
            const cm = body.match(/^(.*?)\s+from\s+(.*)$/);
            if (!cm) throw new Error('line ' + (i + 1) + ': a choice needs "from a, b, c"');
            // a comma inside a label is written \, ; round 14: with value|label options, a list splits only where the next
            // option starts ("…, two|…"), so a comma inside a label ("two cards (flop, all-in)") stays in the label
            const piped = /\|/.test(cm[2].replace(/\\,/g, ''));
            c.options = cm[2].split(piped ? /(?<!\\),\s*(?=[^,|\s]+\|)/ : /(?<!\\),/).map(function (o) { const p = o.replace(/\\,/g, ',').trim().split('|'); return { value: p[0].trim(), label: (p[1] || p[0]).trim() }; });
            c.value = choiceValue(cm[1]);
            c.options.forEach(function (o) { const d = (o.label.match(/\(/g) || []).length - (o.label.match(/\)/g) || []).length; if (d) throw new Error('line ' + (i + 1) + ': the choice label "' + o.label + '" has unbalanced brackets (write a comma inside a label as \\,)'); });
          } else {
            // round 14: "slider f = 0.5 in 0..1 step 0.05 | %" shows its value in that format (%, 1, ~1, $, ",", frac, deg)
            const fm = kind === 'slider' && body.match(/\s+\|\s*([^|]+?)\s*$/);
            if (fm) { c.fmt = fm[1]; body = body.slice(0, fm.index); }
            const rm = body.match(RANGE), sm = body.match(STEP);
            if (rm) { c.min = num(rm[1]); c.max = num(rm[2]); }
            if (sm) c.step = num(sm[1]);
            c.value = parseValue(body.replace(RANGE, '').replace(STEP, ''));
            if (kind === 'slider' && c.min === undefined) throw new Error('line ' + (i + 1) + ': a slider needs "in min..max"');
            if (kind === 'slider' && !c.step) c.step = (c.max - c.min) / 100;
          }
        }
        b.controls.push(c); continue;
      }
      throw new Error('line ' + (i + 1) + ': I do not understand "' + t.slice(0, 60) + '"');
    }
    b.sections.forEach(function (s) { s.code = s.lines.join('\n').replace(/^\n+|\s+$/g, ''); });
    b.controls.forEach(function (c) { if (c.kind === 'steps' && !c.captions.length) throw new Error('steps "' + c.name + '" needs numbered captions on the lines below it'); });
    return b;
  }
  // The values a figure starts with: its controls' defaults, then its let lines and compute section.
  // `others` holds the namespaces of earlier figures (by id), so one figure can read another.
  function figureDefaults(def, others) {
    const state = {};
    def.controls.forEach(function (c) { state[c.name] = c.value; });
    const derived = {};
    const sc = function (extra) { return scope(others, { doc: { here: '', read: {}, order: {}, level: 1 } }, state, derived, extra); };
    def.lets.forEach(function (l) { try { derived[l.name] = evaluate(l.expr, sc()); } catch (e) { derived[l.name] = undefined; } });
    const comp = def.sections.filter(function (s) { return s.kind === 'compute'; })[0];
    if (comp) { try { const r = run(comp.code, sc({ set: function () {} })); if (r && typeof r === 'object') for (const k in r) derived[k] = r[k]; } catch (e) {} }
    return Object.assign({}, state, derived);
  }

  return { at: at, noteFail: noteFail, takeFails: takeFails, parseFigure: parseFigure, parseValue: parseValue, figureDefaults: figureDefaults, H: H, fmt: fmt, frac: frac, format: format, texFormat: texFormat, splitFmt: splitFmt, evaluate: evaluate, run: run, scope: scope, fill: fill, EXPR: EXPR,
    parseDecls: parseDecls, scopeFor: scopeFor, reroll: reroll, parseAnswer: parseAnswer, matches: matches, near: near, example: example, formatHelp: formatHelp, normalize: normalize, unitOf: unitOf, rangeOf: rangeOf, inRange: inRange, accepts: accepts, rangeRight: rangeRight, rangeAnswer: rangeAnswer, labelsFrom: labelsFrom, relabel: relabel };
});
