# Codebase Deduplication Plan (Tier B)

Status: proposed on 2026-12-13. Follow-on to the Part 1 performance pass and Tier A dead-code sweep. No behavior changes or feature removals; every phase must preserve all existing APIs, UI behavior, and workspace contracts.

## Overview

The repository contains ~263,000 non-test source lines across `apps/web`, `apps/api`, `apps/worker`, `packages/run-executor`, `packages/shared`, `apps/desktop`, and `skills/*`. Static duplication analysis shows **~9,000–15,000 LOC** of structural duplication concentrated in four areas:

1. **B1 — `apps/api` ↔ `apps/worker` backend duplication** (~2,000–3,000 LOC): identical or near-identical PostgreSQL, storage quota, runtime event, task cleanup, and schedule helpers maintained in two places.
2. **B2 — `apps/web` CSS consolidation & route-scoping** (~5,000–9,000 LOC + ~200 KB initial CSS reduction): 22,044 LOC across 30 raw CSS files loaded eagerly on initial paint, with 308 duplicate identical selectors and 170 duplicated declaration blocks.
3. **B3 — Skill servers & cloud-storage provider deduplication** (~2,000–3,000 LOC): copy-pasted MCP server harnesses across `docx-studio`/`pptx-studio` and 4 cloud-drive skills, committed `skills/deep-ai-search/dist/*.js` artifacts, and repeated OAuth/sync scaffolding across 4 remote providers in `apps/api`.
4. **B4 — Duplicated frontend/desktop DTO types & UI surfaces** (~1,000–2,000 LOC): parallel type definitions across `apps/web`, `apps/desktop`, and `packages/shared`, plus near-duplicate connector tabs, code/diagram renderers, and file preview panes.

## Guiding Invariants

- **Strict SRP & function-size limits**: every extracted module has a single owner and passes `npm run check:function-size` without adding entries to `scripts/function-size-baseline.json`.
- **No circular workspace dependencies**: dependency flow remains strictly acyclic (`shared` → `backend-core` / `run-executor` → `api` / `worker` / `desktop`, and `shared` → `web`).
- **Filesystem cost contract**: shared storage helpers must never introduce recursive directory walks on request or run paths.
- **Sandbox image contract**: any change under `skills/**` or `apps/sandbox-runtime/**` requires rebuilding and republishing `ghcr.io/xinthedark/meowbert-ai-agent/sandbox-runtime:main` via the `Publish Sandbox Runtime` workflow (and verifying `apps/worker/src/services/runtime/skills-bundle.test.ts` and desktop host-skill builds).

---

## B1: Deduplicate `apps/api` ↔ `apps/worker` Shared Backend Modules

### Current duplication inventory

| Module pair | Line counts | Measured overlap | Notes |
|---|---:|---:|---|
| `apps/api/src/lib/db.ts` ↔ `apps/worker/src/lib/db.ts` | 80 vs 80 | 100.0% | Identical `pg.Pool`, `queryWithRetry`, `withConnection`, `withTransaction`. |
| `apps/api/src/services/users/resource-limits.ts` ↔ `apps/worker/src/services/agent-db/user-resource-limits.ts` | 102 vs 102 | 100.0% | Identical SQL and limit normalization. |
| `apps/api/src/services/storage/local-xfs-project-quotas.ts` ↔ `apps/worker/src/services/storage/local-xfs-project-quotas.ts` | 176 vs 172 | 97.7% | Same XFS quota wiring with trivial import differences. |
| `apps/api/src/services/runtime/events.ts` ↔ `apps/worker/src/services/runtime/events.ts` | 51 vs 51 | 92.2% | Identical task event insertion and Redis publish envelope. |
| `apps/api/src/services/environments/environment-storage.ts` ↔ `apps/worker/src/services/runtime/environment-storage.ts` | 64 vs 64 | 79.7% | Same environment storage path resolution. |
| `apps/worker/src/services/tasks/task-cancellation.ts` ↔ `apps/worker/src/services/tasks/task-time-limit.ts` | 269 vs 249 | 63.3% | Shared run-abort, dispatch-cancel, and state transition sequence. |
| `apps/api/src/services/tasks/task-cleanup.ts` ↔ `apps/worker/src/services/tasks/task-cleanup.ts` ↔ `packages/shared/src/task-cleanup.ts` | 508 + 315 + 56 | ~39% | Shared deletion SQL and expiration calculation split across 3 files. |
| `apps/api/src/services/admin/runtime-migrations.ts` ↔ `apps/worker/src/services/admin-migrations/runtime-migrations.ts` | 336 vs 409 | ~27% | Shared migration status/state helpers. |
| `apps/api/src/services/tasks/recurring-run-entitlement.ts` ↔ `apps/worker/src/services/task-schedules/recurring-run-entitlement.ts` | 79 vs 301 | ~25% | Shared recurring-run limit checks. |
| `apps/api/src/services/tasks/task-schedule-config.ts` ↔ `apps/worker/src/services/task-schedules/shared.ts` | 130 vs 511 | ~20% | Shared schedule validation & normalization. |

