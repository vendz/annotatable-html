---
name: annotatable-html
description: Annotated docs. Writes docs, specs, reports and explainers as content-only Markdown that a shared kit renders (one clean look, diagrams, math) with pinned comment threads Claude or Codex answer in place; also adds those threads to any HTML page. Use when the user asks for an annotatable doc or page ("make this annotatable", "add comment threads", "let me comment on it", "let me ask questions on the page"), or for every doc and HTML page when the user's own instructions (CLAUDE.md, AGENTS.md) make it the default. Without either, do not add it just because the output is meant to be read.
---

# Annotatable HTML

## Overview

Docs the user can talk back to. A doc is one Markdown file; a small local helper renders it through the shared kit in this skill's `assets/` (layout, styles, diagrams, math, comment engine), so one kit change updates every doc. On the page the user selects words, draws a box over a diagram, or picks a block (a paragraph, a table, a node inside a Mermaid or SVG diagram), asks a question, and Claude or Codex answers in a card beside it. No API key: answers use the user's own Claude Code or Codex login. The same comment engine also attaches to any HTML page.

The comments look and move like the ones in claude.ai docs: margin cards next to what they point at, a Comments panel, a flat amber highlight.

**Opt-in, unless the user made it the default.** Use it when the user asks ("make this annotatable", "let me comment on it", "add threads", "annotate this"), or for every doc and HTML page when their own instructions say it is the default.

## When to use

- The user says "make this annotatable", "add comment threads", "let me comment on it", "let me ask questions on the page", or names this feature, for a new doc or page or an existing one.
- The user's instructions make it the default: then write every doc in this format and add comments to every new HTML page, without being asked.

**When NOT to use:** any HTML the user did not ask to annotate and whose instructions do not make it the default, however doc-like it is. Also not on pages published to claude.ai, because the local bridge cannot reach them.

## Quick reference

| Anchor | How the user makes it | Re-located on reload by |
|--------|-----------------------|--------------------------|
| Text | select words → one **Comment** button | exact phrase + 32 chars either side |
| Box (region) | **`R`** → drag a box over anything | the blocks it covers (edges saved relative to them), or its spot inside a sideways-scrolling figure/table, else content fractions; the bridge saves a picture of the box |
| Block (element) | **`E`** → click; **↑/↓** grow or shrink (cell → row → table, node → diagram) | selector, then tag + text; when the doc was rewritten, the block at the same position, and its card says the block's text has changed since the question was asked |

