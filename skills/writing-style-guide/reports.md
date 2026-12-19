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
