---
name: annotatable-html
description: Live docs with comment threads. Writes docs, study guides, research reports, codebase tours, specs and explainers as one Markdown file that a shared kit renders as a page to explore - one living picture of the topic, a depth switch, figures the reader can touch, formulas whose symbols light up, a tutor that explains any block again or grades an answer, and pinned comment threads Claude or Codex answer in place; also adds those threads to any HTML page. Use when the user asks for an annotatable doc or page ("make this annotatable", "add comment threads", "let me comment on it", "let me ask questions on the page"), or for every doc and HTML page when the user's own instructions (CLAUDE.md, AGENTS.md) make it the default. Without either, do not add it just because the output is meant to be read.
---

# Annotatable HTML: live docs

## What a doc is

A doc is a page the reader **explores**. It opens on the answer and on **the stage**: one moving picture of the whole topic (a filter's loop on a cloud of guesses, one request through a codebase), whose parts are doors into the ideas. A depth switch sets how much shows: Overview, Explain, and Everything when the doc has enough folded detail to need it (otherwise two levels).

Inside an idea, the reader changes its **quantity, state or procedure** and watches the picture, numbers, formula and code move together. An idea with no figure of its own shows the stage at its step instead.

This file is the process. `references/blocks.md` is the syntax, `examples.md` has worked plans, and `kit.md` covers the helper, tutor and comments.

## Writing a doc: the process

Do the steps in order. Steps 1 to 5 are notes, not doc text.

**The budget.** At Explain an idea (in a plain doc, a `##` section) shows about **250 words** (code, math and table numbers aside); at Everything, folds open, about 450. The checker fails an idea over 375 words, or ideas averaging over 300. Over budget: cut repeats, then fold side detail. A reference (`kind: reference`) is held to it on its prose only. Definitions and one worked case are not padding; a fact said twice is.

**Rewriting a doc** keeps its facts, not its sentences. Name it in the front matter (`rewrites: <old file>`): at Everything the new doc must be shorter, and the checker warns on pasted sentences. A fact this reader's goal does not need goes in a fold, not the bin.

**First: is the question small?** One fact, rule of thumb, comparison or short how-to gets a **short answer**, not a course. A decision that turns on the reader's own numbers, or that rests on cited evidence, is not small: it gets a zoom doc (plan 4 in `examples.md`). A short answer is a plain doc (no `layout: zoom`, no stage) that reads in under 2 minutes at Overview (switch: Overview / Everything): the answer first, then 2 or 3 `##` sections with a one-sentence gist each, a figure only when the answer turns on a mechanism, one check on the likeliest mistake, and extra detail in one `:::deep` fold. Overview shows each gist plus the first figure and table: put the deciding chart first. A status report is plan 8. Steps 1, 2, 5 and 8 apply. **A lookup reference** (an API, a spec, a config) is plan 9: a plain doc with `open: explain`, `kind: reference`, tables first and no stage.

### 1. Settle the reader and their job

Write who reads it, what they know (assume less), and what they will **do** with it. The first and last go in the front matter as `reader:` and `goal:`.

### 2. Write the answer first

Two sentences, about 35 words, as the doc's first paragraph: what the reader must know if they read nothing else. Keep `sources:` under about eight words. The phone's first screen must show the stage's Next button, box 1 and step 1's text.

### 3. Find the topic's own picture: that is the stage

Ask what figure the textbook, the paper or the team whiteboard shows for the whole topic. **The field's own figure wins.** Otherwise ask these in order and stop at the first yes:

1. **Does the conclusion turn on a number?** Then the stage is that number against its limit, with the reader's own value as its control (a manual's size against the room in one request), in research and decisions too.
2. **Does one thing change step by step** (a cloud of guesses, a request, an item in a pipeline, a file being fixed)? Then the stage is that thing, one step per phase.
3. **Is the topic a grid, a network or layers?** Then the stage is that structure, with one input sent through.
4. **None of these?** Use a still `<svg>` map with doors, or no map. Do not force a stage.