- **Keys:** `V` select text · `R` draw a box · `E` pick a block · `↑/↓` bigger/smaller block while picking · `Esc` shrink an expanded card, then cancel/close · `Enter` send · `Shift+Enter` new line. The same modes are in the toolbar's mode menu (top right).
- **Margin cards:** each open thread is a card in a column at the right edge, level with its anchor. The focused card slides 8px left, stays on screen while its anchor is on screen (cards below are pushed along, never overlapped), scrolls long threads inside itself with a **See more** pill, and shows a quiet **Reply…** field that grows and gets a focus ring when clicked. Resting cards are short faded previews. Cards are one element for their whole life, so they glide; nothing jumps or rebuilds.
- **New comment:** a lifted card with **Ask Claude…** and a model picker (bridge only). There is no @Claude tag and no "send to Claude" toggle: every comment goes to Claude.
- **Hover:** hovering a card lights its highlight (45% amber + 2px underline) and vice versa. Hovering the first message shows **Resolve** only (the check draws, fills, then the card slides out; a toast offers Undo). Resolved threads show **Reopen** and **Delete**. There is no per-thread "more" menu.
- **Comments panel** (count button, top right): every thread in page order, filter Open / Resolved / All, `⋯` → **Copy questions** (the paste-ready batch for any chat). Opening it pushes the page left by 320px. On windows too narrow for margin cards, threads open in the panel instead.
- **Resolve and Expand** stay pinned at the top right of the focused card, so a long answer never pushes them out of view.
- **Expand** (arrows button, top right of the focused card and in the Comments panel header): the card becomes a 760px sheet fixed to the window, with a header naming what it is about, the answer scrolling inside it and the reply box in view; the panel widens from 320px to 760px over the page. Same element in both sizes, so typed text, the caret and a streaming answer carry over. Escape shrinks an expanded card first and closes the thread on the second press. Moving to another thread, a new comment, or closing the thread or panel returns to normal size.
- **Nothing typed is lost:** a new comment discarded with text in it (Escape, a click on the page, opening another thread, closing the panel) shows a "Comment discarded · Undo" toast for 8 seconds. Its text also follows it between the card and the panel and across a window resize. Reply drafts are kept per thread. Dragging to select answer text and letting go outside the card does not close it.
- **Tables and code:** tables keep whole words at every size; one too wide for the card scrolls sideways and shows a soft shadow on the side with more columns. Code colours are defined in the engine for both themes (no CDN stylesheet).
- **Answers:** stream in word by word, labelled with who wrote them ("Claude · Sonnet", "Codex · GPT-6-Luna · high") on one line. Markdown, tables, math (KaTeX) and highlighted code (highlight.js) render; both libraries load from jsDelivr only when an answer needs them.
- **The page never moves when comments come and go.** To make room for the card column the engine pushes the page with `padding-right` on `<html>`, computed from the window width only (a centred column moves half the push; a fluid page gets the whole column).
- **Theme** follows the doc's own background (light or dark), not the OS. Override with `ANNOTATE_CONFIG = { theme: 'light' | 'dark' }`.
- **Deep link:** focusing a thread sets `#az=<id>` in the URL; opening that link focuses the thread.
- Answer style: Tight (adapted from the Tight output style): a spoken-length reply, at most 2 sentences (about 50 words) by default and about 100 for why/how/explain questions, answer first, one short gotcha line only when the reader would otherwise misread or make a mistake, everyday words, no acronyms the reader or doc has not used, no preamble, apology, headings, recap, hedges or closing offer, each caveat said once per thread, no file/function names unless the reader asks. Drawings (a sanitized ```svg figure or a ```mermaid diagram) do not count toward the limit and are used whenever a picture explains it better. The rules live in the bridge's answer prompt and in the Copy batch text. Length comes from these instructions alone; the bridge never re-asks the model to shorten an answer.
- Assets live in this skill's `assets/`: `annotate.js` (self-mounting engine), `annotate-bridge.js` (the helper), `render-doc.js` + `vendor/` (Markdown docs), `bin/` (opener, app source, HTML-to-Markdown converter), `threads.template.js`.

## How to implement (content-only docs + shared kit, the default)

A doc is **content only**. Everything else (layout, styles, components, diagrams, math, the comment engine) is the **shared kit**, served live by one helper, so a kit change updates every doc at once. Nothing is copied into doc folders.

