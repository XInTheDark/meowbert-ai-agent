# Ideate

Use this when the user asks to brainstorm, ideate, or suggest high-impact directions on an open-ended problem. Skip it for narrow factual questions, routine troubleshooting, or work where the solution path is already clear.

Standard brainstorming fails in two ways: listing 10 unexamined pitches that break the moment the user probes one, and converging on safe, first-page clichés. This workflow separates fact-gathering, wide divergence, and adversarial falsification so only concrete, non-obvious ideas that hold up under scrutiny reach the user.

## Judge depth from budget and intent

Scale the process to the configured swarm budget (time or tokens) and what the user asked for:

- **Light** (tight time budget such as 10 minutes or less, tight token cap, or the user asked for a quick pass): short grounding, one `diverge` of 2–3 lanes, one fresh falsifier lane, then deliver 2–3 survivors with no mutation round.
- **Balanced** (default when no budget is set): full grounding and obvious-layer brief, orthogonal `diverge` of 3–4 lanes, 1–2 fresh falsifier lanes, at most one targeted mutation round if the highest-upside seeds need a surgical fix, then deliver 2–4 survivors.
- **Deep** (generous budget such as 25+ minutes, high stakes, or the user asked to go deep): thorough grounding and prior-art checks, cross-model `diverge`, per-candidate falsification with real verification checks, and one full mutation and re-check round before selection.

Leave enough budget to falsify and synthesize cleanly; never spend the entire budget generating unchecked candidates.

## 1. Ground before ideating

Before proposing any solutions, inspect the actual situation: read relevant conversation history, workspace files, constraints, and existing attempts, and run brief web or prior-art checks when external context matters.

Write a short factual `brief.md` in your task directory covering:
- The real objective and what would actually count as high impact here.
- Concrete constraints, anomalies, resources, or friction points on the ground.
- The **obvious layer**: 5–8 default answers anyone in this space would suggest first.

Do not brainstorm candidate ideas in your own turn before calling `diverge`, or forked lanes will anchor on your early framing.

If the goal or what counts as high impact is genuinely missing and cannot be inferred from context, ask 2–3 sharp constraint-narrowing questions before launching lanes—unless the user explicitly asked for ideas right away.

## 2. Diverge across orthogonal search spaces

Call `diverge` with 3–4 directed lanes (the tool automatically includes an undirected lane as well, which keeps a clean, simple winner in contention so you do not overcorrect into contrived cleverness).

Steer each directed lane with a structural operator that shifts *where* it searches rather than a cosmetic persona:
- **Subtraction or inversion**: solve the problem by removing a step, feature, or assumption—or name what guarantees failure and invert the strongest lever.
- **Upstream or downstream reframe**: treat the stated problem as a symptom and find a lever one layer earlier or later that changes the problem itself.
- **Extreme constraint**: design for a 10x tighter resource, scope, or time limit—or 10x larger ambition—and keep the mechanism that emerges.
- **Outside-domain mechanism**: borrow a concrete working mechanism from an unrelated field and map how it literally operates here, not as a loose metaphor.

Use these execution rules when launching `diverge`:
- Pass `context: "fresh"` on lanes that should think without carrying your conversation history, and point them to `brief.md` (and any other key files) inside `question`. Keep forked context when lanes need detailed conversation context.
- When a model router exposes multiple models or reasoning efforts, spread lanes across different model families to break single-model mode collapse, and use lower or medium reasoning effort on some generator lanes so early self-censorship does not prune rough, non-obvious seeds.
- Require each lane to push past the obvious layer and submit **2–3 concrete mechanisms** rather than a long wishlist. Every candidate must specify: the literal mechanism (what changes or happens), the core bet behind its disproportionate upside, and the exact point where it is most likely to break.

## 3. Falsify in a fresh context

When `diverge` returns its anonymized pool, deduplicate down to the 4–6 genuinely distinct mechanisms and write them to a plain, hype-stripped `candidates.md` (premise, mechanism, core bet, weakest point—no lane labels or sales framing).

Spawn 1–2 adversarial falsifier lanes using `split` with `context: "fresh"` (and high reasoning effort or a strong analytical model when a router allows it), pointing them to `brief.md` and `candidates.md`.

Direct the falsifier lanes to try to break every candidate:
- **Force concreteness**: check real files, constraints, prior art, or rough numbers with tools whenever reality is checkable; for non-technical or creative work, instantiate one concrete example, opening, scene, or first move. Kill anything that turns into hand-waving once made specific.
- **Test leverage and originality**: reject marginal busywork, generic advice dressed in nicer wording, and clever-sounding contraptions whose complexity outweighs their payoff.
- **Give a surgical verdict per candidate**:
  - **Kill**: why it fails or lacks leverage, in 1–2 lines.
  - **Mutate**: explicitly name both the **non-obvious core worth preserving** and the **specific breaking flaw** that must be fixed.
  - **Survives**: why it held up under attack and what real trade-off or risk remains.

## 4. Mutate without diluting (optional, at most one round)

If 2–3 genuinely distinct candidates already survived cleanly, skip mutation.

If the highest-upside ideas came back **Mutate**, `resume` the originating lane (or run a focused `split` lane) with the falsifier's diagnosis and one hard rule: **fix the named flaw while keeping the named core intact.** If closing the flaw forces the idea back into something generic or low-impact, kill it instead of watering it down. Check that any surviving mutation actually resolves the flaw before keeping it.

## 5. Select and deliver

If more than 3–4 candidates survive, compare them pairwise on upside, distinctiveness, and survivability under the real constraints—do not assign 1–10 scores. Pick **2–4 genuinely different bets** rather than minor variations of one winner, unless the user explicitly asked for a broad list.

For each recommended direction, state plainly:
- The concrete mechanism (what it looks like in practice, not a slogan).
- Why its payoff is disproportionate in this specific situation.
- The hardest objection you tested against it, and either how the design handles it or the real trade-off it accepts.
- The smallest concrete way to test or start it.

End with a brief **ruled-out** note (3–5 lines) naming the obvious or tempting directions you tested and dropped, with the concrete reason each failed.

## Outside Agent Swarm

When swarm tools are not available, keep the same sequence in one agent: ground in real facts and note the obvious layer, draft 5–6 concrete mechanisms across at least two distinct structural lenses, explicitly attack each candidate to kill weak or generic ones (mutating only where the non-obvious core survives), and deliver 2–3 battle-tested directions plus a brief ruled-out note.
