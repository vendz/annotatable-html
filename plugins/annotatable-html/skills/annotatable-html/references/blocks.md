# Blocks: exact syntax

This is the one syntax reference. SKILL.md step 5 says when to use each block. Everything a figure needs is here; the example docs in `references/examples/` are examples, not the reference.

Every block opens with a line that starts with `:::name` and closes with a line that is only `:::`. Blocks may nest (a `:::formula` inside a `:::deep`). The inside is ordinary Markdown: math, tables, figures and code fences all work. A `##` heading closes any block left open, and the page shows a quiet note; the checker reports it.

Without the page script (or before it runs), every block shows in full as plain content. Nothing is ever lost. A block that cannot be built shows as its source with a note naming its line.

## The doc and its ideas

```markdown
---
title: How a robot works out where it is
layout: zoom
for: Computational Robotics final
sources: lectures 3 to 5
date: Dec 17, 2026
repo: ~/code/project
---
The answer, in one or two sentences. Shown large.

## A plain claim as the heading {#short-id}

The gist: the first paragraph under the heading, one sentence.

Everything else in the section is the Explain layer.
```

- `title:` is required. `layout: zoom` makes a zoom doc; leave it out for a plain doc.
- `for:`, `sources:` and `date:` show as chips under the title. Keep `sources:` under about eight words.
- `repo:` is the folder `:::code` reads from (codebase docs).
- `open: overview`, `explain` or `everything` sets the depth the doc opens at for a first-time reader (a returning reader gets the depth they left). A reference opens at `explain`; in a plain doc `explain` and `everything` both show it all. Any other value is reported.
- `kind: reference` marks a lookup doc (plan 9): Overview keeps every table and the line that leads into it, so the lookup tables never hide behind a fold. Any other `kind:` gets a note when the doc is built.
- A link to an idea in the text (`[Rate limits](#limits)`) opens that idea at Explain and scrolls to it.
- Text before the first `##` is the intro: the answer, the `:::map`, and any warning that applies to the whole doc.
- `reader:` and `goal:` in the front matter are not shown. The tutor reads them before every answer.
- `## Heading {#id primer="Do you remember …?" needs="a b" stage="ph=1"}`: `primer` asks the reader at the top whether they remember this idea ("Not really" moves it before the first idea that `needs` it, and every number follows); `needs` lists the ids this idea builds on; `stage` sets what the stage shows for this idea (see "The stage"). Double quotes only.
- A heading's `{#id}` sets the id. Without it, the id is the heading in lowercase with dashes.
- A section that is only a `:::terms` block (no gist) becomes the glossary, not an idea.
- A closing `## Sources` (or `## References`) section with a numbered list is end matter too: no gist, no stage, after the glossary. At Overview it shows as one line ("10 sources · show the list"); Explain and Everything show the list, and a tapped `[n]` opens it. `[3]` or `[2, 5]` in the text becomes a small link to that item; a number with no item is reported.

## :::map and the stage

`:::map` holds the doc's opening picture. It is either the stage (a figure that moves) or a still `<svg>`.

### The stage

One figure per doc may say `stage: yes`. Put it inside `:::map`.

```markdown
:::map
:::figure One request through the system
id: spine
stage: yes
height: 300
strip-height: 150
steps st :
  1. **A way in** (box 1). The agent calls the library.
  2. **Get a browser** (box 2). `openBrowser()` starts Chrome.
  3. **Tests** (box 3). Each job has its own suite.
fallback: A call enters through the library, gets a browser, reads the page and acts on it.
--- compute
const stops = ['entry', 'browser', 'tests'];
return { at: stops[st] };
--- draw
const W = fig.W, H = fig.H;
fig.view({ x: [0, W], y: [0, H], pad: 0 });            // pixel units; y = 0 is the bottom edge
const lit = k => doc.here ? doc.here === k : at === k;
const k = Math.min(1, H / 300);   // drawn for 300px. A strip is strip-height tall; the rail copy is 0.9 × strip-height tall and 210 to 260px wide
const rh = 44 * k, bh = 56 * k, by = H - rh - 10 * k - bh;   // so every row and gap scales by k
fig.box(0, H - rh, W, rh, fig.copy ? 'In' : 'Ways in', { door: 'entry', on: lit('entry') });
fig.box(0, by, W / 2 - 5, bh, fig.copy ? 'Browser' : 'Get a browser', { door: 'browser', on: lit('browser') });
fig.box(0, 0, W, rh, 'Tests', { door: 'tests', on: lit('tests') });
if (st >= 1) fig.text(W * 3 / 4, by + bh / 2, 'Chrome', { class: 'accent', small: true });   // each step adds a part of its own,
if (st === 2) fig.dot(W / 4, by + bh - 6, { class: 'good' });                                 // not only a lit box
:::

*{try: Step through one request, or tap a box to open that part.}*
:::

## Get a browser {#browser stage="st=1"}
```