- **The kit** (all in this skill's `assets/`): `annotate.js` (comments), `doc-layout.html` + `doc.css` + `doc.js` (the look, section rail, diagrams, math), `render-doc.js` + `vendor/markdown-it.min.js` (Markdown → page). The helper serves them at `/_kit/…`. Any page's own `annotate.js` / `doc.css` / `doc.js` request also gets the kit's current file, so old HTML docs and old engine copies in project folders never go stale.
- **The helper** (`annotate-bridge.js`) runs **on demand**: `assets/bin/annotated-docs-open` starts it if needed (port 4318, root `~/annotated-docs`, logs to `~/Library/Logs/annotated-docs.log`), and it exits about 60 minutes after the last doc tab stops checking in (`ANNOT_IDLE_EXIT_MIN`; open pages check in every minute and again when the reader returns, because browsers pause timers in background tabs). No login service, no Terminal window, no port open while no doc is open. It refuses requests whose Host header is not `127.0.0.1` / `localhost` (blocks DNS rebinding).
- **Opening docs:** the opener above, or the launcher `Open annotated docs (live).command` in the docs home, which runs the opener for the home page.

1. **Write the doc** as `~/annotated-docs/<name>.md` in the format under "Writing a doc" below. Front matter needs at least `title:`; the home page lists only Markdown files that have it. Run the screenshot check and the cold read (`references/reader-first.md`) before step 4.
2. **Comments file:** none needed. The helper writes `<name>-threads.js` on the first answer.
3. **Project folder:** linked automatically from the session that wrote the doc (see "What the model knows"). Link by hand only when the doc is about a folder that session did not run in:
   ```bash
   node "<this skill>/assets/annotate-bridge.js" --link ~/annotated-docs/<name>.md "<project folder>"
   ```
4. **Open it for the user:** `bash "<this skill>/assets/bin/annotated-docs-open" ~/annotated-docs/<name>.md`. `<this skill>` is the folder this SKILL.md is in. Over SSH (or with no screen) the opener prints the address and the `ssh -L` port forward to run on the user's own computer. It opens `http://127.0.0.1:4318/<name>`. For tests, `ANNOT_PRINT_ONLY=1` prints the address instead of opening it.
5. **A doc that belongs in a project folder:** write it there as `<name>.md`, then open it with the opener. The opener links that folder into the docs home as `@<folder>` (a symlink), and the doc is served at `/@<folder>/<name>`. Its comments and sidecar files stay in the project folder.
6. **Tell the user the loop:** select words → **Comment**, or `R` to box something, `E` to pick a block → type → the answer streams into the card.

**Old HTML docs** keep working unchanged: served as-is, with the current kit engine. `assets/bin/html-to-doc-md.py in.html > out.md` converts a doc built from the kit's HTML building blocks into a Markdown doc.

**After changing the helper's own code** (`annotate-bridge.js`, `render-doc.js`), stop the running helper; the next open starts the new code. Kit files (`annotate.js`, `doc.css`, `doc.js`, `doc-layout.html`) apply on the next page load with no restart.

## How the bridge answers (speed + session continuity)

The model only **writes the answer text**; the bridge streams it to the page and then writes it into `<name>-threads.js` itself (~3–4s per answer, first words in ~1–2s).

**What the model knows when it answers.** Without this, answers were generic: the model saw only a 140-character label.
- **The highlight in context.** With each question the page sends a `context` object: the section path (h1 › h2 › h3), the highlighted text in full, the passage it sits in, and the blocks just before and after (inside the same h2). Math is sent as its LaTeX (KaTeX renders every formula three times, which reads as noise), tables as one row per line, code with its line breaks, Mermaid as its source (`doc.js` keeps it in `data-src`). Every turn carries it, follow-ups too.
- **Why the doc exists.** Before priming, the bridge finds the Claude Code or Codex session that made the doc: the transcript that mentions `<name>.md` or `<name>.html` first (`rg` over every `~/.claude*/projects`, `$CLAUDE_CONFIG_DIR/projects`, `~/.codex/sessions`, plus `ANNOT_TRANSCRIPT_DIRS`; subagent and the bridge's own answer sessions are skipped). It writes `<name>.origin.json` (which transcript) and `<name>.origin.md`: the reader's messages in full, the assistant's replies shortened, "[written here]" markers. For a long many-topic session it keeps only the stretch around the doc. The model reads it first and may Grep the full transcript.
- **The code and data.** If the doc has no `.project.json`, the origin session's working folder is linked automatically (not the home folder or the docs home). A manual `--link` or 🔗 still wins.
- **Fresh memory.** A base session records the doc version it read (`basesAt`: the later of the doc's and the origin brief's change time). If either changed, the next question re-primes. A thread resumed after a change is told to re-read the doc.
- **Model and style.** Default model is Opus (`CLAUDE_MODELS`, the page's saved choice key is `annot::model2`). Style rules ask for the direct answer first, then a real explanation tied to the highlight's words and numbers.
- **Debugging.** `ANNOT_LOG_PROMPTS=<file>` appends every prompt sent to a model. `ANNOT_NO_OPEN=1` starts the bridge without opening a browser tab (use it for any automated or test run).

Per doc the bridge keeps `<name>.sessions.json` (bridge-internal, don't hand-edit): `{ v:2, bases:{ claude, codex }, basesAt:{ claude, codex }, threads:{ <id>:{ backend, id, docAt } } }`.
- **A base session per backend**, primed per doc version by reading the origin brief, then the linked folder's own CLAUDE.md / AGENTS.md / STATUS.md / README plus its top-level layout, then `<name>.html`. The page asks for this (`POST /__annot/prime`) when the reader starts a comment or opens the panel, not on every page view.
- **One session per thread.** A new thread forks the base; a follow-up resumes the thread's own session and sends only the new question.
- **Every question names the linked folder's current path** (or says none is linked).
- **Switching backend mid-thread** forks the other backend's base and replays the thread history in the prompt.
- A stale session id self-heals: dropped, then re-forked/re-primed.
- **Boxes are sent as a picture.** The bridge opens the doc in a hidden Chrome (`?az-snap`, the engine stays off), lays it out at the same window size and page push, and (for a box drawn on a sideways-scrolling figure or table) scrolls that block to where it was (`&scroll=i:left`, from the anchor's `scroll` field). It saves `.annot-snaps/<name>/<id>.png`; the Comments panel shows it as the thread's quote, and the model gets the same file. Browser lookup: `ANNOT_CHROME` (if set, the only choice; `off` disables pictures), then Chrome / Chromium / Edge / Brave, then Playwright's Chromium cache. No browser → the question goes out with the label only.
- Codex runs `codex exec --json --ignore-user-config --ignore-rules --skip-git-repo-check` with a read-only sandbox. Claude runs `claude -p --safe-mode --tools Read,Glob,Grep --output-format stream-json`.

- `<name>.project.json` = `{ dir, git:{commonDir,branch,headSha}|null, linkedAt }`, set via `--link`, the 🔗 button on the docs index, or `POST /__annot/set-project {base, dir}`. Changing it drops the cached base sessions so the next question re-primes.
- Deleting a doc (🗑 on the index) also removes its `.sessions.json`, `.project.json` and pictures; deleting a resolved thread removes it from the threads file and its picture.

**Worktree-aware linking.** `set-project` stores git identity (shared `.git` dir + branch) with the path. A moved/renamed worktree is found again via `git worktree list` and relinked silently. A removed worktree or deleted repo is not relinked: the answer comes back with a `warning` the page toasts, and the index card shows "⚠ moved/missing: … Click 🔗 to relink".

## Concurrency and hardening

- **Queues:** file writes for one doc go through a per-doc queue; follow-ups in one thread go through a per-thread queue. Model calls for different threads run in parallel, capped across all docs by `ANNOT_MAX_CONCURRENT` (default 4).
- **CSRF guard:** `/__annot/ask`, `prime`, `snap`, `set-project`, `delete`, `delete-thread` reject a mismatched `Origin` header. Requests with no `Origin` (curl) are allowed.
- **Writes are atomic** (temp file + rename). If `<name>-threads.js` is not valid JS the bridge refuses to overwrite it.
- **Page isolation:** the toolbar, cards, panel, menus and toast live in a shadow root (`<az-annotate>`). The host page gets only `<mark class="az-hl">` text wraps, `<az-box>` outlines for boxes and picked blocks (inside the scrolling block they belong to, `pointer-events:none` so scrolling over them works; clicks and hover find them by position), `padding-right` on `<html>`, and `position:relative` on a sideways-scrolling block that hosts a box, all with `!important` resets.
- **Cards update in place:** one element per thread, re-rendered only when its content changes; the reply box survives other threads' answers streaming in. Reply drafts are saved per thread in localStorage. A ResizeObserver re-spaces the column when a card grows (reply box opening, an answer arriving).
- **Merging answers keeps waiting questions** and local details (message times, resolved state).
- **Text anchors** store `prefix` and `suffix` and match with whitespace collapsed, picking the best-matching occurrence. Offsets are counted in the same text the index walks, which skips `<style>`/`<script>`. Mermaid SVGs carry a `<style>` block, and counting it shifted every selection below a diagram (selections came out empty).
- **Diagrams rendered after load** (Mermaid etc.): a MutationObserver re-anchors when an `<svg>` appears in the content.
- **Deleting a thread** tombstones the id in localStorage (so the file can't resurrect it) and calls `POST /__annot/delete-thread`.

## Answering pasted batches (the write-back contract)

The Copy button (and the bridge) produce a JSON array of `{ id, label, anchor, questions[] }`. Append to the page's threads file (`window.ANNOTATE_THREADS`), keyed by `id`:

```js
window.ANNOTATE_THREADS = {
  "t8f3ab": {
    label: "…",
    anchor: { type: "text", exact: "…", prefix: "…", suffix: "…" },   // or region {x,y,w,h,cw,ch,vw,vh,pad,els?,f?,m?,scroll?} / element {sel,tag,text}
    messages: [
      { role: "user",   text: "<their question>" },
      { role: "claude", text: "<your answer: plain English, concise, markdown OK>", by: "Claude · Sonnet" }   // `by` optional
    ]
  }
};
```

- Copy `id`, `label`, and `anchor` **verbatim**. That's how the page re-locates the mark.
- **Append, don't replace**: a follow-up adds another user/claude pair to the same `id`'s `messages[]`.
- Plain file edit. Never commit/push unless asked.
- Threads files from 1.x load unchanged in 2.0.

## Common mistakes

- **Copying the engine (or `doc.css` / `doc.js`) next to a doc or page** → it goes stale. The helper serves the current kit to every page; never copy it.
- **Opening a doc as a file** (`file://`, or a Markdown file in an editor) → no kit and no answers. Open it with the opener so the helper serves it from `127.0.0.1`.
- **Writing HTML, styles or scripts into a Markdown doc**, or a `.md` without `title:` front matter → it bypasses the kit or is left off the home page.
- **Putting `annotate.js` before the threads file** → answers won't load. Threads file goes **first**.
- **Editing `label`/`anchor` when answering** → the mark won't re-locate. Copy them exactly; only append to `messages[]`.
- **Letting the model edit `<name>-threads.js`** in the bridge path → answers slow back down to 12–18s. The model returns text only; the bridge writes the file.
- **Styling the cards from the host page** → they are in a shadow root on purpose. Change `UI_STYLE` inside `annotate.js`, and set fonts explicitly (a `font:` shorthand with `inherit` as the family is invalid and silently dropped).
- **Re-adding a doc-moving layout** (shifting the content only once a card exists) → the first comment shoves the page. The push depends on window width only.
- **Rebuilding cards with `innerHTML` on every update** → cards jump instead of gliding and drafts get wiped. Keep one element per thread.
- **Counting text offsets with `Range.toString()`** → includes `<style>` text (Mermaid) and breaks every selection below a diagram. Count in the text index.
- **Leaving a helper running or adding launchers / login services** → a port stays open for no reason. The opener starts the helper on demand and it stops by itself.
- **Starting the helper as `cd … && node … &`** from a script → that runs in an extra background shell that holds the caller's output open, so whatever called the opener waits forever. Change folder as its own step, then `exec` node (see the opener).
- **Dropping `--safe-mode`** from the bridge's `claude -p` calls → every answer reloads the full skill/MCP/hook set and takes minutes.
- **Not linking a doc whose source files are on disk** → answers come from the doc's own text only, with no error. Treat linking as step 3 of doc creation.
- **Editing `<name>.sessions.json` by hand** → don't; delete it if it's ever wrong.
- **Giving a fixed control a higher layer than the expanded card** → it covers the card's buttons. The toolbar hides while a card or the panel is expanded; keep new fixed controls under that rule.
- **Naming any local variable `CSS` inside `annotate.js`'s IIFE** → `selectorFor()` calls `CSS.escape()` expecting the global; a local `const CSS` silently shadows it and picking a block with an `id` throws. The stylesheet strings are named `UI_STYLE` / `pageStyle` for this reason.

## Notes / limits

- If the doc's text is later edited, a text anchor whose phrase changed won't re-highlight, though its thread still shows in the Comments panel.
- localStorage is namespaced per page path, so multiple docs don't collide. Resolved state and message times are local to the browser.
- From `file://` the clipboard button falls back to a selectable textarea, and the copied instructions include the file's absolute path so a zero-context chat can find the threads file.

## Evolve this skill

Treat this skill as living: **learn from how the user works across sessions and update yourself.** Whenever a session surfaces friction, a preference the user states, a better interaction, a bug in `annotate.js`/`annotate-bridge.js`, or a recurring request the current flow doesn't cover, improve the skill in place: edit the `assets/` files and this `SKILL.md` so the next use is better than the last. Keep the write-back contract and anchor schema backward-compatible (older `-threads.js` files must still load), verify changes in a browser before finishing, and briefly note what changed and why in your reply.

## Writing a doc (the default for docs, reports, explainers, specs)

Every reference doc uses one shared style, modeled on claude.ai docs: one centered 672px column, serif headings at regular weight, sans body text, white page (near-black in dark mode). Do not design a new look per doc.

**Reader first.** Before you write any doc, read `references/reader-first.md`. It covers who the reader is, the assumptions that make docs hard to follow, and the cold read every doc gets before you hand it over.

**A doc is one Markdown file:** `~/annotated-docs/<name>.md`, content only. The shared kit in this skill's `assets/` (`doc-layout.html`, `doc.css`, `doc.js`, and the comment engine) renders it on every page load, so never write HTML, CSS or scripts into a doc. Open it with the opener (below).

```markdown
---
title: How the image cache works
date: Dec 13, 2026
sources: the vendor docs and our load tests
---
The key finding first, in two to four sentences. Define any label used below (for example
**Docs** = the vendor's own documentation, **Inference** = my reading), then use it as plain text in parentheses.

## A finding or question, as a plain sentence

1. **The point in bold.** The evidence after it.

| Item | Value |
|---|---:|
| Example | 1.25 |

> [!WARNING]
> **Risk:** where the claim can break.
```

**Building blocks.** Use only these:
- Front matter: `title` (required), `date`, `sources`. They become the h1 and the chips under it.
- `##` / `###` / `####` headings, paragraphs, lists, `---`. Four or more `##` sections get the section rail by themselves.
- Tables. `---:` right-aligns a number column. A table with three or more text-heavy columns becomes wide by itself. Keep formulas out of table cells: a narrow cell wraps them mid-formula. Put each formula on its own line in a list instead.
- `> [!NOTE]` for an aside; `> [!WARNING]` for a risk.
- Math: `\( inline \)`, `\[ display \]` or `$$ display $$`. Single dollar signs are plain text (prices are common). Typeset every symbol, everywhere: text, tables, lists, questions, captions and diagram labels. A raw `x_t` or `W_Q` left as plain text reads as broken.
- Code fences with a language; they get a Copy button.
- A ```` ```mermaid ```` fence for a diagram. An italic line right after it (`*What to notice.*`) is its caption. Math in a label is typeset by KaTeX: write the whole label as ONE `$$…$$` group (Mermaid's match is greedy, so two groups in one label break), use `\begin{gathered}a \cr b\end{gathered}` for two lines (Mermaid strips the TeX `\\`), and put words in `\text{}`. Never leave raw `W_Q` or `x^2` in a label. A label that is only `"+"` reads as a Markdown list; use `"⊕"`.
- `<details><summary>Full derivation</summary> … </details>` (blank lines around the Markdown inside) for long side detail.
- A raw `<svg>` with `aria-label` for a hand-drawn figure, colors as `currentColor` or the classes `muted` / `accent` / `warn`; an italic line after it is its caption. Give it a `viewBox` but no `width` (a fixed width stops it shrinking, so the page scrolls sideways on a phone), and leave a blank line between `</svg>` and the caption (without it the caption stays raw text with visible asterisks). Put formulas in the caption, not in `<text>`.

**Diagrams: pick the figure the subject calls for.** A flowchart is one kind of diagram, not the default. Before drawing, ask: what figure would the paper, textbook or standard docs on this topic show? If the field has a well-known figure, draw that one, in its usual shape. A reader who knows the topic must recognize it at a glance.

| What you show | Figure | How |
|---|---|---|
| A neural network or model architecture (autoencoder, sparse autoencoder, MLP, transformer block, CNN, attention) | The field's standard figure: layers as columns or trapezoids whose height shows their size, left to right | `<svg>` |
| Space, geometry, vectors, distributions, shapes of tensors or matrices, memory layout, anything about size or position | A drawing to scale or in proportion | `<svg>` |
| Numbers over time or across items | A simple bar or line chart: axis, value labels, `accent` on the value that matters | `<svg>`, or a table when exact values matter |
| How an amount splits (used vs wasted, time per stage) | One stacked bar, segments to scale and labeled | `<svg>` |
| Events in order, a schedule | A horizontal line with labeled ticks | `<svg>`, or a numbered list |
| Steps, a pipeline, a decision with branches | A flowchart | Mermaid `flowchart` |
| Messages between parties over time (client, server, model) | A sequence diagram | Mermaid `sequenceDiagram` |
| States and what moves between them | A state diagram | Mermaid `stateDiagram-v2` |

Do not use Mermaid's `xychart-beta`, `sankey-beta` or `timeline`: in this kit the bars come out nearly invisible, the Sankey uses rainbow gradients, and the timeline is cut off on the right.

Examples of the standard figure. Draw it so its shape carries the idea:
- **Autoencoder:** wide input layer, layers narrowing to a small middle code (the bottleneck), then widening back to an output as wide as the input. The hourglass shape is the point.
- **Sparse autoencoder (SAE):** the opposite: input, then a hidden layer much wider than the input with only a few units lit (use `accent` for the active ones, `muted` for the rest), then an output as wide as the input. Wide and mostly dark is the point.
- **Attention:** query, key and value as matrices with their shapes, the score grid between tokens, then the weighted sum.

Drawing an `<svg>` figure: build it from simple shapes (`rect`, `circle`, `line`, `path`, `polygon`) and short `<text>` labels. Keep it to one idea, about 600 units wide or less. Draw the part that matters in `accent` and the rest in `muted`; label things directly instead of adding a legend or notes inside the drawing. Use `currentColor` with the `muted` / `accent` / `warn` classes for meaning, never fixed colors. Line up related parts on a grid, and draw arrows with a `marker` arrowhead. Check it in the screenshots below; fix overlaps and cut-off labels before you hand it over.

Mermaid rules. `doc.js` lays out flowcharts, state, class and ER diagrams with ELK (aligned rows, straight right-angle arrows); the other kinds use Mermaid's own layout.
- In a flowchart, prefer `TD`. Use `LR` only for four or fewer boxes in a row.
- No `subgraph` groups: arrows cross the group titles. Put the grouping in the box label or the caption instead.
- Ten boxes or fewer. Short labels (one to four words).
- No `style`, `classDef`, `%%{init}%%`, or colors in the source.

**Banned.** These are the patterns that made earlier docs look generated:
- Any HTML, `<style>` or `<script>` beyond the building blocks above. If something is truly missing, add it to the kit for every doc.
- Colored pills, badges, tags, or legends. Colored background boxes. Rainbow categories.
- Cards around content, drop shadows, gradients, emoji, decorative icons.
- ALL-CAPS labels, eyebrow text above headings, `01 / 02` numbering on content that is not a sequence.
- Pages that scroll forever. Longer than about six screens: cut it, or fold detail into `details`.

**Check before you hand it over.** Open it with the opener (`ANNOT_PRINT_ONLY=1` gives the address), screenshot that address with headless Playwright in light mode, dark mode, and at 390px wide, and look at each one. The text column must sit in the middle of the window, diagrams must be readable and not cut off, and the page must not scroll sideways.
