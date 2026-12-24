// The stage's motion, filmed mid-step: a mark that sits still from one step to the next must not travel
// in between (two places trading bodies, a lit outline handing its shape to another mark). Used by
// check-doc.mjs; runs in the page with motion on. Returns one line per swap found.
export const MOTION_AUDIT = async ({ midMs, settleMs }) => {
  const st = document.querySelector('main .is-stage') || document.querySelector('figure.xp[data-stage]');
  const svg = st && st.querySelector('svg.xp-svg, .xp-stage svg');
  const next = st && st.querySelector('.xp-next');
  if (!svg || !next) return [];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const kind = e => e.tagName + '.' + (e.getAttribute('class') || '').split(/\s+/).filter(c => /^xp-/.test(c)).sort().join('.');
  const marks = () => [...svg.querySelectorAll(':scope > *:not(g.xp-fading):not(defs)')].map(e => { const r = e.getBoundingClientRect(); return { e, k: kind(e), x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, op: +(e.getAttribute('opacity') ?? 1) }; });
  const label = m => (m.e.getAttribute('data-key') || m.e.getAttribute('data-link') || (m.e.tagName === 'text' ? m.e.textContent.trim() : '') || m.k).slice(0, 30);
  const out = [];
  const words = (minOp) => {
    const op = e => { let o = 1; for (let n = e; n && n !== st; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
    const m = new Map();
    [...st.querySelectorAll('.xp-overlay > *, svg text')].filter(e => e.getClientRects().length && e.textContent.trim().length > 1 && op(e) > minOp)
      .forEach(e => { const r = e.getBoundingClientRect(), t = e.textContent.trim(); if (!m.has(t)) m.set(t, []); m.get(t).push([r.x + r.width / 2, r.y + r.height / 2]); });
    return m;
  };
  st.scrollIntoView({ block: 'center' });
  // back to step 1
  for (let i = 0; i < 20 && !st.querySelector('.xp-prev')?.disabled; i++) { st.querySelector('.xp-prev').click(); await wait(30); }
  await wait(settleMs);
  const total = +((st.querySelector('.xp-count') || {}).textContent || '').split('/')[1] || (window.FIGS && FIGS.stage && FIGS.stage.steps && FIGS.stage.steps.length) || 1;
  for (let step = 1; step < total && !next.disabled; step++) {
    const was = marks().filter(m => m.w + m.h > 0), wasW = words(0.5);
    next.click();
    // round 10: mid-move, one word shows in one place: a label that only moves slides, it never fades out at its
    // old place while a copy fades in at the new one. A word may show as many times as the pictures before and
    // after the move show it, never more.
    const samples = [];
    await wait(Math.min(50, midMs)); samples.push(words(0.15));
    await wait(Math.max(0, midMs - 50)); samples.push(words(0.15));
    const els = [...svg.querySelectorAll(':scope > *:not(g.xp-fading):not(defs)')];
    const mid = new Map(els.map(e => { const r = e.getBoundingClientRect(); return [e, { x: r.x + r.width / 2, y: r.y + r.height / 2 }]; }));
    await wait(110); samples.push(words(0.15));
    await wait(Math.max(0, settleMs - 110));
    const nowW = words(0.5), flagged = new Set();
    samples.forEach(sm => sm.forEach((ps, t) => {
      const lim = Math.max((wasW.get(t) || []).length, (nowW.get(t) || []).length);
      if (ps.length > Math.max(1, lim) && !flagged.has(t)) { flagged.add(t); const d = Math.max(...ps.slice(1).map(p => Math.hypot(p[0] - ps[0][0], p[1] - ps[0][1]))); if (d > 8) out.push(`step ${step} to ${step + 1}: "${t.slice(0, 30)}" shows in two places at once mid-move (${Math.round(d)}px apart): a label that keeps its words must slide to its new place, not fade out at one and in at the other`); }
    }));
    const now = marks().filter(m => m.w + m.h > 0);
    for (const m of now) {
      // it did not move: the same kind of mark sat at the same place, the same size, one step before
      // round 14: a keyed mark is itself: it sat still only if the mark with its key sat there (a card in a pile that
      // closes up takes a neighbour's old place, and travels there)
      const key = m.e.getAttribute('data-key');
      const still = was.some(o => o.k === m.k && (key === null || o.e.getAttribute('data-key') === key) && Math.abs(o.x - m.x) < 1.5 && Math.abs(o.y - m.y) < 1.5 && Math.abs(o.w - m.w) < 2 && Math.abs(o.h - m.h) < 2);
      const p = mid.get(m.e); if (!still || !p) continue;
      const off = Math.hypot(p.x - m.x, p.y - m.y), size = Math.max(m.w, m.h, 8);
      if (off > size) out.push(`step ${step} to ${step + 1}: "${label(m)}" sits still between the two steps but travels ${Math.round(off)}px mid-move (more than its own ${Math.round(size)}px): marks are matched to the wrong partner`);
    }
  }
  return out;
};
