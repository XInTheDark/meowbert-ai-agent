# Architectural & Legacy Surface Retirement Plan (Tier C)

Status: proposed on 2026-12-13. **Requires explicit product sign-off per section before implementation.** Unlike Tier A (dead code) and Tier B (zero-regression deduplication), Tier C retires legacy compatibility paths, simplifies overlapping architectures, and evaluates optional product surfaces for removal.

## Overview

Beyond zero-regression deduplication, the largest remaining opportunities to shrink the codebase and reduce ongoing cognitive/maintenance load sit in four legacy or overlapping areas totaling **~35,000–45,000+ LOC**:

| Workstream | Current footprint | Estimated cut | Primary risk / decision gate |
|---|---:|---:|---|
| **C1 — Retire Context Management v1** | 4,981 LOC across 5 context directories + branches in `loop.ts` (1,111 LOC) | ~2,500–4,000 LOC | In-flight/paused/scheduled tasks still running in v1 mode; bridge/provider compatibility. |
| **C2 — Retire `/environments/*` API aliases & legacy swarm shims** | ~1,500–2,000 LOC across routes, web, desktop, and SQL | ~1,000–2,000 LOC | Older desktop app builds, external bookmarks/webhooks, or historical pre-lane swarm tasks. |
| **C3 — Collapse micro-file over-fragmentation** | 282 TS/TSX files ≤ 25 LOC (4,224 LOC) | ~1,500–2,500 LOC (and ~120–180 fewer files) | Must preserve strict SRP and `check:function-size` limits; do not create catch-all `utils.ts` files. |
| **C4 — Optional connector & cloud-provider sunset audit** | 33,010 LOC (`connectors` 10.5k + `source-file-links` 6.8k + `sources` 6.1k + `admin` web 9.7k) | Variable (up to 15k+ LOC if specific providers are sunset) | Product/user impact if any active workspace relies on a provider slated for removal. |

---

## C1: Retire Context Management v1 & Unify on V2

### Current state

Context handling is currently split across five overlapping subsystems:
- `packages/run-executor/src/context-compaction/` (2,372 LOC, 7 files) — v1 auto-compaction, manual compaction, summary generation, and token estimation.
- `packages/run-executor/src/context-management/` (172 LOC, 1 file) — v1 checkpoint & trim actions.
- `packages/run-executor/src/context-management-v2/` (1,311 LOC, 15 files) — windowed context, notes, call numbering, and v2 tools.
- `apps/worker/src/services/context-management-v2/` (657 LOC, 9 files) — DB persistence and window lifecycle for v2.
- `apps/worker/src/services/context-history-index/` (469 LOC, 5 files) — derived history index.

Because both v1 and v2 remain wired into `packages/run-executor/src/agent/loop.ts` (1,111 LOC), `dispatch.ts`, cold-storage restore (`packages/shared/src/task-history-archive.ts`), and run initialization, every new feature (swarm forking, idle compaction, prompt caching, cold archiving) must maintain dual code paths and tests.

### Prerequisites & decision gates

Before removing v1, confirm:
1. **Default & coverage**: Does every supported model provider (OpenAI Responses, Codex, Anthropic/proxy, AGY ACP, bridge runs) work reliably on Context Management v2?
2. **Existing tasks**: Are there active scheduled, infinite, or paused tasks in production whose persisted `task_context_windows` / v1 state requires a one-time upgrade path?
3. **Cold archive compatibility**: Cold-archived tasks created before v2 must remain readable (browsing conversation history never depends on v1 execution; resuming an ancient v1 task can seed a fresh v2 window from its conversation history!).

### Execution plan (once approved)

1. **Phase C1.1 — Make v2 unconditional for all new and resumed runs**:
   - Add a clean fallback initializer that seeds a v2 window from persisted conversation history when resuming a legacy v1 task (no v1 execution path needed).
   - Remove the v1 feature toggle / per-task `contextManagement.version === "v1"` branch in run preparation.
2. **Phase C1.2 — Delete v1 context modules & simplify `loop.ts`**:
   - Delete `packages/run-executor/src/context-management/`.
   - Prune v1-only compaction/checkpoint orchestration from `packages/run-executor/src/context-compaction/` while retaining shared primitives still used by v2 (`token-estimation.ts`, `emitActualContextUsage`, recovery helpers).
   - Remove `applyPendingContextManagementAction` and v1 fallback branches from `packages/run-executor/src/agent/loop.ts` and `agent-tool-dispatch/dispatch.ts`.
3. **Phase C1.3 — Keep read-only archive compatibility**:
   - Preserve v1 cold-archive *reading* in `packages/shared/src/task-history-archive.ts` so old archived tasks remain browsable without data migration.

### Verification

- Full regression run across `packages/run-executor`, `apps/worker`, and `packages/shared`, explicitly testing: new standard run, resumed legacy task, cold-archived task browse & resume, idle compaction, and swarm lane fork.

---

## C2: Retire Legacy `/environments/*` API Aliases & Pre-Lane Swarm Shims

### Current state

1. **Dual API routes**: `apps/api/src/routes/environments/shared.ts` exports `environmentEntityPaths` (`["/environments/:envId", "/projects/:envId"]`), registering every project endpoint twice across 10 route files (`1,496 LOC`). Similar dual aliases exist in web routing and legacy naming shims.
2. **Legacy Agent Swarm (`is_legacy_swarm`)**: `apps/api/src/services/agent-swarm/legacy.ts`, `detail-routes.ts`, and web UI guards maintain read-only compatibility paths for pre-lane swarm tasks.

