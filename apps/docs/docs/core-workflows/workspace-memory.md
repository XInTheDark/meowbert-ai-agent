---
title: Workspace Memory
summary: Keep durable notes in the workspace so agents remember your preferences, conventions, and decisions across tasks.
onboardingId: workspace-memory
checklistLabel: Memory
---

# Workspace Memory

Workspace Memory gives each workspace a persistent `.memory` directory for long-lived notes. Use it for stable facts, recurring preferences, project conventions, decision logs, and reference material that should still matter in later tasks.

Memory is enabled by default for new workspaces. Workspace owners can disable it when a workspace should not keep persistent notes.

## Enable Memory

1. Open the workspace.
2. Go to **Workspace Settings**.
3. In the **Memory** tab, turn on **Enable Memory** if it is currently off.
4. Save your changes.

Once enabled, Meowbert creates a `.memory` folder at the workspace root. That folder is shared across projects in the same workspace and stays available for future tasks and shell sessions.

## What belongs in `.memory`

Good fits for Memory include:

- Project-specific facts the agent keeps needing.
- Stable preferences such as coding conventions or output formats.
- Reusable references, glossaries, and decision notes.
- Short summaries of previous discoveries that will matter again later.

Avoid treating `.memory` like throwaway scratch space. Temporary task artifacts usually belong in normal task output files instead.

## Keeping Memory organized

Meowbert keeps Memory as a set of topic files rather than one long note. Each file opens with a one-line description and is organized under headings, and `MEMORY.md` links to them. Topic files can be as detailed as they need to be, since search finds what's in them; what agents leave out is anything a later task wouldn't use, such as progress logs. If you edit Memory by hand, following the same shape helps the agent find things.

## What every run sees

Memory has two parts: files in `.memory`, for overviews and detail, and records, for short settled points. Each task also keeps its own private notes. This is the whole picture an agent works from:

```text
.memory/                       workspace memory files, shared by every project
├── MEMORY.md                  loaded into every run: workspace overview
├── <topic>.md                 detail, opened or searched when needed
└── projects/<project-id>/     this project only
    ├── MEMORY.md              loaded into every run: project overview
    └── <topic>.md             project detail
Memory records                 settled points, for the workspace, a project or a task
├── pinned                     listed in every run
└── unpinned                   found by the agent when needed
Task notes (private to one task)
├── continuity.md              the task's current state, opened by every new context window
└── log.md                     the task's running record
```