The stage is one `:::figure` with `stage: yes`, placed in `:::map` (`blocks.md`, "The stage"). It has a door for each idea, at most two more controls, and **one step per numbered idea, in idea order: step N lights door N** (with `on:`). Each idea's heading names its step: `{#move stage="ph=1"}`. A Tool idea gets no step, but every Tool still names the step that uses it with `stage=` (`needs=` alone fails).

**A physical process** (a recipe, a repair): draw each place in profile with one telling detail (`blocks.md`, "Drawing real objects"), or use a timeline.

**Step 1 is the first screen.** Draw every **place and container** from step 1 (rooms, layers, axes, boxes). **Things the process makes** (a message, a score) appear at the step that makes them. An empty frame at step 1 shows what is already there (a startup line), one labeled dashed placeholder (copies drop it) or a bar's full-height tinted track; never a bare outline, a big empty box, a copied row or thin empty lines (they look like loading). **Name every color at step 1**, on its mark. Size each container to what it holds.

**Each idea owns a part of the stage.** Each step adds a mark, a label or a value of its own. A `class` tint counts as lit; a text stage adds an underline, a bracket, a line rule or a margin note. The checker fails a step that only re-lights another's marks (for events with causes, draw the chain).

**Doors.** Where each idea is a part of the picture (a file, an organ, a place), make that part the door: `fig.box(…, { door })` on the part itself. Use a separate row of doors only when ideas are not parts of the scene (method steps, findings, options). A door name fits about 9 letters; a Tool's door reads "Tool:" and the noun after it. Arrows only where there is a real order.

### 4. Cut it into 4 to 8 ideas

Each idea is one `##` heading, a claim of 6 to 8 words and under 45 characters ("Move: predict the new pose, then add noise"), with an id: `{#move}`. The words before the colon name its door on the stage. Its first paragraph is the **gist**, one sentence of 25 words or fewer. An idea that grows past one figure, one worked case and two checks is two ideas.

**Forgotten background** (the bell curve) becomes a closing idea titled "Tool: …" with `primer="Do you remember …?"`; the ideas that use it say `needs="bell"`. "Not really" moves it before the first idea that needs it. **Background the reader never had** is an ordinary idea before its first use, or a Tool whose primer asks "Do you know …?".

### 5. Decide what each idea needs

Most ideas need one figure, one worked case and one check.

**One fact, one place.** Each fact sits in the block that shows it best; the others leave it out. A figure that shows values replaces a table of them (keep a table only for lookup or paper). A formula block replaces prose that says the formula. The paragraph after the gist adds to it, never restates it. A caption says what to look at, not the values the figure shows. An aside adds a judgment, not the fact again. The checker warns when an idea states a value in three blocks or repeats a run of words.

| If the idea has… | Give it | Block |
|---|---|---|
| **numbers the exam or the reader supplies** | number boxes, so a hand answer can be checked exactly | `:::figure` with `number` |
| a **quantity** to get a feel for (a spread, a threshold) | a slider or a drag handle, and the result moving | `:::figure` with `slider`, `fig.handle`, `show` |
| a **procedure** | a figure that steps through it, one caption per step | `:::figure` with `steps` |
| a **path through code** | a code tour: boxes, a dot, one short live listing per stop with the running lines lit | `:::figure` with `steps`, `fig.box`, `--- code … hl=` |
| a **branch in code** | toggles or choices for the condition; the real lines lit on the path taken | `:::figure` with `toggle`/`choice`, `--- code … hl=` |
| a **match or selection** (which key fits, who gets picked) | the reader picks a candidate and sees it accepted or refused, and why | `:::figure` with `choice` (template in `blocks.md`) |
| a **cause chain** (A leads to B leads to C) | steps along the chain, and a switch that breaks a link | `:::figure` with `steps` + `toggle` (template in `blocks.md`) |
| a **formula** | the formula, one row per symbol, "Say it", and "Numbers" with live values | `:::formula`, `\v{…}`, `{{expr}}` |
| a **sound** (an interval, a beat, a rhythm) | a play button; nothing sounds until the reader taps it | `:::figure` with `sound` |
| a **text to read exactly** (a poem, a passage) | the text, line by line, before the stage | `:::verse` |
| a **word or line to read closely** | clickable words; the note is the caption | `:::figure` with `choice` (template in `blocks.md`) |
| a **structure or flow** with nothing to change | a still figure | raw `<svg>`; Mermaid for flowcharts, sequences, states |
| a method the reader must **apply** | one real worked case, a step at a time | `:::steps` |
| a **likely mistake** | a check, graded where possible | `:::check` |
| **code worth reading** as is | a panel read from the repo on every load | `:::code path#name` |
| a word the reader may not know | a tap definition at its first use; every glossary entry needs one | `[[word]]` + `:::terms` |
| detail that is true but not needed | a fold | `:::deep Title` |

