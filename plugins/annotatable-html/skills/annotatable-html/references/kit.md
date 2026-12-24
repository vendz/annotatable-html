# The kit: helper, reading modes, tutor, comments

Read this when you open a doc for the user, answer a pasted batch of comments, or change the kit. Writing a doc needs only SKILL.md and `blocks.md`.

## Opening a doc

A doc is one Markdown file. A small local helper renders it through the kit in this skill's `assets/` on every page load, so a kit change updates every doc. Nothing is copied into doc folders.

1. **Write the doc** as `~/annotated-docs/<name>.md`. Front matter needs `title:`.
2. **Project folder:** linked automatically from the session that wrote the doc. A codebase doc also names `repo:` (or `project:`) so code is read from the right place; a relative path is taken from the doc's own folder. Link by hand: `node "<this skill>/assets/annotate-bridge.js" --link ~/annotated-docs/<name>.md "<folder>"`.
3. **Open it:** `bash "<this skill>/assets/bin/annotated-docs-open" ~/annotated-docs/<name>.md`. Over SSH it prints the address and the `ssh -L` command. `ANNOT_PRINT_ONLY=1` only prints the address. The checker needs that address: the doc's path without `.md`, on the helper's port.
4. **A doc that belongs in a project folder:** write it there and open it with the opener; it is linked into the docs home as `@<folder>`.
5. **Tell the user the loop:** step the picture at the top or tap a box on it; pick a depth; change the figures; use the spark beside a paragraph to have it explained again; select words, then **Comment**, or `R` to box something, `E` to pick a block.

**The helper** (`annotate-bridge.js`) runs on demand: the opener starts it (port 4318, root `~/annotated-docs`, log `~/Library/Logs/annotated-docs.log`) and it exits about 60 minutes after the last doc tab stops checking in (`ANNOT_IDLE_EXIT_MIN`). It serves the folder it was started in. It refuses requests whose Host is not `127.0.0.1`/`localhost`. `ANNOT_PORT` and `ANNOT_NO_OPEN=1` change the port and skip opening a tab (always set the second in tests). Never `require()` the helper to check it: that starts it. Use `node --check`.

**The kit files:** `annotate.js` (comments), `doc-layout.html` + `doc.css` + `doc.js` (look, depth, blocks, bar, plain view, diagrams, math, code), `figure.js` (figures and the stage), `tutor.js` (tutor), `doc-expr.js` (the number engine shared by the page and the renderer), `render-doc.js` + `vendor/` (Markdown to page). The helper serves them at `/_kit/…`.

**After changing `annotate-bridge.js`, `render-doc.js` or `doc-expr.js`**, stop the running helper; the next open starts the new code (the renderer and the number engine load inside the helper). The other page files apply on the next load.

**A doc that cannot be built** still opens: the page states the error and shows the doc's source as text. One block that cannot be built shows as its source with a note that names the block and its line; the rest of the page renders. A doc with no questions yet has no threads file; the helper serves an empty one.

## Reading modes

- **Zoom docs** have the depth switch, a track under the bar (one segment per idea), the Map button, and on wide screens a rail at the left with the idea list.
  - **Read marks.** An idea counts as read after real time in it while it is open (about a third of its reading time, between 10 seconds and 2 minutes), or when one of its checks is answered right. A wrong check answer takes back a mark that time alone gave, and time gives none while the idea's last check answer is wrong; a right answer marks it. Scrolling past marks nothing. The track has two states (not read, read) and a ring on the idea in view.
  - **Everything** (the same word on a phone) opens every fold. Answers and worked steps stay closed until the reader asks.
  - **The stage** (a figure with `stage: yes`) sits at the top. On a wide screen (the rail needs about 96px left of the text) a copy pinned in the rail follows the idea being read: it moves smoothly to the idea's step and follows the idea's own controls when the heading's `stage=` reads them. While the rail shows, the bar drops the Map button and the track. On narrower screens each idea that names a `stage="…"` and has no figure of its own opens on a strip of the scene. Nothing is pinned on a phone or a tablet. The stage never plays itself: it opens on step 1 and moves only when the reader presses Next, scrubs, taps a door or uses the arrow keys (`play: once` in older docs is ignored). When the stage first comes into view, its Next button pulses once (not with reduced motion).
  - **The Map button** shows the drawn map when the doc has a still one, else the list; under "Other ways to read it" it also holds **Plain view** (everything open, no controls, one still picture per step) and **Print**.
  - **The end** of the doc lists what is read, which checks were missed and which were not tried, each as a link.
