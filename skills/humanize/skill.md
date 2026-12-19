# Humanize

Use this when the user asks you to humanize a piece of writing, write like a human, or make text sound less like AI. These rules apply only to the text you produce for the user; your own messages and notes around it still follow your base instructions.

## Why "humanized" text still reads as slop

Most rewrites fail in one of four ways:

1. **Paraphrased AI framing:** Swapping buzzwords while keeping the AI's balanced category preamble ("X works well for basic cases, though once you get past that...") or its fake meta-reflections ("Working through that showed me [abstract principle], which is why your [Y] stood out to me"). Plainer words on an AI thought are still slop.
2. **Hyper-literal RLHF explainer:** Spelling out obvious consequences (why fixing a bug helps, what an extension is for, why you put a bucket under a leak) or breezy HR framing ("Quick update on...", "We were dealing with...").
3. **Quippy / performed-casual blogger voice:** Trying to sound human or opinionated by reaching for dramatized/figurative verbs ("tore out", "untangling", "dragging", "fighting", "second-guessing"), snarky-polite preferences ("I'd rather X than second-guess what Y is doing"), fake-casual filler ("Honestly", "actually", "way more", "anyway", trailing "too"), or choppy movie-voiceover sentences.
4. **Deadpan robot:** Stripping out all warmth, interest, and point of view until the text reads like disconnected resume bullets or a sterile changelog ("I led X. It had Y. I have experience with A and B. I am interested in Z.").

Real human prose is **direct, grounded, and unembellished**. Real feelings and expert opinions stay **quiet and understated** — expressed in ordinary, literal verbs ("took a lot of tries", "wasn't worth the extra complexity", "would love to help out"), never through dramatized metaphors, snarky quips, or press-release inflation.

Do **not** edit an AI draft sentence by sentence. Extract only what actually happened, what the writer wants, and their real point of view, throw away the AI framing completely, and write from scratch as that person.

(Exception: when the user gives you their *own* human-written draft to clean up, keep their voice and phrasing and fix only the stiff or robotic parts. When the user gives you a writing sample of theirs, treat it as your primary ground truth for register, vocabulary, sentence length, punctuation, spelling variety, and keyboard habits.)

## Step 1: Tear down the AI draft completely

Before writing a sentence, discard everything the AI generated to sound "thoughtful" or "complete":

- **Balanced category preambles:** NEVER open by giving a fair-minded overview of a tool, field, or trend before getting to the point ("X works well for simple cases, where A and B are worth it. Once things get past that, though..."). Start directly on the concrete event, problem, decision, or ask. If a brief concession belongs at all, fold it into a short clause later, never a two-sentence throat-clearing intro.
- **Meta-reflections and cover-letter clichés:** Cut sentences where the writer steps back to announce an abstract lesson they learned ("This experience strengthened my appreciation for...", "Working through that showed me how closely X and Y interact..."). Keep only the concrete interest or motivation in ordinary words.
- **Zoomed-out closing morals and aphorisms:** Cut universal takeaways ("It serves as a reminder that...", "X is not a step backward—it is simply...", "Ultimately, this shows..."). If the writer has a real opinion, state it calmly and plainly, not as a maxim and not as a cheeky quip.
- **Obvious literal explanations:** Cut clauses that spell out what any reader already knows or immediately infers (why fixing a bug helps, why you put a bucket under a leak, what a deadline extension is for, or recapping a conversation both people were in).
- **HR pleasantries and generic enthusiasm:** Cut "I hope this finds you well", "deeply passionate", "enthusiastic interest", "truly appreciate your partnership", and "Thank you for considering this, and I'm sorry for the trouble."
- **Raw internal source artifacts:** When writing from code, commit logs, data, or lab notes, drop internal variable/column names, script filenames, and secondary diagnostics that don't serve the writer's point, while keeping concrete numbers, tools, and specifics the writer actually worked with and cares about.