Figure rules:

- **Show every input.** A figure that checks a calculation shows each number that goes in (start values, time step, noise) as a control or in the caption, with a "no noise" choice when noise is part of it.
- **Touch only where touching teaches.** One figure per idea, at most four controls, none that only changes a number the text already states. Many values on the drawing: a value chip (`stepper`) per value, one control in all; a line chart has its own template (`blocks.md`).
- **State the special values.** When a part "only counts at the limit", say its value there, and let the control land on the limit exactly (`step`).
- **Past parts are muted.** The stage dims what the step before drew; elsewhere give past parts `class: 'muted'`.

**Checks, four kinds** (one `:::check` block; syntax in `blocks.md`):
- *Reveal:* a question (the title line, or `ask:`) and its answer. It asks a **new case** (a changed input, a broken part), never what the text above just said; the checker fails that.
- *Number, graded on the page:* ranges where no `trap:` can equal the answer, one trap per common slip, a required `hint:`. **Open the check on other numbers than the worked case above it**; the checker fails a repeat.
- *Choice, graded on the page:* one `why:` per option; `practice:` lines for a pick-one skill.
- *Free answer, graded by the model:* `key:`, `points:` ("any one of: A, B, C" when one is enough), `miss:` per wrong idea.

Every tested step gets a check. **Prepare the tutor:** write one `:::alt simpler`, `analogy` or `example` for each idea that has a dense paragraph, a special case or a recipe, right after that block. It shows at once; other kinds are written live.

### 6. Fit it to the kind of doc

Answer three questions about the reader's job; they fit any kind of doc.

1. **What does the reader do next?** Pass an exam, change code, choose, run a procedure, look things up (plan 9), explain an idea to someone. The ideas are the units of that job: steps of the method, parts a changer touches, options, findings, commands.
2. **What must they see exactly?** Real numbers, code (`:::code`), terminal output (a `text` fence) and sources, never a summary of one. Give both units readers use (°C and °F, grams and cups) in the text and captions. In research, each sourced fact carries a source number, `[3]`, linked to a closing `## Sources` list. Mark your own estimates "(estimate)"; give one a short `> [!JUDGMENT]` aside only when its reasoning needs a sentence. Three or more points that would change your picture form one closing `## What would change this` list, not an aside each. A disputed reading goes in an aside that names the other reading: `[!JUDGMENT]` if it is yours, `[!INTERPRETATION]` with its source number if a cited author holds it.
3. **Where do they go wrong?** Each slip gets a check with a trap, a `> [!WARNING]`, or a branch figure that shows the bad path.

`examples.md` plans eleven kinds of doc. Draw the topic's real shape; do not copy one.

### 7. Build the figures

- **Phone first.** A figure draws at real pixel size: give `height:` and, if needed, `phone-height:`. Set the view from what you draw (`fig.view({ fit: points, equal: true })`); nothing may leave the stage. **The rail copy** is 210 to 260px wide and 0.9 × `strip-height` tall: scale rows by `const k = fig.H / <height you designed for>`. Stage number boxes stay out of `more:`, so a phone shows them.
- **`fallback:` is required**: one sentence saying what the figure shows at its defaults.
- **Labels** go beside the thing they name, never on a bar or across a line or an outline: fully inside a shape or fully outside it. A scene-part handle takes `label:`; one on a named mark, `aria:`. A label above a bar or a line needs 24px of room. **Every copy keeps its names** (strips, the rail, later steps, paper): copies drop only notes, values and placeholders; never hide a name with `!fig.copy` or `{ rail: false }`. On a stage, name a mark that moves (`key: 'robot'`) so it slides as itself.
- **Draw to scale**: a height is one scale times the value, from the axis, with no offset.
- **Counts are whole.** Write `fmt(v, '~1')` or `{{v|~1}}` (never "9.0 people"), and `plural(n, 'is', 'are')` beside a count.
- **Live code:** give each stop its own short listing (`path#name from='text' max=12`) and light lines with `find('text')`, never line numbers. A panel shows the body the text talks about, not only the signature.
- **A lit side and a dark side** (day and night) take `fill: 'lit'` and `fill: 'shade'`.
- **A phone shows about 32 characters of code** (code never wraps): put comments on their own lines.
- Formulas, names and still `<svg>` rules are in `blocks.md`.

