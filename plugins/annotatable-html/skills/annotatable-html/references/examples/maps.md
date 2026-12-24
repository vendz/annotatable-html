---
title: Why every flat map of the Earth lies
layout: zoom
for: anyone puzzled by a world map
sources: Snyder 1987, Gauss 1827, Tissot 1881
reader: A curious adult. School geometry and a little trigonometry (cosine); no calculus.
goal: Look at any world map, say what it stretches and where, and explain why Greenland looks as big as Africa.
---
A globe cannot be flattened without stretching, so every flat map distorts. Mercator keeps shapes by widening rows toward the poles, so Greenland looks as big as Africa, which is 14 times larger.

:::map
:::figure One globe, three ways to flatten it
id: earth
stage: yes
height: 380
phone-height: 260
strip-height: 240
rail-key: yes
steps ph :
  1. **Curve** (box 1). A globe cut into five strips and laid flat leaves gaps.
  2. **Mercator** (box 2). Widen every row until the gaps close, then stretch it north–south as much. Rows near the poles spread far apart.
  3. **Circles** (box 3). Three circles of one size on the globe. Mercator draws the one at 70° north 2.9 times as wide and 2.9 times as tall.
  4. **Greenland** (box 4). Greenland has 2.2 million km², Africa 30.4 million km², 14 times more. On Mercator they look about the same size.
  5. **Equal area** (box 5). Squash each row north–south by as much as it was widened. Every area is now true; Greenland becomes a thin sliver.