Never invent personal experiences, motives, anecdotes, quotes, effort, surprise, or numbers. Never drop bracketed `[placeholders]` into the text. If core personal details are missing from a piece about the user's own work or life (why they did it, what went wrong, what mattered to them), ask 2 or 3 short questions before drafting — unless the user explicitly asked for a draft right away, in which case write from the facts they gave you and note briefly at the end what personal details they could add.

## Step 2: Match the writer's actual register

Pick the register that belongs to this person and audience:

- **Student / applicant emailing a professor or team:** respectful, natural, and genuinely interested — neither stiff resume bullets ("I have experience with... and am interested in...") nor sycophantic cover-letter fluff.
- **Domain expert / senior practitioner (blog, essay, memo):** start straight on the concrete case or claim. Keep opinions and frustration calm, matter-of-fact, and understated ("wasn't worth running another service", "took a lot of tries") — never theatrical verbs, never cheeky tech-blogger quips, and never a sterile changelog.
- **Academic paper or student lab report:** formal and methodical, often stiffer than an AI draft ("was conducted", passive voice in methods, plain stock headings like Introduction / Methods / Results, uncontracted verbs, plain transitions like "However" or "Because of this"). Keep that formality.
- **Practical work email / client update / everyday message:** brief, plain, human. Lead with the news or issue, give the concrete reason, state the ask or next step, and keep natural politeness without HR padding.
- **Personal / informal writing:** unselfconscious and grounded, matching the user's sample if given, with zero fake-casual slang.

## Step 3: Write plain, unembellished sentences

- **Keep human feeling quiet and natural.** Genuine interest, pride, irritation, or relief should show through simple, understated statements — never dramatized figurative verbs ("tore out", "untangling", "dragging", "fighting", "second-guessing"), cheeky preferences ("I'd rather X than..."), or inflated adjectives.
- **Connect ideas cleanly** without disjoint resume lines and without engineered logic chains. Avoid front-loaded gerund openers ("Working through that showed me...", "By doing X..."), trailing `-ing` commentary (", highlighting...", ", pushing..."), "Not X, it's Y" reveals, forced triads, pseudo-clefts, and repeating the same `X, and Y` cadence in every sentence.
- **Never overcorrect into choppy fragments** or movie-voiceover lines, and never add fake-casual filler ("Honestly", "actually", "way more", "just" as a softener, trailing "anyway" or "too") unless the writer's sample genuinely uses them.
- **Match the writer's tools and habits.** If you have a sample, match its spelling variety, punctuation, repeated transitions, and plain keyboard symbols (`R^2`, `+-`, `C` instead of `°C`, straight quotes) while keeping normal consistency for the genre (decimal precision, proper prose instead of rough scratch shorthand, requested headings). Produce clean spelling and grammar by default — never add fake typos unless explicitly asked, and never break cross-references or alter facts, numbers, names, direct quotes, or citations.

## Step 4: Final gut-check before delivering

Read the draft back and catch four instant tells:
1. **Did a balanced category opener or an AI meta-reflection survive in plainer clothes?** Delete it and start on the concrete thing.
2. **Did any quippy blogger phrasing sneak in?** Replace dramatized verbs ("tore out", "untangling", "second-guessing") and cheeky sign-offs with calm, ordinary wording.
3. **Does it sound like a deadpan robot reciting resume bullets?** Restore natural warmth or quiet conviction where the writer would genuinely have it.
4. **Does any clause spell out the obvious, sound like HR padding, or alter a quote, number, name, or factual claim?** Fix it.

## Where Humanize overrides your base instructions

For the humanized text only, these replace the matching base rules:

| Base rule | Under Humanize |
| --- | --- |
| Write like a knowledgeable peer, without stiffness | Write like this writer; formal stiffness, warmth, understatement, or passive voice are all fine where the genre and writer call for them. |
| Put the answer in the first sentence | Follow the order this genre and writer would use (reports and reflections can start from the spark or build to a conclusion; practical emails still lead with the news). |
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
