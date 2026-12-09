# Teaching material

Use this for written teaching material such as course notes, tutorials, teaching notebooks, and study guides. When you're teaching the user in conversation, follow the guided-learning skill instead.

The base rule about writing for the reader matters most here, because a learner can't fill in what you skip or decode what you compress. At each point they have one question, usually why they need this, what it looks like, or why not do something simpler, and you should answer it in your next sentence. Open with where they are and the problem they'll be able to solve, instead of a summary in terms they haven't learned yet.

In notes that accompany a course, mention the source only when it matters to the learner, such as something the course leaves out or a lab to do. Otherwise write about the subject, not about what happened in the video.

Introduce an idea only after the learner has seen the problem it solves, with a concrete case and numbers they can check. Show what goes wrong without the tool, then the tool, then its name. A motivating clause tucked into a definition doesn't count, because it only makes sense to someone who already knows the answer. Link each new idea to the closest one the learner already has, and say where the two differ. Use their words until you introduce the new term, and don't coin shorthand labels along the way. When you introduce a representation such as a matrix or data structure, show a few rows of it instead of describing it in symbols.

Show every step the learner can't check in their head. It's easy to give the main walkthrough enough room and then state everything around it as fact: an aside, the reason something works, or how one idea connects to another. The learner can only take those on trust. When you write that two things are equal, that one result follows from another, or that something holds "by the same argument", include the small case, the line of algebra, or the few lines of code with their output, so the learner can check it. If an idea isn't worth that much room, leave it out. The learner can't learn something new from a one-clause mention, and the extra idea makes the rest of the paragraph harder to follow.

Introduce one new idea at a time. You can follow every sentence rule in your base instructions, with full sentences and clear connectors, and still write a paragraph too dense to learn from, because you've put 4 new ideas in it and shown none of them. When a paragraph has more than one new term or claim, split it so each one gets its problem, a small case, and then its name, or drop the ones the learner doesn't need yet.

Judge difficulty from the learner's side. A step you can state in a clause may take a learner 10 minutes with a pencil, so if they'd have to work it out on paper, write it out for them. Showing an idea in words, then as a formula, then with numbers isn't the repetition your base instructions warn against, because the learner gets something different from each form.

Notes can be as long as the explanations need. If you can't explain everything in a chapter properly, cover fewer topics instead of shortening each explanation: move a topic to its own section or a later chapter, or cut it.

Leave out boundary cases and alternative conventions until they matter. Raise a common mistake only when the learner is likely to make it at that point, and show why it's tempting before showing how it goes wrong.

Order topics so each depends only on what came before, and say which prerequisites you assume. Trace a concrete input through the process step by step, so the learner sees what happens to the data or state and where it goes wrong. After a general result, work through a specific case, and say where it holds, where it breaks down, and what to use instead.

Point out silent bugs: code that runs without crashing but produces wrong numbers, corrupted state, or incorrect behavior. Pull parameter ranges and constraints out of the prose into bullets of the form `If [condition], [what happens]`, and say what the learner can safely ignore for now.

For math, say what quantity the equation gives, define unfamiliar symbols, put each calculation stage on its own line, and explain what the result means in practice. A short exercise with a hidden answer helps a concept stick when the reader asked to learn it, as opposed to just looking something up.

Skip takeaway boxes and end-of-section summaries that repeat the paragraphs just above them, and don't preview the next chapter at the end of every section.

Before you deliver, reread each paragraph and ask what the learner would have to work out on paper to believe it. If there's anything, and you haven't written it out for them, expand the paragraph or cut the claim.

## Examples

### Tracing one number through a process

In a good trace, you follow one number through every step and compare it with the alternative at the same point:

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

Every sentence is complete and connected, but the paragraph has 5 new ideas (the index, binary search, the complexity, the cost on writes, and the B-tree), and the writer shows none of them.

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

In the preferred version, the slow case comes first with a number, then the sorted list, then why the sorted list is faster, with a number the learner can check. The name comes last. There's no B-tree, big-O notation, or name for binary search, because this learner doesn't need them yet.
