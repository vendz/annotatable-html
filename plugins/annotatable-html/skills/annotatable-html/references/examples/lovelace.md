---
title: Ada Lovelace, the engine's first explainer
layout: zoom
for: A short biography
sources: her 1843 notes, Babbage, historians
reader: A curious adult who has heard "Ada Lovelace, first programmer" and nothing more. School algebra, no history of computing.
goal: Tell her story in order, explain what Note G computes, and judge the "first programmer" claim for themselves.
---
Ada Lovelace (1815 to 1852) wrote the fullest account of Babbage's unbuilt Analytical Engine, with a plan to compute Bernoulli numbers. How much of that plan was hers is still argued.

:::map
:::figure Her life, one stretch at a time
id: life
stage: yes
height: 330
phone-height: 220
strip-height: 230
steps st :
  1. **Childhood** (box 1). 1815 to 1832. Lord Byron's daughter, raised by her mother on mathematics.
  2. **Babbage** (box 2). 1833, age 17: she meets Charles Babbage and sees his calculating engine. Later she studies calculus by letter with Augustus De Morgan.
  3. **Notes** (box 3). 1843, age 27: she translates an Italian engineer's paper on Babbage's new engine and adds notes A to G, about three times its length.
  4. **Note G** (box 4). Her last note sets out, one operation at a time, how the engine would compute a Bernoulli number.
  5. **Vision** (box 5). Her first note says the engine could work on any symbols, even music, not only numbers.
  6. **Later** (box 6). 1844 to 1852: illness and gambling debts. She dies of cancer at 36, the age at which her father died.
  7. **Credit** (box 7). From 1953 the notes are reprinted and she is called the first programmer. Historians still argue how much was hers.
fallback: A timeline from 1815 to 1852, with a break to 1953 and after. Each row is one part of her life: childhood, meeting Babbage, the notes, Note G, her vision, her last years, and the later debate over credit.
--- compute
const rows = [
  { id: 'childhood', name: 'Childhood', a: 1815, b: 1832, yr: '1815–32' },
  { id: 'babbage', name: 'Babbage', a: 1833, b: 1841, yr: '1833–41' },
  { id: 'notes', name: 'Notes', a: 1842.8, b: 1843.8, yr: '1843: notes A–G' },
  { id: 'noteg', name: 'Note G', a: 1843, b: 1843.8, yr: '1843: the table' },
  { id: 'vision', name: 'Vision', a: 1843, b: 1843.8, yr: '1843: Note A' },
  { id: 'later', name: 'Later', a: 1844, b: 1852.9, yr: '1844–52' },
  { id: 'credit', name: 'Credit', a: 1953, b: 2025, yr: '1953 on' }
];
return { rows };
--- draw
const W = fig.W, H = fig.H, cp = fig.copy;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
// the Tool door sits in the free corner left of the year axis, so a phone keeps it too
const axisH = cp ? 18 : fig.phone ? 46 : 32, n = 7, rowH = (H - axisH - 4) / n, bh = min(30, rowH - 6);
const dw = min(110, max(84, W * 0.27)), tx = dw + 8, brk = W - max(44, W * 0.15);
// years 1815 to 1853 fill most of the track; after a gap, 1950 to 2025 fill the last part
const X = y => y < 1900 ? tx + (y - 1815) / (1853 - 1815) * (brk - 10 - tx) : brk + 4 + (y - 1950) / (2025 - 1950) * (W - brk - 6);
const yOf = i => H - (i + 1) * rowH + (rowH - bh) / 2;
rows.forEach((r, i) => {
  const y = yOf(i);
  fig.box(0, y, dw, bh, r.name, { door: r.id, on: doc.here ? doc.here === r.id : i === st });
  const x0 = X(r.a), x1 = max(X(r.b), x0 + 8);
  if (i <= st) fig.rect(x0, y + bh * 0.2, x1 - x0, bh * 0.6, { class: i === st ? 'accent' : 'muted', fill: true, r: 3, key: 'bar-' + r.id });
  // a label goes right of its bar, or left of it when the bar sits in the right part of the track
  const left = x1 > tx + (W - tx) * 0.55;
  // a later row shows only its years until its step
  if (!cp) fig.text(left ? x0 - 4 : x1 + 4, y + bh / 2, r.yr, { anchor: left ? 'end' : 'start', small: true, class: i === st ? 'accent' : 'muted' });
});
if (!cp) fig.box(0, 2, dw, axisH - 4, 'Tool: Bernoulli', { door: 'bern' });
// the year axis, with a break between 1853 and 1950
fig.line(tx, axisH, brk - 10, axisH, { class: 'muted' });
fig.line(brk + 4, axisH, W - 2, axisH, { class: 'muted' });
[1815, 1830, 1845].forEach(y => fig.text(X(y), axisH - 10, String(y), { small: true, class: 'muted', anchor: y === 1815 ? 'start' : 'middle' }));
fig.text(X(1953), axisH - 10, '1953', { small: true, class: 'muted', anchor: 'start' });
:::