- **Plain docs** (no `layout: zoom`, every older doc) render exactly as before, with an Overview / Everything switch (the outline keeps a list that follows a lead-in line, and the doc's first figure, with its caption line, and first table; a section that still folds a figure, table or check away shows one "Show …" line, round 9) and "explain again". Their threads still attach.
- **Paper** shows content only: every idea open, stepped figures as stills, code wrapped, answers shown, no controls. Each Mermaid diagram gets its paper copy at load, also inside folded ideas; the page sets `data-mm-paper="done"` on `<html>` once all are drawn, so a print right after load has every diagram. Comment marks and boxes are hidden on paper by a rule the comment layer cannot override.
- **Coming back** shows one line under the title: "You stopped at …". Its space is kept when the page is built, so nothing shifts. On a phone it reads "Back to …" and takes the sources line's place, so the stage's first screen does not move down. The checker never saves reading state, so a checked doc opens fresh. Nor does any browser driven by a test (`navigator.webdriver` is true in Playwright and Selenium): your own probes on the live page leave no "Back to …" and no read marks. A test of saving opts in with `?save-reading=1` in the address, or `localStorage['annot::save-reading'] = '1'`.
- **On a phone** the depth switch, the track and the comment tools share one bar at the bottom. The comment panel opens as a sheet from the bottom, with 44px touch targets.

## The tutor

The page calls `POST /__tutor/ask` (streamed JSON lines) for: another explanation (`alt`), "I'm lost" (`lost`, which names the missing idea and teaches it), grading a free answer (`grade`, against `key:`/`points:`/`miss:`; on "partly" or "wrong" it gives one clue and never the key, and the helper also matches the answer's words against each `miss:` itself: it ignores words the question, the key or the points also use, and names a mix-up only when the answer uses most of that miss's own words, at least 2). The helper turns "partly" into "Right" only when every point the model quotes as met is backed by the answer's own words and no mix-up is named; when the model's reply still nudges (a question, "look again", "you missed"), the verdict stays "Partly right". A named mix-up shows beside "Not yet"; beside "Partly right" only when the answer itself states the mix-up's claim and not the key's main claim (the key's yes or no, or its first point). The helper log says whether a mix-up came from the model or from its own matcher, and why one was not shown. For an "any one of" point, one backed quote is enough and the nudge sentences are dropped, a fresh question (`variant`), and "Show the code" (`where`: the model searches the repo, the helper reads the real lines; offered only when the front matter names `repo:` or `project:`). These are one-shot calls on the fastest model (`ANNOT_TUTOR_MODEL`, default `haiku`), with no tools except for `where`.

- The spark shows in the margin when the pointer is on a block. On touch, a tap on a block shows the spark at its corner and moves nothing; a tap on the spark opens the row. A tap on a commented passage always belongs to the comment.
- Explanations are cached per block in `<name>.tutor.json`. What the page learns about the reader (checks right and wrong, where they were lost, primer answers, kept versions, where they stopped) goes to `localStorage` and `<name>.reader.json` via `POST /__tutor/state`; comment answers read it too.
- A grade never talks about the grading: the prompt tells the model to speak to the reader as "you", and the helper drops any "Also worth knowing" line or sentence that talks about "the reader" or what an answer must say, also while it streams.
- A speech button (`sound … | speak es-ES`) waits for the browser's voices to load, then picks one for the text's language. With none, it plays nothing and shows a line under the button ("No Spanish voice on this device, so nothing plays.").
- With the helper or the model down, every tutor feature shows what the doc prepared (`:::alt`, `needs` links, term definitions, `points:` for self-grading).

## Comments

| Anchor | How the user makes it | Re-located on reload by |
|--------|-----------------------|--------------------------|
| Text | select words → **Comment** | exact phrase + 32 chars either side |
| Box (region) | **`R`** → drag a box | the blocks it covers, or its spot in a sideways-scrolling block, else content fractions; the helper saves a picture of the box |
| Block (element) | **`E`** → click; **↑/↓** grow or shrink | selector, then tag + text, then position |

- **Keys:** `V` select text · `R` box · `E` pick a block · `↑/↓` resize while picking · `Esc` shrink, then close · `Enter` send · `Shift+Enter` new line.
- **Margin cards** sit level with their anchors. Room for them is taken from the page only while the doc has an open comment or a draft, so a doc with none stays centred; the page moves once, when the first comment is started. On narrow windows threads open in the Comments panel (count button, top right).
- **The toolbar** sits level with the doc's bar; the bar leaves room for it. On a phone the title starts below it, and it slides away while the reader scrolls down. A page can place it with `--az-top` and `--az-right` on `az-annotate`.
- **Folded anchors.** A thread whose words sit in a folded layer shows no box or card until that layer opens; it stays in the panel. Opening it from the panel or a `#az=<id>` link opens its layer first (`az-reveal`).
- **Figures.** A question about a figure sends the model the figure's source and the reader's current settings, the step included. The changed settings are saved with the thread (`figs` in the threads file); opening the thread puts the figure back that way.
- **Answers** stream in; Markdown, tables, math, code and a small ```svg or ```mermaid drawing render in the card. A model answer that compares numbers uses a ```bars fence (JSON: `{"title", "bars": [{"label", "value"}], "accent": [index]}`); the kit draws the bars to scale, so a model cannot draw them out of proportion. Answer style: spoken length, answer first, everyday words.
- **Theme** follows the doc's background (`ANNOTATE_CONFIG = { theme: 'light' | 'dark' }` overrides).

### How the helper answers comments

The model writes only the answer text; the helper streams it and writes `<name>-threads.js` itself.

- **Context:** the section path, the highlighted text, its passage and the blocks around it (math as LaTeX, tables as rows, Mermaid as source, figures as source plus settings), and `<name>.reader.json` when it exists.
- **Why the doc exists:** the helper finds the session that wrote the doc and writes `<name>.origin.json` / `.origin.md`, a short brief the model reads first.
- **Sessions:** one base session per backend per doc version (`<name>.sessions.json`), forked per thread; follow-ups resume it.
- **Boxes are sent as a picture** taken in a hidden Chrome (`ANNOT_CHROME` picks it; `off` disables).
- Claude runs `claude -p --safe-mode --tools Read,Glob,Grep --output-format stream-json`; Codex runs `codex exec --json --ignore-user-config --ignore-rules --skip-git-repo-check` read-only. `ANNOT_LOG_PROMPTS=<file>` logs prompts.
- **Hardening:** per-doc write queue, per-thread queue, at most `ANNOT_MAX_CONCURRENT` (4) model calls, an Origin check on every state-changing request, atomic writes, no overwrite of a threads file that is not valid JS.

### The write-back contract (pasted batches)

The Copy button produces a JSON array of `{ id, label, anchor, questions[] }`. Append answers keyed by `id`:

```js
window.ANNOTATE_THREADS = {
  "t8f3ab": {
    label: "…",
    anchor: { type: "text", exact: "…", prefix: "…", suffix: "…" },   // or region {x,y,w,h,cw,ch,vw,vh,pad,els?,f?,m?,scroll?} / element {sel,tag,text}
    figs: { "beam": { "z": 9 } },                                     // optional: figure settings when asked
    messages: [
      { role: "user",   text: "<their question>" },
      { role: "claude", text: "<your answer>", by: "Claude · Sonnet" }
    ]
  }
};
```

Copy `id`, `label`, `anchor` and `figs` verbatim; append, never replace. Threads files from every earlier version load unchanged.

## Adding comments to an HTML page that is not a doc

Add `<script src="<name>-threads.js"></script>` and `<script src="annotate.js"></script>` at the end of the body and open the page with the opener. The helper supplies the current engine; never copy it next to the page.

## Mistakes when working on the kit

- **Copying the kit next to a doc**, opening a doc as `file://`, or leaving a helper running.
- **Starting the helper as `cd … && node … &`** from a script: the caller waits forever. Change folder as its own step, then `exec` node (see the opener).
- **Testing a renderer change against a running helper.** Restart it first.
- **Dropping `--safe-mode`** from `claude -p`: every answer takes minutes.
- **Styling comment cards from the page:** they live in a shadow root (`UI_STYLE` in `annotate.js`). Only custom properties cross it. Never name a local `CSS` inside its main function.
- **Rebuilding cards with `innerHTML` on every update**, or counting text offsets with `Range.toString()`: both break comments.
- **A rule that shows every `[hidden]` element** for print or plain view: it brings back closed dialogs and parked fallbacks. Name the bodies to open.
- **Drawing a diagram while its section is folded:** it has no width. Draw when it shows.
- **A floating layer for a message.** Put it in the page. Two fixed layers never share a corner.
- **Testing print with emulated print styles only.** Also fire `beforeprint`, and make a real PDF.

## Evolve this skill

When a session shows friction, a preference, a bug, or a doc kind the process does not cover, improve `assets/` and the skill text. Keep the threads format and anchors backward-compatible. Give each new checker rule a planted fault that it catches (`docs/test-malformed.md` holds them). Verify kit changes with `check-doc.mjs` and a look at the pictures, and note what changed in your reply.
