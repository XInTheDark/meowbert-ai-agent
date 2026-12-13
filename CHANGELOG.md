# Changelog

## Dec 13, 2026

### AI and agents

- **Agents find their tools sooner** — Every agent now starts with one list of what it can use: its everyday tools in full, a line about each of the others, and the skills it can load. Before, less-used tools appeared by name only and most skills had to be looked up first. Loading a skill now tells the agent what each new tool does, and small skills come with their arguments, so there is no extra lookup before the first call.
- **One tool lookup** — `search_tools` also finds skills and tool groups that are not loaded yet and says how to load them. The separate `list_skills` tool is removed.
- **Context windows for every task** — Every task now uses context windows: when one fills up, the task moves to a fresh window that opens with the agent's notes and your recent messages, and the agent can still read the earlier windows. The older summary-based compaction and its checkpoint tools are removed. A task that last ran with it continues from its latest summary on its next run.

### Desktop

- **Bridge tool list** — The external harness bridge no longer offers `meowbert_list_skills`; use `meowbert_search_tools` instead.

### Self-hosting

- **Migrations** — Run `npm run migrate` for migrations 190 and 191 when running from source; Docker installs apply them when the API starts. Migration 191 moves every task onto context windows.
- **Project API paths only** — The `/api/environments/...` and `/api/workspaces/:wsId/environments` aliases are removed. Scripts that still call them should use `/api/projects/...` and `/api/workspaces/:wsId/projects`.
- **Model metadata** — The `context_management` key is no longer read, so you can remove it from your **Model metadata** entries. Fallback models no longer skip any target.
- **Sandbox image** — The deep-ai-search skill is now built inside the worker and sandbox images instead of being shipped prebuilt in the repository. Pull the updated sandbox runtime image.

## Dec 11, 2026

### Memory

- **Memory history** — Roll a Project's memory, or the whole workspace's, back to an earlier point. A version is saved when a task starts and ends, and after your edits on the **Memory** page. Open **History** there to see what each version changed, then restore memory to before it. Your current memory is saved first, so you can undo a restore, and the working notes that tasks and Agent Swarms keep for themselves are never restored. History keeps up to 90 days and 1,000 versions per workspace and leaves out files over 1 MB. It stays off until an admin turns on **Memory history** under **Admin Panel → Storage**.
- **A new Memory page** — Switch between **Workspace** and a Project at the top, pick `MEMORY.md`, another memory file, or **Records** from the list, and read or edit it beside the list. One filter searches files and records, and records are grouped into those loaded into every task and those looked up when needed.
- **Thought Persistence Checkpoints are off by default** — Tasks no longer keep the `.thinking` checkpoint log unless you turn on **Enable Thought Persistence Checkpoints** in **Workspace Settings**. This also switches it off for workspaces that had it on, so turn it back on if you rely on it.

### AI and agents

- **Long Horizon starts working right away** — Long Horizon, Deep Research, and Quality control tasks no longer begin with a Clarify stage that asks questions and writes `PLAN.md`; reviewers check the finished work against your request. Tasks still in that stage move on to the work.
- **Agents know their limits** — Every tool result now tells the agent how much of its context window is left and, on runs with a time limit, how many minutes it has used and has left.
- **Less waiting on tools** — Agents run commands, searches, and file reads that don't depend on each other at the same time, and cut-off command output is saved to a file they can read back.
- **Fresh Agent Swarm lanes** — A leader can start a lane with only its brief and the swarm's records instead of a copy of the leader's history, which suits self-contained work and lanes on a different model.
- **No more filler endings** — An agent that has already answered can end its run without adding another line, and Telegram, Discord, and push notifications now receive that answer.
- **Antigravity account rotation** — With several Antigravity accounts, Meowbert can choose one for each session and move to the next when its quota runs out. Set it up under **Admin Panel → Antigravity**; it is off by default. Antigravity agents also read images and PDFs returned by tools and use Antigravity's own web search when **Web search** is on, and the admin tab has quota meters.