The agent decides where something goes by who needs it next. The progress of the current task goes in its notes. What a later task in this project needs goes in Project Memory. What every project needs goes in workspace Memory. Task notes exist when the agent manages its own context windows; see [Context Compaction](/core-workflows/context-compaction#the-agent-s-notes).

### Memory records

Records hold the settled points the work depends on, so they can't be lost in a long task or contradicted by the next one. Each record is one short point with a key that names it, for example:

| Key | Type | Value | Source |
| --- | --- | --- | --- |
| `report-format` | Instruction | Reports go to the finance team as PDF, never as spreadsheets. | User |
| `staging-db-access` | Constraint | Agents may read the staging database but never write to it. | User |
| `pricing-api-cache` | Ruled out | Caching the pricing API was tried: prices went stale within an hour. | Task |

A record has:

- **Key**: a short stable name, unique within its scope. Setting a key again replaces the point instead of adding a second one that contradicts it.
- **Scope**: **Workspace** for points that hold in every project, **Project** for one project, or **Task** for one task (the lanes of an Agent Swarm share their swarm's task records).
- **Type**: Decision, Instruction, Constraint, Resource, Fact, Procedure, Ruled out, or Open question.
- **Source**: whether it came from you, from a task's own work, or from a check such as a test run, with the task it came from.
- **Pinned**: pinned records are listed in every run. Decisions, instructions, constraints, resources and approaches ruled out are pinned by default; facts, procedures and open questions are not, and agents look them up when they need them.

Agents save a record as soon as a point is settled, and retire it when it no longer holds. Changing or retiring a record keeps the earlier version in its history. If pinned records outgrow the space set aside for them in a run, the agent is told how many were left out and can still look them up.

When an agent looks records up, it can search by meaning and by words. Meaning search uses the same embedding model as Memory search; when that is switched off, the search matches words only.

You can manage records on the **Memory** page: add one, edit its value, pin or unpin it, retire it with a reason, or show **History** to see earlier versions.

`MEMORY.md` stays the overview of the project and the way into its topic files. Records are the short list of what must not be forgotten.

## File index

When an agent reads a file a later task will likely need, usually something in Project Context, it can save a detailed summary of it to Memory. An entry can cover one file, a folder, or a few related files. Later tasks check for an entry before rereading, and work from it when it still matches.

Each entry records how its files looked when they were read, so an agent can tell when one has changed and update the entry. Entries live under `index/` in the workspace or Project memory folder, mirroring the paths they describe:

```text
context/specs/api.yaml   →  .memory/projects/<project-id>/index/context/specs/api.yaml.md
context/specs/           →  .memory/projects/<project-id>/index/context/specs/__folder__.md
```

Entries are ordinary Memory files: Memory search finds them, and you can edit or delete them like any other note.

When several sources explain a topic together, an agent can save a named group entry describing how they relate, with references to the relevant paths or sections. This uses the same freshness checks as individual file entries. Exact terms and quotations remain in the original sources.

## Sources and verification

Important Memory claims should retain their source and when they were last checked. Agents distinguish your instructions from verified observations and unresolved hypotheses, rather than treating an earlier agent's report of success as proof.

Refreshes receive the source task and message IDs for each conversation entry. When evidence needs checking, agents can use `read_task_evidence` to read original messages and recorded tool results in the current Project, including archived results. Long results are read in bounded pages. Incognito tasks and their descendants, along with Memory refresh tasks and their descendants, are excluded.

## MEMORY.md — your always-on context

Inside `.memory` there's a special file: `MEMORY.md`. Unlike other notes, this file is automatically injected into every run as background context, so the agent always has it available without needing to search for it.

Think of `MEMORY.md` as the front page of your memory — a compact, high-value summary that's always present. Good things to keep here:

- A short overview of the project or workspace.
- Key commands, workflows, and tooling preferences.
- Coding conventions and output format preferences.
- Active decisions and open questions.
- Links or pointers to more detailed notes elsewhere in `.memory`.

Avoid letting `MEMORY.md` grow too long. Put detailed notes in other files under `.memory` and reference or summarize them from `MEMORY.md` instead. The file is trimmed if it gets too large, so keep it focused on what matters most.



When Memory is enabled for a workspace:

- The task composer, quick agent, and follow-up input can show a **Memory** toggle in the tools menu.
- New task drafts in that workspace start with **Memory** enabled by default.
- You can still turn it off for any individual task.

With the toggle on, the agent can search workspace `.memory` during the run. Search matches both meaning and exact words, so a query finds related notes as well as specific names such as a command, file, or error code. Search results include relevant snippets plus the source file path and line range, so the agent can open or update the right note instead of guessing.

Meowbert syncs the Memory index in the background. Searches use the last ready index immediately instead of blocking on rebuilds. If the workspace is still being indexed for the first time, Memory search can briefly return no results while indexing finishes.

See [Tool Options](/reference/tool-options) for the per-task toggle behavior.

## Refreshing Memory

The workspace sidebar includes a **Memory** page. It lists the records for the workspace and the selected Project, previews the workspace `MEMORY.md` and the Project `MEMORY.md`, and its **Open in Files** action opens the `.memory` directory in the Files browser.

Workspace owners can enable **Automatic Memory Refresh** in **Workspace Settings → Memory**. Meowbert evaluates new activity using the amount of conversation, completed work, and time since the last refresh, then queues bounded refresh tasks only when the accumulated context is likely to be useful. Automatic refreshes are spaced at least three hours apart for each Project.

Each Project can opt out from **Project Settings → Memory**. Projects are enabled by default, but their automatic refresh setting only takes effect while the workspace-wide automatic-refresh setting remains enabled.

You can also select a Project and choose **Refresh memory** from the Memory page. A refresh creates a regular task with its own sandbox. It receives the new conversation evidence in `inputs/memory-delta.md`, can update the workspace and Project Memory files and records, and is limited to 40 agent steps. If Memory has become disorganized, the refresh also reorganizes it: merging overlapping notes, splitting long files, and fixing links. It uses the normal task execution and platform usage accounting path.

Refreshes in the same workspace run one at a time, since they can update shared workspace notes. Other Projects' refreshes remain queued and continue after the active refresh finishes. Different workspaces can refresh independently.

Set the Agent Preset for refresh tasks in **Admin → Models → Specialized runtime** with `memorySynthesisAgent`. Its full preset payload, including model and reasoning configuration, is applied and resolved through the normal model-routing path. If it is unset or unavailable, Meowbert uses the default available Agent Preset.

## Working with Memory from Files and Tasks

The `.memory` folder is part of the normal workspace filesystem:

- Open it from the workspace [Files Browser](/core-workflows/files-browser).
- Ask a task to update a memory file in that workspace.
- Reference it directly in prompts with paths like `.memory/preferences.md`.

When Memory is enabled, task runs and agent shell sessions also receive these environment variables:

- `MEMORY_DIR`
- `MEOWBERT_MEMORY_DIR`

Both point to the workspace `.memory` directory.

### Coordinating concurrent edits

Memory stays directly editable from the shell and Files browser. Agents coordinate shell changes with `run_shell` using `memory_write: true`: the command holds a workspace Memory lock while it rereads the latest affected files, merges changes, and writes them. Deletions and reorganizations use the same flag. The lock covers only the foreground command; background writers and persistent shell sessions must not be used for these edits.

`index_save` takes the same lock automatically. Appended updates merge with the latest entry, and replacing an entry checks the revision returned by `index_lookup` so a stale replacement cannot silently discard a newer coordinated edit. Independent contributions should use separate topic files where practical.

This coordination is cooperative. Shell commands without the flag and manual Files edits remain available and can race with other writers.

## Self-hosted embedding configuration

Server admins choose the embedding model used for Memory search, and can switch Memory search off, in **Admin Panel → Platform → Embeddings**. See [Models & Providers](/self-hosting/models-and-providers#embeddings).
