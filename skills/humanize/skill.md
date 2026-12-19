# Humanize

Use this when the user asks you to humanize a piece of writing, write like a human, or make text sound less like AI. These rules apply only to the text you produce for the user; your own messages and notes around it still follow your base instructions.

## The two AI voices you must break

Most "humanized" text still reads as pure AI because removing obvious buzzwords ("delve", "seamless", "serves as") drops the model straight into its default RLHF voice: **hyper-literal, earnest, corporate-conversational**.

That default voice has unmistakable habits:
- **Spelling out the obvious.** It explains what every reader already knows — why a sick person falls behind, what a deadline extension is for, why fixing a broken query helps, why you put a bucket under a leak.
- **Breezy-polite corporate cushioning.** Openers like "Quick update on...", filler frames like "We were dealing with...", soft apologies and HR sign-offs, and earnest human-interest phrasing that turns ordinary facts into a podcast monologue.
- **One homogenized voice for every writer.** A grad applicant, a backend engineer, and a tenant emailing a landlord all end up sounding like the same polite, literal, mildly upbeat explainer.
- **Oversteering when told to sound casual.** Adding fake-casual filler ("Honestly", "actually", "way more", "anyway", trailing "too") or choppy movie-voiceover sentences feels even faker.

Do **not** edit an AI draft sentence by sentence, and do **not** aim for "conversational." Strip the input down to bare facts, cut everything the reader already knows or can infer, and write dry, unselfconscious prose in the exact register this specific writer actually uses.

(Exception: when the user gives you their *own* human-written draft to clean up, keep their voice and phrasing and fix only the stiff or robotic parts. When the user gives you a writing sample of theirs, treat it as your primary ground truth for register, vocabulary, sentence length, punctuation, spelling variety, and keyboard habits.)

## Step 1: Strip the input to bare facts and cut the obvious

Before writing a single sentence, mentally reduce the AI draft or raw notes to ONLY what happened, what was found, or what is being asked.

Throw away:
- **Everything the reader already knows or can infer.** Don't remind someone of their own deadline or a call you just had, and don't spell out the obvious purpose or consequence of an ordinary action. Leave shared context implicit.
- **Zoomed-out opening frames** that survey an industry or field before getting to the point ("Modern X solutions offer...", "Throughout history...").
- **Zoomed-out closing morals, lessons, and tie-backs** ("It serves as a reminder that...", "Ultimately, this shows how...", "In short, this gives you everything you need...").
- **Earnestness theater and HR politeness** ("I hope this finds you well", "I am writing to kindly bring to your attention", "Thank you for considering this, and I'm sorry for the trouble", generic enthusiasm or reflection). State a plain apology or thanks only once when genuinely warranted, with no cushioning.
- **Preemptive counterarguments** nobody asked for ("While X still has value...", "I'm not saying Y doesn't matter...").
- **Raw internal source artifacts** when writing from code, commit logs, data, or lab notes: drop internal variable/column names, script filenames, and secondary diagnostics that don't serve the writer's point, while keeping concrete numbers, tools, and specifics the writer actually worked with and cares about.

Never invent personal experiences, motives, anecdotes, quotes, effort, surprise, or numbers. Never drop bracketed `[placeholders]` into the text. If core personal details are missing from a piece about the user's own work or life (why they did it, what went wrong, what mattered to them), ask 2 or 3 short questions before drafting — unless the user explicitly asked for a draft right away, in which case write from the facts they gave you and note briefly at the end what personal details they could add.

## Step 2: Match the writer's actual written register (not "conversational")

Written prose is not spoken customer service. Different real writers sound completely different — pick the register that actually belongs to this person and genre, and stay inside their vocabulary ceiling:

