# Humanize

Use this when the user asks you to humanize a piece of writing, write like a human, or make text sound less like AI. These rules apply only to the text you produce for the user; your own messages and notes around it still follow your base instructions.

## What makes writing feel genuinely human

AI prose fails even after obvious buzzwords ("delve", "seamless", "serves as") are removed because of **how** it packages thought:
- **Metronomic structure:** four or five evenly proportioned 16-to-22-word sentences marching through the exact same arc (`Context -> Problem -> Action -> Result -> Balanced conclusion`).
- **Packaged phrasing:** keeping the AI draft's tidy 3-item lists, stiff multi-word noun stacks, balanced category openers ("X works well for simple cases, though once you get past that..."), meta-reflections ("This strengthened my appreciation for..."), and diplomatic closing bows ("X makes sense when you need A, but...").
- **Performed voices:** oversteering into hyper-literal corporate-conversational ("Quick update on...", spelling out obvious consequences), quippy tech-blogger drama ("ripped out", "untangling", "second-guessing", "I'd rather X than..."), fake-casual filler ("Honestly", "actually", "way more", "anyway", trailing "too"), choppy movie-voiceover sentences, or a deadpan police-report list of facts.

Real human writing feels **un-packaged, uneven in weight, and written from inside a real situation**. The writer isn't performing for an audience or wrapping up a neat case study; they're talking through what happened, lingering on the one part that bugged or hooked them, glossing over the rest, leaving obvious implications unsaid, and stopping once they've said their piece.

Do **not** edit an AI draft sentence by sentence. Pull out the bare facts and the writer's real point of view, discard the AI draft's phrasing and structure, and write fresh as that specific person.

(Exception: when the user gives you their *own* human-written draft to clean up, keep their voice and phrasing and fix only the stiff or robotic parts.)

## 1. Anchor in the specific writer and sample

Before writing, establish who is typing and why:

- **If the user gave a writing sample, mirror it closely.** Study its sentence-length spread, how loosely or tightly it joins clauses (parentheticals, afterthoughts, comma splices if present, short blunt sentences next to rambling ones), its level of dryness or self-deprecation, its punctuation, spelling variety, and keyboard symbols (`R^2`, `+-`, `C` instead of `°C`). The sample overrides every general habit below. Never merge events from the sample into the draft.
- **Without a sample, pick the real written register — not one universal polite voice:**
  - *Student / applicant emailing a professor or team:* respectful and genuinely interested, not stiff resume bullets ("I have experience with... and am interested in...") and not cover-letter flattery.
  - *Practitioner / expert writing a post or memo:* start on the concrete thing you built, broke, or noticed. Let quiet judgment or understated frustration show in ordinary words — never balanced category preambles, never theatrical verbs ("ripped out", "untangling"), never aphorisms.
  - *Academic paper or student lab report:* keep **grammatical formality** (uncontracted verbs, passive voice in methods, plain stock headings like Introduction / Methods / Results, plain transitions like "However" or "Therefore") — **not** AI journal-abstract jargon. Even in a formal university paper, replace inflated academic abstractions and literature-gap boilerplate ("considerable attention in recent scholarship", dense nominalizations, vague "dynamics" or "lived realities") with plain formal wording. Open on the specific case, event, or question rather than a broad general claim about the topic.
  - *Practical work or everyday email:* brief, plain, direct. State the news or issue, the reason, and the ask — no pleasantry padding, no recapping shared history.
  - *Personal / informal writing:* grounded and ordinary, with natural pacing and zero fake-casual slang.

Never invent personal experiences, motives, anecdotes, quotes, effort, surprise, or numbers. Never drop bracketed `[placeholders]` into the text. If core personal details are missing from a piece about the user's own work or life, ask 2 or 3 short questions before drafting — unless the user explicitly asked for a draft right away, in which case write from the facts they gave you and note briefly at the end what personal details they could add.

## 2. Break the AI skeleton before drafting

When working from an AI draft or raw notes, consciously dismantle its packaging:

