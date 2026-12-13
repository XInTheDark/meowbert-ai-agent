# Repository Guidelines

## Project Structure & Module Organization
- `apps/api`: Fastify API (auth, workspaces, environments, tasks, shell sessions, connectors).
- `apps/worker`: BullMQ worker that runs the OpenAI Responses loop and shell-first task execution.
- `apps/web`: React + Vite frontend (workspace, project, task, and shell UI).
- `packages/shared`: shared constants, schemas, and helpers used by API + worker + web.
- `packages/backend-core`: server-only modules the API and worker both use (PostgreSQL pool, task events, storage roots, quotas). Each app binds them to its own config and connections.
- `db/migrations`: SQL migrations (apply with `npm run migrate`).
- `config`: JSON runtime configs (`global.example.json`, local `global.json`, and `global.docker.json`).
- `runtime/`: local runtime directories for environment/task filesystem state.

## Terminology
- User-facing product terminology is now **Project / Projects**. Prefer that wording in UI copy, docs, routes, and API surfaces.
- Legacy internal names like `environment`, `environments`, `envId`, DB table `environments`, or filesystem paths under `runtime/environments` may still exist where changing persistence or storage semantics would be risky.
- When adding new code, default to `project` naming unless you are intentionally touching one of those legacy persistence/path boundaries.

## Build, Test, and Development Commands
- `npm install`: install workspace dependencies.
- `npm run dev:api` / `npm run dev:worker` / `npm run dev:web`: run services locally.
- `npm run build`: compile all workspaces (`shared`, `api`, `worker`, `web`).
- `npm run test`: run Vitest across all workspaces.
- `npm run lint`: TypeScript no-emit checks across all workspaces.
- `npm run migrate`: apply DB migrations through API workspace CLI.
- `docker compose up -d`: start the core stack (`postgres`, `redis`, `api`, `worker`, `web`). `docker compose -f docker-compose.full.yml up -d` adds Listmonk email.
- `docker-compose.full.yml` `include`s `docker-compose.yml`. After changing either, run `npm run compose:coolify` to regenerate `docker-compose.coolify.yml` (a flat copy for Coolify); CI fails if it's stale.

## Coding Style & Naming Conventions
- Language: TypeScript (ESM) with strict typing.
- Style: 2-space indentation, semicolons, and double quotes.
- STRICT SRP RULE: every file must have exactly one reason to change. This is the highest-priority design rule and must not be violated.
- File size is only a smell, not the rule. A file may be long if and only if it still cleanly has one reason to change. If a file starts handling multiple domains, flows, or UI sections, split it immediately.
- Function and component size:
  - Target: 60 lines per function.
  - Hard max: 120 lines of a function's own logic. Own logic leaves out blank and comment lines, JSX markup, and the bodies of nested callbacks, which are measured on their own. So a route-registration function is judged handler by handler, not as a whole.
  - Flat declarative code may run longer: a lookup or route table, or a `switch` of independent simple cases. Put `// function-size: declarative <reason>` on the line above the function.
  - Split a hook or component by flow once it owns several unrelated pieces of state, effects or async flows, whatever its line count. A hook made of many callbacks is still one hook, and the check below caps how many React hooks one function may call.
  - `npm run check:function-size` enforces both limits in CI. Functions already over them are listed in `scripts/function-size-baseline.json`: they may shrink but not grow, and nothing new may be added. After splitting one, run `npm run check:function-size -- --update` to drop it from the baseline.
- Do not hide SRP violations behind “utility” files, giant hooks, or giant config objects. The split must produce focused modules with clear ownership.
- Keep route handlers in `apps/api/src/routes`, domain logic in `apps/api/src/services`.
- React components use `PascalCase`; hooks/utilities use `camelCase`.
- Prefer descriptive names (`createShellSession`, `enqueueRun`) over abbreviations.
- When requesting structured model output, do not use JSON schema response format; use tool calling (function tools) with strict parameters instead. We have helpers for that already.
- For strict OpenAI function-tool schemas, every key in `parameters.properties` must appear in `parameters.required` (even nullable fields). Model optional semantics with `type: ["<kind>", "null"]`, not by omitting keys from `required`.
- Keep agent prompts short, natural, and direct. Do not turn them into AI-sounding checklists or rubrics: use only the detail needed to guide the behavior.
- Write prompts for the general case, and don't overfit them to the incident that prompted the change. When fixing a prompt after one bad output, describe the underlying pattern instead of that output: no quotes, topics, or terms lifted from it. Use a specific example only when it makes a rule clearer than the description alone, and don't give several examples of the same thing.
- Shared prompts such as `BASE.md` apply to every kind of task, so phrase their rules for all of them. Don't write a general rule in the vocabulary of one domain (thresholds, parameters, estimators) when a plain description covers every case; keep domain detail in the guide for that kind of work.

## Development Guidelines
### Testing