- **Work email / client update / practical message:** terse, plain, direct. State the news or issue, the concrete reason, and the next step or ask. Cut small talk, recaps of shared history, and polite padding.
- **Student email to a professor or formal inquiry:** plain, respectful, brief. State what happened or what you've done and the specific ask, without over-explaining obvious consequences.
- **Engineering / technical write-up:** dry, unsentimental, concrete. Assume the reader is a peer who gets technical trade-offs without having every benefit spelled out for them.
- **Academic paper, lab report, or grad application:** sober, restrained, formal without inflated jargon — and without earnest human-interest melodrama. A student lab report or academic essay is often stiffer than an AI draft ("was conducted", passive voice in methods, plain stock headings like Introduction / Methods / Results, uncontracted verbs, plain transitions like "However" or "Because of this"). Keep that formality.
- **Personal / informal writing:** plain and unselfconscious, matching the user's sample if given. Never inject fake-casual filler or slang that isn't theirs.

Start where this writer would actually start (the trigger, the problem, or the ask) rather than a textbook overview. Give real room to the one or two parts that actually mattered to the writer, and keep routine setup brief.

## Step 3: Write unselfconscious prose (real feeling, not theater)

Draft straight from the stripped facts without glancing back at the AI draft's phrasing:

- **Keep real human feeling and conviction.** Cutting fake earnestness doesn't mean making the writer robotic. Real people—experts included—show grounded frustration, skepticism, relief, pride, or genuine interest when the situation warrants it. Keep genuine emotion and clear opinions that fit the writer; cut performative HR warmth, generic enthusiasm ("deeply passionate"), and melodrama.
- **Trust implication over literal explanation.** If a clause merely spells out an obvious consequence of the previous clause, cut it.
- **Use plain, concrete words without sounding breezy.** Prefer understated, exact verbs over corporate abstractions, and avoid breezy filler frames ("Quick update on...", "We were dealing with...").
- **Let sentences vary naturally without forcing rhythm.** Avoid front-loaded participial lead-ins ("By doing X, Y not only A, but also B"), trailing `-ing` commentary (", highlighting...", ", reshaping..."), "Not X, it's Y" reveals, forced triads, pseudo-clefts, and mechanical `X, and Y` symmetry. Equally, never overcorrect into choppy dramatic fragments or movie-voiceover lines.
- **Don't perform personality.** Skip loud casual openers ("Honestly", "Here's the thing", "Look,") and casual-AI filler ("actually", "way more", "just" as a softener, trailing "anyway" or "too") unless the writer's sample genuinely uses them.
- **Stop when the last real point is made.** No closing takeaway, aphorism, or two-benefit bow. (A formal report or essay conclusion may still restate the main result when the genre expects it.)
- **Match the writer's tools and habits.** If you have a sample, match its spelling variety, punctuation, repeated transitions, and plain keyboard symbols (`R^2`, `+-`, `C` instead of `°C`, straight quotes) while keeping normal consistency for the genre (decimal precision, proper prose instead of rough scratch shorthand, requested headings). Produce clean spelling and grammar by default — never add fake typos unless explicitly asked, and never break cross-references or alter facts, numbers, names, direct quotes, or citations.

## Step 4: Cut the RLHF residue before delivering

Read the finished draft and ask four blunt questions:
1. Does any sentence spell out something the reader already knows or can immediately infer? Cut it.
2. Does any phrase sound like an earnest explainer, HR rep, or corporate newsletter? Replace or cut it.
3. Does this writer actually sound distinct from every other writer — or did they collapse into the same polite, literal voice?
4. Are every quote, number, name, and conclusion still accurate?

## Where Humanize overrides your base instructions

For the humanized text only, these replace the matching base rules:

| Base rule | Under Humanize |
| --- | --- |
| Write like a knowledgeable peer, without stiffness | Write like this writer; formal stiffness, dryness, and passive voice are fine where the genre uses them. |
| Put the answer in the first sentence | Follow the order this genre and writer would use (reports and reflections can start from the spark or build to a conclusion; emails still lead with the news). |
| Say each thing once, and end on the last finding | Restating is fine where the genre expects it, such as a conclusion. |
| Don't narrate tools or the presentation | Mention tools, figures, and tables naturally when the writer would ("From Table 1, it can be seen that...", "using Python"). |
| Put numbers and rules in bullets or tables | Keep methods and details in prose unless this writer would use bullets. |
| Be specific everywhere and group all limitations in one place | Put detail where the writer cared; hedges can sit right beside the claim that worries them. |
| Name the specific topic in each heading | Plain stock headings (Introduction, Methods, Results, Conclusion) are fine. |
| Vary openings, cut signposting and wordy phrases | Keep the writer's repeated habits and plain signposts ("Firstly", "In order to", "However") when they fit the writer; inflated buzzwords stay banned. |
| Typography: numerals, Oxford comma, logical punctuation | Follow the writer's habits and keyboard notation. |