fallback: A globe beside a flat map. Cut into strips, the globe leaves gaps. Mercator closes them by stretching, so a circle at 70° north draws 2.9 times as wide and Greenland looks as big as Africa. An equal-area map squashes the rows back, and Greenland shrinks to a sliver one fourteenth of Africa.
--- compute
const D = PI / 180, L0 = -80, L1 = 80, P0 = -35, P1 = 84;
const merc = p => log(tan(PI / 4 + p * D / 2));
const ea = p => sin(p * D);
const GL = [[-72.4,77.9],[-65.6,80.8],[-54.8,82.1],[-40.1,83.4],[-25.4,83],[-12.7,81.2],[-18.6,76.9],[-20.5,74],[-22.5,71],[-25.4,69.6],[-32.3,68.1],[-37.2,65.7],[-41.1,63.2],[-43,60.3],[-46,61],[-48.9,62.2],[-50.9,64.2],[-52.8,66.6],[-53.8,69.1],[-51.9,70.5],[-54.8,71.5],[-56.7,74],[-61.6,75.9],[-67.5,76.4],[-71.4,77.4]];
const AF = [[-18,14.9],[-17.3,21.3],[-13.4,27.9],[-10.2,30.4],[-6.3,36.3],[-2.3,35.6],[9.9,37.8],[10.9,34],[20,31.4],[25.1,32.2],[32.5,31.7],[34.3,28.3],[37.3,22.3],[39.3,16.2],[43.7,12.7],[51.7,11.9],[49.5,6.1],[44.4,1.5],[41.4,-2.1],[39.8,-6.1],[40.8,-11.2],[40.9,-15.3],[35.8,-22.4],[33.2,-26.4],[32.6,-29.3],[30.2,-31.8],[26.1,-34.2],[20,-35.3],[18.4,-34.5],[17.9,-31.5],[15,-27.4],[12.9,-21.3],[11.7,-17.3],[12.2,-13.2],[13.4,-9.2],[11.9,-5.6],[9.5,-1.1],[9.4,3.5],[8.7,4.4],[5.8,4.3],[1.8,6.4],[-2.3,4.8],[-7.9,4.4],[-11.9,7.1],[-13.7,9.6],[-15.5,11.1]];
// a true circle on the sphere: every point a = 7 degrees of arc from its centre
const circ = (l0, p0, a) => range(0, 49).map(i => { const t = i / 48 * TAU, q = p0 * D, d = a * D; const p = asin(sin(q) * cos(d) + cos(q) * sin(d) * cos(t)); const l = l0 * D + atan2(sin(t) * sin(d) * cos(q), cos(d) - sin(q) * sin(p)); return [l / D, p / D]; });
const rings = [0, 40, 70].map(p => circ(58, p, 7));
return { D, L0, L1, P0, P1, merc, ea, GL, AF, rings };
--- draw
const W = fig.W, H = fig.H, cp = fig.copy;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
const cols = 6, bh = 36, doors = !cp && !fig.phone;   // a phone has no room for six doors: the idea list sits right under the stage
const doorH = doors ? bh + 12 : 0;
const nameY = doorH + 14, bot = doorH + 30, top = H - 8, mh = top - bot;
const s = mh / (merc(P1) - merc(P0));
const mw = (L1 - L0) * D * s, labW = cp ? 4 : 34;
const x0 = W - labW - mw;
const X = l => x0 + (l - L0) * D * s;
const Yeq = bot - merc(P0) * s;
const proj = ph >= 4 ? ea : merc;
const Y = p => Yeq + proj(p) * s;
const P = pts => pts.map(([l, p]) => [X(l), Y(p)]);
// the globe, seen from above 30 degrees north
const gr = min((x0 - 16) / 2, mh / 2 - 4), gx = (x0 - 6) / 2, gy = bot + mh / 2;
const c0 = -5 * D, q0 = 30 * D;
const O = (l, p) => { const a = l * D - c0, b = p * D; return { x: gx + gr * cos(b) * sin(a), y: gy + gr * (cos(q0) * sin(b) - sin(q0) * cos(b) * cos(a)), z: sin(q0) * sin(b) + cos(q0) * cos(b) * cos(a) }; };
const front = pts => { const out = []; let cur = []; pts.forEach(q => { if (q.z > 0.02) cur.push([q.x, q.y]); else { if (cur.length > 1) out.push(cur); cur = []; } }); if (cur.length > 1) out.push(cur); return out; };
fig.circle(gx, gy, gr, { class: 'muted', fill: 'bg', w: 1.2 });
[-60, -30, 0, 30, 60].forEach(p => front(range(0, 73).map(i => O(-180 + i * 5, p))).forEach(sg => fig.path(sg, { class: 'muted', w: 0.7, opacity: 0.55 })));
[-95, -65, -35, -5, 25, 55, 85].forEach(l => front(range(0, 37).map(i => O(l, -90 + i * 5))).forEach(sg => fig.path(sg, { class: 'muted', w: 0.7, opacity: 0.55 })));
fig.text(gx, nameY, 'globe', { class: 'muted' });
fig.text(X(L0) + mw / 2, nameY, ph === 0 ? 'flat map' : ph >= 4 ? 'equal area' : 'Mercator', { class: 'muted', key: 'mapname' });
if (ph === 0) {
  // five 30-degree strips laid flat with their true widths: the gaps are what flattening leaves
  const yS = p => Yeq + p * D * s;
  fig.rect(X(L0), yS(P0), mw, yS(P1) - yS(P0), { class: 'muted', w: 1 });
  [-65, -35, -5, 25, 55].forEach((c, i) => {
    const ps = range(0, 25).map(j => P0 + (P1 - P0) * j / 24);
    const left = ps.map(p => [X(c) - 15 * D * s * cos(p * D), yS(p)]);
    const right = ps.slice().reverse().map(p => [X(c) + 15 * D * s * cos(p * D), yS(p)]);
    fig.path(left.concat(right, [left[0]]), { class: 'accent', fill: 'tint', w: 1, key: 'strip' + i });
  });
} else {
  // the map frame and its grid: meridians every 30 degrees, parallels at 0, 30, 60 (and 80 on Mercator)
  fig.rect(X(L0), Y(P0), mw, Y(P1) - Y(P0), { class: 'muted', w: 1, key: 'frame' });
  const pars = ph >= 4 ? [0, 60] : [0, 60, 80];
  pars.forEach(p => {
    fig.line(X(L0), Y(p), X(L1), Y(p), { class: 'muted', w: 0.7, opacity: 0.5, key: 'par' + p });
    if (!cp) fig.text(X(L1) + 5, Y(p), p + '°', { anchor: 'start', small: true, class: 'muted', key: 'pl' + p });
  });
}
if (ph >= 2) {
  rings.forEach((r, i) => {
    front(r.map(([l, p]) => O(l, p))).forEach(sg => fig.path(sg, { class: 'warn', w: 1.4 }));
    fig.path(P(r), { class: 'warn', w: 1.6, key: 'ring' + i });
  });
  if (ph === 2 && !cp) fig.text(X(36), Y(70), '2.9 ×', { class: 'warn', small: true, anchor: 'end' });
}
if (ph >= 3) {
  [[GL, 'alt'], [AF, 'good']].forEach(([shape, c]) => {
    fig.path(P(shape.concat([shape[0]])), { class: c, fill: 'tint', w: 1.3, key: c === 'alt' ? 'gl' : 'af' });
    front(shape.concat([shape[0]]).map(([l, p]) => O(l, p))).forEach(sg => fig.path(sg, { class: c, w: 1.3 }));
  });
  // on the equal-area map Greenland is a thin sliver along the top of the frame: its name sits just above the frame,
  // clear of the sliver and of the 60° line (no leader: a leader crossed the sliver)
  if (ph >= 4) fig.text(X(-35), Y(P1) + 12, 'Greenland', { class: 'alt', key: 'gln' });
  else fig.text(X(-35), Y(50), 'Greenland', { class: 'alt', key: 'gln' });
  fig.text(X(11), Y(17), 'Africa', { class: 'good', key: 'afn' });
}
if (doors) {
  const ids = [['curve', 'Curve'], ['mercator', 'Mercator'], ['circles', 'Circles'], ['greenland', 'Greenland'], ['equal', 'Equal area'], ['parallels', 'Tool: parallels']];
  const gap = 8, bw = (W - gap * (cols - 1)) / cols;
  ids.forEach(([id, nm], k) => {
    const c = k % cols, r = floor(k / cols);
    fig.box(c * (bw + gap), doorH - 4 - (r + 1) * bh - r * 10, bw, bh, nm, { door: id, on: doc.here ? doc.here === id : k === ph });
  });
}
:::

