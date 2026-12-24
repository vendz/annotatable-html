# Worked examples: from a request to a live doc

The plans below show the thinking: what the reader needs, what the stage is, what each idea gets. A plan is notes for you, not part of the doc. Two finished docs live in `references/examples/` (`maps.md`, an explainer; `lovelace.md`, a short biography). You do not need to read them to write a doc: `blocks.md` has the syntax and the templates. Open one only to see a full doc's rhythm, and never copy its figures.

## 1. Study guide: "explain the perception part again, I forgot all of it"

**Reader and job.** The user, before a final. Forgot the course; probability is rusty. Must solve exam questions on moving a particle, scoring a scan and resampling. Front matter: `reader:` and `goal:` say exactly this.

**Answer.** "A robot keeps many guesses and repeats one loop: move every guess, score each against the laser, keep the good ones."

**Stage.** The field's own picture is a robot in a room with a cloud of guesses. So the stage is that room: 24 small arrows and one wall. Its five steps are the loop (many guesses, move, score, weight, resample): the cloud shifts and spreads, fades by score, grows by weight, then collapses. Under the room, eight door boxes name the ideas. Two switches: "laser" (the first check's experiment: switch it off and the cloud never tightens) and "show the real robot". Headings carry `stage="ph=0"` to `stage="ph=4"`.

**Ideas (8).** Many guesses · Move · Score a beam · Mix the four parts · Score the scan · Weight · Resample · Tool: the bell curve. Scoring a beam was one idea at first; it held a list, a figure, a formula, a worked example and two checks, so it became two. The bell curve is background some readers have and some forgot, so it is a "Tool:" idea at the end with `primer="Do you remember what σ (sigma) does to a bell curve?"`, and Score a beam says `needs="bell"`. A reader who says "Not really" gets it shown right before scoring.

**Per idea (step 5 of SKILL.md).**

| Idea | It has… | So it gets | Check | Tutor prep | Deeper |
|---|---|---|---|---|---|
| Move | a procedure (noise, equations, noise) and numbers an exam gives (speed, steering, time) | the car equations in the text with one worked line; a figure: steps 1 to 4, number boxes for speed, steering and time, a "No noise" choice so a hand answer can be checked, drag the final pose; the view fitted to the path; heading, radius and both end points in the readout | graded number: new pose, with three traps (stopped before model noise, skipped control noise, used the old heading) | `:::alt analogy` after the three-step list | right turns, driving straight |
| Score a beam | four parts and two numbers an exam gives (the reading, the wall distance) | a figure: number boxes for the reading and the wall (both can also be dragged, in 0.5 m steps, so the range limit is reached exactly), a slider for σ, a choice of which parts; all four parts in the readout | graded number (short part, two traps) | `:::alt simpler` on the max part, the special case | edge cases, the two short formulas |
| Mix the four parts | a formula | `:::formula` on two lines, with a live two-line "Numbers:" that follows the beam figure; the lecture example as `:::steps` | a model-graded free answer (why short is 0 past the wall) | none | none |
| Score the scan | a rule (multiply across beams) | `:::formula`, one display line | reveal: which particle fits better | none | none |
| Weight | numbers across items, and a tested step with a known trap (η) | a still bar chart (nothing to change) | graded number: normalize three weights; traps for the product before normalizing, the raw score, and multiplying by the sum | none | none |
| Resample | a procedure on numbers the exam gives | the three-line recipe in the text (edges, marks, picks); a figure: steps through move, weight, normalize, edges, marks, picks; number boxes for the sensor scores; drag the start mark; the weights stay hidden until the step that works them out; all-zero scores say they cannot be normalized | none | `:::alt example` after the recipe | ordinary resampling |
| Tool: the bell curve | a quantity (σ) | a figure: slider for σ, drag the reading and the center; `:::formula` with live symbol values | reveal: what halving σ does | `:::alt simpler` after the formula | 2D Gaussians |

**What it fixes from the old guide.** The old section was 2,500 words of rules. Now the first screen is the loop running; every formula says what each symbol means and shows the reader's own numbers; every exam question is something the reader works or types into, and the figure agrees with their hand answer; and a forgotten prerequisite is offered, not assumed.

## 2. Codebase tour: "help me understand how this browser tool fits together"

**Reader and job.** A developer new to the repo, about to change it. Must find where things happen and trust that the doc matches the code.