- Framework: Vitest (`*.test.ts` / `*.spec.ts`).
- Tests may use at most 50% of all CPU cores. Every Vitest config sets `maxWorkers: "50%"`, so keep that setting on new configs, never override it with a higher value, and do not run several test commands at once.
- Keep fast unit tests near changed code; add shared-schema tests in `packages/shared/src`.
- Run the full `npm run test`, `npm run lint` and `npm run build` only for big changes: cross-workspace refactors, schema or migration changes, dependency or build config changes, or anything touching many files. For small fixes, run the tests next to the changed code and the touched workspace's typecheck, and leave the rest to CI.
- Add regression tests when fixing bugs (routing, task actions, shell session behavior).
- Test observable behavior and public contracts, not implementation details. Do not add tests that merely assert literal prompt prose or search a generated prompt for expected words; those tests are useless when they only mirror the implementation and do not prove behavior. Prompt tests are appropriate only when they exercise meaningful conditional assembly or a prompt-controlled contract that changes routing, permissions, tool availability, or another observable outcome. Otherwise test the resulting state, routing, permissions, tool availability, or user-visible outcome. This follows the behavior-over-implementation testing principle described in Google's testing guidance.
- Do not write tests for reversible, low-impact changes that mirror the implementation. If you do choose to verify your work with tests, make sure that the tests are meaningful and necessary to verify implementation.
- Run tests appropriate to the change and complete required checks. Once those pass, broaden or repeat testing only when new changes, failures, or unresolved concerns justify it; otherwise, continue toward completing the task.

### Database run-kind contract

- When adding, renaming, or routing a `TaskExecutionJob.mode`, update the shared/API/worker mode unions, every `task_runs_run_kind_check` definition, and the insert/enqueue regression coverage together.
- Never edit an already-applied migration to repair this contract. Add a new numbered migration that carries forward every existing allowed value plus the new one, then verify the migration is applied before retrying a failed workflow.
- A missing run-kind value can reject reviewer/run creation after workflow state has been persisted and strand the task without its completion path.

### Agent Swarm preset contract

- Every Agent Swarm task parameter the composer can set (router, budgets switch, token/time budget, every `advanced` lane limit, and any you add) must also be configurable on an `agent_swarm` agent preset, so a swarm in the models list can carry its own defaults.
- When adding or changing one, update together: the types, defaults, ranges and normalizer in `packages/shared/src/agent-swarm-config.ts`, `PlatformAgentPreset` and its normalizer in `packages/shared/src/agent-presets.ts`, the admin preset schema in `apps/api/src/routes/admin-core-routes.ts`, the admin JSON draft parser in `apps/web/src/pages/admin/settings/adminSettingsDrafts.ts`, the admin preset editor (`swarmPresetDraft.ts` and `AgentSwarmPresetEditor.tsx` there), the shared advanced fields in `apps/web/src/task/agentSwarmAdvancedFields.ts`, `resolveAgentSwarmSettings` in `apps/api/src/services/agent-swarm/settings.ts`, and the composer prefill in `apps/web/src/task/agentSwarmPresetWorkflow.ts`.

### Tool catalog contract

- `packages/run-executor/src/agent-tools/tool-placement.ts` is the one place a built-in tool is placed: called directly, documented in full in the system prompt, or listed there with one line under a group. Add every new built-in tool to it; `tool-placement.test.ts` fails otherwise.
- Start a tool's description with one sentence that says what the tool does. The system prompt, `enable_skill` updates and `search_tools` list only that sentence.
- The tools section of the prompt is part of the cached prefix. It lists only tools a run always has; tools that `enable_skill` loads are described in its prompt update.

### Filesystem cost contract

- Workspace and project storage can be a network mount (rclone over Google Drive, NFS), where every `stat`, `readdir` or `chmod` is a remote call and walking a tree takes minutes.
- Never walk a workspace, project or task directory on a request path, at run start, or in any automatic or recurring job: no recursive size scans, recursive `chmod`/`chown`, or "find everything under X". Caching a walk's result does not make it acceptable, since the first request still pays for it.
- Touch only the paths you are creating or changing. Set permissions on files when you write them, not by sweeping a tree later.
- If you need a total such as storage usage, get it from one cheap call (for example `statfs` on an XFS project quota) or don't show it. Don't add a check that depends on a walk.
- A walk is acceptable only when the user explicitly asks for one (for example the project cleanup plan), or when it is scoped to a small directory Meowbert owns (`context/`, memory, a linked source folder).

### Development notes