*{try: Press Next to flatten the globe one way after another, or tap a box to open that idea.}* The globe is on the left; the flat map is on the right, with its parallels marked in degrees north.
:::

## Curve: a globe will not lie flat {#curve stage="ph=0"}

A curved surface cannot be laid flat without tearing or stretching it, so no flat map can keep every distance on the Earth true.

Peel an orange and press the peel onto a table. It splits. The stage does the same with a globe: it cuts it into five strips along [[meridians|meridian]] and lays them flat. Each strip keeps its true width at every [[latitude]], so gaps open between the strips, and they grow toward the poles.

To close the gaps, a map must stretch the strips sideways. Every map [[projection]] is a choice about how to stretch.

Why can no clever trick avoid this? Carl Friedrich Gauss proved it in 1827 [2]. A sphere is curved the same way in every direction, and a flat sheet is not curved at all. Any map that kept every distance would keep the curve, which a flat sheet cannot have.

You can see the curve in one triangle. On a flat sheet, the three angles of any triangle add up to 180°. On a globe they add up to more.

:::figure A triangle on the globe
id: tri
height: 260
phone-height: 250
slider A = 90 in 10..170 step 10 : angle at the North Pole @pole
show the three angles add up to = (180 + A) + '°'
caption: The triangle runs down two meridians from the North Pole and closes along the equator. Both corners on the equator are 90°. With {{A}}° at the pole, the three add up to {{180 + A}}°, which is {{A}}° more than any flat triangle.
fallback: A triangle from the North Pole down two meridians 90° apart, closed along the equator, has three 90° corners, 270° in all.
--- draw
const W = fig.W, H = fig.H, D = PI / 180;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
const gr = min(W / 2 - 20, H / 2 - 14), gx = W / 2, gy = H / 2 - 4;
const c0 = (A / 2) * D, q0 = 42 * D;
const O = (l, p) => { const a = l * D - c0, b = p * D; return [gx + gr * cos(b) * sin(a), gy + gr * (cos(q0) * sin(b) - sin(q0) * cos(b) * cos(a))]; };
fig.circle(gx, gy, gr, { class: 'muted', fill: 'bg', w: 1.2 });
fig.path(range(0, 41).map(i => O(A / 2 - 90 + i * 4.5, 0)), { class: 'muted', w: 0.8, opacity: 0.6 });
const m1 = range(0, 19).map(i => O(0, i * 5)), m2 = range(0, 19).map(i => O(A, 90 - i * 5));
const base = range(0, 21).map(i => O(A - A * i / 20, 0));
fig.path(m1.concat(m2, base), { class: 'accent', fill: 'tint', w: 2.2, link: 'pole' });
const [nx, ny] = O(0, 90), [ax, ay] = O(0, 0), [bx, by] = O(A, 0);
fig.dot(nx, ny, { class: 'accent' });
fig.text(nx, ny, A + '°', { class: 'accent', bold: true, dy: -16 });
if (A >= 50) {
  fig.text(ax, ay, '90°', { dy: -14, dx: 22 });
  fig.text(bx, by, '90°', { dy: -14, dx: -22 });
} else fig.text((ax + bx) / 2, (ay + by) / 2, '90° and 90°', { dy: 18 });
:::

