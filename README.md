# annotatable-html

Turn any doc Claude writes you into a page you can talk back to. Select a sentence, box a diagram, or pick a block (a table, a paragraph, a node inside a Mermaid diagram), ask your question right on the spot, and the answer streams into a card beside it, kept there for next time. Answers come from Claude or Codex, whichever you pick. No API key, no accounts, no cloud; it runs on the [Claude Code](https://claude.com/claude-code) subscription (or Codex login) you already have.

![status: macOS · Linux · over SSH](https://img.shields.io/badge/status-macOS%20%C2%B7%20Linux%20%C2%B7%20SSH-blue)

You've hit this before: you ask Claude for a spec or an architecture write-up, get back a clean doc, and start reading. Then the questions pile up. *Why base62 and not a UUID? What does "read-through cache" mean here? Is this number still right?* Today those questions go one of two places: into a separate chat where you re-paste the paragraph and re-explain what you meant, or nowhere at all. The doc can't answer, so it quietly becomes one more file you skimmed and never fully trusted.

This keeps the question on the doc. You mark the exact spot that tripped you up, type what you want to know, and the answer lands right next to it, and it's still there tomorrow. A dead export turns into something you interrogate until you actually understand it.

![annotatable-html in action](docs/hero.png)

*A generated doc with a highlighted sentence and its thread in the margin. Cards sit level with what they point at, glide out of each other's way, and stay on screen while you scroll past their text; every thread is also listed in the Comments panel.*

And it rides the flow you already use. There's no new app to open:

1. **Ask** Claude Code for a doc, spec, or notes, and say "make it annotatable" (or add it to any HTML page you already have).
2. **Read** it in your browser. When a question hits, mark the spot: select words and press **Comment**, press `R` to box part of a diagram, or `E` to pick a block (`↑` grows a cell to its row, then the whole table), and type it. No context switch, no re-explaining.
3. **Answer.** Answers stream in beside your question, usually within seconds. The model sees exactly what you marked, the section and paragraphs around it, the conversation the doc came from, and the project folder behind it, so "what's this?" gets a real answer. Pick the model in the comment box: Claude (Opus by default, or Fable, Sonnet, Haiku) or Codex.
4. **Keep.** Every question and answer is saved in a plain file beside the doc, so it grows into a reference you trust instead of a snapshot you forget.

Everything stays on your machine: docs are Markdown files you own, answers go into a `<doc>-threads.js` file beside them, and the only outside call is the model, through your own Claude Code or Codex login.

## What's new in 4.0

- **A doc is a page you explore.** It opens on the answer and one picture of the whole topic that you step through. A switch sets the depth: Overview, Explain or Everything.
- **Figures you can work.** Sliders, number boxes, drag handles and steps change the picture, the numbers and the formula together. Code tours show the real lines from your repo and light up the ones that run.
- **Checks that grade you.** Number and choice questions are graded on the page, with a reason for each common slip. Free answers are graded by the model. Any block can be explained again, simpler or with an example.
- **Short by rule.** Each idea has a word budget, a fact is said in one place, and side detail goes in folds. A rewrite may not be longer than the doc it replaces.
- **A checker for the writer.** `check-doc.mjs` opens the doc in light, dark, phone and print, works every figure, and fails cut-off labels, unnamed colors, raw math, sections over budget and more. Claude runs it before handing a doc over.
- **Explanations as long as they need to be.** Answers to "why" and "how" questions no longer have a word limit; other answers stay at about two sentences.
- **Your existing docs open in full**, with the same comments. In windows too narrow to keep a margin, comments open in the Comments panel.

## What's new in 3.0

- **Docs are plain Markdown.** Claude writes content only; a shared kit renders every doc the same clean way (one centred column, serif headings, tinted tables, a section rail, aligned diagrams, math, a Copy button on code). Change the kit once and every doc changes. One-off colors, pills and card grids are gone by design.
- **Answers that know what you mean.** Each question carries your full highlight (math as LaTeX, tables as rows), its section and the text around it. The helper also finds the Claude Code or Codex session that wrote the doc and reads what you asked for there, and links that session's folder so answers can check the real code and data. Opus is the default model.
- **No launchers, no open port.** `annotated-docs-open` starts the helper only when you open a doc, and the helper stops by itself about an hour after the last doc tab closes. It answers only requests addressed to this machine, which blocks DNS-rebinding pages.
- **Works over SSH and on Linux.** With no screen, the opener prints the address and the `ssh -L` line to forward the port.
- **Docs in project folders** show up on the same home page (the folder is linked in as `@folder`), with a filter box.
- **Old HTML docs keep working** and get the current comment engine automatically. `html-to-doc-md.py` converts them to Markdown.

## What's new in 2.1

- **Expand** a comment with the arrows button at its top right: it becomes a wide sheet over the page, so long answers and tables have room. The Comments panel has the same button. `Esc` shrinks it again.
- **Nothing you type is lost.** A half-written comment you close by accident comes back with **Undo**, and its text follows it between the card and the panel.
- Wide tables keep whole words and show a soft shadow where more columns hide; code colours suit light and dark docs.
- Fixes: selecting answer text no longer closes the card, "See more" no longer covers the reply box, the model menu stays inside its card, and the panel's close button works on narrow windows.
- 2.1.1: math in answers no longer shows twice on docs that load KaTeX themselves.
- 2.1.2: Resolve stays pinned at the top of an open comment, next to Expand, so you never scroll back up to find it.

## What's new in 2.0

- A new look modelled on comments in claude.ai docs: margin cards beside what they point at, a Comments panel, a flat amber highlight. No pins, no dock.
- One **Comment** action on selected text; every comment goes to Claude.
- **Pick a block** works inside Mermaid and SVG diagrams, and `↑`/`↓` grow or shrink the pick (cell → row → table, node → whole diagram).
- Boxes on wide, sideways-scrolling figures scroll with them, and the model's picture shows the scrolled part.
- Resolve with Undo; smooth motion throughout; threads files from 1.x load unchanged.

## Install

```
/plugin marketplace add vendz/annotatable-html
/plugin install annotatable-html@vendz
```

That's it. It's opt-in: ask Claude Code to "make this annotatable", "add comment threads" or "let me comment on it", for a new doc or any existing HTML page. To make it your default, say so in your `CLAUDE.md`.

## Open your docs

```bash
bash <skill>/assets/bin/annotated-docs-open            # the home page: every doc, newest first
bash <skill>/assets/bin/annotated-docs-open path/to/doc.md
```

`<skill>` is where the skill is installed (`~/.claude/skills/annotatable-html`, or inside `~/.claude/plugins/` for a plugin install). Claude runs this for you after writing a doc. Docs live in `~/annotated-docs/` (change it with `ANNOT_DOCS_HOME`); the port is 4318 (`ANNOT_PORT`).

- **Over SSH:** run the same command on the server. It prints the address and the line to run on your own computer, `ssh -N -L 4318:127.0.0.1:4318 <host>`. Then open the address locally.

## Requirements

- **Claude Code** (this is a Claude Code skill).
- **Node.js** for the local helper. **ripgrep** (`rg`) is optional; it makes finding a doc's source conversation faster.
- Any modern browser.
- Answers use `claude -p` on your **subscription** (no API key). The helper unsets `ANTHROPIC_API_KEY` for the child so it never bills the API.
- **Codex CLI** (optional), logged in, if you want Codex answers. The model picker greys out whichever side isn't installed or logged in.
- **Playwright** with Chromium (optional), for the doc checker.
- **Python 3**, only to convert old HTML docs.

## Privacy

To answer well, the helper reads, on your machine only: the doc, the project folder linked to it, and your own Claude Code / Codex session history (it searches `~/.claude*/projects` and `~/.codex/sessions` for the session that mentions the doc, and saves a condensed copy of that conversation as `<doc>.origin.md` beside the doc). Those go to the model through your own CLI login, like any other Claude Code session. Nothing else leaves your machine. Delete `<doc>.origin.md` and `<doc>.origin.json` to drop a doc's source conversation. Your reading place and saved explanations sit beside the doc too, in `<doc>.reader.json` and `<doc>.tutor.json`.

## How it works

1. Claude writes `<name>.md` into `~/annotated-docs/` (or a project folder): a few lines of front matter (title, date, sources), then Markdown. Callouts are `> [!NOTE]` / `> [!WARNING]`, diagrams are ```` ```mermaid ```` fences, math is `\( … \)` / `\[ … \]`.
2. The helper renders it through the kit on every page load and serves it at `http://127.0.0.1:4318/<name>`, with the comment engine built in.
3. You annotate in the browser. Questions and half-typed drafts are saved locally.
4. **Answers:** the helper asks Claude (`claude -p`) or Codex (`codex exec`), streams the answer to the page, and saves it into the answers file itself. Without the helper, paste the exported batch into any Claude chat.
5. Answers appear in the margin card, labelled with the model that wrote them. Resolve a thread when you're done; it slides away and stays in the Comments panel under Resolved.

Answers lead with the direct answer, then explain as far as the question needs, tied to the words and numbers you highlighted. The helper reads each doc once per version (it re-reads after you change the doc), keeps one session per thread so follow-ups stay fast, and links the doc's project folder so answers check the real code.

The engine self-mounts its toolbar, margin cards and Comments panel inside a shadow root, so your page's CSS can't restyle it and it can't restyle your page. It matches the doc's light or dark background, and it makes room for the cards from the window width alone, so adding a comment never moves the page. It re-locates marks across reloads by text phrase (with surrounding text, so repeated phrases land in the right place), by the blocks a box covers (also inside sideways-scrolling figures and tables), or by the picked block's selector and text. Boxes are sent to the model as a picture of exactly what you saw.

## Upgrading from 2.x

- Your HTML docs and their threads files keep working. Open them through `annotated-docs-open`; the helper serves the current engine even where a doc folder holds an old copy of `annotate.js`, so you can delete those copies.
- The per-doc launchers (`Open … (live).command`) and their templates are gone. Point any you keep at `annotated-docs-open`, or delete them.
- To move a doc to Markdown: `python3 <skill>/assets/bin/html-to-doc-md.py doc.html > doc.md`, then remove `doc.html`. Comments re-attach by their text.

## Manual install (without the plugin system)

Copy the skill folder into your skills directory:

```bash
git clone https://github.com/vendz/annotatable-html
cp -r annotatable-html/plugins/annotatable-html/skills/annotatable-html ~/.claude/skills/
```

## License

MIT © 2026 vendz
