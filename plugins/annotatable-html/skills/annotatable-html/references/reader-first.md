# Reader first

The reader was not in the session that made the doc. They did not read your sources, learn your terms, or hear what you decided matters. Most hard-to-read docs come from writing as if they did. This file applies to every doc: a topic explainer, a research report, a codebase tour, a spec, a study guide.

## Before you write

Settle three facts. Keep them in your notes, not in the doc.

1. **Who reads it:** the user, a teammate, or a future agent.
2. **What they already know.** When unsure, assume less: they forgot the background, or never had it.
3. **What they will do with it:** decide, build, debug, explain it to someone, answer questions. Keep what serves that job and cut the rest.

Length follows from fact 2. A reader who starts from zero needs definitions and one worked case; that is not padding. A reader who knows the field needs only the findings. A short doc still defines what its reader needs.

## Assumptions that hurt the reader

Each row is a failure that reached a user.

| The writer assumed | The reader got | Write instead |
|---|---|---|
| The reader remembers the background | Rule names with no explanation, called "useless" | Teach or link the background before the part that needs it |
| Every term is known | Words like "shaded" and "blocked" never explained; formulas with no meaning | Define each term at first use. When the doc has symbols or formulas, give the symbols a table (symbol, plain meaning, everyday example) and say each formula in one plain sentence: what goes in, what comes out |
| Text carries the idea | A wall of text for ideas that have a shape | When the idea has a shape (a flow, a structure, a path, a spread, before and after), draw it first, then let the text explain the drawing |
| More in a figure helps | Cluttered figures with legends and notes inside | One point per figure. Highlight the part that matters, fade the rest, label things directly |
| A rule is enough | A reader who knows the rule but cannot use it | When the reader must apply something (a method, an API, a procedure), work one real case step by step and name the rule at each step: one request traced through the code, one problem solved |
| It renders fine | Raw `x_t`, formulas broken across table cells, tiny labels on a phone | Run the screenshot check in "Writing a doc" and look at every figure and formula |
| I know what matters | Scope calls taken back after the sources were read | Check scope against the sources. Mark a guess as a guess |
| One clean read means done | Wrong facts found after the doc was called finished | The cold read below |

Keep it followable:
- When the doc is long, add a short "start here" order after the key finding.
- Fold side detail and long derivations into `details`.
- After a big round of additions, trim. Then re-read every trimmed sentence: trimming garbles them.

## Cold read

Every doc gets a cold read before you open it for the user. A cold reader is a new subagent with none of your context. Give it the doc, any sources, and the reader from fact 2, and nothing else. Most docs have nothing to score against, so the core is the reader's doubts:

1. **Logs every doubt.** Each place a reader with that background would stop: an undefined term, a skipped step, a formula with no meaning, a hard-to-read figure. Also: is the language plain, is it too long to hold attention, is it boring, is it intimidating?
2. **Fact-checks** every number, rule and claim against the sources, when there are sources.
3. **Uses the doc for its job**, when the job is doing something (answer questions, change the code, follow a procedure). It does two or three real tasks with only the doc. One is a case the doc does not show, to test that the method carries over.

Fix every item, re-render, and check the screenshots. Then run a new cold read.

Judge the round by the doubt log, not by the tasks. In one study guide the reader did every task perfectly from round 3, but still logged about 90 doubts. Those doubts drove every later fix.

**Done means** a cold read finds no wrong facts and no doubt that would stop the reader. By default, run up to three rounds. When the user asks for a perfect doc, or the stakes are high, continue until two rounds in a row are clean. Tell the user the last round's result, including anything it still could not do.