### Files and projects

- **packvcs** — Keep git repositories on Google Drive or another `rclone` remote, with no server, using [packvcs](https://github.com/XInTheDark/packvcs). In the new **packvcs** tab of **Workspace Settings**, add your `rclone.conf` (stored encrypted) and a repository folder, or copy them from another of your workspaces. Task sandboxes come with packvcs set up, and a **packvcs** skill covers its commands.

### Interface

- **New themes** — Themes are now grouped by use, with new Midnight, Reader, Gruvbox, and Rosé Pine themes, light modes for GPT and Trash, and live previews in the picker. USA, OpenAI Pride, Index, Tide, and Signal were removed, and anyone using one now has the closest theme.
- **A tidier layout** — Memory, Connectors, Workspace Settings, and the Admin Panel are in their own sidebar section, and the account menu is only for personal items. Pages now use one layout, the task list has select-all and a selection bar, the Shells panel was redesigned, and narrow and split-screen views fit better.
- **Faster and lighter** — The web app loads much less code on first visit and stops polling in hidden tabs. Deleting tasks and opening long shell logs are much faster, and several memory leaks are fixed.
- **Steadier connections** — Live updates reconnect on their own when a connection stalls, and you can retry a file list that fails to load.

### Desktop

- **New Memory page** — Update Meowbert Desktop to get the new page, including reading and editing memory files for workspaces on your computer.
- **Bridge fixes** — The external harness bridge now starts with the app once you have set it up, reads arguments that harnesses send as text, and lets ACP agents finish runs when message organization is on.
- **No more keychain dialog** — On a Mac, local tasks no longer cause a "Keychain Not Found" dialog when git tries to save your GitHub token.

### Self-hosting

- **Migrations** — Run `npm run migrate` for migrations 179 to 189 when running from source; Docker installs apply them when the API starts.
- **Memory history storage** — Each workspace's history is a packvcs repository among its files, under `.meowbert/memory-history`. It works on mounted storage as is; the server keeps only a working copy for workspaces used in the last 7 days. To have old history compacted on an `rclone` mount, add `rcloneRemote` to the backend and point `storage.rcloneConfigPath` at your `rclone.conf`. The worker image now runs on Debian trixie and includes `rclone` and packvcs.
- **Postgres memory settings** — Set `MEOWBERT_POSTGRES_SHARED_BUFFERS` and related variables to give the bundled Postgres more memory on larger servers. It also now gets 256 MB of shared memory and loads `pg_stat_statements`. See **Configuration** in the docs.
- **Request limits** — The API trusts `X-Forwarded-For` only from a proxy on the same machine or private network, so a forged header can't dodge the sign-in limit, and signed-in users have their own request limit.
- **Security updates** — Updated vulnerable dependencies, including ws, React Router, DOMPurify, tar, and cross-spawn.

## Dec 1, 2026

### Memory

- **Memory records** — Settled points such as decisions, instructions, constraints, resources, and approaches ruled out are now kept as records instead of lines in a Markdown file. Each record has a key, a scope (workspace, project, task, or Agent Swarm), and its source, and changing or retiring one keeps the earlier version in its history. Pinned records are listed in every run; agents find the rest with `memory_query`, which matches by meaning and by words when Memory search is on, and by words otherwise. Manage records from the new **Records** section of the **Memory** page: add, edit, pin, retire with a reason, or show **History**. Records replace `KEY_POINTS.md`, which is no longer created or loaded; existing copies stay as ordinary Memory files.
- **Agent Swarm board** — An Agent Swarm's board is its swarm records: the parts of the work, decisions, and agreements its leader and lanes share, each with an owner. The leader hands records to lanes when it splits, lanes retire them when finished, and the task header's **Board** lists them. Swarms keep their board even when workspace Memory is off.
- **More room for always-loaded notes** — Each `MEMORY.md` is now loaded up to 25,000 characters, and a task's `continuity.md` can hold up to 40 KB.

### Self-hosting

- **Memory records migrations** — Run `npm run migrate` for migrations 177 and 178 (`177_memory_records.sql`, `178_memory_records_swarm_scope.sql`) when running from source; Docker installs apply migrations when the API starts.

## Nov 21, 2026

### AI and agents

- **Work alongside Agent Swarm lanes** — Leaders and parent lanes can now keep working in parallel after splitting off lanes (`wait: false`) instead of pausing immediately, receiving finished lane results between steps and pausing later with `wait` (`lanes: true`) when ready. Finishing early still waits for remaining lanes before delivering or submitting.
- **Targeted lane notes, parent wakeups, and urgent interrupts** — Lanes choose who receives each `share` note (`siblings`, `parent`, or `all`) so parent-only notes do not clutter sibling context, and can set `wake_parent: true` to wake a waiting parent right away. Both `share` and `steer` also support `urgent: true` to interrupt an in-flight `wait`, foreground shell command, or model call and immediately resume the recipient with the message (without breaking prompt caching on GPT or Claude models).
- **Clearer swarm waiting status** — Tasks parked waiting for Agent Swarm lanes now show **Waiting for lanes** instead of **Queued** in the task header and task list.
- **Lane details, context usage, and shared notes timeline** — Opening an Agent Swarm lane now shows its live context usage chip in the lane bar along with **Shared notes** (chronological timeline with per-lane and whole-swarm filtering plus audience/wakeup badges) and **Details** tabs.

### Desktop

- **External harness bridge (MCP)** — Drive local Meowbert tasks (both **Sandbox** and **Host** modes) using models from an external MCP-capable harness such as Antigravity, Claude Code, or Cursor while Meowbert keeps full ownership of the filesystem, tools, live streaming, artifacts, and conversation history. Configure Meowbert Desktop's localhost MCP server once under **Preferences → Local execution → External harness bridge (MCP)** (with **Standard** and **Compact (3 tools)** modes), toggle **Bridge** in the task composer, and paste the generated handoff prompt into your harness. Bridged runs park cleanly as awaiting input if disconnected or idle for 15 minutes.

### Self-hosting

- **Swarm share inbox migration** — Run `npm run migrate` for migration 168 (`168_agent_swarm_parent_share_inbox.sql`) when running from source; Docker installs apply migrations when the API starts.

## Nov 16, 2026

### Tasks

- **Schedule a send** — Click the arrow beside **Send** or right-click **Send**, choose **Schedule send**, and pick a date and time. Works for new tasks and follow-ups, uses your device's timezone, and still sends after you close the tab. Scheduled follow-ups have **Send now** and **Remove** controls.
- **Keep each task's setup** — Follow-ups start with the agent and tools used by the latest message on that branch, across devices. Changing the agent or newly enabling Computer Use asks before sending because it can break the prompt cache, with an option to keep the previous settings.
- **Edit queued messages** — Click the pencil beside a queued follow-up to move it back into the composer for editing before it is sent.
- **Plans carry across turns** — The activity card keeps the task's plan between runs, with an overall status and notes on individual steps. Agents can read it back after compaction and update the steps as work progresses.
- **Faster long conversations** — Opening and navigating large conversations is faster. Scrolling back loads earlier messages sooner and in larger pages, while older tool results load when you open their group.

### AI and agents

- **Full idle compaction** — Admins can now choose **Disabled**, **Standard**, or **Full** for idle compaction on top-level tasks. Standard compacts between runs. Full also saves notes and clears a large window when its prompt cache expires during a long tool call, swarm wait, or retry, then continues the work. Checkpoint steps have their own allowance so they do not consume the run's remaining work steps.
- **Fewer prompt cache breaks** — Tool definitions stay stable within a context window where possible, and setup notices no longer rewrite Claude's opening instructions. Turning a tool off still revokes access, including provider-side web search.
- **Recover work after failures** — Failed-run retries continue on the same branch with the work already done. Failed swarm lanes can be resumed within their normal limits, and lanes that fail during setup no longer leave their leader waiting indefinitely.
- **Long Horizon carries on after unanswered questions** — If nobody replies during the clarification phase for 15 minutes, the agent resumes using its best assumptions.

### Canvas and connected sources

- **Find and reuse task canvases** — The task's **Canvases** menu lists its pages in one searchable place. Use **Add to project** in the canvas panel to copy a page and its folder into a project canvas for other tasks to use.
- **Read Google Drive version history** — Agents can list past versions of linked Drive files and save an older version as a separate local copy, including Office exports of Docs, Sheets, and Slides. The current Drive file stays unchanged. If Google requires an old binary version to be marked **Keep Forever** before downloading, that mark remains and the agent is told it counts toward storage.

### Desktop

- **Run Agent Swarms locally** — Agent Swarm now works with local execution in Meowbert Desktop, alongside standard tasks. Update both the server and desktop app.
- **Mac updates in the app** — macOS now uses Sparkle to verify and install signed updates. Install a Sparkle-enabled release manually once if you have an older build; later updates can install in-app. Requires macOS 14 or later. Initial installation still uses ad-hoc app signing.
- **More reliable local tasks and downloads** — Edited task files no longer leave local runs stuck in **Starting**, stopping an unclaimed run takes effect immediately, and Computer Use respects the device's permission settings. Chat file downloads use the native save dialog, and **File → Open in Browser** opens the current page in your browser.

## Nov 8, 2026

### Memory

- **Check what a Memory note is based on** — Memory refreshes now receive source task and message IDs, and agents can read the original messages and recorded tool results, including archived history, to check important claims. Agents keep your instructions, verified observations, and unresolved hypotheses distinct.
- **Coordinate shared Memory edits** — Refreshes run one at a time per workspace. Agents can coordinate shell edits with index saves, appended updates merge with the latest entry, and replacements check for newer edits before overwriting. Memory stays directly editable; manual Files edits and shell commands without coordination can still race.
- **Connect related sources** — Agents can use existing grouped index entries to explain how several documents relate, with references back to the relevant files and sections.

## Nov 4, 2026

### Task composer

- **Mention files and skills with @** — Type `@` in the prompt to choose from the task's attached files and available skills. Mentioning a skill turns it on in **Tools** and tells the agent you called it directly. Mentioning a file adds a pill at that point in your prompt, and clicking the pill in a sent message opens the file.
- **Simpler citing** — Right-click an attached file and choose **Cite** to insert it at the cursor. This replaces dragging or clicking attachment chips. Files dragged onto the composer now only attach, while pasted files still leave a pill at the cursor.

## Nov 1, 2026

### Task history

- **Read old conversations without restoring the whole task** — Messages, attachments, public shares, and conversation navigation now read archived history as needed. Opening an old answer no longer restarts its warm-retention period, and navigation keeps lightweight previews instead of loading full response bodies.
- **Cool older history while work continues** — Older messages and closed context windows can move to cold storage while a task or schedule stays active. The latest messages, current execution state, and live scratch space stay available.
- **Reviewers keep the original requirements** — Agent Swarm Check lanes and reviewers created when switching to Long Horizon, Deep Research, or Quality control now read the original prompt even when its history has moved to cold storage.

### Self-hosting

- **Cold history migration** — Run `npm run migrate` for migration 160 when running from source; Docker installs apply migrations when the API starts. Keep the archive mount available to both API and worker, and back it up alongside PostgreSQL. Existing single-file archives remain readable and convert in the background while automatic archiving is enabled. See **Configuration** and **Backups & Upgrades** in the docs.

## Oct 30, 2026

- Audited and fixed cases where the prompt cache would break.
- Reworked style prompts and Writing Style Guide skill.
- **Idle compaction**, similar to how it's done in claude code.

## Oct 29, 2026

### Tasks

- **See where a task is at a glance** — On longer tasks, agents now share a short goal and the steps they plan, and update them as the work changes. The activity card shows the goal, a progress bar, each step as done, in progress or still to come, and what the agent is doing right now under the active step.
- **Artifacts on the activity card** — Files an agent marks as artifacts during a turn now appear on the activity card. The card is also larger and easier to read, and step summaries stay visible after you reload the page.

## Oct 28, 2026

### Memory

- **Agents remember what they've read** — With Memory on, agents can save a detailed summary of a file, a folder or a group of related files as they read them, and check those summaries in later tasks instead of rereading. Each summary notes how its files looked when read, so an agent can tell when one has changed and update it. Summaries are ordinary Memory files, so Memory search finds them and you can edit them. Mostly used for Project Context, but any file in the workspace can be indexed.
- **More detailed Memory notes** — Agents keep `MEMORY.md` short but now write fuller topic files, with a focus on keeping out notes a later task wouldn't use rather than on keeping files brief.
- **Faster task starts with large Project Context** — Tasks now read only the top level of the context folder, plus paths you've added notes to, instead of every file inside it. Memory search also stops re-reading unchanged Memory files after each task.

## Oct 27, 2026

### Canvas

- **Point to what you want changed** — Use **Select an element** in the canvas panel, click a heading, button, image, or section, and send your request with its context. Press **Esc** to return to normal interaction.
- **More focused design iterations** — Canvas guidance now keeps variation labels stable, explores deliberate differences, and uses selected-element context to find the right source while preserving unrelated content and styling.

## Oct 25, 2026

### Local execution

- **Run tasks on your own computer** — Meowbert Desktop now offers **Cloud** or **Local** when starting a task. Local tasks run in Docker Desktop on Apple Silicon Macs and Windows x64/arm64, with the same conversation, progress and results in Meowbert. Model connections, usage and budgets stay managed by your server.
- **Use your desktop tools** — Choose **Host** to run commands directly as your desktop user, with explicit permission and full access to your files. Optional **Host shell**, **Computer Use** and **Your Chrome** let tasks use local commands, control your screen and keep browser logins in a separate Meowbert profile.
- **Keep a workspace on one device** — Create an **On this device** workspace in a folder you choose, with Files, Project Context, uploads, downloads and memory files handled by that computer. These workspaces are single-user; conversations remain on the server. Relink an existing folder after reinstalling or moving devices, and deleting the workspace leaves the folder intact.
- **Wait safely for devices and shared storage** — Server-hosted workspaces can use the same storage mounted on your computer, including SMB or NFS shares. Tasks wait when the device or required files are unavailable, and outputs show **Syncing** until the server verifies them. Scheduled and recurring local tasks wait for their device too.
- **Work with live Google Drive folders on Mac** — Local Host tasks can mount linked Drive folders while they need them, stream files on demand and upload edits automatically. Only the person who connected the account can approve access. Consent covers the entire Drive, even for one linked folder; disconnecting Google Drive revokes that access. Removing a folder link leaves its Drive contents intact.
- **Local starts with standard tasks** — Threads, subagents, Agent Swarm, Project Master and Long Horizon workflows remain unavailable locally. Live Drive folders currently require macOS Host mode.

### Self-hosting

- **Local execution is off by default** — Update both the server and desktop app, run `npm run migrate`, and enable local execution in server configuration before setting it up in Desktop Preferences. The sandbox image now supports both Intel/AMD and Arm devices; publish the updated image with **Publish Sandbox Runtime**, and update any pinned image reference. See **Desktop App** and **Configuration** in the docs for setup and supported storage arrangements.

## Oct 24, 2026

### AI and agents

- **Agent Swarm has been rebuilt around lanes** — Swarms can now split work into persistent lanes, fork context, park and resume work, leave notes, and coordinate through explicit diverge, check, steer, and stop actions. A model router can choose models per lane, while the swarm shares its budget across the leader and workers. The composer, lane tracks, task view, admin editor, and docs all support the new workflow.
- **Swarms keep their settings and stop cleanly** — Task runs now preserve the swarm settings they were created with, enforce lane and depth limits throughout the lifecycle, and keep progressing when a worker disappears or reaches its limit.
- **Choose how aggressively a swarm spawns work** — The new **Effort** profile in the task composer and Agent Swarm presets ranges from **Minimal** to **Maximum**, tuning lane fan-out, depth, and recon nudges while leaving budgets and concurrency limits intact. **Balanced** keeps the normal defaults.
- **More reliable swarm turns** — Swarms can use their full configured output budget, read the latest channel messages, and report turns that finish without a tool call.

### Threads and outlines

- **Start a thread from the work already in front of you** — Messages and task outline items can now open a focused thread, and an empty outline can generate its first outline directly.
- **Threads keep your place** — Opening the thread panel no longer jumps the conversation or loses the reading position.

### Mobile

- **A native-feeling mobile layout** — The main app, admin panel, canvases, context pages, and forms now adapt to phone-sized screens with mobile navigation and touch-friendly controls. Typing on mobile is smoother too.

### Connected sources

- **Search linked Google Drive folders** — Live-sync can search folder contents by text, with parallel and cached traversal, configurable depth, and clearer handling of larger folder trees.

### Operations and polish

- **Find wasted agent turns** — Admins now have a debug view for investigating turns that consumed work without producing a useful result.
- **Sidebar and menus behave better** — Desktop navigation stays out of the way until needed, menus flip below their trigger when space is tight, and the sidebar toggle no longer distorts or overlaps the page.
- **Pinned Node.js base images** — Docker builds now use Node.js 22.23.4 consistently.
- **Warm code-mode tools are documented correctly** — The worker tells the model which tools are already available instead of making it discover them through an exec step.

## Oct 18, 2026

### Canvas

- **One Canvas** — Interactive Canvas and the Canvas skill are now one feature, turned on with **Canvas** in **Tools**. Tasks and workspace defaults that used Interactive Canvas switch over on their own. See **Canvas** in the docs.
- **No more blank boxes** — Canvases that save progress, use forms, or load scripts as modules now work in the app instead of showing a white screen. When a page does fail, the canvas shows the error with **Retry** and a **Fix** button that sends the errors to Meowbert.
- **Checked before you see it** — Meowbert opens every page it shows you in a browser under the same conditions as your view, and fixes errors, missing files, and blank pages before replying.
- **Inline or beside the chat** — Small visuals sit inside the reply, sized to their content and matched to your light or dark theme. Pages, apps, and decks open in a resizable panel next to the conversation, with full, tablet, and phone widths. Open views reload when Meowbert changes them.
- **Project canvases open with their task** — Opening a project canvas shows it beside its latest task, with the full conversation, instead of a separate page with its own chat. Tasks no longer jump away to the canvas while Meowbert is still building it.
- **Safer page buttons** — When a canvas asks Meowbert for more work, it shows exactly what it wants to send, and nothing is sent until you click **Send**.
- **Frameworks build to static pages** — Canvases no longer run dev servers. Meowbert builds framework projects to plain HTML and shows the built page.

### Self-hosting

- **Canvas migration** — Run `npm run migrate`. It removes the dev-server settings from project canvases, which are now always served as static files. A canvas that relied on a dev server needs a build: ask Meowbert to build it and show the result.
- **Republish the sandbox image** — The sandbox runtime image now includes the canvas page runtime that Meowbert's page check uses. The **Publish Sandbox Runtime** workflow runs on `main` for this change; if you pin `MEOWBERT_SANDBOX_RUNTIME_IMAGE`, update it.
- **Leftover dev-server containers are removed** — The API's sandbox cleanup now stops any canvas dev-server containers left from earlier versions.

## Oct 17, 2026

### AI and agents

- **Agent Swarm shares one budget** — The leader and its workers now spend from one shared token budget, so workers no longer stop partway through while the leader forgets to give them more. When the budget runs low, every agent is told to report and wrap up, and once it is spent the leader delivers with what the workers found instead of waiting on them. See **Task Workflows** in the docs.
- **Swarm usage adds up** — **Task usage** now counts the tokens of every agent a task brings in, such as swarm workers and subagents, with one **Spawned agents** row in the run table.
- **Fast scratch space for repos and builds** — Each task now has a local scratch folder for work that creates lots of small files, such as cloning git repositories, installing dependencies, and building code. Clones that used to time out on network-mounted storage now finish in seconds. Normal files still go in the task's folder. Scratch isn't shown in the Files browser and is cleared when the task is deleted or archived. See **Files Browser** in the docs.

### Self-hosting

- **Swarm budget migration** — Run `npm run migrate`. It returns any unused per-worker swarm budget to its swarm's shared budget, so swarms that are already running carry on under the new model.
- **Task scratch storage** — Scratch folders live under `runtime.taskScratch.root`, which defaults to `task-scratch` next to `tasksRoot` (`/srv/meowbert/runtime/task-scratch` on the host). Keep it on local disk. Add `runtime.taskScratch.xfsProjectQuota` to cap each workspace's scratch at its storage limit on an XFS mount. See **Configuration** in the docs.
- **XFS quotas work inside containers** — Meowbert now creates the XFS device node a container needs for `xfs_quota`, so XFS project quotas no longer fail with "No such device or address" when only the mount is passed in.

## Oct 16, 2026

### AI and agents

- **Better Memory search** — Memory search now matches exact words, such as command names, error codes, and long IDs or hashes, as well as meaning, and knows which section of a note each result comes from. Each workspace's Memory index rebuilds once after updating.
- **Tidier Memory** — Meowbert keeps Memory as named topic files linked from `MEMORY.md`, and Memory refreshes reorganize notes that have become cluttered. A refresh can now take up to 40 steps.
- **Refreshes no longer skip messages** — When a long stretch of conversation doesn't fit in one Memory refresh, the rest is now picked up by the next one instead of being dropped.

### Self-hosting

- **Embeddings in the Admin Panel** — Choose the Memory embedding provider and model under **Admin Panel → Platform → Embeddings**. `memory.embeddings` in `config/global.json` is no longer read: set the same values in the new tab, then remove the block. Run `npm run migrate` to add the new settings. See **Models & Providers** in the docs.
- **Re-embed Memory when you choose** — Saving embedding settings never re-embeds Memory, so switching providers for the same model costs nothing. After changing the model or templates, the Embeddings tab shows the indexes are out of date: re-embed each workspace on its next use, or wipe and re-index everything now with live progress and a choice of how many workspaces run at once.
- **Grouped admin navigation** — The Admin Panel's sections now sit in three menus: Operations, Platform, and Channels.
- **Admins can open any task** — Admins can now open any workspace, project, or task by link without being a member. Settings reserved for workspace owners still need an owner.
- **Recent memory refreshes** — **Admin Panel → Operations → Processes** lists the latest Memory refreshes, with a link to each refresh task.

## Oct 15, 2026

### Speed

- **Snappier on slow connections** — Most requests now take one round trip instead of two, and the app's code stays cached between visits, so pages open noticeably faster when the server is far away.
- **Messages appear as you send them** — Your message shows in the conversation and the input clears the moment you press send. If sending fails, your text comes back.
- **Faster task opening** — Opening a running task no longer waits on a second request to show its latest tool calls, and the app goes straight to your last workspace.
- **Faster run start** — Tasks in projects connected to GitHub start sooner.

### Self-hosting

- **The web app serves the API** — The web container now runs Caddy and passes `/api` through to the API, so the web address is all browsers need. `VITE_API_URL` is now optional: remove it and rebuild the web image to get the faster setup, or keep it to call a separate API address. `VITE_ALLOWED_HOSTS` is no longer used by the web container. See **Configuration** in the docs.

## Oct 14, 2026

### AI and agents

- **Reasoning in step order** — In the Activity panel, the agent's reasoning now appears as short lines between the tool calls it led to, instead of one block at the top. Click a line to read it in full.
- **Tidier Agent Swarm answers** — Once a swarm delivers its final answer, the work leading up to it folds into one **Worked for…** row. Files and error notices stay visible, and you can open the row to see everything.
- **Choose the model for the Master's tasks** — The Project Master chat has a second **Task model** picker for the tasks the Master starts. Pick a model, an Agent Swarm, or a router. With a router, the Master picks one of the router's models for each task itself. Tasks the Master follows up on keep the model they started with.
- **Master updates reach the right person** — When several people share a project, each task report goes back to whoever asked the Master for that work, in the chat they last wrote from.
- **Your own follow-ups stay yours** — If you message a task the Master started, that run is no longer reported back to the Master unless it's been asked to follow the task.
- **Accurate task reports** — A report now only quotes the run it's about, so a run that ended without a reply no longer repeats an earlier answer.
- **Project Master setting moved** — Turn the Master on or off under **Workspace Settings → Agent**.

### Speed

- **Faster app loading** — The app downloads about half as much up front. Other pages, math rendering, and code highlighting load in the background or when first needed.
- **Faster conversations** — Opening the Project Master starts loading its messages straight away, and long conversations open and page much faster.

### Self-hosting

- **Router targets name their model directly** — Each router option now sets its model in a top-level `"model"` field, and `"payload"` is optional. Saved routers are converted when you run `npm run migrate`.
- **Router reasoning effort is opt-in** — Routers no longer set reasoning effort unless `"allowReasoningEffort": true` is set on the router, so each option's own setting applies by default.

## Oct 4, 2026

### AI and agents

- **Code mode is on by default** — Every workspace now uses code mode unless a workspace owner turns it off under **Workspace Settings → Experiments**. Images and PDFs that Meowbert opens during a script are now shown to it, so it can view them without leaving code mode. See **Code Mode** in the docs.
- **Step summaries in code mode** — While Meowbert works in code mode, it can describe each step in one short line. The Activity card now lists the last few steps, and the step that's still running shimmers so you can follow along without opening each tool call.

## Oct 3, 2026

### AI and agents

- **Code mode (experimental)** — Meowbert can run several tool calls from one short script instead of spending a model turn on each, which can cut token use on long tasks. Workspace owners can turn it on under **Workspace Settings → Experiments**. Admins can turn it off for specific models with `"code_mode": false` in the model metadata.

## Oct 2, 2026

### Files and projects

- **Redesigned project cards** — Click anywhere on a project to open it. Rename, Files, Settings, and Archive now sit in a menu on each card, and renaming happens in place.
- **Storage limits apply to uploads** — Once a workspace reaches its storage limit, uploads, new text files, and files copied in from connected sources are refused with a clear message.
- **Large uploads** — Files over the 100 MB upload limit are now rejected instead of being saved cut short.

### Security

- **Artifacts stay sandboxed in new tabs** — Canvases and inline artifacts opened in their own tab now run in the same sandbox as they do inside the app.

## Sep 30, 2026

### Meowbert is open source

- **First public release** — Meowbert is now open source under the AGPL-3.0 license. Run it on your own server with Docker Compose, connect any model provider that supports the OpenAI Responses API, and keep all your work on your own hardware. See the **Quickstart** in the docs to get started.
- **Admin setup wizard** — New servers walk the first admin through connecting a model provider, choosing models, picking background models, and deciding who can sign up.
- **Agent Swarm** — Multi-model workflows, previously called Model Council, are now Agent Swarm.
- **Guided tour** — The in-app tour is split into short sections you can skip, and now covers memory, scheduled tasks, workflows, the canvas, and shell sessions.
