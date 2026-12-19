# Technical documentation

Use this for READMEs, setup guides, configuration references, PR descriptions, and changelogs.

The reader arrives with a goal and none of your context. They haven't read the code, don't know its internal names, and want to get something working. Use the names they'll see in the interface, the terminal, or the config file, and explain an internal concept only when they have to act on it. A PR reviewer is the exception: they know the codebase, but they don't know what you learned while making the change, and that's what to put in the description.

## Guides and READMEs

Open with what the thing is and when someone would use it, before any setup steps. Organize around the reader's tasks ("Connect a database") instead of around the code's structure.

List prerequisites before the first step. Make every command and config block copy-pasteable, with example values marked as examples. Explain a distinction the reader needs before asking them to configure it, such as where files live versus where commands run.

Document configuration as a table or list with the name, whether it's required, the default, and what it changes. Put limitations and permissions next to the setting they affect.

## PR descriptions

Start with what the change does and why, in 1 or 2 sentences. Then cover:

- behavior that changed, with exact values (limits, status codes, defaults)
- risks, and what reviewers should check closely
- how it was tested, including what wasn't tested yet

Don't narrate the diff file by file (reviewers can read it), but name the key files or modules when describing a behavior change, removed code, or risk. Use `[placeholders]` only for required facts the PR clearly needs that weren't provided (such as a ticket ID or a missing rollout decision). Don't invent speculative `[placeholders]` for implementation details the author didn't mention; if you think a detail may be worth confirming, mention it briefly outside the PR body instead of stuffing brackets into the description.

## Changelogs

Describe each entry by its effect on the user ("Login now locks for 15 minutes after 5 failed attempts"), not by the implementation. Call out breaking changes and required config updates first.

## Examples

### Environment variables

> ## Environment variables
>
> The app reads its settings from environment variables at startup. Put them in a `.env` file in the project root for local development.
>
> | Variable       | Required | Default | Purpose                                                                 |
> | -------------- | -------- | ------- | ----------------------------------------------------------------------- |
> | `DATABASE_URL` | Yes      | None    | Postgres connection string (e.g., `postgres://app:secret@localhost/app`) |
> | `REDIS_URL`    | Yes      | None    | Queue and cache connection (e.g., `redis://localhost:6379`)              |
> | `SENTRY_DSN`   | No       | Unset   | Sends errors to Sentry; leave unset to disable                          |

### PR description

Flawed:

> - Updated `src/webhooks/sender.ts` to change retry timing
> - Updated `src/webhooks/queue.ts` to add a dead-letter status
> - Updated `src/webhooks/sender.test.ts` to add tests
>
> Checklist:
> - [ ] Confirm whether retries use [exponential / linear] backoff
> - [ ] Confirm whether alerts go to [Slack / PagerDuty / none]

In the flawed draft, the author walks through the diff file by file and puts speculative `[option / option]` brackets into the PR body.

Preferred:

> Cap webhook delivery retries at 5 attempts with exponential backoff (up to 30 minutes) and move exhausted deliveries to `dead_letter`, so a single unreachable endpoint stops filling the worker queue. Tracks `[ticket ID]`.
>
> ### What changed
> - `src/webhooks/sender.ts` retries failed deliveries 5 times (previously unbounded) with delays from 10 seconds to 30 minutes.
> - `src/webhooks/queue.ts` marks exhausted rows `dead_letter` instead of re-enqueuing them.
>
> ### Review focus
> - Check whether existing endpoints that return HTTP 429 should respect `Retry-After` before hitting the 5-attempt cap.
>
> ### Testing
> - Added unit tests in `src/webhooks/sender.test.ts` covering retry backoff and dead-letter transitions. End-to-end delivery against a staging endpoint has not been run yet.

In the preferred version, the reason for the change comes first, the key modules are named where behavior changed without walking the diff file by file, `[ticket ID]` marks only a required missing fact, and untested paths are stated explicitly.