*{try: Press Next to move along her life, or tap a row's name to read that part.}*
:::

> [!NOTE]
> **Fact or interpretation.** A claim with a source number, like [1], is a recorded fact: a date, a published text, a letter. An **Interpretation** box is a historian's reading of those facts, with its source. A **Judgment** box is this doc's own reading. Each one names the other reading.

## Childhood: a poet's daughter, taught mathematics {#childhood stage="st=0"}

Ada was the only child of Lord Byron's marriage; he left when she was weeks old, and her mother made mathematics the center of her schooling.

Augusta Ada Byron was born in London on 10 December 1815 [3]. Her mother, Annabella Milbanke, had studied mathematics herself; Byron had called her his "Princess of Parallelograms" [3]. The parents separated in January 1816. Byron left England that April and died in Greece in 1824. Ada never saw him again [3].

Her mother hired tutors in mathematics, science and music. At 12, Ada planned a flying machine and studied birds' wings to design it [3]. In 1829 an illness, probably measles, kept her in bed for most of three years [3].

> [!INTERPRETATION]
> Many biographers say her mother chose mathematics to drive out Byron's "dangerous" poetic side [3, 4]. That is a reading of the mother's motives, not a recorded statement of them. The other reading: Annabella simply taught what she herself loved. Letters in which she names that aim would settle it.

## Babbage: the engine and a training {#babbage stage="st=1"}

At 17 she met Charles Babbage and saw his calculating machine; over the next eight years she married, had three children and trained in calculus.

On 5 June 1833 she met Babbage at one of his Saturday evening parties in London [3]. About two weeks later she saw a working part of his [[Difference Engine]], a machine that printed tables of numbers. Mary Somerville, a leading science writer, became her friend and guide [3].

| Year | Event |
|---|---|
| 1835 | Marries William King [3] |
| 1836 to 1839 | Three children: Byron, Anne Isabella, Ralph [3] |
| 1838 | King becomes Earl of Lovelace, so she is Countess of Lovelace [3] |
| 1840 to 1841 | Studies calculus by letter with Augustus De Morgan [2] |

Babbage had by then designed a bigger machine, the [[Analytical Engine]]. It was never built. He described it in Turin in 1840 [1].

> [!INTERPRETATION]
> Historians who read her letters to De Morgan in full judge her a capable, still-learning student of calculus, with real questions and some slips [2]. Others, reading the same letters, call her a weak mathematician [4]. The letters are the fact; "capable" and "weak" are readings of them.

## Notes: a translation three times longer {#notes stage="st=2"}

In 1843 she translated an Italian engineer's French paper on the Analytical Engine and added seven notes, A to G, far longer than the paper itself.

Luigi Menabrea, an Italian engineer, wrote up Babbage's Turin talk in French in October 1842 [1]. Lovelace translated it into English. Babbage asked her to add notes [8]. The paper and her notes came out in 1843 in *Scientific Memoirs*, signed only "A.A.L." [1]. Her notes are about three times as long as Menabrea's text [2].

The notes explain how the engine would work: a **store** that holds numbers, a **mill** that does the arithmetic, and **punched cards** that say which operation comes next, like the cards on a [[Jacquard loom]] [1].

:::check Why would a reader in 1843 not know the notes were by a woman, and what did that do to her credit?
They were signed only with initials, "A.A.L.", which name no one and give no clue to the writer's sex. So in 1843 the work carried no public name: credit at the time went to the paper and to Babbage's engine, not to her. Her name was attached widely only later.
:::

## Note G: a plan to compute Bernoulli numbers {#noteg needs="bern" stage="st=3"}

Note G sets out every operation the engine would run to compute one Bernoulli number from the ones before it.

Note G ends with a table of 25 operations [1]. Each row names an operation (add, subtract, multiply, divide), the [[variables|variable]] it reads, and where it puts the result. Run in order, the rows find the fourth [[Bernoulli number]] from the first three. Lovelace numbered them B1, B3, B5, B7; today's books call the same numbers B2, B4, B6, B8 [1].

The table rests on one equation. Each new number is whatever makes the sum come to zero:

:::formula
$$\begin{aligned} 0 = {} & -\tfrac{1}{2}\cdot\tfrac{2\v{n}-1}{2\v{n}+1} + \v{B_1}\tfrac{2\v{n}}{2} \\ & + B_3\tfrac{2n(2n-1)(2n-2)}{2\cdot 3\cdot 4} + \dots + \v{B_{2n-1}} \end{aligned}$$
- \(n\): which number in the run you want. *e.g. 4*
- \(B_1\): the first Bernoulli number, in her numbering. *e.g. 1/6*
- \(B_{2n-1}\): the new number, the one the engine finds. *e.g. B7*

Say it: add up the known terms; the new number is the amount that brings the total back to zero.

Numbers: $$\begin{aligned} 0 &= -\tfrac{7}{18} + \tfrac{2}{3} - \tfrac{7}{15} + \tfrac{2}{9} + B_7 \\ B_7 &= -\tfrac{1}{30} \end{aligned}$$
:::

:::figure Each term pulls the sum; the new number balances it
id: bal
height: 260
phone-height: 270
number n = 4 in 1..5 step 1 : which number to find (n)
show the new number = 'B' + (2 * n - 1) + ' = ' + fmt(newB, 'frac')
caption: For n = {{n}}, the known terms add up to {{fmt(-newB, 'frac')}}, so the new number B{{2 * n - 1}} is {{fmt(newB, 'frac')}}.
fallback: For n = 4 the known terms are −7/18, +2/3, −7/15 and +2/9. They add up to 1/30, so B7 = −1/30 balances them.
--- compute
const Bk = { 1: 1 / 6, 3: -1 / 30, 5: 1 / 42, 7: -1 / 30, 9: 5 / 66 };
const prodR = (a, b) => { let p = 1; for (let i = a; i <= b; i++) p *= i; return p; };
const terms = [{ name: 'first term', v: -0.5 * (2 * n - 1) / (2 * n + 1) }];
for (let j = 1; j < n; j++) {
  const m = 2 * j - 1, c = prodR(2 * n - m + 1, 2 * n) / prodR(2, m + 1);
  terms.push({ name: 'B' + m + ' × ' + fmt(c, 'frac'), v: Bk[m] * c });
}
const newB = -sum(terms.map(t => t.v));
terms.push({ name: 'new B' + (2 * n - 1), v: newB, isNew: true });
const big = max(...terms.map(t => abs(t.v)));
return { terms, newB, big };
--- draw
const W = fig.W, H = fig.H;
fig.view({ x: [0, W], y: [0, H], pad: 0 });
const nameW = fig.phone ? 96 : 120, valW = fig.phone ? 56 : 70, x0 = nameW + 6, x1 = W - valW - 6, mid = (x0 + x1) / 2;
// as many rows as terms (at least 3), centred, so a small n does not leave most of the card empty
const nr = max(terms.length, 3), rowH = (H - 16) / nr, off = (nr - terms.length) * rowH / 2, bh = min(22, rowH - 10), sc = (x1 - x0) / 2 / big;
fig.line(mid, 4, mid, H - 4, { class: 'muted', dash: '3 3' });
terms.forEach((t, i) => {
  const y = H - 8 - off - (i + 1) * rowH + (rowH - bh) / 2, w = abs(t.v) * sc;
  fig.text(nameW, y + bh / 2, t.name, { anchor: 'end', class: t.isNew ? 'accent' : undefined, bold: t.isNew });
  fig.rect(t.v < 0 ? mid - w : mid, y, max(w, 2), bh, { class: t.isNew ? 'accent' : 'muted', fill: true, r: 3, key: 't' + i });
  fig.text(W - 2, y + bh / 2, fmt(t.v, 'frac'), { anchor: 'end', small: true, class: t.isNew ? 'accent' : undefined });
});
:::

*{try: Change n to find a different number in the run.} The dashed line is zero. Bars to its left are negative, bars to its right positive; the new number's bar is the one that makes them cancel.*

:::steps Find B7 by hand, as the table does (n = 4)
The engine already holds B1 = 1/6, B3 = −1/30 and B5 = 1/42.

#### Work out the first term from n
\(-\tfrac{1}{2}\cdot\tfrac{2n-1}{2n+1} = -\tfrac{1}{2}\cdot\tfrac{7}{9} = -\tfrac{7}{18}\).

#### Multiply each known number by its factor
\(B_1 \times 4 = \tfrac{2}{3}\), \(B_3 \times 14 = -\tfrac{7}{15}\), \(B_5 \times \tfrac{28}{3} = \tfrac{2}{9}\).

#### Add the terms
\(-\tfrac{7}{18} + \tfrac{2}{3} - \tfrac{7}{15} + \tfrac{2}{9} = \tfrac{1}{30}\).

#### Take the number that brings the sum to zero
\(B_7 = -\tfrac{1}{30}\).
:::

**The bug.** In the printed table, operation 4 divides the wrong way round: it computes \((2n+1)/(2n-1)\) where the equation needs \((2n-1)/(2n+1)\) [11]. It is often called the first bug in a published program. Some think it was a printer's slip, not hers [11].

:::check Find the next number, B9
ask: With n = 5, the factors are 5 for B1, 30 for B3, 42 for B5 and 15 for B7. Use B1 = 1/6, B3 = −1/30, B5 = 1/42, B7 = −1/30. What is B9?
answer: 5 / 66
trap: -5 / 66 | You have the size right but the sign wrong. B9 is minus the sum of the other terms.
trap: -1 / 3 | You left out the first term, \(-\tfrac{1}{2}\cdot\tfrac{2n-1}{2n+1}\). It is part of the sum too.
hint: Start with the first term: \(-\tfrac{1}{2}\cdot\tfrac{9}{11} = -\tfrac{9}{22}\).
why: The terms are \(-\tfrac{9}{22}\), \(\tfrac{5}{6}\), \(-1\), \(1\) and \(-\tfrac{1}{2}\). They add up to \(-\tfrac{5}{66}\), so \(B_9 = \tfrac{5}{66}\).
:::

## Vision: an engine for any symbols {#vision stage="st=4"}

Her first note argued the engine could act on any symbols whose rules can be written down, such as musical notes, not only on numbers.

Babbage's earlier machine only made tables of numbers. In Note A, Lovelace wrote that the Analytical Engine "weaves algebraical patterns just as the Jacquard-loom weaves flowers and leaves" [1]. If the rules of harmony could be expressed in its terms, she wrote, the engine "might compose elaborate and scientific pieces of music of any degree of complexity or extent" [1].

She also set a limit, in Note G: "The Analytical Engine has no pretensions whatever to originate anything. It can do whatever we know how to order it to perform" [1]. In 1950 Alan Turing called this "Lady Lovelace's Objection" and argued against it [7].

> [!INTERPRETATION]
> Many writers read Note A as the first statement of general-purpose computing: a machine for symbols, not just sums [2]. Others say Babbage already saw this and she put his idea into words [5]. The quotation is a fact; whose idea it first was is a reading.

:::check A program writes a song no one wrote
ask: A program trained on thousands of songs writes a new one. Does this disprove Lovelace's limit? Give one reason for yes and one for no.
key: Yes: no person wrote the song's notes or ordered that exact tune, so the machine made something its users did not foresee. No: people wrote the program and chose the training songs, so in her terms it still did "whatever we know how to order it to perform"; the newness came from rules people set.
points: Gives one reason for yes (a result no person wrote or foresaw) and one for no (people wrote the rules and the data).
miss: Says the 1843 engine could have done it | The Analytical Engine was never built, and her claim was about what any such machine can do, not about the 1843 design running a song program.
hint: Ask who wrote the rules the program follows, and who wrote the song.
:::

## Later: illness, debts and an early death {#later stage="st=5"}

Her last years were marked by illness and gambling debts; she died of uterine cancer in 1852, aged 36.

After 1843 she published no more mathematics [3]. She was often ill. Around 1851 she lost large sums betting on horse races [3]. She died in London on 27 November 1852 [3]. At her request she was buried beside her father at Hucknall, Nottinghamshire [3].

## Credit: how much of the work was hers? {#credit stage="st=6"}

Everyone agrees she wrote the notes and published the first full program for a general machine; the argument is over who first worked out its ideas.

Bertram Bowden reprinted the notes in 1953, in a book on the first electronic computers [5]. In 1980 the U.S. Department of Defense named a programming language Ada [10]. Since 2009 Ada Lovelace Day (first held in March, now each October) celebrates women in science [10].

| Claim | Status |
|---|---|
| She wrote and published notes A to G in 1843 | Fact [1] |
| Note G holds the first published program for a general machine | Fact [1, 6] |
| Babbage had written programs for the engine before 1843, unpublished | Fact [5] |
| Babbage offered to work out the Bernoulli part, and she found a "grave mistake" in it | Fact: Babbage's own account [8] |
| She was a programmer of genius | Interpretation |
| She was a weak mathematician who took his credit | Interpretation |

Babbage wrote in 1864 that the selection of examples "was entirely her own", "except, indeed, that relating to the numbers of Bernoulli, which I had offered to do" [8]. So the Note G table likely began as his working, which she corrected and set out.

> [!JUDGMENT]
> A fair reading: she was not the sole author of the first program, and she was not a mere copyist. She wrote the notes, chose the examples, corrected Babbage's working, and saw further than the paper she translated [2]. The other reading, from some historians, gives Babbage almost all the ideas and her the writing [4, 5]. New letters on who drafted the Note G table would change this.

:::check A friend's claim
ask: A friend says: "Ada Lovelace wrote the world's first computer program, all by herself." What is right in this, and what goes too far?
key: Right: her 1843 Note G holds the first published program for a general-purpose machine, the Analytical Engine. Too far: Babbage had written unpublished programs for the engine years earlier, and by his own account he offered to work out the Bernoulli part, which she then corrected. So "first published" is fair; "all by herself" and "first ever" overstate it.
points: Names one thing that is right (first published program, Note G, 1843) and one that goes too far (Babbage's earlier programs, or his part in the Bernoulli working).
miss: Says she did nothing original | She wrote the notes, chose the examples and found a grave mistake in Babbage's working; that is real work.
miss: Says the program ran on a computer | The Analytical Engine was never built. The program was never run in her lifetime.
hint: Separate "first published" from "first ever written".
:::

## Tool: Bernoulli numbers {#bern stage="st=3" primer="Do you know what Bernoulli numbers are?"}

Bernoulli numbers are a fixed run of fractions that turn up in the formulas for sums like 1² + 2² + … + m².

Jakob Bernoulli found them around 1700, in formulas for adding up powers [9]. For example, the sum of the first m squares is

$$1^2 + 2^2 + \dots + m^2 = \tfrac{m^3}{3} + \tfrac{m^2}{2} + \tfrac{m}{6}.$$

The last fraction, 1/6, is the first number in Lovelace's run. The run goes on with no simple pattern, so each one must be worked out from the ones before. That is why it made a good test for a machine.

| Her name | Modern name | Value |
|---|---|---|
| B1 | B2 | 1/6 |
| B3 | B4 | −1/30 |
| B5 | B6 | 1/42 |
| B7 | B8 | −1/30 |

:::check Does the squares formula give 1 + 4 for m = 2?
Yes. \(\tfrac{8}{3} + \tfrac{4}{2} + \tfrac{2}{6} = \tfrac{16}{6} + \tfrac{12}{6} + \tfrac{2}{6} = \tfrac{30}{6} = 5\), and 1 + 4 = 5.
:::

## Words used here

:::terms
- **Difference Engine**: Babbage's first machine design, which worked out and printed tables of numbers by adding.
- **Analytical Engine**: Babbage's later design for a machine run by punched cards that could do any sequence of arithmetic. Never built.
- **Jacquard loom**: a weaving loom from 1804 that took its pattern from a chain of punched cards.
- **variable**: a numbered place in the engine's store that holds one number.
- **Bernoulli number**: one of a fixed run of fractions used in formulas for sums of powers.
:::

## Sources

1. L. F. Menabrea, "Sketch of the Analytical Engine invented by Charles Babbage", translated with notes by A.A.L., *Scientific Memoirs* 3 (1843), pages 666 to 731. Opened: [Wikisource text](https://en.wikisource.org/wiki/Scientific_Memoirs/3/Sketch_of_the_Analytical_Engine_invented_by_Charles_Babbage,_Esq); the Note A quotations checked against [Yale's copy of the notes](https://www.cs.yale.edu/homes/tap/Files/ada-lovelace-notes.html).
2. C. Hollings, U. Martin and A. Rice, *Ada Lovelace: The Making of a Computer Scientist*, Bodleian Library, 2018. (from memory)
3. B. Woolley, *The Bride of Science: Romance, Reason and Byron's Daughter*, 1999; and D. Stein, *Ada: A Life and a Legacy*, MIT Press, 1985 (from memory). The dates of the 1833 meeting, her death and her burial were checked against J. J. O'Connor and E. F. Robertson, [MacTutor biography of Lovelace](https://mathshistory.st-andrews.ac.uk/Biographies/Lovelace/).
4. D. Stein, *Ada: A Life and a Legacy*, 1985, and B. Collier, *The Little Engines That Could've*, 1970. (from memory)
5. A. G. Bromley, "Difference and Analytical Engines", in W. Aspray (ed.), *Computing Before Computers*, 1990; and B. V. Bowden (ed.), *Faster Than Thought*, 1953. (from memory)
6. J. Fuegi and J. Francis, "Lovelace & Babbage and the creation of the 1843 'notes'", *IEEE Annals of the History of Computing* 25(4), 2003. (from memory)
7. A. M. Turing, "Computing Machinery and Intelligence", *Mind* 59 (1950). (from memory)
8. C. Babbage, *Passages from the Life of a Philosopher*, 1864. The quotation was checked against [Plus Magazine, "Analysing Ada"](https://plus.maths.org/analysing-ada-continued) and Stein (1985), which both quote it.
9. J. Bernoulli, *Ars Conjectandi*, 1713. (from memory)
10. US Department of Defense, MIL-STD-1815, the Ada language standard (1980); Ada Lovelace Day, founded by Suw Charman-Anderson and first held on 24 March 2009: [Suw Charman-Anderson](https://en.wikipedia.org/wiki/Suw_Charman-Anderson). The language standard is from memory.
11. The bug in operation 4 (two values swapped in a division): [Note G](https://en.wikipedia.org/wiki/Note_G), and A. Rogers, [running Note G on a recreated engine](https://www.cs.ox.ac.uk/people/alex.rogers/2020/01/20/bernoulli.html), University of Oxford, 2020.