### Target architecture

Create a slim server-only internal workspace package `packages/backend-core` (or server-only subpath exports under `packages/shared` if `pg` is acceptable as an optional peer—prefer `packages/backend-core` so `apps/web` never pulls `pg` or Node-only DB dependencies):

- `packages/backend-core/src/db.ts`: factory `createDatabasePool(connectionString, options)` returning `{ pool, query, queryWithRetry, withConnection, withTransaction }`. Both `apps/api/src/lib/db.ts` and `apps/worker/src/lib/db.ts` shrink to 4-line config-bound instantiations (keeping separate per-process pools and pool sizes!).
- `packages/backend-core/src/user-resource-limits.ts`: parameterized on `Queryable` (`{ query }`) so both services share one implementation and one test suite.
- `packages/backend-core/src/local-xfs-project-quotas.ts`, `environment-storage.ts`, `task-events.ts`: parameterized on injected DB/Redis handles rather than module singletons.
- `apps/worker/src/services/tasks/task-stop-shared.ts`: extract the shared run-termination & dispatch-cancellation pipeline used by both `task-cancellation.ts` and `task-time-limit.ts`, keeping only the trigger-specific messaging and status flags in each caller.
- Consolidate shared SQL helpers from `task-cleanup.ts`, `recurring-run-entitlement.ts`, and `task-schedule-config.ts` into `packages/backend-core/src/tasks/`.

### Sequence & verification

1. **PR B1.1**: Scaffold `packages/backend-core`, update root `tsconfig` / `scripts/run-workspaces.mjs` / `apps/api/Dockerfile` / `apps/worker/Dockerfile`, and migrate the 5 near-identical pairs (`db.ts`, `user-resource-limits.ts`, `local-xfs-project-quotas.ts`, `events.ts`, `environment-storage.ts`).
2. **PR B1.2**: Unify `worker/tasks/task-cancellation.ts` + `task-time-limit.ts` and extract shared `task-cleanup` / `recurring-run-entitlement` / `task-schedule` primitives.
3. **Verification**: `npm run lint`, `npm run build`, `npm run test --workspace apps/api`, `npm run test --workspace apps/worker`, `npm run check:function-size`, plus Docker build checks for `apps/api/Dockerfile` and `apps/worker/Dockerfile`.

---

## B2: Consolidate & Route-Scope `apps/web` CSS

### Current footprint

- **22,044 LOC across 30 CSS files** (`apps/web/src/styles.css` 6,459 LOC; `styles/conversation.css` 4,910 LOC; `styles/secondary.css` 1,769 LOC; `styles/projects.css` 1,319 LOC; 9 `styles/mobile/*.css` files; plus feature CSS).
- All 24 global stylesheets are eagerly imported in `apps/web/src/app-styles.ts`, producing a **~385 KB raw** `index.css` on every page load—including `/auth`.
- Static analysis found **308 redundant identical selector definitions** and **170 duplicated declaration blocks (>40 chars)** across files, largely caused by legacy rules left in `styles.css` after rules were split into `styles/*.css` and `styles/mobile/*.css`.

### Target architecture