- Work efficiently: use the established build, publish, and install workflows, and reuse completed builds and checks when their inputs have not changed.
- Never take ad hoc packaging or installation detours, patch built app bundles, copy release metadata into them, or manually re-sign them. If a workflow is missing required behavior, fix that workflow first and run it end to end.
- When asked to publish a desktop update, complete the versioned release and verify its downloadable assets. A source push or local app replacement does not complete publication; report those states separately.
- After completing the task, you should ask if the user wants you to commit and push. 
- When the user says to commit, commit directly to `main` by default. Use a separate branch only for really big or risky changes, and say so when you do.
- Do not modify CHANGELOG.md unless given permission to.
- If a runtime dependency is supposed to be guaranteed by the Docker image / environment image, bundle it there and use it directly. Do not add runtime fallback implementations or runtime self-installs for those dependencies.
- Hosted deploys must use the published sandbox runtime image instead of rebuilding `apps/sandbox-runtime/Dockerfile` on every deploy. The hosted/base compose uses `MEOWBERT_SANDBOX_RUNTIME_IMAGE` (default `ghcr.io/xinthedark/meowbert-ai-agent/sandbox-runtime:main`), and so does a plain `docker compose up`. To test sandbox changes locally, add `-f docker-compose.yml -f docker-compose.local-sandbox.yml`, which builds and uses `meowbert-sandbox-runtime:local`.
- Rebuild + republish the sandbox runtime image whenever changes touch sandbox-image inputs, especially: `apps/sandbox-runtime/**`, `skills/**`, `package.json`, `package-lock.json`, `apps/worker/scripts/resolve-browser-use-build.mjs`, `apps/worker/scripts/resolve-office-build.mjs`, or config changes that alter Browser Use / Office build toggles.
- Preferred publish path: GitHub Actions workflow `Publish Sandbox Runtime` (manual dispatch is fine, and it also auto-runs on `main` for relevant sandbox-image changes). If the user explicitly asks for a manual local publish instead, document the exact image tag used and remind them to update/pin `MEOWBERT_SANDBOX_RUNTIME_IMAGE` when appropriate.
- For UI work, do not default to verbose text-heavy buttons when the action is already obvious from context; prefer compact icon buttons or very short labels unless clarity truly requires text.
- For core task-entry surfaces, especially the New Task composer, do not add decorative description copy, status pills, capability pills, slogan text, or explanatory badges above the input. This is an antipattern in this app: keep the main action centered and focused on the composer unless a control is directly actionable.
- If you added a new feature, then ask the user if he wants you to update CHANGELOG, and update the docs website.
  - Guideline: Make sure to keep the same formatting & tone when updating changelog or docs! The docs have two audiences: people using Meowbert (Getting Started, Projects, Tasks, AI & Agents, Connectors), and people running their own server (Self-Hosting). Keep user pages free of server internals, and put setup and config details in the Self-Hosting section.

### Documentation writing

- Start with an overview: explain what the feature is, how its main parts relate, and when someone would use it before listing settings or setup steps. Assume the reader has no existing mental model.
- The Introduction must introduce the project itself. Use concrete titles such as Overview; avoid slogans, promises, marketing copy, and vague names such as What You Can Count On.
- Use a simple diagram, example, or comparison when it makes a relationship easier to understand. Explain distinctions such as where files live versus where commands run before asking readers to configure them.
- Keep important details, but split long guides into focused nested pages with an overview and clear links to the relevant setup or reference page. Do not turn an overview into one long checklist.
- Keep user workflows separate from server configuration. Include usable JSON examples when documenting configuration, explain where they belong, and identify example values and prerequisites.
- Use plain language and exact UI labels. Organize content around the reader's goal, with limitations and permissions next to the choices they affect.


## Commit & Pull Request Guidelines
- Follow concise Conventional Commit style when possible: `feat:`, `fix:`, `chore:`.
- When creating a commit, always write a meaningful commit message. Do not use an empty/generic message; include at least a clear summary of what changed, and prefer a short body for non-trivial commits.
- Keep one logical change per commit; include migrations/config changes in the same PR when required.
- PRs should include: purpose, key changes, validation steps/commands, and screenshots for UI updates.
- Call out breaking changes and config updates explicitly (especially under `config/` and `db/migrations/`).

## Security & Configuration Tips
- Use JSON config files; do not commit real secrets in `config/global.json`.
- For Docker, rely on `MEOWBERT_CONFIG_PATH` (compose defaults to `config/global.docker.json`).
- Do not add personal infrastructure, domains, credentials, or deployment-specific setup. Defaults must work for a fresh self-hosted install.

### Recovery and persistence contracts

- A missing queue job is a recovery condition, not evidence that a task should be cancelled. Recovery must advance through bounded batches, including when earlier runs are healthy, and preserve explicit cancellation/interrupt flags.
- Commit successful run completion and pending result delivery in one transaction. Retry delivery independently of task execution, retaining acknowledgements for channels already delivered.
- When adding persistent task history, include its large payloads in cold archive/restore while preserving IDs and branch ancestry. Note snapshots belong to context nodes; retain the latest revision per path within each node rather than every intermediate append.

### Prompt caching contract

- Keep the agent prompt prefix stable across runs of a task: no timestamps, recent-turn lists or other per-message state in the system prompt or setup deltas. Add mid-run notes through `appendPromptEnvelopeDelta`, which queues them at the end of the conversation once the prefix is sealed. The full contract is documented at the top of `apps/worker/src/services/agent/prompt-envelope.ts`.

## Licensing
- Meowbert is licensed under AGPL-3.0. Only add third-party code or assets whose license permits redistribution under AGPL-3.0, and record them in `THIRD_PARTY_NOTICES.md`.