:::alt analogy
Wrap a sheet of paper around a ball. It crumples at once, because paper bends in one direction at a time and a ball curves in two. Any map is that sheet, smoothed flat by stretching some parts more than others.
:::

:::check A map keeps every distance from the North Pole true. Must it get some other distance wrong?
Yes. The 60° north [[parallel]] is 30° of arc from the pole, so this map draws it as a circle with that true radius. A flat circle of that radius is 2π × (π/6)R ≈ 3.29R around. The real parallel is 2π × cos 60° × R ≈ 3.14R around. So the map draws the 60° parallel about 4.7% too long. Keeping one set of distances forces an error in another.
:::

## Mercator: widen each row to keep shapes {#mercator stage="ph=1" needs="parallels"}

Mercator widens each row of the map by 1 ÷ cos(latitude) and stretches it north–south by the same amount, so small shapes and angles stay true.

Gerardus Mercator drew his world map in 1569 for sailors [6]. All meridians on it are straight, parallel lines, the same distance apart. But on the globe the meridians meet at the poles. So every row of the map is wider than the real Earth at that latitude.

The [[parallel]] at latitude φ (the Greek letter phi) is cos φ times as long as the equator (see the tool on parallels). To draw it as long as the equator, Mercator widens it by 1 ÷ cos φ. Then it stretches the same row north–south by the same amount. A small circle widened and heightened by the same amount is still a circle. A map that keeps small shapes and angles true is [[conformal]].

:::formula
$$\v{k} = \frac{1}{\cos\v{\varphi}}$$
- \(k\): the [[scale factor]], how many times longer the map draws a short distance than the globe does, in any direction. *e.g. 2*
- \(\varphi\): the latitude. *e.g. 60° north*

Say it: Mercator draws every short distance at latitude φ longer by one over the cosine of φ, the same amount east–west and north–south.

Numbers: $$k = \frac{1}{\cos 60^\circ} = \frac{1}{0.5} = 2$$
:::

:::steps The stretch at 60° north
At 60° north, how much longer and how much larger does Mercator draw a town than the globe does?

#### Find how long the parallel is
cos 60° = 0.5, so the 60° parallel is half as long as the equator: 20,038 km against 40,075 km (12,451 mi against 24,901 mi).

#### Widen the row to the equator's length
The map draws it as long as the equator, so it widens it 1 ÷ 0.5 = 2 times.

#### Stretch north–south by the same amount
To keep shapes, Mercator also makes the row 2 times as tall.

#### Multiply the two stretches for area
2 × 2 = 4. A town at 60° north draws 4 times larger than a town of the same size on the equator.
:::

That is the price of keeping shapes. The stretch grows without limit toward the poles: at 80° the scale factor is 5.8, and the poles themselves never fit on the map.

:::check The width of a road
var phi = 50 | 30..75 step 5 | latitude
ask: A straight road runs 10 km east–west at {{phi}}° north. How long does Mercator draw it, in kilometers at the map's equator scale?
answer: 10 / cos(phi * PI / 180)
unit: km
tolerance: 2%
trap: 10 * cos(phi * PI / 180) | You multiplied by cos φ. That is how much shorter the parallel is on the globe; the map widens it, so divide.
trap: 10 / cos(phi * PI / 180) ** 2 | You used the area stretch, 1 ÷ cos² φ. A length is stretched only once.
hint: Mercator widens every east–west length by 1 ÷ cos φ. Find cos φ first.
why: cos {{phi}}° = {{cos(phi * PI / 180)|3}}, so the road draws 10 ÷ {{cos(phi * PI / 180)|3}} = {{10 / cos(phi * PI / 180)|1}} km.
:::

:::deep Where Mercator puts each parallel
Mercator places latitude φ at a height y above the equator, with R the globe's radius:

$$y = R\,\ln\tan\!\Big(45^\circ + \frac{\varphi}{2}\Big)$$

At 60° this gives y = 1.317R, though 60° is only 1.047R of arc from the equator on the globe. At 85° it gives 3.13R, and at 90° it is infinite. Most Mercator maps stop near 85°. The rhumb line, a course on one steady compass heading, is a straight line on this map. That is why sailors used it. Across one city the stretch barely changes, so a street map on Mercator keeps corners square and sizes almost true. Web maps use a form of Mercator for this reason.
:::