### 8. Check it, look at it, fix it

1. Open it: `bash "<this skill>/assets/bin/annotated-docs-open" <doc.md>`. It prints the doc's address (`kit.md`).
2. Run `node "<this skill>/assets/bin/check-doc.mjs" <that address> <out folder>`. It drives every figure in every view and depth and prints the words per idea. Its header lists what it fails on.
3. **Look at every contact sheet** (`sheet-<view>-<figure>.png`) and the depth pictures (six for a zoom doc, one per view for a plain doc). The checker cannot judge taste: fix clutter, walls of text and a figure that does not make its one point.
4. **Check the facts yourself** when you may not start a subagent: recompute every number with a script; set each figure to a worked example's numbers; read each code claim against a `:::code` panel; run each command in a throwaway folder; open each source, or end its `## Sources` item with `(from memory)` or `(from a search summary)`, or add a `> [!NOTE]` that starts "From memory:". Otherwise run the cold read in `references/reader-first.md`.
5. Tell the user which of the two you did, and what is still open.

## The format in one screen

```markdown
---
title: How a robot works out where it is
layout: zoom
for: Computational Robotics final
sources: lectures 3 to 5
reader: A student who forgot the course.
goal: Run one particle-filter update by hand.
repo: ~/code/project
---
The answer in one or two sentences.

:::map
:::figure One turn of the loop
id: loop
stage: yes
height: 330
steps ph :
  1. **Many guesses.** …
  2. **Move.** …
fallback: A cloud of guesses moves, is scored and is resampled.
--- draw
…the scene; each part that is an idea is its door: fig.box(x, y, w, h, 'Move', { door: 'move' })
:::

*{try: Step through, or tap a box to open that step.}*
:::

## Move: predict the new pose, then add noise {#move stage="ph=1"}

The gist, one sentence.

The explanation, then :::figure, :::formula, :::steps, :::check, :::alt, :::deep.

## Words used here

:::terms
- **pose**: where the robot is and which way it faces.
:::

## Sources

1. Thrun et al., *Probabilistic Robotics*, ch. 4.
```

The glossary, `## What would change this` and `## Sources` close the doc as end matter: no gist, no stage step. `for:` and `sources:` show as chips; `reader:` and `goal:` only feed the tutor; `repo:` is where a codebase doc reads its code.

`{{expr}}` is a live value from the figure above; `[words](~name)` lights every part named `name`.

## Taste

- Plain words, short sentences, one idea each. Define every term and symbol at first use.
- No emoji, icons, pills, badges or ALL-CAPS labels: the kit supplies all chrome.
- Never a formula in a narrow table cell. Never raw math.
- One point per figure; accent the part that matters, mute the rest, label directly.
- Motion only when it carries meaning; the reader drives every stepper.

## Mistakes in docs

- **A figure that disagrees with the text** at a special value (a limit, zero, an edge), or two figures that round one value differently.
- **An order to touch the page outside `{try: …}`** ("Drag the handle"), or as a figure title. Paper leaves `{try: …}` off, so the text around it must stand alone.
- **A control that does nothing at this step.** Gate it with a `when` line.
- **Numbers that disagree** with the drawing or the source (door numbers, counts). Recount after you reorder ideas.
- **A gist or a reveal check's title that is a label** ("This section covers motion").
- **A stage readout that shows a later step's value** (the final total under step 1's bar). Readouts follow the step.
- **Writing HTML, `<style>` or `<script>`** into a doc beyond `<svg>` and `<details>`. Missing a component? Add it to the kit for every doc (`kit.md`).