**Answer.** "The tool gives an agent a real browser and does four jobs: get a browser, handle a blocked page, read the page, act on it."

**Stage.** This codebase is layers: three ways in on top (library, CLI, MCP), four jobs in the middle, settings and tests below. So the stage is those boxes, each a door, and one request moving through them as a dot in five steps (a way in, get a browser, handle a block, read, act). The strips at each idea show only the top two rows (`fig.copy`).

**Ideas (8).** Ways in · Get a browser · Read · Act · Handle a block · Trace one task · Settings and clocks · Tests and the score.

**Per idea.**

| Idea | It has… | So it gets |
|---|---|---|
| Act | a branch that depends on what the page did (still there, replaced, navigated; 0, 1 or 2 matches) | a figure with two toggles and a choice, four steps, the call stack drawn with `fig.box`, and three `--- code` listings (`#locate`, `#rebind`, `#act`), each shown only while the call is in it, lines lit with `find()`. Plus a reveal check on the two-matches case |
| Handle a block | a flow with branches, and a design reason | a Mermaid flowchart, a table of block kinds, `:::alt simpler` after the table, and a model-graded free answer: why the tool hands some checks to a person |
| Trace one task | a path through six functions | the code tour: six boxes in a snake, a dot at the current stop, six live listings (one per stop) with the running lines lit; tap a box to jump |
| Get a browser, Read, Settings | facts worth reading in the code itself | `:::code` panels by name, tables for settings |

**Rules this doc follows.** Every code claim sits next to code read live from the repo (`repo:` in the front matter), so it cannot go stale. Listings use function names, `from='text'` and `find('text')`, never line numbers. Captions quote the code's own error text. Numbers the repo stores (defaults, the last bench run) are read from the file and the doc names the file.

**Two other codebase shapes** (so the next tour is not a copy of this one):

- *A pipeline* (a compiler, a data job, a doc renderer). The stage is a row of stages with one small input changing form at each: source text → tokens → tree → output. Steps move the input one stage. Ideas are the stages, plus "where it can fail". The code tour follows that same input; the branch figure is the one stage that decides (for example which blocks are read raw). No layer map.
- *A client and a server* (a page script and a helper, an app and an API). The stage is two lanes with one message crossing between them per step: the click, the request, the model call, the streamed answer, the write to disk. Ideas are the messages. Use a Mermaid `sequenceDiagram` for the full exchange and a code tour that alternates between the two sides. The branch figure is what happens when the other side is down.

## 3. Research: "how do AI labs vet and use training data?"

**Reader and job.** The user, deciding whether to trust a claim in a meeting. Needs the findings, how strong each is, and where each can break.

**Answer.** The one-paragraph conclusion, with how sure you are.

**Stage.** Step 3's rules, in order. The conclusion does not turn on one number, but one thing changes step by step: a crawl of web pages passing through the labs' filters. So the stage is that crawl as 1,000 dots, and each step is one filter (remove copies, the quality classifier, remove benchmark text, the safety filter): the dots it drops fade, and a readout counts what is left. One slider sets the quality cut-off, so the reader sees how much one choice throws away. Each filter box is a door to the finding about it, with its strength as the box's second line ("strong", "mixed", "thin"). With no such process (a survey of opinions), the map is a still `<svg>` with the claim on top and one door per finding.

**Ideas.** One per filter, in the crawl's order, because the findings build on each other; each gist states its strength: "Labs filter web text with small quality classifiers (strong)", "Benchmark text is removed, but unevenly (mixed)", and so on. A closing `## What would change this` list (end matter: no gist, no stage step) collects the gaps.

**Per idea.**
- Gist: the finding in one sentence, with its strength.
- Explain: the evidence as a short table (what it says, date), each row ending in its source number `[3]`, and a `> [!WARNING]` that says where the claim can break. Keep phone tables to 2 or 3 short columns: a number, not a Source column.
- Mark each estimate of your own "(estimate)"; give it a `> [!JUDGMENT]` aside (labeled "Judgment") only when its reasoning needs a sentence. What would change it goes in the closing list.
- A figure only where a parameter changes the conclusion: for a finding about a filter threshold, a `:::figure` with a slider on the threshold and the kept and dropped share as readouts. Otherwise a still chart.
- `:::check` with `key:` and `miss:`: "Does this mean X?" for the most likely over-reading, graded by the tutor.
- `:::deep`: method details, quotes, and sources that disagree.