## Circles: Tissot's circles show the stretch {#circles stage="ph=2"}

Draw the same small circle all over the globe and project it: where it grows, the map enlarges; where it turns into an oval, the map bends shapes.

Nicolas Tissot published this test in 1859 and in full in 1881 [3]. Each small circle on the globe becomes an ellipse on the map, his [[indicatrix]]. Two numbers describe it: the east–west stretch \(k\) and the north–south stretch \(h\).

- **Area** grows by \(h \times k\).
- **Shapes** stay true only when \(h = k\): the ellipse is still a circle.
- **The worst angle error** grows as the ellipse gets flatter.

:::figure What a small circle becomes
id: tissot
height: 290
phone-height: 300
number lat = 60 in 0..80 step 5 : latitude in degrees north
choice proj = merc from merc|Mercator, ea|equal area, eq|plain grid : map
let c = cos(lat * PI / 180)
let k = 1 / c
let h = proj === 'merc' ? 1 / c : proj === 'ea' ? c : 1
let ar = h * k
let om = 2 * asin(abs(k - h) / (k + h)) * 180 / PI
show east–west stretch = k | 2
show north–south stretch = h | 2
show area = ar | 2
show worst angle error = fmt(om, 0) + '°'
caption: At {{lat}}° north, {{proj === 'merc' ? 'Mercator draws the circle ' + fmt(k, 2) + ' times as wide and ' + fmt(k, 2) + ' times as tall. It stays round, but covers ' + fmt(ar, 2) + ' times the area.' : proj === 'ea' ? 'the equal-area map draws it ' + fmt(k, 2) + ' times as wide and ' + fmt(h, 2) + ' times as tall. The area is true, but the circle is now an oval, and angles can be off by ' + fmt(om, 0) + '°.' : 'the plain grid (rows and columns of equal size, no north–south stretch) draws it ' + fmt(k, 2) + ' times as wide and its true height. It is both larger (' + fmt(ar, 2) + ' times) and an oval.'}} The dashed circle is its size on the globe.
fallback: At 60° north, Mercator draws a small circle twice as wide and twice as tall, a circle 4 times the area. The equal-area map draws it twice as wide and half as tall: true area, but an oval.
--- draw
const W = fig.W, H = fig.H;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
const sx = 46, y0 = 22, sc = (H - 44) / 80;
fig.line(sx, y0, sx, y0 + 80 * sc, { class: 'muted', w: 1.4 });
[0, 30, 60, 80].forEach(p => {
  fig.line(sx - 4, y0 + p * sc, sx + 4, y0 + p * sc, { class: 'muted', w: 1.2 });
  fig.text(sx - 9, y0 + p * sc, p + '°', { anchor: 'end', small: true, class: 'muted' });
});
fig.handle({ x: sx, y: y0 + lat * sc, aria: 'latitude', drag: (x, y) => ({ lat: clamp(round((y - y0) / sc / 5) * 5, 0, 80) }) });
const kmax = 1 / cos(80 * PI / 180);
const cx = sx + (W - sx) / 2 + 8, cy = H / 2;
const r0 = min((W - sx - 40) / (2 * kmax), (H - 24) / (2 * kmax));
fig.ellipse(cx, cy, r0 * k, r0 * h, 0, { class: 'accent', fill: 'tint', w: 2 });
fig.circle(cx, cy, r0, { class: 'muted', dash: '3 3', w: 1.2 });
:::

*{try: Drag the dot on the latitude line, type a latitude, or switch the map.}*

:::alt simpler
Think of each circle as a coin pressed onto the globe. Mercator blows every coin up evenly, more near the poles, so coins stay round but grow. An equal-area map squeezes each coin into an oval of the same area. No map keeps every coin round and the same size.
:::

:::check Could some map draw every one of Tissot's circles as a circle of one size?
No. A same-size circle everywhere means every short distance is true in every direction, which is a map with no stretch at all. The triangle on the globe shows why that is impossible: its angles add up to more than 180°, and no flat triangle can. So a map can keep the circles round (Mercator) or keep their areas equal, but never both everywhere.
:::

## Greenland: far north, drawn 17 times too big {#greenland stage="ph=3"}