### Prerequisites & decision gates

1. **Client version floor**: Confirm the minimum supported `apps/desktop` release uses `/projects/*` exclusively (check `apps/web/src/lib/api/` and `apps/desktop/src/` for any remaining `/environments/` URLs).
2. **External integrations**: Confirm no webhook URLs, docs examples, or CLI scripts depend on `/environments/:envId/*`.
3. **Database check for legacy swarms**: Query production `tasks` to check whether any pre-lane swarm tasks exist and whether users still need the special `is_legacy_swarm` banner (vs. treating them as completed read-only tasks).

### Execution plan (once approved)

1. **Phase C2.1 — Audit & migrate remaining `/environments/` callers**:
   - Update any remaining frontend/desktop/test URLs from `/environments/` to `/projects/`.
   - Optionally add a 1-release deprecation response header (`Deprecation: true`) and access log counter on `/environments/*` to verify zero traffic.
2. **Phase C2.2 — Remove dual route registration & legacy swarm shims**:
   - Collapse `environmentEntityPaths` to `/projects/:envId` only (keeping DB table name `environments` and `runtime/environments` filesystem paths untouched per `AGENTS.md` persistence contract).
   - Retire `apps/api/src/services/agent-swarm/legacy.ts` and corresponding UI branches if zero active legacy swarm tasks require bespoke handling.

---

## C3: Collapse Micro-File Over-Fragmentation (Strict SRP Preserved)

### Current state

Static analysis found **282 non-test TS/TSX files ≤ 25 lines** (totaling 4,224 LOC), plus 15 non-index pure re-export shim files. While small files are completely fine when they represent a true domain boundary, test seam, or lazy chunk boundary, many of these are single-function 8–20 line helper files split out of a cohesive parent module (e.g., `connector-execution-errors.ts` 19 LOC, `connector-task-context.ts` 16 LOC, `connector-agent.ts` 15 LOC, `connector-message-formatting.ts` 8 LOC).

### Rules for merging vs. keeping

- **Keep separate** if the file is:
  - A workspace or subpath export boundary (`packages/shared/package.json` `exports`)
  - A dynamic `import()` / `React.lazy` code-split boundary
  - An independent domain/port interface with multiple implementations or its own focused unit test suite
- **Merge into its owning domain module** if the file is:
  - A single 1–2 function helper imported by only one sibling file in the same directory
  - A pure pass-through re-export shim with zero external callers outside its own workspace
  - Merging keeps the target module single-responsibility and every function strictly under the 60-line target / 120-line hard limit (`npm run check:function-size`).

### Execution plan (once approved)

Execute workspace-by-workspace in small reviewable PRs:
1. `apps/api/src/services/connectors/` and `apps/api/src/routes/`
2. `apps/worker/src/services/` and `packages/run-executor/src/`
3. `apps/web/src/components/` and `apps/web/src/pages/`

Verify `npm run check:function-size`, `npm run lint`, and affected workspace tests after each PR.

---

## C4: Optional Connector & Cloud-Provider Sunset Audit

### Current footprint

Four feature domains account for **33,010 LOC (~12.6% of all non-test source)**:
- `apps/api/src/services/connectors/`: **10,491 LOC** (`email` 3,529, `discord` 2,099, `github` 1,952, `telegram` 1,365, shared 1,546) + `apps/api/src/routes/connectors/` (1,756 LOC) + `apps/web/src/pages/workspace/connectors/`
- `apps/api/src/services/source-file-links/`: **6,782 LOC** (`google-drive` ~1,740, `onedrive` 597, `pcloud` 435, `rclone` 326, core sync/store ~3,680)
- `apps/api/src/services/sources/`: **6,057 LOC** (`providers/` 2,454, `google-workspace` 768, `outlook` ~630, `rclone` ~384, `youtube` 138, core OAuth/attachments ~1,680)
- `apps/web/src/pages/admin/`: **9,680 LOC** (70 files)

### Decision framework (before cutting any provider)

Do **not** remove any connector or cloud source without checking:
1. **Active usage query**: count active rows per provider in `workspace_source_connections`, `source_file_links`, `connector_bindings`, and `connector_threads` over the last 90 days.
2. **Self-hosted expectations**: check `apps/docs/` and `docker-compose.full.yml` (e.g., Listmonk email integration) to ensure documented self-hosted capabilities are either preserved or explicitly deprecated in docs + `CHANGELOG.md`.
3. **Graceful removal checklist** (for any provider approved for sunset):
   - Keep historical DB tables/rows intact or archive read-only metadata via a new numbered migration (never edit applied migrations).
   - Remove provider-specific API routes, OAuth handlers, remote sync adapters, MCP skill directories (`skills/<provider>`), and UI tabs together in one PR.
   - Rebuild `sandbox-runtime` image if a skill under `skills/` is removed, and update docs + `CHANGELOG.md` when authorized.

---

## Recommended Decision Order

1. **Start with Tier B** (`docs/planning/codebase-deduplication.md`) — zero product risk, ~9k–15k LOC removed, and immediate CSS/bundle wins.
2. **Approve C1 (Context Management v1 retirement)** next — highest architectural clarity payoff per line removed, directly simplifies `loop.ts` and future agent work.
3. **Approve C2 (`/environments/*` & legacy swarm)** once desktop release telemetry confirms zero `/environments/*` traffic.
4. **Apply C3 opportunistically** alongside feature work, and revisit **C4** only if product usage data identifies a specific unused connector or provider to sunset.
