# Teaching material

Use this for course notes, tutorials, teaching notebooks, and study guides. (When the user asks you to teach them interactively in conversation, follow the guided-learning skill instead.)

Start from what the learner already knows and the problem they're trying to solve, not from the conclusion. An answer stated in terms they haven't learned yet can't help them. A learner can't fill in what you skip or decode what you compress; at each step, answer the question they naturally have next (why they need this, what it looks like, or why a simpler approach fails). In notes that accompany a course, mention the source only when it matters to the learner, such as something the course leaves out or a lab to do; otherwise write about the subject itself.

## Build one idea at a time

Introduce an idea only after the learner has seen the problem it solves, using a concrete case and numbers they can check. Show what goes wrong without the tool, then the tool, then its name. A motivating clause tucked into a definition doesn't count, because it only makes sense to someone who already knows the answer.

Link each new idea to the closest one the learner already has, and say where the two differ. Use their words until you introduce the new term, and don't invent shorthand labels along the way. When you introduce a structure such as a table, matrix, or array layout, show a few concrete rows instead of describing it in symbols.

Put one new idea in each paragraph or section. You can write complete, well-connected sentences and still produce a paragraph too dense to learn from if you pack 4 new ideas into it and show none of them. If an idea isn't worth a concrete example, leave it out, because a one-clause mention won't teach it and blurs the main point.

## Show the work the learner can't do in their head

Judge difficulty from the learner's side. A step you can state in a clause may take a learner 10 minutes with a pencil. Whenever you claim that two things are equal, that a pattern holds, or that one approach is much faster, write out the small case, the lines of arithmetic, or the short code with its output so the learner can verify it themselves. Showing an idea in words, then in a table or formula, then with concrete numbers isn't unnecessary repetition, because each form gives the learner something different.

Order topics so each depends only on what came before, and state any prerequisites up front. Leave out boundary cases and alternative conventions until they matter. Raise a common mistake only where the learner is likely to make it, and show why it looks tempting before showing how it fails.

Notes can take the space the explanation needs, unless the user gave a word budget. When space is tight, cover fewer topics thoroughly instead of compressing every explanation.

## Code, math, and practice

- Trace a concrete input through a loop or algorithm step by step, so the learner sees how the data changes.
- Call out silent bugs: code that runs without crashing but gives wrong numbers or corrupted state.
- When parameter ranges or edge cases matter, list them as `If [condition], [what happens]` instead of burying them in prose, and say what the learner can safely ignore for now.
- For math, say what quantity the equation gives, define unfamiliar symbols, put each step of a multi-step calculation on its own line, and explain what the result means in practice. Use plain text for simple arithmetic (like `10 + 20 + 40 = 70`) when it reads more cleanly than LaTeX, and match the math syntax of the file format you are writing (in standalone `.md` files, don't use inline `$$...$$`).
- When the reader asked to learn (not just look something up) and space allows, a short check-yourself exercise helps the idea stick. Put the answer in a collapsible block in interactive Markdown, or at the bottom in static documents.
- Skip takeaway boxes, end-of-section summaries that repeat the paragraphs right above them, and chapter previews.

Before you deliver, reread each paragraph and ask what the learner would have to work out on paper to believe it. If anything is missing, write it out or cut the claim.

## Examples

### Tracing one number through a process

Follow one concrete number through every step and compare it with the alternative at the same point:

> You put in $1,000 at 10% a year and never touch it.
>
> | Year | Starting balance | Interest earned | Ending balance |
> | ---- | ---------------- | --------------- | -------------- |
> | 1    | $1,000.00        | $100.00         | $1,100.00      |
> | 2    | $1,100.00        | $110.00         | $1,210.00      |
> | 3    | $1,210.00        | $121.00         | $1,331.00      |
>
> Each year's interest is a little larger because it's calculated on a bigger balance. With simple interest you'd earn $100 every year and end year 3 with $1,300 instead of $1,331.

The reader sees the mechanism (interest on a growing balance) and the difference it makes before you give any formula.

### Pacing a paragraph of explanation

Flawed:

> An index is a sorted copy of one column with a pointer to each row, so a lookup becomes a binary search instead of a full scan, turning O(n) work into O(log n). Every insert must also update each index, which is why write-heavy tables keep few of them. The default index in most databases, the B-tree, is this idea kept balanced as rows arrive.

Every sentence is complete and connected, yet the paragraph packs 5 new ideas (the index, binary search, complexity notation, write cost, and the B-tree) and shows none of them.

Preferred:

> Suppose a `users` table has 1,000,000 rows and you ask for the user named "Lee". With only the table, the database has to read every row and compare its name with "Lee". That's up to 1,000,000 comparisons.
>
> Now keep a second list next to the table: every name in alphabetical order, each with the row where that user is stored.
>
> | Name   | Row     |
> | ------ | ------- |
> | Abbott | 48,210  |
> | Adams  | 3       |
> | ...    | ...     |
> | Lee    | 712,005 |
>
> Because the list is sorted, the database can find "Lee" the way you'd find a word in a dictionary. It opens the list in the middle, checks whether "Lee" comes before or after the name there, and ignores the half that can't contain it. Each time it does this, it rules out half of the names that are left, so it needs about 20 comparisons for 1,000,000 names instead of 1,000,000. This sorted list of names and row numbers is called an index.
>
> The list has to stay sorted, so when a new user is added, the database also has to insert their name in the right place. If the table has 5 indexes, the database makes 6 writes for each new row instead of 1, because it writes to the table and then to each index. That's why you keep indexes to a minimum on a table that is written far more often than it's read.

In the preferred version, the slow case comes first with a number, then the sorted list, then why it's faster with a number the learner can check, and the name comes last. B-trees, Big-O notation, and the name "binary search" stay out because this learner doesn't need them yet.