Greenland lies between 60° and 83.7° north, where Mercator enlarges area 4 to 83 times, so it looks as big as Africa though Africa is 14 times larger.

Greenland covers 2.17 million km² (836,000 sq mi) [4]. Africa covers 30.37 million km² (11.7 million sq mi) [5]. That is 14 times more. Mercator enlarges area by \(k^2 = 1 / \cos^2\varphi\), and Greenland is far north:

| Latitude | Where | Area drawn |
|---|---|---:|
| 0° | central Africa | 1 × |
| 35° | the tips of Africa | 1.5 × |
| 60° | Greenland's south tip | 4 × |
| 72° | Greenland's middle | 10.5 × |
| 83.7° | Greenland's north tip | 83 × |

Why does the whole of Greenland draw about 17 times, when its middle draws 10.5 times? The stretch grows faster and faster toward the pole. The land north of the middle draws 10.5 to 83 times; the land south of it only 4 to 10.5 times. So the average comes out near 17.

Over the outline below, Greenland draws about 17 times its true area, and Africa about 1.1 times. So on Mercator, Greenland looks about as big as Africa.

:::figure Greenland's size on Mercator, by latitude
id: slide
height: 340
phone-height: 340
hidden g = 72 in 0..72 step 1
show Greenland drawn at = fmt(gi, 1) + ' × its true area'
show Africa drawn at = fmt(ai, 1) + ' × its true area'
caption: With its middle at {{g|0}}° north, Greenland draws {{gi|1}} times its true area, and {{fmt(100 * gm / am, 0)}}% of Africa's size on this map. Its true size is {{fmt(100 * gt / at, 0)}}% of Africa's.
fallback: At its real place, 72° north, Greenland draws about 17 times its true area and looks about as big as Africa. Moved to the equator, it shrinks to its true size, about 7% of Africa's.
--- compute
const D = PI / 180;
const merc = p => log(tan(PI / 4 + p * D / 2));
const GL = [[-72.4,77.9],[-65.6,80.8],[-54.8,82.1],[-40.1,83.4],[-25.4,83],[-12.7,81.2],[-18.6,76.9],[-20.5,74],[-22.5,71],[-25.4,69.6],[-32.3,68.1],[-37.2,65.7],[-41.1,63.2],[-43,60.3],[-46,61],[-48.9,62.2],[-50.9,64.2],[-52.8,66.6],[-53.8,69.1],[-51.9,70.5],[-54.8,71.5],[-56.7,74],[-61.6,75.9],[-67.5,76.4],[-71.4,77.4]];
const AF = [[-18,14.9],[-17.3,21.3],[-13.4,27.9],[-10.2,30.4],[-6.3,36.3],[-2.3,35.6],[9.9,37.8],[10.9,34],[20,31.4],[25.1,32.2],[32.5,31.7],[34.3,28.3],[37.3,22.3],[39.3,16.2],[43.7,12.7],[51.7,11.9],[49.5,6.1],[44.4,1.5],[41.4,-2.1],[39.8,-6.1],[40.8,-11.2],[40.9,-15.3],[35.8,-22.4],[33.2,-26.4],[32.6,-29.3],[30.2,-31.8],[26.1,-34.2],[20,-35.3],[18.4,-34.5],[17.9,-31.5],[15,-27.4],[12.9,-21.3],[11.7,-17.3],[12.2,-13.2],[13.4,-9.2],[11.9,-5.6],[9.5,-1.1],[9.4,3.5],[8.7,4.4],[5.8,4.3],[1.8,6.4],[-2.3,4.8],[-7.9,4.4],[-11.9,7.1],[-13.7,9.6],[-15.5,11.1]];
// move Greenland along its own meridian (42 degrees west) on the sphere, so its true shape and area stay the same
const toV = ([l, p]) => [cos(p * D) * cos(l * D), cos(p * D) * sin(l * D), sin(p * D)];
const toLL = ([x, y, z]) => [atan2(y, x) / D, asin(clamp(z, -1, 1)) / D];
const ax = [cos(48 * D), sin(48 * D), 0], t = (72 - g) * D;
const rot = v => { const c = cos(t), sn = sin(t), d = ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]; const cr = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]]; return [0, 1, 2].map(i => v[i] * c + cr[i] * sn + ax[i] * d * (1 - c)); };
const GM = GL.map(q => toLL(rot(toV(q))));
const shoe = pts => abs(sum(pts.map((q, i) => { const r = pts[(i + 1) % pts.length]; return q[0] * r[1] - r[0] * q[1]; }))) / 2;
const trueA = P => shoe(P.map(([l, p]) => [l * D, sin(p * D)]));
const mapA = P => shoe(P.map(([l, p]) => [l * D, merc(p)]));
const gt = trueA(GM), at = trueA(AF), gm = mapA(GM), am = mapA(AF);
const low = min(...GM.map(q => q[1]));
return { D, merc, GM, AF, gt, at, gm, am, gi: gm / gt, ai: am / at, low };
--- draw
const W = fig.W, H = fig.H;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
const L0 = -80, L1 = 60, P0 = -37, P1 = 84;
const s = (H - 16) / (merc(P1) - merc(P0)), mw = (L1 - L0) * D * s;
const x0 = (W - mw) / 2 - 14;
const X = l => x0 + (l - L0) * D * s, Y = p => 8 + (merc(p) - merc(P0)) * s;
const P = pts => pts.concat([pts[0]]).map(([l, p]) => [X(l), Y(p)]);
fig.rect(X(L0), Y(P0), mw, Y(P1) - Y(P0), { class: 'muted', w: 1 });
[0, 30, 60].forEach(p => {
  fig.line(X(L0), Y(p), X(L1), Y(p), { class: 'muted', w: 0.7, opacity: 0.5 });
  fig.text(X(L1) + 5, Y(p), p + '°', { anchor: 'start', small: true, class: 'muted' });
});
fig.path(P(AF), { class: 'good', fill: 'tint', w: 1.3 });
fig.text(X(13), Y(18), 'Africa', { class: 'good' });
fig.path(P(GM), { class: 'alt', fill: 'tint', w: 1.3 });
fig.text(X(-42), Y(low), 'Greenland', { class: 'alt', dy: 14 });
fig.handle({ x: X(-42), y: Y(g), aria: 'Greenland', valueText: fmt(g, 0) + '° north', drag: (x, y) => { const m = merc(P0) + (y - 8) / s; return { g: clamp((2 * atan(exp(m)) - PI / 2) / D, 0, 72) }; } });
:::

