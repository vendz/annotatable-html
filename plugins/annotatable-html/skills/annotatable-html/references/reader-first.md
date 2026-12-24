# Reader first

The reader was not in the session that made the doc. They did not read your sources, learn your terms, or hear what you decided matters. Most hard-to-read docs come from writing as if they did. This file applies to every doc: a topic explainer, a research report, a codebase tour, a spec, a study guide.

## Before you write

Settle three facts. Keep them in your notes, not in the doc.

1. **Who reads it:** the user, a teammate, or a future agent.
2. **What they already know.** When unsure, assume less: they forgot the background, or never had it.
3. **What they will do with it:** decide, build, debug, explain it to someone, answer questions. Keep what serves that job and cut the rest.

What goes in follows from fact 2. A reader who starts from zero needs definitions and one worked case; that is not padding. A reader who knows the field needs only the findings. The budget (SKILL.md) holds either way: the room for definitions comes from saying each fact once.

## Assumptions that hurt the reader

Each row is a failure that reached a user.

| The writer assumed | The reader got | Write instead |
|---|---|---|
| The reader remembers the background | Rule names with no explanation, called "useless" | Teach or link the background before the part that needs it |
| Every term is known | Words like "shaded" and "blocked" never explained; formulas with no meaning | Define each term at first use. When the doc has symbols or formulas, give the symbols a table (symbol, plain meaning, everyday example) and say each formula in one plain sentence: what goes in, what comes out |
| Text carries the idea | A wall of text for ideas that have a shape | When the idea has a shape (a flow, a structure, a path, a spread, before and after), draw it first, then let the text explain the drawing |
| More in a figure helps | Cluttered figures with legends and notes inside | One point per figure. Highlight the part that matters, fade the rest, label things directly |
| Reading about a quantity is enough | A reader who can recite "a smaller σ is harsher" but cannot predict a score | When a quantity drives the result, let the reader change it in a `:::figure` and watch the result move |
| A rule is enough | A reader who knows the rule but cannot use it | When the reader must apply something (a method, an API, a procedure), work one real case as `:::steps` (or `:::trace` for code), naming the rule in each step title |
| It renders fine | Raw `x_t`, formulas cut off at a phone's edge, tiny labels | Run `check-doc.mjs` (SKILL.md, step 8) and look at every picture |
| The figure is right because it runs | A figure with hidden inputs that disagreed with a correct hand answer, and one that contradicted the text at the range limit | Set each figure to a worked example's numbers and compare; try every "things to try" line |
| The reader will find the feature | Answers shown before the try; a recipe only inside step captions; a formula needed to start, hidden in a fold | Keep what the reader needs to start in the open text; keep answers behind a tap |
| I know what matters | Scope calls taken back after the sources were read | Check scope against the sources. Mark a guess as a guess |
| One clean read means done | Wrong facts found after the doc was called finished | The cold read below |

Keep it followable:
- Keep each idea to the budget: about 250 words at Explain. Say each fact once, and put side detail and long derivations in `:::deep`.
- The gists, read alone in order, must tell the whole story.
- After a big round of additions, trim. Then re-read every trimmed sentence: trimming garbles them.

## Cold read

Every doc gets a cold read before you open it for the user, when you are allowed to start a subagent. A cold reader is a new subagent with none of your context. One round takes about ten minutes; plan for up to three. Give it the doc, any sources, and the reader from fact 2, and nothing else. Most docs have nothing to score against, so the core is the reader's doubts:

1. **Logs every doubt.** Each place a reader with that background would stop: an undefined term, a skipped step, a formula with no meaning, a hard-to-read figure. Also: is the language plain, is it too long to hold attention, is it boring, is it intimidating?
2. **Fact-checks** every number, rule and claim against the sources, when there are sources.
3. **Uses the doc for its job**, when the job is doing something (answer questions, change the code, follow a procedure). It does two or three real tasks with only the doc. One is a case the doc does not show, to test that the method carries over.

Fix every item, re-render, and check the screenshots. Then run a new cold read.

Judge the round by the doubt log, not by the tasks. In one study guide the reader did every task perfectly from round 3, but still logged about 90 doubts. Those doubts drove every later fix.

## When you may not start a subagent

Do this fixed check yourself, and tell the user "no cold read was run".

1. **Numbers.** Recompute every number in the doc with a short script: worked examples, check answers, the numbers in captions and fallbacks.
2. **Figures.** Set each figure to the numbers of a worked example and compare its readout with the text. Then move each control to both ends and read the caption again. Headless Playwright is safe here: a test browser saves no reading place, so the user still opens the doc fresh.
3. **Special values.** For every "only when", "exactly at" and "never" in the text, set the figure to that value and see that it agrees.
4. **Code claims.** Read each sentence about the code next to a `:::code` panel or a listing that shows it. Quote messages and defaults from the file. Restart the helper before you trust a claim about what a kit change does.
5. **Doubts.** Read the doc top to bottom as the reader in fact 2, on the phone pictures. Write down each place you would stop, and fix it.

**Done means** a cold read (or, without one, the check above) finds no wrong facts and no doubt that would stop the reader. By default, run up to three rounds. When the user asks for a perfect doc, or the stakes are high, continue until two rounds in a row are clean. Tell the user the last round's result, including anything it still could not do.