1. **Route-scope heavy feature stylesheets** so Vite attaches them to their existing `React.lazy` chunks instead of `index.css`:
   - `styles/canvas.css` + `styles/mobile/canvas.css` → imported by `CanvasPage`, `ProjectCanvasPage`, `ProjectCanvasesPage`, and `CanvasArtifactCard`.
   - `styles/memory.css` → imported by `WorkspaceMemoryPage`.
   - `styles/mobile/admin.css` + admin-only rules extracted from `styles.css` / `secondary.css` → imported by `AdminSettingsPage`.
   - `styles/project-master.css` → imported by Project Master components.
   - `styles/conversation.css` + `styles/task-topbar.css` + `styles/mobile/conversation.css` → imported by `TaskDetailPage` / `PublicTaskPage` / `TaskConversationMessages`.
2. **Eliminate selector overrides & dead duplicates**:
   - Audit all 242 selectors defined multiple times across `styles.css` and `styles/*.css`; merge into the single owning stylesheet (respecting cascade order!).
   - Extract repeated surface/card/pill/toolbar/header declaration blocks into shared utility/primitive classes in `styles/components.css`.
3. **Target state**: shrink total CSS from ~22k LOC to **~12k–15k LOC** and initial `index.css` from ~385 KB raw to **<150 KB raw**.

### Sequence & verification

1. **PR B2.1 (Route-scoping)**: Move page-exclusive CSS imports (`canvas.css`, `memory.css`, `mobile/admin.css`, `project-master.css`) from `app-styles.ts` into their owning lazy page entrypoints. Verify initial `index-*.css` bundle size reduction via `npm run build --workspace apps/web`.
2. **PR B2.2 (Duplicate selector merge)**: Resolve the 242 multi-defined selectors across `styles.css`, `secondary.css`, `projects.css`, and `conversation.css` in small per-section passes with before/after visual checks across desktop + mobile viewports and all theme families (`themes.css` + `theme-personality.css`).
3. **PR B2.3 (Primitive consolidation)**: Collapse repeated card/button/modal/empty-state blocks into `styles/components.css` tokens.

---

## B3: Deduplicate Skill Servers, Build `deep-ai-search`, & Unify Cloud Storage Providers

### Current footprint

1. **Office studio skills**: `skills/docx-studio/server.mjs` (1,163 LOC) and `skills/pptx-studio/server.mjs` (1,303 LOC) share **47.2% identical code** (MCP server bootstrap, path containment, file I/O, OOXML/template token helpers, error formatting).
2. **Cloud-drive MCP wrappers**: `skills/google-drive/server.mjs`, `skills/onedrive/server.mjs`, `skills/pcloud/server.mjs`, and `skills/rclone/server.mjs` are four 47-line files with ~80% identical boilerplate.
3. **Committed compiled JS in `skills/deep-ai-search/dist/`**: 21 compiled `.js` files (2,381 LOC) remain tracked because `apps/sandbox-runtime/Dockerfile`, `apps/worker/Dockerfile`, and `apps/desktop/scripts/build-host-skills.mjs` expect `dist/index.js` without compiling TypeScript.
4. **API cloud remote providers**: `apps/api/src/services/source-file-links/` (6,782 LOC: `google-drive-remote.ts` 848, `onedrive-remote.ts` 597, `pcloud-remote.ts` 435, `rclone-remote.ts` 326) and `apps/api/src/services/sources/providers/` (2,454 LOC) duplicate retry/token-refresh HTTP wrappers, pagination cursors, and metadata mapping.

### Target architecture

1. **Shared MCP skill factories in `skills/shared/`**:
   - `skills/shared/office-studio-server.mjs`: shared MCP studio bootstrap, workspace path guard, template token parser, and validation envelope consumed by thin format-specific `docx-studio` and `pptx-studio` servers (~600 LOC saved).
   - `skills/shared/cloud-drive-skill-server.mjs`: single parameterized factory taking `{ name, provider, description }` consumed by `google-drive`, `onedrive`, `pcloud`, and `rclone` (~120 LOC saved).