*{try: Drag the dot in Greenland down toward the equator, or focus it and use the arrow keys (one degree a press).}* The outlines are simplified, but sized to the true areas: Greenland 2.2 million km², Africa 30.4 million km².

:::check How much bigger, at another latitude?
var phi = 65 | 50..80 step 5 | latitude
ask: A lake sits at {{phi}}° north. How many times its true area does Mercator draw it?
answer: 1 / cos(phi * PI / 180) ** 2
tolerance: 3%
trap: 1 / cos(phi * PI / 180) | That is the stretch in one direction. Area is stretched east–west and north–south, so square it.
trap: cos(phi * PI / 180) ** 2 | You found how much smaller the globe's row is. The map enlarges, so take one over it.
hint: Mercator stretches by 1 ÷ cos φ in each of two directions.
why: 1 ÷ cos² {{phi}}° = 1 ÷ {{cos(phi * PI / 180) ** 2|3}} = {{1 / cos(phi * PI / 180) ** 2|1}} times.
:::

> [!NOTE]
> Antarctica has the same problem, worse. Mercator maps usually cut it off, or draw it as a band along the bottom far wider than the real continent.

## Equal area: squash rows to keep area {#equal stage="ph=4"}

An equal-area map squashes each row north–south by exactly as much as it widens it, so every area is true and shapes near the poles flatten.

Johann Heinrich Lambert described the simplest one in 1772. It widens each row by 1 ÷ cos φ, like Mercator, but makes it cos φ times as tall. The two cancel:

:::formula
$$\v{h}\cdot\v{k} = \cos\v{\varphi}\cdot\frac{1}{\cos\v{\varphi}} = 1$$
- \(h\): the north–south stretch. *e.g. 0.5 at 60°*
- \(k\): the east–west stretch. *e.g. 2 at 60°*
- \(\varphi\): the latitude. *e.g. 60° north*

Say it: what the map gains in width it loses in height, so every area comes out true.

Numbers: $$h \cdot k = 0.5 \times 2 = 1$$
:::

On this map Greenland and Africa show at their true 1 to 14. The price is shape. At 60° north a small circle becomes an oval 2 ÷ 0.5 = 4 times as wide as it is tall. The Gall–Peters map, which caused a stir in the 1970s, is this same map squeezed east–west and stretched north–south, so it looks less flat at middle latitudes.