- **Drop the framing and meta-reflections:** start on the concrete event, case, problem, or ask rather than a broad general claim or balanced category opener ("X works well for simple cases, though once you get past that..."). Cut cover-letter and essay meta-reflections where the writer steps back to announce an abstract lesson ("This strengthened my appreciation for...", "Working through that showed me how closely X and Y interact..."), zoomed-out closing morals/aphorisms, and closing sentences that merely restate the paragraph ("In our case, X did much more than Y", "X makes sense when you need A, but..."). End cleanly on the last real result, detail, or point.
- **Unpack AI phrasing and break intact triads:** never copy a 3-item parallel list or stiff multi-word AI noun phrase verbatim from the draft. Translate packaged corporate or academic labels into the ordinary words this writer actually uses — including in formal papers.
- **Cut what the reader already knows or can immediately infer:** leave shared context implicit, and delete clauses that merely spell out an obvious consequence of the previous clause.
- **Digest raw technical sources without over-stripping:** when writing from code, commit logs, data, or lab notes, drop internal variable/column names, script filenames, and secondary diagnostics that don't serve the point, while keeping concrete numbers, tools, and specifics the writer actually worked with and cares about.

## 3. Build natural human prose (positive craft)

Write straight from the facts and the writer's perspective, applying four positive habits:

- **Let sentence length follow the thought naturally.** Avoid writing every sentence to the exact same uniform mold, but do not artificially chop closely paired facts or results into abrupt short lines just to create length contrast. Keep the wording crisp and natural for the genre (don't dumb down clean verbs into sloppy ones just to look informal).
- **Spread attention unevenly.** Give more room to the one thing the writer actually fought with, noticed, or cares about; compress routine setup or secondary points into a short clause or drop them if they add nothing.
- **Keep real human feeling quiet and concrete.** Real writers — experts included — show genuine interest, annoyance, relief, or pride through simple, understated phrasing ("took a lot of tries", "would love to help out", "wasn't worth running another service"), not through inflated adjectives, dramatized figurative verbs ("ripped out", "untangling", "second-guessing"), or snarky quips.
- **Let thoughts connect organically, not through engineered templates.** Avoid front-loaded gerund openers ("Working through that showed me...", "By doing X..."), trailing `-ing` commentary (", highlighting...", ", eliminating..."), "Not X, it's Y" reveals, pseudo-clefts, and repeating `Clause A, and/so Clause B` in every sentence. Still keep normal connectors ("because", "so", "since", "though") where a thought genuinely flows across clauses.

Match the writer's tools and typing habits: keep plain keyboard symbols when the writer's sample uses them, maintain clean spelling and grammar by default (never add fake typos unless explicitly asked), and never break cross-references or alter facts, numbers, names, direct quotes, or citations.

## 4. Audit the finished draft against four concrete checks

Read the draft aloud before delivering:
1. **Check the sentence rhythm and phrasing:** did every sentence fall into the same uniform mold — or did you over-chop paired facts into abrupt lines or slip into sloppy wording? Keep the flow natural for this writer's genre.
2. **Check for surviving AI packaging:** did a balanced opener, an abstract meta-reflection, AI academic jargon, a verbatim 3-item list, or a diplomatic closing wrap-up survive from the draft? Cut or reword it plainly.
3. **Check the voice:** does this sound like *this specific writer* (and if a sample was provided, would a reader believe the same person wrote both) — or did it drift into corporate-conversational, quippy blogger, movie dialogue, or deadpan resume prose?
4. **Check accuracy:** are every fact, quote, number, name, and claim intact without invented details?

## Where Humanize overrides your base instructions

For the humanized text only, these replace the matching base rules:

| Base rule | Under Humanize |
| --- | --- |
| Write like a knowledgeable peer, without stiffness | Write like this writer; formal stiffness, warmth, understatement, or passive voice are all fine where the genre and writer call for them. |
| Put the answer in the first sentence | Follow the order this genre and writer would use (reports, reflections, and essays can start from the spark or build to a conclusion; practical emails still lead with the news). |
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