**Sources.** A numbered list under `## Sources`, after the glossary: one line per source with what it was used for and its date. It is end matter (no gist, no stage step) and shows at every depth. Each `[n]` in the text links to item n; the checker reports a number with no item.

## 4. Design or plan: "should we move the queue to Redis?"

**Reader and job.** The user and a reviewer. Must make one decision. This is a choice between two things, but it is not a short answer: it turns on the reader's own numbers and on evidence, so it gets a zoom doc.

**Answer.** The recommendation and the one reason that decides it.

**Stage.** The pick turns on a number: the peak load against what each option can take. So the stage is a load chart: jobs per second over a day, with one limit line per option. The reader types their own peak load in a number box. Its steps are today, option A, option B and the pick; each step lights one limit and shows where the load crosses it. The option boxes under the chart are the doors. A decision with no deciding number gets a still map: the question on top and one door per option.

**Ideas.** The problem today (with the numbers) · each option (what changes, what it costs, what breaks) · the recommendation · the rollout.

**Per idea.** Facts carry source numbers and estimates are marked as in plan 3, with a closing `## Sources`. A table compares the options on the same rows. When the choice turns on a number (queue depth, latency), a `:::figure` with a `choice` per option and a slider for the load shows where each option breaks. `:::check` asks "what happens if the Redis node dies mid-job?" with the answer. `:::deep` holds the rejected options and benchmarks. A code-tour figure shows the one code path that changes.

## 5. How-to: "I messed up a rebase, how do I get my work back?"

**Reader and job.** A developer who ran a rebase and now sees lost commits. Must get the branch back without losing more, today.

**Answer.** "Your old commits are still there. Find the branch's old tip in the reflog, reset to it, then run the rebase again."

**Stage.** Rule 2: one thing changes step by step, the commit graph. So the stage is the branch as a row of commit dots against main. Its steps are the recipe: the graph now (commits missing), the old tip found in the reflog, the reset, the rebase run again. Each step redraws the graph, before and after. One switch, "already pushed", adds the force-push step and its warning. The step boxes under the graph are the doors.

**Ideas.** Where lost commits go · Find the old tip · Reset to it · Rebase again · When it goes wrong (a conflict, a push already made).

**Per idea.**
- The exact commands as a numbered recipe in the text, each with its real output in a `text` fence. Run each command in a throwaway repo and paste what it printed.
- A branch figure where the reader must choose: pushed or not, conflict or not.
- `:::check` on the most dangerous command: "What does `git reset --hard` do to work you have not committed?"
- `:::alt simpler` after the reflog paragraph.

## 6. Hands-on process: "how do I bake my first sourdough loaf?"

**Reader and job.** A beginner with a kitchen and two free days; they will follow it while baking. Both unit systems (°C and °F, grams and cups).

**Stage.** A number decides the timing (question 1): kitchen warmth. So the stage is the two-day timeline, with the temperature as its one control, and one object per step drawn with its telling detail ("Drawing real objects" in `blocks.md`): the starter jar with its lid and a rising level, the bowl, the basket with slats, the fridge with its door line, the oven with its window. Each step adds its own object and time.

**Ideas.** Wake the starter, mix, bulk rise, shape, cold rest, bake, and a Tool on baker's percentages. Each recipe is a numbered list in the text, not only in captions.

**Per idea.** A drag figure for "stop the bulk rise here" (too soon, ready, too long). A number check on the rise target with `unit: ml`. One `:::alt example` for the crumb that went wrong.

## 7. Short answer: "TCP or UDP for my game's chat?"

A plain doc, no stage. It is short because a rule of thumb settles it: nothing turns on the reader's own numbers. The answer in the first paragraph ("TCP for chat, UDP for positions"). Two `##` sections with gists: what each one does when a packet is lost, and the one-question rule. One figure, because the answer turns on a mechanism: one lost packet, with TCP holding the later packets and UDP leaving a gap. One check on a new case (a file download). Detail in one fold. Under 2 minutes at Overview.

## 8. Status report: "write this week's update on the 3.2 release"

A plain doc, no stage: the reader is a manager with two minutes, and the decision is already made by one number. It opens at Overview (a short plain doc with a `reader:` line does), so each `##` gist must carry its section.