:::alt analogy
Roll out pizza dough. Make it wider and it gets thinner: the amount of dough stays the same. An equal-area map does that to each row of the globe. A conformal map is dough that is somehow made bigger in both directions at once, and so must gain dough.
:::

Most world maps today pick neither extreme. The Robinson and Winkel tripel maps let both area and shape go a little wrong everywhere, so no place goes very wrong.

:::check Which map for the job?
ask: Shade each country by its share of the world's forest area.
options: Mercator | equal-area
answer: equal-area
why: Mercator | Mercator draws northern forests in Canada and Russia up to many times too big, so the shading misstates the share.
why: equal-area | A share of area reads fairly only when equal areas look equal.
hint: Ask: does the job compare areas, or follow directions and shapes?
practice: Plan a sea route on one steady compass heading. | Mercator | On Mercator a steady compass heading is a straight line. | This job follows a direction, not an area. Which map keeps directions true?
practice: Show where people live, one dot per 10,000 people. | equal-area | Dots per area read fairly only when equal areas look equal. | Think of Canada on Mercator: its dots would spread over land drawn far too big. Which map keeps dots per area fair?
practice: Zoom into a street map of one city on a phone. | Mercator | Across one city the area error is tiny, and true angles keep streets square. Web maps use a form of Mercator for this reason. | One city spans a few kilometers, so the stretch is almost the same across it. What matters more here: true areas, or street corners that stay square?
practice: Compare the land area of Greenland and of Mexico. | equal-area | A size comparison needs true areas. | Greenland sits far north, where Mercator stretches area the most. Which map draws both at their true size?
:::

## Tool: parallels shrink toward the poles {#parallels stage="ph=1" primer="Do you know why the circle of latitude at 60° north is half as long as the equator?"}

The circle of latitude at φ is cos φ times as long as the equator, because its radius is the Earth's radius times cos φ.

A [[parallel]] is the circle you trace by walking east at one latitude. The equator is the longest. Toward the poles the circles get smaller, and at the pole the circle is a point. Picture a slice through the Earth's axis: the parallel's radius is the side next to the angle φ in a right triangle whose long side is the Earth's radius R. So the radius is R cos φ.

:::formula
$$\v{C} = 2\pi\,\v{R}\,\cos\v{\varphi}$$
- \(C\): the length of the parallel. *e.g. 20,038 km*
- \(R\): the Earth's radius at the equator. *e.g. 6,378 km*
- \(\varphi\): the latitude. *e.g. 60°*

Say it: the circle at latitude φ is the equator's length times cos φ.

Numbers: $$C = 40{,}075 \times 0.5 \approx 20{,}038\ \text{km}$$
:::

:::check At what latitude is a parallel one quarter as long as the equator?
Where cos φ = 0.25, which is about 75.5°. Mercator must widen that row 4 times, and so draws areas there 16 times too big.
:::

## Words used here

:::terms
- **latitude**: how far north or south of the equator a place is, as an angle from 0° to 90°.
- **meridian**: a line from pole to pole joining places with the same longitude.
- **parallel**: a circle around the Earth joining places with the same latitude.
- **projection**: a rule that turns each point of the globe into a point on a flat map.
- **conformal**: keeps small shapes and angles true; Mercator is conformal.
- **scale factor**: how many times longer the map draws a short distance than the globe does.
- **indicatrix**: the ellipse a small circle on the globe becomes on the map, after Tissot.
:::

## Sources

1. John P. Snyder, *Map Projections: A Working Manual*, US Geological Survey Professional Paper 1395, 1987. Formulas for Mercator, Lambert's equal-area map and Tissot's indicatrix. (from memory)
2. Carl Friedrich Gauss, *Disquisitiones generales circa superficies curvas*, 1827. The theorem that a sphere cannot be mapped flat without stretching. (from memory)
3. Nicolas Auguste Tissot, *Mémoire sur la représentation des surfaces et les projections des cartes géographiques*, 1881. (from memory)
4. CIA, *The World Factbook*, "Greenland": total area 2,166,086 km². (from memory)
5. *Encyclopaedia Britannica*, "Africa": about 30,370,000 km², islands included. (from memory)
6. Gerardus Mercator, *Nova et aucta orbis terrae descriptio ad usum navigantium emendate accommodata*, Duisburg, 1569. (from memory)
