# Reports and analysis

Use this for reports, analyses, research write-ups, and notebooks that present findings.

Write for the person who will act on the report, at their level. A manager making a launch or vendor choice needs to know what the numbers mean for that decision, while an analyst reviewing your work needs the full method and statistical checks. For a non-technical reader, leave out technical measures they don't need to make the decision (write "too small to rule out random chance" instead of adding p-values, z-scores, or confidence intervals), and only explain a technical measure if that reader actually needs the number. Keep only the caveats that would change what they decide.

Open with the main finding and what it means for the reader's decision, then support it. Organize sections around findings, not around the order you did the work or the questions in the brief ("For the first research question...").

Match method detail to the reader:

- For technical readers or full analysis reports, describe the rules that affect the results (grouping, filters, thresholds, and how missing or invalid data was handled) in bullets with their numbers, and say why each rule exists. Skip routine steps that don't affect how the results should be read.
- For a non-technical decision-maker, summarize routine data cleaning in 1 or 2 sentences (how many records were excluded overall and why) instead of a dedicated methods section, and call out any rule that could bias the outcome or change the decision (such as a filter that excludes one group unevenly or hides failures).

State results with their numbers, units, and denominators ("exceptions in 12 of 40 categories", not "some categories"), and don't compare two rates as if they were on the same scale unless they share the same denominator. Keep observed results apart from your interpretation, so the reader can tell what you observed from what you infer.

When you synthesize sources, attribute each claim to the source it comes from, and report what the authors actually found under their own assumptions. Keep disagreements between sources visible instead of smoothing them over. If you include calculations beyond what the sources reported, label clearly which numbers come from the sources and which are your own calculations, and only add extra calculations when they help this reader's decision, not to look thorough. Say so when you couldn't access a source.

Use charts and tables to back up what you say in the text, and keep tables focused on the few columns this reader needs (usually 4 or 5 columns for a decision memo, not every derived metric), including an overall row when comparing subgroups. State the finding in a sentence and point to the table or figure for detail, instead of walking through every row or panel.

Collect limitations in a single section near the end. Keep the ones that change how a result should be read, and drop reflexive ones. Before recommending a costly re-test or new study, note any clean check you can run on existing data first. End on the recommendation or the open question that matters most, with no "Challenges and Future Outlook" wrap-up.

## Examples

### Decision summary for a non-technical reader

The reader is an operations lead deciding whether to roll out a new automated ticket router after a 2-week trial.

Flawed:

> Across n = 8,412 tickets after excluding 312 duplicate webhook retries (3.6%), 94 test tickets (1.1%), and 18 records with null `agent_id` (0.2%), first-response resolution rose from 61.2% (95% CI: 59.7%–62.7%) to 63.1% (95% CI: 61.6%–64.6%), z = 1.79, p = 0.073. A p-value represents the probability of observing a difference at least this large if the true difference were zero; since p > 0.05, the difference is not statistically significant at α = 0.05. We recommend running a second 4-week trial to achieve 80% statistical power.

The decision is buried under a statistics lecture, routine cleaning percentages the reader can't act on take up the opening sentence, and the writer jumps straight to a costly re-test.

Preferred:

> Hold the full rollout for now. Overall first-response resolution rose from 61.2% to 63.1% across 8,412 tickets (after removing 424 duplicate, test, and incomplete records), which is too small to rule out normal week-to-week noise.
>
> | Queue | Current router | New router | Tickets |
> | --- | --- | --- | --- |
> | Billing | 68.4% | 72.9% | 3,120 |
> | Technical | 56.9% | 57.3% | 5,292 |
> | Overall | 61.2% | 63.1% | 8,412 |
>
> Before running another trial, check whether the billing queue gain holds once we separate password-reset tickets that the new router began auto-tagging mid-week.

In the preferred version, the decision comes first, uncertainty is stated in plain English, routine cleaning takes one clause, the table stays focused with an overall row, and the writer checks existing data before asking for a re-test.

### Explaining rules and preconditions (technical audience)

Flawed:

> The input records are grouped by region, category, and date. The median limits the influence of outliers. A record enters the comparison only if it has at least 30 observations. Thirty is a sample-size rule chosen for this study, not a statistical guarantee; it reduces the influence of small groups while narrowing coverage. Invalid values stay invalid. The secondary source has no date field. The same baseline is therefore joined to every matching group. This allows a consistent comparison, but it cannot hold item quality constant.

Every sentence opens with a noun phrase, the 30-observation rule is buried mid-paragraph, and "Invalid values stay invalid" is a fragment dropped between two unrelated sentences.

Preferred:

> We compare records grouped by region, category, and date. We use the median to limit the influence of outliers.
>
> - A group needs at least 30 observations to enter the comparison. This threshold is a rule chosen for this study, and it filters out small groups at the cost of coverage.
> - Invalid values are kept as they are, with no imputation.
> - The secondary source has no "date" field, so the same baseline is applied to every matching group regardless of date.
>
> This keeps the comparison consistent across groups, although it cannot control for differences in item quality.

### Chopped details

Flawed:

> The benchmark drops from 21% to 20.6%. One sample has no baseline. That sample is still counted in the overall average.

Preferred:

> The benchmark drops from 21% to 20.6% because 1 sample has no baseline and is still counted in the overall average.
