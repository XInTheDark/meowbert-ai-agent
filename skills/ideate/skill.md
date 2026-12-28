# Ideate

Use this when the user asks to brainstorm, ideate, or suggest high-impact directions on an open-ended problem. Skip it for narrow factual questions, routine troubleshooting, or work where the solution path is already clear.

Standard brainstorming fails in two ways: listing 10 unexamined pitches that break the moment the user probes one, and converging on safe, first-page clichés. This workflow separates fact-gathering, wide divergence, and adversarial falsification so only concrete, non-obvious ideas that hold up under scrutiny reach the user.

In Agent Swarm, use `diverge` and fresh `split` lanes as below. Outside Agent Swarm (when swarm tools are not available), run the same 5-step sequence directly in one agent—see [Outside Agent Swarm](#outside-agent-swarm).

## Judge depth from budget and intent

Scale the process to the configured swarm budget (time or tokens) and what the user asked for. Remember that Agent Swarm's automatic final check (`autoCheck`) runs after your final reply when enabled, so reserve enough time and budget for both falsification and the final check; never spend the whole budget generating unchecked candidates.

- **Light** (tight time budget such as 10 minutes or less, tight token cap, or the user asked for a quick pass): short grounding (inline in `question` is fine instead of writing a file), one `diverge` of 2 directed lanes (+1 auto-added undirected = 3 total) with brief recon, then one fresh falsifier lane (or inline adversarial falsification yourself if time or budget is nearly spent), and deliver 2–3 survivors with no mutation round.
- **Balanced** (default when no budget is set): full grounding and obvious-layer brief, orthogonal `diverge` of 3 directed lanes (+1 undirected = 4 total, which fits even at `spawnEffort: 1`, or 4 directed + 1 undirected = 5 total when the active fan-out cap allows it), 1–2 fresh falsifier lanes, at most one targeted mutation or combination round if the highest-upside seeds need a surgical fix, then deliver 2–4 survivors.
- **Deep** (generous budget such as 25+ minutes, high stakes, or the user asked to go deep): thorough grounding and prior-art checks, cross-model `diverge` of 3–4 directed lanes (+1 undirected, staying within the active fan-out cap), per-candidate falsification with real verification checks, and one full mutation/combination and re-check round before selection.

## 1. Ground before ideating

Before proposing any solutions, inspect the actual situation: read relevant conversation history, workspace files, constraints, and existing attempts.

If the goal or what counts as high impact is genuinely missing and cannot be inferred from context, ask 2–3 sharp constraint-narrowing questions **now**, before running prior-art checks, writing a brief, or launching lanes—unless the user explicitly asked for ideas right away.

Next, run brief web or prior-art checks when external context matters, and write a short factual `brief.md` in your task directory (or put a compact brief directly in `question` during a Light pass) covering:
- The real objective and what would actually count as high impact here.
- Concrete constraints, anomalies, resources, or friction points on the ground.
- The **obvious layer**: 5–8 default answers anyone in this space would suggest first (including thinly disguised rewordings to avoid).

Do not brainstorm candidate ideas in your own turn before calling `diverge`.

## 2. Diverge across orthogonal search spaces

Call `diverge` with 2–4 directed lanes depending on your depth tier, staying within the active `maxLanesPerParent` cap (`diverge` automatically adds an undirected lane that counts toward the cap, keeping a clean, simple winner in contention so you do not overcorrect into contrived cleverness; at `spawnEffort: 1` with default settings, the cap is 4 total lanes).

Steer each directed lane with a structural operator that shifts *where* it searches rather than a cosmetic persona. Default operators for technical, product, and strategy problems:
- **Subtraction or inversion**: solve the problem by removing a step, feature, or assumption—or name what guarantees failure and invert the strongest lever.
- **Upstream or downstream reframe**: treat the stated problem as a symptom and find a lever one layer earlier or later that changes the problem itself.
- **Extreme constraint**: design for a 10x tighter resource, scope, or time limit—or 10x larger ambition—and keep the mechanism that emerges.
- **Outside-domain mechanism**: borrow a concrete working mechanism from an unrelated field and map how it literally operates here, not as a loose metaphor.

For creative, writing, naming, or communication tasks, adapt the operators to the domain (such as shifting audience, medium, stakes, or temporal frame) rather than forcing systems framing onto creative work.

Use these execution rules when launching `diverge`:
- **Pass full resolved paths for task files**: every lane runs in its own `$TASK_DIR` (`<swarm root>/lanes/<lane id>`), not yours. Whenever you point fresh lanes to `brief.md` or other files in your task directory, put their **full resolved paths** (expanded from `$TASK_DIR`) in `question`, never bare filenames like `brief.md`.
- **Keep `question` neutral so the undirected lane stays a true baseline**: `diverge` sends `question` verbatim to every lane, including the auto-added undirected lane. Put the problem, full file paths, bounded-recon instruction, and required candidate format in `question`, and put the structural operator plus the push past the obvious layer inside each directed lane's `direction`. Leave the undirected lane free to propose or defend an obvious option when a specific concrete execution twist beats exotic alternatives.
- **Default all `diverge` lanes to `context: "fresh"`** once `brief.md` holds the needed context. The auto-added undirected lane only starts fresh when every requested lane is fresh; mixing `fork` and `fresh` leaves the undirected lane forked on your grounding turn, and fresh-only runtimes reject `context: "fork"`. Only fork all lanes when critical conversation context truly cannot fit into `brief.md` and the runtime supports forking.
- **Keep generator recon brief**: tell generator lanes to focus on formulating concrete mechanisms rather than deep verification rabbit holes. Under an explicit token budget, the first `diverge` call receives the entire remaining non-reserve pool, so deep verification belongs in Step 3.
- **Spread across models when a router is available**: when a model router exposes multiple models or reasoning efforts, spread lanes across different model families to break single-model mode collapse, and use lower or medium reasoning effort on some generator lanes so early self-censorship does not prune rough, non-obvious seeds.
- **Require 2–3 concrete mechanisms per lane**, not a long wishlist. Every candidate must specify: the literal mechanism (what changes or happens), the core bet behind its disproportionate upside, and the exact point where it is most likely to break.

## 3. Falsify in a fresh context

When `diverge` returns its anonymized pool, deduplicate down to the 4–6 genuinely distinct mechanisms and write them to a plain, hype-stripped `candidates.md` in your task directory (premise, mechanism, core bet, weakest point—no lane labels or sales framing).

Spawn 1–2 adversarial falsifier lanes using `split` with `context: "fresh"` (and high reasoning effort or a strong analytical model when a router allows it). Pass the **full resolved paths** to `brief.md` and `candidates.md` in `direction` (or pass `candidates.md` via `spine_path` and the full path to `brief.md` in `direction`).

Direct the falsifier lanes to try to break every candidate:
- **Force concreteness**: check real files, constraints, prior art, or rough numbers with tools whenever reality is checkable; for non-technical or creative work, instantiate one concrete example, opening, scene, or first move. Kill anything that turns into hand-waving once made specific.
- **Test leverage and originality**: reject marginal busywork, generic advice dressed in nicer wording, and clever-sounding contraptions whose complexity outweighs their payoff.
- **Give a surgical verdict per candidate**:
  - **Kill**: why it fails or lacks leverage, in 1–2 lines.
  - **Mutate**: explicitly name both the **non-obvious core worth preserving** and the **specific breaking flaw** that must be fixed.
  - **Survives**: why it held up under attack and what real trade-off or risk remains.

## 4. Mutate or combine without diluting (optional, at most one round)

If 2–3 genuinely distinct candidates already survived cleanly, skip this round.

If the highest-upside ideas came back **Mutate**, default to a focused **fresh `split` lane** given the full path to `brief.md` plus the falsifier's diagnosis (named core + named breaking flaw) and one hard rule: **fix the named flaw while keeping the named core intact.** Prefer a fresh `split` lane over `resume` so the mutator does not anchor defensively on its original pitch; only `resume` the originating `diverge` lane when it built up expensive local research worth keeping (and pass `extra_tokens` when a token budget is tight).

If two distinct candidates have complementary halves (for example, one lane's framing or trigger paired with another's core mechanism), you may also test a **combined mechanism** in the same round—only when the parts genuinely compose into a sharper bet, never as a compromise blend.

If closing the flaw forces the idea back into something generic or low-impact, kill it instead of watering it down. Check that any surviving mutation or combination actually resolves the flaw before keeping it.

## 5. Select and deliver

If more than 3–4 candidates survive, compare them pairwise on upside, distinctiveness, and survivability under the real constraints—do not assign 1–10 scores. Pick **2–4 genuinely different bets** rather than minor variations of one winner, unless the user explicitly asked for a broad list.

For each recommended direction, state plainly:
- The concrete mechanism (what it looks like in practice, not a slogan).
- Why its payoff is disproportionate in this specific situation.
- The hardest objection you tested against it, and either how the design handles it or the real trade-off it accepts.
- The smallest concrete way to test or start it.

End with a brief **ruled-out** note (3–5 lines) naming the obvious or tempting directions you tested and dropped, with the concrete reason each failed.

## Outside Agent Swarm

When swarm tools are not available, keep the same 5-step sequence in one agent: inspect context and clarify if the goal is missing, note the obvious layer, draft 5–6 concrete mechanisms across at least two domain-appropriate structural lenses plus one clean baseline option, explicitly attack each candidate with real checks or concrete instantiations to kill weak or generic ones (mutating or combining at most once where the non-obvious core survives), and deliver 2–3 battle-tested directions plus a brief ruled-out note.