2. **Build `skills/deep-ai-search` at image/package time & untrack `dist/`** (~2,381 LOC saved):
   - Add a multi-stage builder step in `apps/sandbox-runtime/Dockerfile` and `apps/worker/Dockerfile` (compile `skills/deep-ai-search` with `npm ci && npm run build`, then copy only `dist/` + `npm ci --omit=dev --omit=optional` into the runtime stage).
   - Update `apps/desktop/scripts/build-host-skills.mjs` to point `esbuild` directly at `src/index.ts` (or compile `deep-ai-search` before bundling).
   - Update `apps/worker/src/services/runtime/skills-bundle.test.ts`, `.gitignore`, and `.dockerignore`, then `git rm -r skills/deep-ai-search/dist`.
3. **Shared remote-provider HTTP/pagination/sync helpers in `apps/api/src/services/source-file-links/`**:
   - Extract shared token-refreshing JSON/binary fetch wrapper, cursor pagination loop, and conflict/state normalization into `remote-provider-http.ts` and `remote-provider-sync.ts` (~1,200–1,800 LOC saved across the 4 remote implementations).

### Sequence & verification

1. **PR B3.1**: Extract `skills/shared/office-studio-server.mjs` and `skills/shared/cloud-drive-skill-server.mjs`. Run all `skills/shared/*.test.mjs` and desktop host-skill bundle verification (`npm run build --workspace apps/desktop`).
2. **PR B3.2**: Build `skills/deep-ai-search` in Dockerfiles + desktop script and untrack `skills/deep-ai-search/dist/`. Rebuild and republish the `sandbox-runtime` image via the `Publish Sandbox Runtime` GitHub Actions workflow.
3. **PR B3.3**: Deduplicate `source-file-links/*-remote.ts` and `sources/providers/*` behind shared provider HTTP/pagination primitives with existing unit/integration tests green.

---

## B4: Unify Duplicated Frontend/Desktop Types & UI Components

### Current footprint

- **Connector tabs**: `DiscordConnectorTab.tsx`, `EmailConnectorTab.tsx`, `GitHubConnectorTab.tsx`, `TelegramConnectorTab.tsx` in `apps/web/src/pages/workspace/connectors/` repeat status cards, pairing code tables, binding forms, and error/save banners.
- **Code & diagram blocks**: `MarkdownCodeBlock.tsx` and `MermaidDiagram.tsx` duplicate toolbar actions, copy-to-clipboard state, expand/modal viewer, and error fallback chrome.
- **File preview panes**: `components/files/FilePreviewPane.tsx` and `pages/environment/context/ProjectContextPreviewPane.tsx` duplicate loading, binary fallback, download, and text/markdown rendering logic.
- **Type definitions**: `apps/web/src/lib/types.ts` duplicates shapes already defined in `packages/shared/src/*` (`task-page-preferences.ts`, `source-types.ts`, `email` connector types), and `apps/desktop/src/shared.ts` overlaps with `apps/web/src/desktop/platform.ts`.

### Target architecture

1. **Shared DTO types in `packages/shared`**:
   - Re-export canonical API/task/source/connector/desktop-bridge interfaces from `@meowbert/shared` and delete hand-copied duplicates in `apps/web/src/lib/types.ts`, `apps/web/src/sources/sourceTypes.ts`, and `apps/web/src/desktop/platform.ts`.
2. **Shared UI shells**:
   - `ConnectorTabShell` + `ConnectorPairingSection` in `apps/web/src/pages/workspace/connectors/` used by all 4 connector tabs.
   - `CodeBlockFrame` in `apps/web/src/components/taskConversation/` shared by `MarkdownCodeBlock` and `MermaidDiagram`.
   - Consolidate `ProjectContextPreviewPane` onto `FilePreviewPane` with a small header/actions slot.

### Sequence & verification

1. **PR B4.1**: Replace duplicated DTO types with imports from `@meowbert/shared` (compile-time verified by `npm run lint`).
2. **PR B4.2**: Extract `ConnectorTabShell`, `CodeBlockFrame`, and unified `FilePreviewPane`. Verify with `npm run test --workspace apps/web` and `npm run check:function-size`.