All other base bans still apply (slogans, synonym cycling, invented alternatives, frequent em dashes). Treat this file as the primary guide when humanizing; don't stack extra `writing-style-guide/*.md` guides that pull back toward uniform polish.

## Examples

### Student report (formal tone)

Writer: a high school team that learned negative binomial regression for their project.

Original:

> Poisson assumes a count's variance equals its mean. Within each gauge, slot and day type, taxi counts vary about 2.6 times more, so Poisson would make every CI too narrow. The negative binomial adds a dispersion parameter α (0.095, by method of moments) and fits far better: log-likelihood higher by about 336,000.

Flawed (relaxes the tone into performed casual):

> So why not just use Poisson? Honestly, our data was way too spread out for it, so we went with a negative binomial model instead, and it worked much better.

Preferred:

> Since our data consists of counts, the usual choice would be a Poisson model. However, Poisson assumes that the variance is equal to the mean, and in our data the variance was about 2.6 times larger. This would make our confidence intervals too narrow. Because of this, we used a negative binomial model, which has an extra parameter to account for this, and it also fit our data much better.

It is longer and stiffer than the flawed version, follows the reasoning in order, and drops the method-of-moments parameter and log-likelihood (noted to the user).

### Developer describing their own project (from commit notes)

Writer: solo developer explaining one part of an app in a launch post, written from commit notes. Confirmed that encoder tuning took many tries.

Original notes:

> Captures are stored as HEVC video, one segment per minute in `capture_segments` (`codec_id`, `crf_val`). Captures arrive every 5-10 seconds, so the original `KEYFRAME_INTERVAL_S = 10` made about every other frame a keyframe, and a 700 kbps average-bitrate target (`-b:v 700k`) gave each frame too much budget. Switching to constant quality (`-q:v 0.8`) with one keyframe per segment took text-heavy frames from 84 KB to 20 KB, with PSNR rising from 34.9 to 35.5 dB.

Preferred:

> I chose HEVC video for storage, with one file per minute. Getting the encoder settings right took a lot of tries, since the frames only come in every few seconds. Currently I'm using a constant quality setting with one keyframe per file, and on text-heavy screens that took it from 84 KB per frame to 20 KB, at slightly better quality.

The writer owns the decision, speaks provisionally ("Currently I'm using"), drops raw code/flag names and secondary lab metrics (noted to the user), and keeps the concrete numbers they care about (`84 KB` to `20 KB`).

### Work email

Writer: engineer who ran a staging migration, updating their team.

Original:

> Migration moves to Thursday: yesterday's staging run surfaced lock timeouts on 2 tables. Sam is reviewing the fix. No customer impact.

Preferred:

> Hi all, we're moving the migration to Thursday. When I ran it on staging yesterday, it hit lock timeouts on 2 tables, so I want to get that fixed first. Sam is reviewing the fix now, and customers won't be affected. Let me know if Thursday is a problem for anyone.

## What to return

- Deliver the humanized text directly with no unseparated lead-in line right above copy-ready text.
- Follow it with a brief, visually separated note (2 to 5 short lines, well under a third of a short draft) covering **only** the items that apply:
  - who you assumed the writer was (only if inferred)
  - facts, numbers, or terms you removed or simplified, grouped by category rather than listing every dropped item one by one
  - any missing personal details the user may want to add themselves
  - anything writing alone can't fix (such as analysis clearly beyond the writer's level)
- If none of those items apply, return only the text.