- `steps` are the numbered ideas, in order: **step N lights box N and only box N.** The checker fails a stage whose step count differs from its numbered boxes, a step that lights another box, and two boxes with one number.
- The stage never plays itself. It opens on step 1 and moves on Next, the scrubber, a door or the arrow keys. `play: once` in an older doc is ignored.
- `fig.box(…, { door: 'idea-id' })` is a door: a click, or Enter on the focused door, opens that idea. The kit writes the idea's number in the box, lights it while that idea is read (unless you pass `on:`), and adds a check mark once it is read. If you pass `on:` to light the step's door, keep the reading light too: `on: doc.here ? doc.here === id : i === st`. A Tool idea's door has no number and a dashed outline, and its name is the heading's words up to the noun after "Tool:" ("Tool: bell curve"; it may break into two lines). A door name fits about 9 letters a line: a phone holds 4 doors to a row, and a longer name shrinks, then breaks into two lines, then fails the checker. Name the idea so the words before its colon are short ("Negative", not "Negative edges"). Lay doors out in idea order; numbers out of order confuse the reader.
- A heading's `stage="name=value; name2=value"` names the stage values for that idea. Step values count from 0, as in the draw code. A value may read an idea's own figure, `stage="ph=2; sig=beam.sig"`: the rail copy then follows that figure's control while the idea is read. The checker reports a name the stage does not have.
- When a step, toggle or choice changes, the stage and its copies move smoothly from the old picture to the new one (skipped for reduced motion). The rail copy shows only on wide screens; phones and tablets get the strips.
- `fig.rail` is true in the rail copy only. `doc.num['id']` is the number an idea shows (none for a Tool idea), `doc.tool['id']` is true for a Tool idea.
- The same draw code draws three sizes: the stage itself, a strip at the head of each idea that has `stage=` and no picture of its own (`strip-height:`, default 60% of `height:`; an idea with a figure, a drawing or a diagram in its open text shows that instead, and the checker still compares every idea's copy), and on wide screens one copy 210 to 260px wide (by screen width) and 0.9 × `strip-height:` tall pinned in the left rail. `fig.copy` is true in the strip and the rail copy: use it to leave out the doors and detail. Size things from `fig.W` and `fig.H`: scale every fixed row, gap and bar height by `k = fig.H / <the height you drew for>`, as the template does. The checker fails a mark or label past the rail copy's edge, and a label the kit had to push onto a bar.
- All copies share the stage's values. A toggle the reader sets on the stage shows in every copy.
- `doc.here` is the id of the idea being read ('' at the top), `doc.read['id']` is true once read, `doc.order['id']` is the idea's number. Every figure can use them.
- Keep the stage to `steps` plus at most two controls. Its number boxes stay out of `more:`: the checker fails a phone stage whose number boxes are all folded away.
- **Step 1 is the first screen.** Places and containers (rooms, layers, organs, axes, boxes) show from step 1. Things the process makes appear at the step that makes them. The checker fails a stage whose step 1 draws on less than half the area its busiest step draws on (door buttons left out when the drawing has marks of its own).
- **Each idea owns a part.** Every step adds a mark, a label or a value of its own. The checker compares the ideas' strips with what is lit left out, and fails two that match. Every Tool idea needs `stage=` too: it names the step that uses it (`{#bell stage="ph=2"}`), and is then exempt from owning a part. Listing it in an idea's `needs=` is not enough; the checker fails a Tool with no `stage=`, because its strip would show step 1.
- **A value sits in the part it belongs to**, in that part's box or lane, never in a neighbour's.
- **A step's new label sits beside the mark it names.** The checker fails a new label more than 40px from every mark that step adds. Use a short leader line when it cannot fit.
- **The stage shows what is new.** At each step the kit dims the marks and labels the step before drew exactly the same, and draws the step's new or changed marks in full color with one short pulse (none with reduced motion, none on paper). Doors, buttons and handles keep their own look. Draw nothing extra for it; a mark that changes (lit, moved, recolored) counts as new.
- **Name a mark that moves between steps:** `fig.dot(x, y, { key: 'robot' })`. The stage then slides that mark from its old place, and leaves the others still. A named `fig.box` (a card sorted into a bin) travels the same way, with its label; give each card a key that stays with it (`key: 'card-' + item.id`), never its slot number. Unnamed marks are matched by what they draw, then by order.
- **The phone's first screen shows the stage's Next button, box 1 and step 1's text, with 16px to spare**, also for a returning reader (the "Back to …" line then takes the sources line's place). A 50-word answer fills half a phone; keep it near 35 words, keep step 1's text to two short lines, and lower `phone-height:` until the checker passes. A row or frame that is still empty at step 1 (a terminal before anything runs) shows what is already there (the real startup output), or a placeholder that counts as drawn: a labeled dashed box (`fig.box(x, y, w, h, 'nothing sent yet', { dash: true, muted: true })`) or a tinted track (`fig.rect(…, { fill: 'tint' })`). **Copies drop placeholders** (strips, the rail and paper show what is there, not "comes later"). So a band that only a placeholder fills at step 1 is empty in a strip: when `fig.copy` is true, draw the real part that step shows, or move the rows together to close the gap (`const gap = fig.copy ? 6 : 40`). A row whose value comes at a later step is its empty track, never a copy of the row above (a waterfall that draws every row at the first value says the later steps cost nothing). A track is quieter than the mark it waits for: the height of that mark (a bar's height, not the row's), with `opacity: 0.5`. Full-row grey slabs and stacks of thin empty lines make step 1 look like a page still loading: use one labeled placeholder over all the rows still to come, or show each row's muted date or name. **Name every color at step 1**: a mark in `accent`, `alt`, `good` or `warn` has its name on or beside it, or in words of the same class. When repeated marks are too small for names, draw one of them wide and name its parts. The checker fails two or more unnamed colors, or two or more thin empty lines. The checker fails an empty band across step 1 of **every** stepped figure, and does not count a frame that holds only its own title. A number the reader types into the stage (their own day, their longest run) shows above the steps, and the first-screen rule includes it. When the checker asks for a lower phone stage and the stage has a number box, cut in this order: the doors to one row on the phone if there are 4 or fewer, else two rows of 3 (names only, numbers on their own line; a phone row holds 4 doors at most), then the answer to about 30 words, then the doors on the phone stage altogether (the idea list sits right under it); never shrink the scene below about 150px. Doors that are a column of row names (a timeline's rows, a decision tree's spine) cannot go into rows: on the phone shrink the row pitch to about 26px (boxes 22px tall), put the Tool door at the right end of the last row, not on its own row, then lower `phone-height:`. Never drop the Tool door on a phone only; the checker names this case. A stage drawn with no doors drops "(box N)" from its step text, so the text never points at a box that is not there.
- On paper the stage prints one step with nothing lit: `print-step: N` names it, else the step with the most different parts that does not turn on the reader (a step whose caption or labels change with a reader setting a heading's `stage=` names, such as "Your view", is skipped). `print-step` counts from 1, like the step captions and the checker's messages ("step 4"); `stage=` values count from 0, like the draw code. Its caption and readout print under it, then the other steps' captions as a list. The checker fails a printed caption that names a part (a word some step's labels use) missing from the printed picture.
- **Arrows run box to box.** A force, a velocity or a field arrow is not a step between boxes: draw it with `fig.arrow(…, { vector: true })` and the box rule skips it (every other rule still applies; a vector is at least 24px). A motion or a path drawn to scale (a pass, a run, a ball's flight, a route) takes `{ path: true }`: it skips both the box rule and the vector's length rule, because its length is the distance. No line or arrow runs into a door box; the checker fails one that does. An arrow starts at the edge of the box that sends and ends at the edge of the box that gets (within 6px), or continues a line drawn from a box. A box is a `fig.box`, an outlined `fig.rect` (a grid cell, a frame) or an outlined ellipse or circle 24px or more across (a cell, a node); a filled bar is not. The checker fails an arrow that starts or ends in empty space in a drawing of boxes. `fig.box(…, '')` with an empty label is a valid plain container.
- **Strip boxes need room.** A box label is never under 12.5px; a long name wraps. A box with a `sub` line needs about 36px of height in every copy, or the kit hides the sub (the checker warns, naming the box). When strip labels spill, raise `strip-height:` (rows times 36px, plus any header), do not shorten the words.
- **Every idea names its step** with `stage=`. A value the stage needs but no control sets is a `hidden` line in the header (`hidden sig = 0.6`); a name that is not declared breaks the stage, and the renderer reports it.
- Draw the same rows in every copy. **A copy keeps its names**: every strip, the rail copy, every later step and paper show the names of the parts (box names, and short labels in full-size text such as a bar's row name); leave out only the doors, values and side notes. **Copies may drop notes and values only**: never hide a part's name with `!fig.copy`, `!fig.rail` or `{ rail: false }`; the checker fails a name hidden from the rail with `{ rail: false }`. A label made only of numbers and unit words ("$1,000, 100k", "44k short") is a value. A part's name stays from the step that adds it to the last step. A step's note (a value, "−25%", "with a canary") may show only at its own step, so notes do not pile up in a small chart. Write a note as its own label within 40px of that step's new mark; never append it to a part's name ("Trump 304, 77 more" drops the name "Trump 304"). The checker compares each copy's names with the stage's at the same step and fails a missing one, and fails a step that drops a part's name while the part is still drawn. The small rail copy keeps box labels, short full-size names, bold full-size values of 20 characters or fewer (a node's cost, "5, true 4": the numbers a numeric stage is about) and text drawn with `{ rail: true }`, and drops small text, longer notes, axis numbers and anything marked `{ rail: false }` (for a note or a value only). A joined label ("bet $50 · call $50") keeps each name in it. The kit fits a rail name by shrinking it to 11px, then putting a box's number on its own line, then two lines. The checker fails rail text under 11px, overlapping, spilling out of its box, or cut short. A row of five or more boxes is too narrow in the rail: when `fig.rail` is true, draw them in two rows. The rail copy must keep at least half of the stage's words at the same step (not counting axis numbers and doors): mark a small part name ("bob", "low note") `{ rail: true }`. In the rail and the strips the checker also fails boxes that overlap (size rows from `fig.H`, not fixed pixels), an arrow shorter than 10px, and a label crossed by a line.
- **A scene too full for the rail: `rail-key: yes`.** A pitch, a map or a board with many named marks often cannot fit its names in the 210 to 260px rail copy. Add `rail-key: yes` to the stage's options. The rail copy then shows a small letter at each name's place, tinted with the mark's color, and a key under the copy ("a keeper, b defender"). Letters, never numbers: the sections and the stage's boxes are numbered. Every name stays; nothing shrinks. The kit never moves a label far from where you put it: with no free room near its anchor and `dx`/`dy`, it stays there and the checker reports "no free place". Make room, or use the key.

### A still map

```markdown
:::map
<svg viewBox="0 0 400 360" aria-label="Map of the doc: …">
<defs><marker id="m1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor" class="muted"/></marker></defs>
<a href="#move"><rect class="box" x="12" y="118" width="160" height="56" rx="12"/>
<text x="26" y="143" font-size="13" font-weight="700" fill="currentColor" class="accent">2</text>
<text x="42" y="143" font-size="16" fill="currentColor">Move</text>
<path class="tick" d="M150,130 l4,4 l8,-8" fill="none" stroke="currentColor" stroke-width="2"/></a>
<path d="M172,146 L224,146" fill="none" stroke="currentColor" class="muted" stroke-width="1.6" marker-end="url(#m1)"/>
</svg>

*Tap any box to open that part.*
:::
```

- Each `<a href="#id">` must match an idea's `{#id}`. Clicking it opens that idea.
- `class="box"` gives the card fill and outline in both themes. The kit outlines the box in accent for the idea in view and in green once read; `class="tick"` shows a check mark once read. A `<text>` that holds only a number is kept equal to the idea's place in the doc.
- Arrows are straight or right-angled, with at least 28 units between boxes. About 400 units wide, labels 15 to 16 units. Marker ids must be unique on the page.

## :::deep

```markdown
:::deep The lecture's car equations
Full detail in any Markdown.
:::
```

Folded at Explain, open at Everything. The title says what is inside. An idea's formula for the main method is never in a fold: the reader needs it to start.

## :::steps and :::trace

```markdown
:::steps A real exam question: move one particle
The problem statement: everything before the first #### heading. Always shown.

#### Add the control noise to the command
The work for this step.

#### New heading first
The work.
:::
```

- Each `####` starts a step. Its title names the move, so a reader can try it from the title alone.
- Steps are hidden behind "Show step n" and "Show all steps" at every depth; clicking a step's title reveals up to it. Plain view and print show them all.
- Use real numbers: a real exam question, a real request, a real input.
- `:::trace` is the same block for code tours: the label says "Trace" and the next stop says "tap to show the code". Put a `:::code` panel inside each step.

## :::check

One block, four kinds. The title line is the question. Or give the question as `ask:` and the title is a short label above it (all four kinds: the page shows the label in bold over the question).

**Inline code in a check or figure is never live.** `{{p}}` inside backticks shows as typed; write the live value outside the code ("`per_page` set to {{p}}"). The checker fails a kit token left inside inline code.

**Reveal.** Plain Markdown body: the answer, hidden until "Show the answer". **Everything below the title line is hidden**, so a title that is only a label ("A processor twice as fast") hides its own question: write the question as the title, or as `ask:` on the first line. A question on the line under the title joins the answer's paragraph and is hidden with it. The checker fails a label title whose first hidden paragraph holds a question anywhere in it.

```markdown
:::check If the laser is switched off, what happens to the cloud?
It spreads out: every move adds noise and nothing pulls the guesses back.
:::
```

**A number, graded on the page** (instant, works offline). Any `answer:` line makes it this kind.

```markdown
:::check The short part, with new numbers
var zs = 8 | 4..10 | wall distance
var k = 2 | 1..3 | how far short
let z = zs - k
ask: The wall is {{zs}} m away and the beam reads {{z}} m. What is \(p_{short}\)?
answer: 2 * (zs - z) / zs
trap: (zs - z) / zs | You left out the 2. The formula is \(2(z^* - z)/z^*\).
trap: 2 * (zs - z) / z | Divide by the wall distance \(z^*\), not by the reading.
hint: \(z^*\) is the wall distance, \(z\) is the reading.
why: \(p_{short} = 2({{zs}} - {{z}})/{{zs}} = {{2 * (zs - z) / zs|frac}}\).
:::
```

- `var name = default | min..max [step s] | label`. A var with a range makes "New numbers, same idea" work. `let name = expression` is worked out from the vars, in order.
- `answer:` is a JavaScript expression: a number, or a list `[x, y, theta]`. The reader may type `1/2`, `0.5`, `(5, 0, 2)` or `5 0 2`, and any form the page itself uses: `15,500`, `$15,500`, `$5 million`, `2 / 5`, `-3`, `x = 5, y = 0` (labels are dropped), `65% of 600`, `2/3 of 900`. Answers within 0.6% count. A number with more or fewer values than the answer gets the format message, not a grade.
- `unit: %` (or `$`, `million`, `ms`, `letters`) names what the reader types. It sets the box's example. With `unit: %`, `40`, `40%` and `0.4` all count for an answer of 40; without it `0.4` does not. **Typed units convert** within a family: ml/L, g/kg/lb/oz, B/KB/MB/GB, ns/ms/s/min/h/day, mm/cm/m/km/in/ft/yd/mi, m/s, km/h and mph, Hz/kHz/MHz, °C/°F. A clock time counts: with `unit: min`, `1:16` is 76 (h:mm); with `unit: s` or a pace (`unit: min/km`), `6:20` is 6 min 20 s; `1:02:30` is always h:mm:ss. With `unit: ml`, `1.35 L` grades as 1350. A typed unit the kit cannot put in the check's unit (`5 ms` for `unit: ops`) is not graded: the page asks for the check's unit. In a check with a measured unit (cm, kg, s …), any unit word the kit does not know (`7 furlongs`) gets the same message. With no `unit:`, unit words are ignored.
- `tolerance: 3%` (relative: 3% of the answer) or `tolerance: 0.05` (absolute: plus or minus 0.05, in the answer's own unit) replaces that window, for an answer a reader rounds by hand. Any tolerance replaces the default window. **A whole-number answer takes `tolerance: 0.5`**: it is then exact, so a slip one off (forgetting the stop codon in 3n + 3) is never counted right. The checker suggests it when a trap clashes with a whole-number answer.
- **Defaults differ from the worked case.** The check opens on its `var` defaults; give them other numbers than the example or figure above it. The checker fails a check whose answer shows above it in a readout, a label, or after "=" in the text.
- `accept: <expression> | <note>` is a second right answer (for example the value before a last rounding step). The reader is told it counts and reads the note. An `accept` may not equal a trap; the checker reports it.
- `accept: <low> .. <high> | <note>` is a **band** of right answers, for a rule the doc gives as a range ("grown by 45% to 80%": `accept: start * 1.45 .. start * 1.8`). Any value inside counts. Make the band and the note say the same range as the text and the figure. No trap may fall inside it.
- `trap: <wrong expression> | <the explanation of exactly this slip>`, one per real slip. When the typed answer equals a trap, the reader gets that explanation.
- **No trap may equal the answer, or another trap, for any numbers in the ranges.** The renderer tries the ranges and the checker reports a clash (for example a trap `a * b` against the answer `a + b` at 2 and 2). Narrow the ranges until it is clean.
- `hint:` lines show one at a time after a wrong answer that matches no trap. `hint: when <expression> | <text>` shows only while the expression holds for the numbers on screen; use it for a slip that only some numbers allow (`hint: when marks.some(t => t === 0.5) | A mark on an edge goes to the slice that starts there.`). **Every number check needs at least one**, naming the first step, not the answer; the checker fails a check without one. `why:` is the worked answer, shown after a right answer or on "Show the answer".
- `{{expr}}` anywhere in the check uses the check's own vars. The page is written with the defaults filled in.

**Ask a new case.** A reveal or free check asks about a case the text did not spell out: a changed input, a broken part, a "what if". The checker fails one whose answer's key words already sit in the three blocks above it.

**A free answer, graded by the model.** Any `key:` line (and no `answer:`) makes it this kind.

```markdown
:::check A beam reads past the wall
ask: A beam reads 9 m, but the wall is 7 m away. Why is the short part 0? Is the whole score 0?
key: The model answer. The reader never sees it before answering. State every gap, distance or ratio as plain numbers ("the reading, 2 m, is 5 m short of the wall at 7 m"): the tutor quotes numbers only from the question and the key.
points: What a right answer must contain, in a line or two. When any one of several things is enough, say so: "Names any one of: A, B, C."
miss: Thinks the whole score becomes 0 | The explanation that fixes exactly this wrong idea.
hint: Ask what event in the room the short part stands for.
variant: A second question on the same idea.
key: Its model answer.
:::
```

The model returns right, partly or wrong (one listed point is enough when `points:` says "any one of"; it then adds "Also worth knowing:" with the others), quotes what went wrong, and names the `miss` the answer shows; the page then adds that prepared explanation. "A new question on the same idea" uses the `variant`s first, then asks the model. With the model down, the page shows `points:` and the key and lets the reader grade themselves. A field runs until the next field line.

On "partly" and "wrong" the model gives one clue and a short question; it never states the key, its key fact or the right word. When the reader's answer shares most of its words with a `miss:` (the wrong idea as written), the page shows that miss's explanation even if the model named none.

**A choice, graded on the page** (instant, works offline). Any `options:` line makes it this kind. Use it for a pick-one skill: ser or estar, which test, which data structure.

```markdown
:::check Ser or estar, ten sentences
ask: *Mi hermano ___ ingeniero.* (My brother is an engineer.)
options: ser | estar
answer: ser
why: ser | A job says what someone is: ser.
why: estar | Estar is for where someone is or how they are now. A job is what they are.
hint: Ask: is this what he is, or how or where he is right now?
practice: *La sopa ___ fría.* (The soup is cold.) | estar | Cold right now is a state: estar.
practice: *El concierto ___ en el parque.* | ser | An event's place takes ser.
:::
```

- `options:` lists two or more answers, split by `|`. `answer:` is one of them.
- `why: <option> | <text>`: one line per option. Do not start a why with "Right.": the verdict line says it (the kit drops a leading "Right." from a right pick's why). A wrong pick shows that option's why; a right pick shows the answer's why. The renderer fails a missing why.
- `practice: <item> | <answer> | <why>`: more items on the same skill, dealt one at a time after the first is right ("Next one"). A wrong pick on a practice item never shows the options' `why:` lines (they speak about the first item). It shows the item's fourth part, `| <miss text>`, if there is one, else the check's `hint:`. Give every practice item a miss text: a nudge toward the right reason that does not give the answer away. Its own `why` shows after the right pick.
- A right pick says "Right." with its why and moves on; the answer panel stays closed. The kicker counts items ("Check yourself · 3 of 5"). The round ends with a score ("4 of 5 right on the first try") and a "Practice the 1 you missed" button, or "Start again" when none was missed.
- Keys: Tab reaches each option; Enter, Space or the option's number picks it. The first item's `hint:` shows after a wrong pick.
- On paper the check prints the first item's answer and a table of every practice item with its answer and why.

## :::alt

```markdown
1. **Control noise.** …
2. **Equations of motion.** …

:::alt analogy
You tell a friend "three big steps, a little left". They mishear you (control noise), walk what they heard (the equations), then stumble (model noise).
:::
```

A prepared second explanation of the block right above it. Kinds: `simpler`, `analogy`, `example`, `picture`, `deeper`. It shows at once when the reader picks that kind under the block; the other kinds are written live by the tutor. With no script it is a folded "Another way" section. How many to write: SKILL.md step 5. An alt after a list or a table explains the whole list or table, not its last item: write it about all of it, or move it after the paragraph it rephrases. Read each alt against the block above it.

## :::figure

An interactive figure. The header holds one declaration per line; then optional `--- compute`, `--- draw`, `--- code` and `--- print` sections. Everything after a `---` line is code or a listing, not Markdown, except `--- print`, which is Markdown for paper (see "Print").

```markdown
:::figure How wide is the bell?
id: bell
height: 240
phone-height: 230
slider sig = 1 in 0.45..2.5 step 0.05 : spread \(\sigma\) @sig
hidden z = 4
hidden zs = 5
let p = gauss(z, zs, sig)
show score at the reading = p | 3
caption: The reading is {{abs(z - zs) / sig|1}} spreads from the center, so it scores {{p|2}}.
fallback: A reading 1 m from the center of a bell with spread 1 scores 0.24 against the peak's 0.40.
--- draw
fig.view({ x: [0, 10], y: [0, 0.95] });
fig.axes({ x: 'distance (m)', yticks: [0, 0.4, 0.8] });
fig.curve(x => gauss(x, zs, sig), { class: 'accent', fill: true, link: 'sig' });
fig.line(z, 0, z, p, { class: 'warn', w: 2 });
fig.dot(z, p, { class: 'warn' });
fig.handle({ x: z, y: 0, axis: 'x', class: 'warn', aria: 'reading z', drag: x => ({ z: clamp(x, 0, 10) }) });
:::
```

**Every handle has a name.** `label: 'attacker'` draws the name beside the handle (above it; `labelAt: 'below'`, `'left'` or `'right'`, and `dx`/`dy`, move it). The name moves with the handle and stays in every copy and on paper, where the knob stays as a plain dot. Use it when the handle is itself a part of the scene (a player, a ball, a planet). `aria: 'reading z'` is a screen-reader name only: use it when the handle rides on a mark the figure already names (a dot on a named axis or curve, as here). The checker fails a handle with neither.

A handle sits on the mark it moves. Here the stem joins the handle on the axis to the dot, so they read as one mark. Without the stem, a handle at `y: 0` under a dot reads as a second data point ("0 electors" beside "19"): put the handle on the dot or the curve instead. The checker fails a handle on the axis under a dot with no stem.

**Header lines**

| Line | Makes |
|---|---|
| `id: name` | the figure's name: other figures read its values as `name.value`; its element is `#fig-name` |
| `height: 280` / `phone-height: 300` / `wide-height: 380` | the drawing's height in pixels (it is drawn at real size, so text never shrinks); `wide-height` applies at 900px and wider, for a drawing that keeps its shape (`equal: true`) and would be a small picture in a wide card (the checker fails one drawn in under 45% of its width and names a height) |
| `layout: stack` | code listings under the drawing on every screen (the default puts them side by side on wide plain docs) |
| `stage: yes` · `strip-height: 150` · `print-step: 5` | makes this figure the doc's stage (see "The stage"); `print-step` picks the step printed on paper |
| `code-height: 300` | the listings' max height before they scroll |
| `caption: …` | a live caption under the figure (math, `{{expr}}`, `**bold**`, `*italics*`, `` `code` ``) |
| `fallback: …` | **required**: what the figure shows at its defaults, shown when it cannot run |
| `slider name = v in a..b step s : label @link` | a slider. A `{{…}}` in the label follows the value, for a second unit: `: kitchen in °C ({{temp * 1.8 + 32\|0}} °F)`; it works the same in a number box's or a toggle's label. Such a label hides the slider's raw value; to show the value formatted instead, end the line with `| %` (or `1`, `~1`, `$`, `,`, `frac`, `deg`): `slider frac = 0.5 in 0.1..2 step 0.05 \| % : bet as a share of the pot` |
| `number name = v [in a..b] [step s] : label` | a number box: use it for values an exam gives, so the reader can type them exactly. With `step`, a drag handle bound to the same name snaps to it |
| `toggle name = true : label` | a switch |
| `choice name = a from a\|Label A, b\|Label B : label` | a row of buttons (values are strings). With `value\|label` options a comma inside a label stays in it (`two\|two cards (flop, all-in)`); a bare list splits at every comma, so write `\,` there. A label with unbalanced brackets is an error |
| `button name : label` | a button that counts up (use it as a seed: "new random draws") |
| `sound name = [f1, f2] [\| apart] [sine] : label` · `sound name = text \| speak es-ES : label` | a play button. The frequencies in Hz (an expression; a `let` or compute value works) are read when the reader taps it; nothing sounds on load. `together` (default) plays a chord, `apart` one note after another, `sine` pure tones (the default adds a few overtones, like an instrument). About 1 s per note, quiet, with a soft start and end; a second tap stops it. Put a choice (`a ? b : c`) in a `let`, not in the line. The checker fails a frequency outside 20 to 8,000 Hz. Paper leaves the button off. `speak <language>` reads a text aloud in the browser's own voice for that language (a spoken example in a language doc); only a tap starts it, and it waits for the browser's voices to load; with no voice for that language it plays nothing and shows a note under the button. A `\| apart` button sits right after its partner, in the same cell. |
| `hidden name = v` | a value with no control: set by a drag handle, a click or a heading's `stage=`. Declare every name the draw code reads. A control or value name may not be a JavaScript word (`case`, `new`, `in`, `class`…): the figure fails at load with the line number |
| `more: a, b` | puts the named controls in a closed "More inputs" fold under the others: use it for inputs only some readers need (a start pose, a rate) |
| `steps name : ` then indented `1. …` lines | a stepper: back, a scrubber (tap or drag along it), count, next, and one caption per step; `name` is the step index from 0. A caption may hold math, `**bold**` (also around math), `*italics*` (a foreign word, a title), `` `code` `` and `{{expr}}`; `{{tr[st].say}}` as the whole caption works |
| `let name = expr` | a derived value, worked out in order, before `--- compute` runs. A `let` cannot read a compute value; compute can read every `let` |
| `show label = expr [\| fmt]` | a readout under the figure |
| `when name: expr \| note` | the control `name` works only while `expr` is true. Otherwise it is dimmed and shows the note, for example `when laser: ph >= 2 \| the laser scores from step 3`. Use it for a control that does nothing at some steps |

**Every control needs `: label`** in words the reader knows. A control with no label (or one that repeats its code name) shows no label at all, never "clim" or "t", and the checker fails it. A typed number outside `in a..b` is used as the nearest end, and a note under the box says so ("This figure covers 3 to 12; it uses 3"). Controls show under the stepper and its step caption, in header order; on the stage a `number` box shows above the steps. When a reader changes a control from its default, a "Back to the example" button appears.

`@link` on a control (and `link:` on a drawing part, and `[words](~link)` in the text) ties things together: hovering or tapping one lights all of them.

**Formats** for `{{expr|fmt}}`, `show` and `fmt(v, format)` in draw code: `frac` (1/6, 5/66: denominators up to 1000; a value that is no such fraction shows four significant digits, and the checker warns), `0` to `9` (that many decimals), `~1` (at most one decimal, trailing zeros dropped: 100, 99.4), `%~1` (the same as a percent), `%`, `deg` (radians shown as degrees), `,` (whole number with commas: 21,911), `,2` (commas and two decimals), `$` (money: $21,911, or $9.03 under $100). `fmt(v, 1)` always keeps one decimal ("9.0"); a count takes `fmt(v, '~1')` or `fmt(v, 0)`, and the checker warns on a figure word with a bare ".0" ("5.0 beats"). `plural(n, 'is', 'are')` gives the word that agrees with a count. Readouts wrap on a narrow screen; the checker fails text that still runs past its card. A value that cannot be read (an unknown format, an expression that throws) shows "–" ("?" in math), and the checker fails it, naming the figure and the expression.

**Text rules.** Inside TeX braces, a live value right after `{` needs a space: `\sqrt{ {{L}} / g}` (the kit also reads `\sqrt{{{L}}/g}`). A number and its unit stay together on their own ("2.0 s", "9.81 m/s²"), and so do a formula and the bracket or period next to it. A single `$` is plain text (a price is safe); math is `\( … \)` or `$$ … $$`. `[[term]]` does not work inside a step caption or a figure caption. Math does not work inside a string in `{{ }}`: write the formula in the text and put only the value in `{{ }}`. A `let` or the draw code reads another figure's value as `id.name`.

**`--- compute`** is JavaScript that returns an object of more values (functions too). It runs before drawing. Print every input a reader would need to repeat the result by hand.

**`--- draw`** is JavaScript with `fig` and every value in scope. The view maps your units to pixels.

**Coordinates.** `x` grows to the right and **`y` grows upward**, as in a math plot. `fig.rect(x, y, w, h)` and `fig.box(x, y, w, h, …)` start at the **lower-left** corner. `fig.W` and `fig.H` are the stage's size in pixels; `fig.phone` is true under 520px wide; `fig.bounds()` returns `{ x: [a, b], y: [c, d] }` for the current view. For pixel layouts (maps, call stacks) use `fig.view({ x: [0, fig.W], y: [0, fig.H], pad: 0 })` and write `fig.H - top` for a distance from the top. `dx`, `dy` on a label are pixels, with `dy` positive going **down**. Nothing shows outside the stage, and the checker fails a label, dot or pose that the edge cuts.

| Call | Draws |
|---|---|
| `fig.view({ x: [a, b], y: [c, d], equal?, pad? })` | sets the units (several views can split one figure into bands with `pad: [top, right, bottom, left]`); `equal: true` keeps one unit the same length on both axes |
| `fig.view({ fit: [[x, y], …], equal?, margin?, pad? })` | sets the units from the points you will draw, with room around them (`margin`, default 0.12). Use it whenever a control changes how far the drawing reaches. Fit to everything the controls can show, not to the current step, so the view does not jump |
| `fig.grid({ unit: 'm' })` | light grid lines at round steps, numbered along the bottom and left edges |
| `fig.axes({ x: 'label', y?, xticks?, yticks?, xfmt?, yfmt?, years?, grid? })` | axes with ticks. `xticks: [2000, 2004]` sets the ticks; `[[2000, '2000'], [2008, 'crash']]` sets each tick's words. `xfmt: v => fmt(v, 1) + ' m'` formats each tick. Ticks that are all whole numbers from 1000 to 2999 print with no comma (2008); `years: false` keeps the commas, `years: true` forces none. `at: 'bottom'` keeps the x axis under the plot when the y range spans zero. Leave room for tick labels: `pad` bottom at least 56 and left at least 34 `yticks: []` prints no y numbers (a strip with no y meaning); `y: false` drops the y axis line too. Tick words need room: the checker fails axis numbers less than 4px apart. |
| `fig.line(x1, y1, x2, y2, o)` · `fig.arrow(…)` · `fig.path(points, o)` · `fig.curve(f, o)` | lines and curves. `curve` options: `from`, `to` (the x range), `n` (points, default 160), `fill`, `base` |
| `fig.dot(x, y, o)` · `fig.circle(x, y, r, o)` · `fig.rect(x, y, w, h, o)` · `fig.ellipse(cx, cy, rx, ry, angle, o)` · `fig.bar(x, h, w, o)` | marks. `dot`: `r` in pixels (default 4.5). `circle`: `r` in pixels, or in view units with `data: true`. `rect`: `r` rounds the corners; `click: { name: value }` |
| `fig.text(x, y, 'label', o)` | a label (may hold math and `{{expr}}`), centred up and down on its point; `anchor`: `'start'` (text begins at the point), `'middle'` (default) or `'end'`; `dx`, `dy`, `small`, `bold`, `fixed` (never nudged). The kit moves a label off another label, a dot, a bar or a line, and keeps it inside the stage. Still, place it beside the mark: the checker fails a label on a bar or across a line |
| `fig.pose(x, y, theta, o)` | a heading arrowhead; `theta` in radians, 0 points along +x; `size` in pixels (default 12) |
| `fig.box(x, y, w, h, 'label', { sub, on, click, door, dash })` | a labeled box (maps, code tours); `placeholder: true` marks an empty place a later step fills (a dashed muted box counts as one): paper never prints it, and print picks a step without one; `sub` a second line, `on` lights it, `click: { name: value }` sets a value (every such box is also a keyboard button: Tab reaches it, Enter or Space presses it, and a screen reader hears its label; it need not back a `choice`), `door: 'idea-id'` opens an idea, `class` (`accent`, `warn`, `good`, `alt`) tints it, `muted: true` fades a part that is not in play yet. A long label shrinks to fit, then `sub` is dropped; the checker fails a label that still spills |
| `fig.handle({ x, y, bind, axis, drag, label, aria, valueText, labelAt, ghost, r })` | a drag handle: `bind: 'z'` or `['x', 'y']`, `axis: 'x'` to slide along one axis, or `drag: (x, y) => ({ … })`. When it moves one value that has a `step` (a slider, or `hidden g = 72 in 0..72 step 1` for a `drag:` function), it snaps, and each arrow key moves it one step by value (up and right raise it, Shift moves ten; Home and End go to the limits, Page Up and Page Down move ten steps); a screen reader hears its value (`aria-valuenow`, and `valueText: fmt(g, 0) + '° north'` for the words). Give a `drag:` handle a stepped `hidden` value: a drag that rounds on its own sticks under the keyboard. `label` is its visible name, `aria` a screen-reader name only (see above) |

Several `fig.view` calls split one figure into bands; each call applies to the drawing calls after it. Options `o`: `class` (`accent`, `warn`, `good`, `alt`, `muted`), `w` (stroke width), `dash` (`true`, or a pattern like `'4 3'`), `opacity`, `fill` (`true`, `'tint'`, `'bg'`, `'paper'`, `'ink'`), `link`. A `fill: 'tint'` rect with no class draws with no outline (a soft track); give it a class to outline it. `alt` is purple in light and orchid in dark, apart from the blue accent in both. Helpers in scope, the full list: `PI`, `TAU`, `E`, `LN10`, `LN2`, `abs`, `sqrt`, `exp`, `log` (natural), `log10`, `log2`, `pow`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `min`, `max`, `floor`, `ceil`, `round(x, places)`, `sign`, `hypot`, `clamp`, `lerp`, `range`, `sum`, `mean`, `gauss`, `deg(r)` (radians to degrees), `rad(d)` (degrees to radians), `wrap`, `rng(seed)` (with `.normal()` and `.pick()`), `slice(mark, weights)`, `frac`, `fmt`, `plural(n, one, many)`. The same list works in `compute`, `let`, `answer:`, `{{…}}` and `show` lines. `Math.…` works too. `fig.phone` is true on a narrow screen.

**`--- code path#name [from='text'] [max=N] hl=expr`** reads real lines from the repo when the page loads (same rules as `:::code`). `hl` is an expression giving the line numbers to light; use `find('text')` (the first line in the listing holding that text) so it survives edits. `null` hides the listing.

- **One short listing per stop.** A long function is cut to the part a stop talks about with `from='text'` (start at the first line holding that text) and `max=N`. Lit lines are scrolled into view inside a listing, but a listing that fits needs no scrolling. The checker fails a step whose lit lines are out of view, and a `find('…')` that matches no line.
- Long lines wrap under themselves. Light lines whose key call is near the start.

**Template: a code tour** (one path through the code).

```text
:::figure Follow one task through the code
id: tour
height: 120
code-height: 280
layout: stack
steps st :
  1. **openBrowser** connects to Chrome and loads saved logins.
  2. **navigate** loads the page and checks for a wall.
fallback: openBrowser, then navigate. Each stop shows its real code.
--- compute
const stops = [{ name: 'openBrowser', file: 'browser/session' }, { name: 'navigate', file: 'agent/index' }];
return { stops };
--- draw
fig.view({ x: [0, 100], y: [0, 100], pad: 10 });
stops.forEach((s, i) => {
  if (i) fig.arrow(8 + i * 46 - 6, 50, 8 + i * 46, 50, { class: i <= st ? 'accent' : 'muted' });
  fig.box(8 + i * 46, 8, 40, 84, s.name, { sub: s.file, on: i === st, click: { st: i } });
});
fig.dot(8 + st * 46 + 3, 84, { class: 'accent', r: 6 });
--- code src/browser/session.mjs#openBrowser max=16 hl=st === 0 ? [find('const hosted'), find('loadState(')] : null
--- code src/agent/index.mjs#navigate hl=st === 1 ? [find('page.goto'), find('botCheck(page)')] : null
:::
```

**Template: a branch figure** (one decision in the code).

```text
:::figure What happens when the ref is stale
id: stale
height: 64
code-height: 260
layout: stack
toggle replaced = false : the page replaced the field
choice matches = 1 from 0, 1, 2 : fields that now match
steps tk :
  1. {{tr[0].say}}
  2. {{tr[1].say}}
show result = tk === 1 ? (ok ? 'ok: true' : 'ok: false') : 'running'
fallback: If the field was replaced, rebind() uses the one field with the same name; with 0 or 2 it fails.
--- compute
const ok = !replaced || String(matches) === '1';
const tr = [
  { f: 'locate', hl: ['isConnected'], say: '`locate()` looks the ref up.' },
  replaced ? { f: 'rebind', hl: ['same.length !== 1'], say: '`rebind()` counts the fields that match: ' + matches + '.' }
           : { f: 'locate', hl: ['return {'], say: 'The field is still there.' }
];
return { tr, cur: tr[tk], ok };
--- draw
fig.view({ x: [0, fig.W], y: [0, fig.H], pad: 0 });
['locate', 'rebind'].forEach((n, i) => fig.box(8 + i * 150, 10, 130, fig.H - 20, n + '()', { on: cur.f === n }));
--- code src/agent/act.mjs#locate hl=cur.f === 'locate' ? cur.hl.map(t => find(t)) : null
--- code src/agent/act.mjs#rebind hl=cur.f === 'rebind' ? cur.hl.map(t => find(t)) : null
:::
```

Quote the code's real messages and names in captions; read them from the listing, do not retell them.

**Template: a match or selection** (which candidate fits). The reader picks one; the picture shows it accepted or turned away, and the caption says why. The boxes carry `click: { pick: k }`, so they are the control: when every option of the `choice` has such a box, the kit shows no second row of the same buttons (each box is also a keyboard button). Keep the `choice` line: it names the options and their labels. When `class` is `warn` or `good`, a lit box's ring takes that color, so a wrong pick shows red even while it is lit. For a pick-one skill with right answers and practice, use a choice check (`:::check` with `options:`) instead: it is graded, works by keyboard and prints its answers.

```text
:::figure Which B cell fits the spike?
id: fit
height: 150
choice pick = b from a|Cell A, b|Cell B, c|Cell C : try a cell
show result = fits ? 'it binds: this cell is picked' : 'no fit: this cell is passed over'
caption: {{fits ? 'Cell ' + pick.toUpperCase() + '\'s receptor has the spike\'s shape, so it binds.' : 'Cell ' + pick.toUpperCase() + '\'s receptor has the wrong shape. Nothing happens.'}}
fallback: Three B cells meet the spike; only cell B's receptor fits, so only cell B is picked.
--- compute
const cells = { a: 0, b: 1, c: 2 }, fits = pick === 'b';
return { fits, at: cells[pick] };
--- draw
fig.view({ x: [0, fig.W], y: [0, fig.H], pad: 0 });            // pixel units, so the boxes reach the edges
const cw = (fig.W - 40) / 3, sx = i => i * (cw + 20);
['a', 'b', 'c'].forEach((k, i) => fig.box(sx(i), 6, cw, 62, 'Cell ' + k.toUpperCase(), { on: k === pick, class: k === pick ? (fits ? 'good' : 'warn') : undefined, click: { pick: k } }));
fig.box(sx(at), fig.H - 48, cw, 42, 'spike', { class: 'accent' });   // the spike sits over the cell being tried
fig.arrow(sx(at) + cw / 2, fig.H - 50, sx(at) + cw / 2, 72, { class: fits ? 'good' : 'warn', dash: !fits });
:::
```


**Template: close reading** (a word, a line or a passage that does work). The text's own words are the boxes; the reader taps one and the caption is its note. Values and labels are words, so the `choice` line reads them as words, never as code (a value may equal an idea's id). With more than 4 notes the kit cannot print one panel per option, so give the figure a `--- print` list with every note on its own line: paper then shows them all, under the picture. Put the whole text in a `:::verse` block before the stage, so the reader meets it whole before its pieces.

```text
:::figure Lines 1 and 2, word by word
id: wgold
height: 128
choice w = gold from green|green, gold|gold, hold|hold : word
caption: **{{w}}.** {{note[w]}}
fallback: Lines 1 and 2 as words; "gold" is lit, with its note.
--- compute
const note = { green: 'The color we expect of spring.', gold: 'The first buds, and the precious thing.', hold: 'Rhymes with gold.' };
return { note };
--- draw
fig.view({ x: [0, fig.W], y: [0, fig.H], pad: 0 });
const words = ['Nature’s', 'first', 'green', 'is', 'gold'], cw = (fig.W - 8) / words.length;
words.forEach((t, i) => { const k = t.toLowerCase(); fig.box(4 + i * cw, 40, cw - 5, 40, t, Object.assign({ on: k === w, key: 'w' + i }, note[k] ? { click: { w: k } } : { muted: true })); });
--- print
- **green**: The color we expect of spring.
- **gold**: The first buds, and the precious thing.
- **hold**: Rhymes with gold.
:::
```

**A text stage** (a poem or a passage as the stage, its words as boxes). A `class` tint counts as lit, like `on:`, so two ideas that only tint different words show "the same stage picture". Each idea adds a text mark of its own: an underline under its words (`fig.line` under the box), a bracket over a span, a rule between lines (the turn of a poem), or a margin note beside the line. **The rail copy of a text stage draws one box per line**, holding the line's words (join a word's syllables with "·": "Na·ture’s first green is gold,"); the checker counts a stage name as kept when a rail box holds it as a run of words or syllables. Never split one line of verse over two rail rows.

**Template: many values on the drawing** (a graph's edge weights, a grid's cells). The four-control limit leaves no room for seven number boxes, so each value is a value chip on the drawing itself: `stepper: { name, min, max, label }` draws "− 4 +" on the box; a tap on its left half lowers the value, on its right half raises it, within its range. The kit gives each chip a 44 × 44px tap area and a keyboard spin button named "<label>: <value>" (arrow keys step it). Declare each value `hidden`; the chips are one control in all. Make a chip about 50 × 24px, and say how to change a value in the `{try: …}` line.

```text
hidden wSA = 4
hidden wSB = 1
--- draw
[['S', 'A', wSA, 'wSA'], ['S', 'B', wSB, 'wSB']].forEach(([a, b, w, nm]) => {
  fig.arrow(X(a), Y(a), X(b), Y(b), { class: 'muted' });
  const mx = (X(a) + X(b)) / 2, my = (Y(a) + Y(b)) / 2 + 22;       // beside the edge, not on it
  fig.box(mx - 25, my - 12, 50, 24, String(w), { stepper: { name: nm, min: 0, max: 9, label: 'Weight of ' + a + '→' + b }, key: 'w' + nm });
});
```

**Template: a line-chart stage** (supply and demand, a price over time). Draw the axes and every line the story keeps from step 1; later steps add a cap, a gap or a shaded area. A line the steps reveal (a titration curve that grows as base is added, a price that unfolds day by day) may start from one **named** mark at step 1 ("start", the first value): the plot between the axes then counts as drawn, so step 1 is not "thin", and the later answer is not shown early. Axes with an unnamed dot still fail as thin. Give the x range about 20% room past the data, so each line's name sits past its end, one name per line, inside the chart. A note (a value, "44k short") shows at its own step and is a value in the copies, which drop it.

```text
--- draw
const cp = fig.copy, xMax = 120;                                   // the data run to 100: 20% room for the names
fig.view({ x: [0, xMax], y: [0, 2000], pad: [12, cp ? 8 : 40, cp ? 8 : 36, cp ? 8 : 52] });
if (!cp) fig.axes({ x: 'apartments (thousands)', y: 'rent', yfmt: v => fmt(v, '$') });
fig.line(20, 1800, 100, 400, { class: 'accent', w: 2.4 });          // demand, from step 1
fig.text(100, 400, 'demand', { anchor: 'start', dx: 6, class: 'accent' });
fig.line(20, 300, 100, 1700, { class: 'good', w: 2.4 });           // supply, from step 1
fig.text(100, 1700, 'supply', { anchor: 'start', dx: 6, class: 'good' });
if (st >= 3) fig.line(0, 800, 100, 800, { class: 'warn', dash: '5 3' });   // the cap joins at its step
if (st >= 3) fig.text(0, 800, 'cap $800', { anchor: 'start', dy: -12, class: 'warn' });
if (st === 4 && !cp) fig.text(60, 800, '44k short', { small: true, dy: 16 });   // a note: its own step, no copy
```

**Template: a cause chain** (A leads to B leads to C). Steps walk the chain; a switch breaks one link, and every later link shows what does not happen.

```text
:::figure How cheap money became failed banks
id: chain
height: 120
toggle cut = false : cut the link "loans are sold on"
steps k :
  1. **Cheap money** (2001 to 2004). Low rates make loans cheap.
  2. **Easy loans.** {{cut ? 'Banks must keep the loans they make, so they lend with care.' : 'Banks sell the loans on, so they stop caring who repays.'}}
  3. **Bad loans spread.** {{cut ? 'Nothing spreads: each bank holds its own loans.' : 'The loans are bundled into bonds that banks everywhere buy.'}}
fallback: Cheap money leads to easy loans, which are sold on as bonds, so losses spread to banks everywhere.
--- compute
const links = ['Cheap money', 'Easy loans', 'Bad loans spread'];
return { links };
--- draw
fig.view({ x: [0, fig.W], y: [0, fig.H], pad: 0 });
const bw = (fig.W - 40) / 3;
links.forEach((t, i) => {
  const dead = cut && i >= 2;
  fig.box(i * (bw + 20), 8, bw, fig.H - 16, t, { on: i === k, muted: dead || i > k, dash: dead ? '4 3' : false });
  if (i) fig.arrow(i * (bw + 20) - 18, fig.H / 2, i * (bw + 20) - 2, fig.H / 2, { class: cut && i === 2 ? 'warn' : i <= k ? 'accent' : 'muted', dash: cut && i === 2 });
});
:::
```

**Live values in the text.** `{{expr}}` in the text after a figure (paragraphs, lists, math, `:::formula` rows and its "Numbers:" line) shows that figure's value and follows it. To read another figure (the stage, from an idea far below it), name it: `{{@f:plan:inc}}` reads `inc` from the figure with `id: plan`. Before any script runs it shows the default. Inline code is never live.

**Saved with comments.** The settings a reader changed (the step too) are saved with a question they ask, and put back when they open the thread.

**One name, one thing.** A hover-link name (`@name`, `link:`, `[words](~name)`) and a figure id each stand for one thing. Two parts that share a name light, dim or hide together: a formula term named like a figure part once lost its "+u" when the part was hidden.

### Drawing real objects

For a recipe, a lab protocol or a repair, each place is an object. Draw it in profile, in a few strokes, with **one telling detail** that names it without a label. Build each from `rect`, `ellipse`, `path` and `line`; keep each to 3 to 5 marks.

| Object | Body | Telling detail |
|---|---|---|
| jar | tall rounded `rect` | a lid: a short wide `rect` on top |
| bowl | half `ellipse` (a `path` arc) | a rim line across the top |
| oven | `rect` | a window (inner `rect`) and a rack line |
| fridge | tall `rect` | a door line two thirds up, a short handle |
| basket | half `ellipse` | three slats (short `line`s) |
| scale | low `rect` | a dial: a small `circle` with one needle `line` |

```js
// a jar at (x, y): body, lid, and the dough level as a value of the step
const jar = (x, y, w, h, level, o) => {
  fig.rect(x, y, w, h, Object.assign({ r: 6, fill: 'bg' }, o));                 // body
  fig.rect(x - 3, y + h, w + 6, 8, Object.assign({ r: 2, fill: true }, o));    // lid: the telling detail
  fig.rect(x + 3, y + 3, w - 6, (h - 6) * level, { class: 'accent', fill: 'tint', key: 'dough' });
};
```

Keep the label under the object as well; the detail is for recognition at a glance.

**Objects whose own colors matter** (piano keys, a sheet of paper, a chalkboard, a traffic light) keep them in both themes. Theme classes flip in dark mode, so a keyboard drawn with `bg` and `muted` reads inverted. Use the fixed fills: `fill: 'paper'` (near white, with a gray edge) and `fill: 'ink'` (near black). **A lit side and a dark side** (a planet's day and night, the Moon's phases, a shadow) take `fill: 'lit'` (pale sunlit yellow) and `fill: 'shade'` (deep blue-gray): with theme classes the night side turns lighter than the day side in dark mode. The checker fails a muted shape that is lighter than the background-filled shape under it in dark mode.

| Object | Body | Lit part |
|---|---|---|
| piano keyboard | white keys `fill: 'paper'`, black keys `fill: 'ink'` | a played key: `{ class: 'accent', fill: true }` |
| page or receipt | `fill: 'paper'` | a highlighted line: `class: 'accent'` |
| a planet, day and night | day side `fill: 'lit'`, night side `fill: 'shade'` | the town or place: `class: 'good'` |

```js
whites.forEach((k, i) => fig.rect(i * kw + 1, by, kw - 2, kh, lit(k) ? { r: 3, class: 'accent', fill: true } : { r: 3, fill: 'paper' }));
blacks.forEach(k => fig.rect(xOf(k), by + kh * 0.4, kw * 0.7, kh * 0.6, lit(k) ? { r: 2, class: 'accent', fill: true } : { r: 2, fill: 'ink' }));
```

## :::formula

```markdown
:::formula
$$p_{hit}(z) = \frac{1}{\sqrt{2\pi\v{\sigma}^2}}\,\exp\!\Big(-\frac{(\v{z} - \v{z^*})^2}{2\v{\sigma}^2}\Big)$$
- \(z\): the distance the beam measured. *e.g. 4 m*
- \(z^*\): the distance the map predicts. *e.g. 5 m*
- \(\sigma\): how wide the bell is. *e.g. 1 m*

Say it: the score shrinks fast as the reading moves away from what the map predicts.

Numbers: $$\frac{1}{\sqrt{2\pi}}e^{-(4-5)^2/2} \approx 0.24$$
:::
```

- `\v{…}` marks a symbol inside the formula. A row whose first math is the same TeX (`\(z^*\)` for `\v{z^*}`) lights that symbol up on hover or tap, and the symbol lights its row. Spaces do not matter; the TeX must otherwise match.
- Each row: the symbol, a colon, its meaning, then the example value in `*italics*`. Keep the example short (a value and its unit, under about 20 letters); it wraps on a phone, but a long one makes the row tall.
- "Say it:" becomes the "In words" line. "Numbers:" becomes "With numbers". Both are optional; "Say it" is expected.
- One formula per block. An idea may hold a second `:::formula` when its text works with that formula too or a check tests it: give it its own symbol rows, so no tested symbol goes unexplained. A side formula nothing uses may stay plain display math.
- **A formula must fit a phone (about 330px).** The kit shrinks one that is a little too wide; the checker fails one that is still wider. Break a long sum over two lines: `$$\begin{aligned} p(z) = {} & a + b \\ & + c + d \end{aligned}$$`. A "Numbers:" line shows one result; when it needs two steps, give each its own line of an `aligned` block. Put two formulas that were joined by `\qquad` on two lines.

## :::code

```markdown
:::code src/agent/act.mjs#rebind
:::

:::code src/core.mjs#run max=24
:::

:::code src/index.mjs#L36-L44
```js
// optional: the copy saved when the doc was written, shown only if the file cannot be read
```
:::
```

- The path is relative to `repo:` in the front matter, else the doc's linked project folder. `repo:` may be absolute, start with `~`, or be relative to the doc's own folder.
- `:::code src/index.mjs from='export { botCheck' max=9` starts at the first line holding that text. With `#name` too, the search stays inside that function.
- `#name` finds where `name` is **defined** (its body, past any `{ … }` in the parameters): `function name`, `const/let/var/class/interface/type name`, `def name`, `fn name`, `func name`, or a method with modifiers and a return type (`private async name<T>(…): Promise<X> {`), and shows the whole block up to `max` lines (default 30, at most 120), then "n more lines in the file". `#L10-L40` shows those lines. A name that is only called in the file, never defined there, is an error ("only used in the file"), never a guess: link the file that defines it.
- The panel shows the file, the name, the line numbers and a green "live" mark; it has a Copy button.
- If the file or name is gone, the panel says so and shows the saved copy, if any. The checker lists such panels.
- Use names and `from='text'`, not line numbers: they still find the code after the file changes.
- Long lines wrap under themselves, each line keeping its number. The checker warns when a panel named for a function shows only its first line and parameters: start inside the body with `from='text'`.

## :::terms and [[word]]

```markdown
The robot keeps a cloud of [[particles|particle]], each with a [[weight]].

## Words used here

:::terms
- **particle**: one guess at the robot's pose, with a weight.
- **weight**: how believable a particle is.
:::
```

- `[[word]]` links to the entry for `word`. `[[shown words|entry]]` shows different words. Plurals with s or es find their singular entry.
- Hover (mouse) or tap (touch) shows the definition. An unknown word shows as plain text, and the checker lists it.
- **Every glossary entry is marked** at its first use in the text: the checker fails an entry no `[[word]]` points at. Mark a term once or twice where it matters, not every time.

## Plain building blocks (all docs)

- `##` to `####` headings, paragraphs, lists, `---`.
- Tables. `---:` right-aligns a number column. Three or more text-heavy columns get the wide layout. No formulas in narrow cells. On a phone keep tables to 2 or 3 short columns (put sources as `[n]` numbers, not a column); a wider table scrolls sideways with a swipe line under it, and the checker fails a wide table without one.
- Inline code: a chip of 16 characters or fewer stays whole; a longer one (a URL path, a header) may break after `/`, `-` or `.`, so it never forces a table to scroll. Inside a table cell no chip is kept whole. One swipe line shows under a wide table, code block or diagram, and none on paper.
- `> [!NOTE]` an aside; `> [!WARNING]` a risk or a trap, labeled "Warning" (scope or exam notes are a `[!NOTE]`); `> [!JUDGMENT]` the writer's own estimate when its reasoning needs a sentence, labeled "Judgment" (three or more points that would change the picture go in one closing `## What would change this` list, which is end matter and hidden at Overview); `> [!INTERPRETATION]` a cited author's reading of the facts, labeled "Interpretation": give its source number and the other reading. A check after an aside asks a case the aside does not spell out: the checker fails a check whose answer the "if … then" line just above already gives.
- Math: `\( inline \)`, `\[ display \]`, `$$ display $$`. Typeset every symbol, everywhere.
- Code fences with a language (colored, with Copy). Real terminal output goes in a `text` fence. **A phone shows about 32 characters a line** in a code or text block. Code never wraps: a wider block scrolls sideways with a faded edge and a swipe line, and its line numbers and lit-line bar stay put. So put comments on their own lines, break long calls over lines, and keep column output under 32 characters, and most lines read without a swipe. The checker fails a code line that wraps inside brackets or after an operator on a phone.
- ```` ```mermaid ```` diagrams, with an italic caption line right after.
- `<details><summary>…</summary> … </details>` (blank lines around the Markdown inside).
- Raw `<svg>` with `aria-label` and a `viewBox`, no `width`; an italic line after it (with a blank line between) is its caption. Keep it 460 units wide or less, labels 15 units and small notes at least 13, colors only through `currentColor` and the classes, straight or right-angle arrows with clear gaps. On a phone a drawing whose smallest text would drop under 12px keeps that size and scrolls sideways in its own box. In a comment answer's card a drawing always fits the card whole; when that makes a label smaller than 12px, the card says "Tap the drawing to see it larger".
- `[words](~name)`: a hover link (tap on a phone) that lights every part named `name` (figure parts with `link: 'name'`, controls with `@name`).
- **`{try: …}`** marks words that ask the reader to use a control: `{try: Drag the stop line to try it.}` The screen shows the words; paper leaves them off. Wrap every such order ("tap", "drag", "set the slider", "pick a …", "step through"), in the text and in figure captions, and write the sentences around it so they stand alone: "At a reading of 10, max is 1." not "Set the reading to 10. Then max is 1." Nothing else is left off paper: the kit never guesses an order from its words.
- **`:::verse`** holds a text the reader must read exactly: a poem, a passage, a quote, a law's wording. Each line keeps its break; a blank line starts a new stanza; a long line wraps with a hanging indent. The line after `:::verse` names the source (`:::verse Robert Frost, "Nothing Gold Can Stay" (1923) [1]`). A first body line `number: yes` numbers every line (`number: 5`, every fifth). It never splits on paper. Put it before the stage when the doc reads that text closely: the checker's phone first screen then starts after it.
- **"From memory"**: a claim you could not open a source for ends its `## Sources` item with `(from memory)`, or sits in a `> [!NOTE]` that starts "From memory:". A source you saw only as a search result, never opened, ends with `(from a search summary)`. Open the page when you can; these marks say what you did not check.

**Print.** Paper is always light (also from a dark screen), with every level open and every fold expanded. Controls, placeholders, the worked steps' "Try this step yourself" hint and `{try: …}` words are left off; a stage prints one step (`print-step:`, else one without a placeholder) and lists the other steps' captions. **Doors print as plain numbered boxes**, fitted to the card, so a caption's "(box 5)" still points at a box; a Tool's door prints with no number. Mermaid diagrams print in light colors, scaled to the column and at most 500px tall; the kit draws each paper copy at load, also for folded ideas, so printing right away works. Keep a flowchart with branches compact: `flowchart LR` and short labels. An `LR` flowchart more than about 1.3 times as wide as its column (on a phone, on paper) is drawn top-down there instead, so it does not scroll or print tiny. A choice figure (one `choice` of 2 to 4 options and no steps) prints one small panel per option, all on one page: each panel has the option's name and the caption sentences that change with it; the other caption sentences print once under the panels. Wide tables fit the column on paper. Comment marks and boxes never print. A display formula stays on the page of the sentence that leads into it, and so does any block after a paragraph or list item that ends with ":". A figure stays with its caption and readouts, and its title with its first row of panels.

**`--- print`** in a figure is Markdown that shows only on paper and in plain view, under the picture (and under its printed panels), kept with it: the whole answer set a screen deals out one at a time (all sentences sorted, every case's result). Use it when a caption only makes sense after a tap. The checker warns on a caption with tap words ("after a pick", "once you choose").

The checker prints each doc from a dark and a light screen and fails a sentence that shows on screen but not on paper, an order to touch the page left on paper, pale ink (also in a diagram), a printed placeholder or button outline, a dark slab, a printed door with no number, a picture wider than its card, and a screen-only hint.