- **Answer first.** The decision, its deadline and the one reason, in two sentences: "Ship 3.2 on Monday. Crash-free sessions are 99.6%, above the 99.5% gate."
- **One chart** of the deciding number against its limit (crash-free sessions by day, with the gate as a line). No other figure.
- **Done and slipped** as one table each (item, owner, date). **Risks** as a numbered list, each with what would trigger it.
- **The call you made** in one `> [!JUDGMENT]` aside that says what would flip it.
- **No check** unless the reader must apply a rule themselves. A manager reading an update does not take a quiz. If you add one, it asks a case the aside does not already answer.
- Mark it made up in a chip and a note when the numbers are not real.

## 9. Reference or spec: "a page I keep open while I code against the GitHub issues API"

The reader comes back to look up one parameter, header, limit or status code. They scan; they do not read top to bottom. So it is a plain doc (no `layout: zoom`, no stage) with `open: explain` and `kind: reference` in the front matter: every table shows at once, and Overview keeps every table (and the line that leads into it), so a reader who chose Overview once still finds the lookup tables.

- **Answer first.** The one call and the two facts most people get wrong, in two sentences.
- **A "Find it" table** right under the answer: what the reader needs in one column, a link to its section (`[Rate limits](#limits)`) in the other. Every term a reader may search for is in it.
- **Noun headings** that name the thing looked up: "Query parameters", "Rate limits", "Status codes". Not a story ("Pages: follow the next link until it stops").
- **Tables are the main block**: parameter, values, default; header, meaning; status, meaning. One code block per section that a reader can paste.
- **Checks only on the likeliest misuse** (the default `state` skips closed issues; a `304` with no token still counts), two to four in all. No check on what a table already states.
- **No stage and no stepped figure.** A Mermaid `flowchart LR` only where the reader must choose a path (what to do after a limit error).
- A long URL or header scrolls on a phone; that is expected.

## 10. Troubleshooting tree: "my laptop has Wi-Fi but no internet, how do I find what is broken?"

**Reader and job.** Someone stuck now, with a terminal open. They must find the first test that fails and apply its fix.

**Stage.** The field's own figure: a decision tree. Its spine is the tests in the order to run them (link, router, DNS, the wider internet, sign-in), each a door. Beside each test is its fix leaf, drawn at its step; until then one labeled placeholder holds the leaves' column. One `choice` control, "what is broken", sets where the walk stops: tests before it pass (green), the broken one fails (warn) and lights its fix, tests after it show "Skipped: fix the failed test first", their leaves muted. Steps go down the spine one test at a time.

**Ideas.** One per test (the command, its real output when it passes and when it fails, the fix), then a Tool on reading the command line.

**Per idea.** The command in a `:::code` or `text` fence with a comment of at most 32 characters a line (longer comments scroll on a phone). A `:::check` that shows a real output and asks "pass or fail?". One `:::steps` worked case that walks a real failure from symptom to fix.

## 11. Life or history: "who was Ada Lovelace, and what did she actually do?"

**Reader and job.** A curious reader who has heard a claim ("the first programmer") and wants to know what is fact and what is a reading of the facts.

**Stage.** A timeline: one row per part of the life (rows are the doors, in one column), `fig.rect` spans along a year axis. An axis break (two lines and a gap) skips a century of nothing to reach a later debate. Events in the same year sit in one row as separate marks with their own labels, or as one row whose step lights each in turn; never three 5px slivers in one column. A row's empty track is a thin baseline until its step. The rail copy keeps the first and last year.

**Ideas.** One per part of the life, then a Tool for the one technical idea the story turns on (Note G's Bernoulli numbers).

**Per idea.** A recorded fact carries its source number. A historian's reading goes in `> [!INTERPRETATION]` with its source number and the other reading; your own estimate in `> [!JUDGMENT]`. Open the sources (a web search, then the page) before you write; mark only what you could not open "(from memory)". A check asks the reader to sort a claim into fact or interpretation.

## The same checks for all eleven

- The gists, read alone in order, tell the whole story.
- The first screen holds the answer and the top of the stage. The idea list under it is short lines.
- Every figure that checks a calculation shows all its inputs, and agrees with a hand answer at the worked example's numbers.
- Every symbol and term is defined where it first appears, or linked with `[[ ]]`.
- Every figure makes one point, has a `fallback:`, and has nothing to change that teaches nothing.
- No formula is wider than a phone.
- `check-doc.mjs` passes, and every contact sheet was looked at.
