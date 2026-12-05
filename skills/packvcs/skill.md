---
name: packvcs
description: Keep git repositories on rclone remotes or plain directories with packvcs.
---

# packvcs

packvcs stores git repositories on Google Drive, any other `rclone` remote, or a plain directory, with no server. Once a remote is set up, ordinary `git push`, `fetch`, `pull` and `clone` work with it.

The documentation is at https://xinthedark.github.io/packvcs/stable/. Start with the [quick start](https://xinthedark.github.io/packvcs/stable/guide/quick-start.html); the [command line reference](https://xinthedark.github.io/packvcs/stable/reference/cli.html), [maintenance](https://xinthedark.github.io/packvcs/stable/guide/maintenance.html), [conflicts](https://xinthedark.github.io/packvcs/stable/guide/conflicts.html) and [troubleshooting](https://xinthedark.github.io/packvcs/stable/guide/troubleshooting.html) pages cover the rest.

## Setup

The workspace owner adds `rclone.conf` under Workspace Settings, in the packvcs tab. `rclone` and `packvcs` then find it on their own, and `rclone listremotes` shows what is available. `$MEOWBERT_PACKVCS_REPOSITORIES`, when set, is where this workspace keeps its repositories. If there is no remote to use, ask the user to add it there rather than asking for credentials in chat. Cloud remotes need network access, and read-only tasks don't get the workspace setup.

## Use

Create a repository and push an existing git repository to it:

```bash
packvcs init rclone://gdrive:repos/project
```

```bash
packvcs setup-remote packvcs rclone://gdrive:repos/project
```

```bash
git push -u packvcs main
```

Clone one with `packvcs clone rclone://gdrive:repos/project`, which also fetches conflict refs. Each repository needs its own folder. Don't replace an existing `origin` unless the user wants that. Without a cloud account, `rclone://:local:/some/directory` works as an address.

A push or fetch on Drive takes several seconds, and a large first clone or push can outlast a normal command timeout.

## Compaction and conflicts

`packvcs status <remote>` shows the pushes waiting to be compacted and whether this installation may compact them. `packvcs compact <remote>` does it. With the workspace setup, the whole workspace counts as one installation, so any project can compact a repository created here. A repository created elsewhere names its own compactor; pushing to it still works.

When 2 pushes collide, packvcs keeps both as conflict refs. List them with `packvcs conflicts list <remote>`, merge them, and push as the conflicts page describes.

## Care

packvcs is young, so don't let it be the only copy of anything important. Ask the user before `--takeover`, `--force`, `packvcs policy set`, `packvcs conflicts drop` or `packvcs doctor --reset-watermarks`, since each can override a safety check or discard history. Don't print, copy or commit `rclone.conf`; `rclone config show` prints its secrets too.

## Commands running on the user's computer

When commands run directly on the user's computer rather than in a sandbox, the workspace setup is not applied and `HOME` is the project folder. packvcs and `rclone` may not be installed there; say so instead of installing them. To use that computer's own `rclone` setup, run the command with the user's home directory:

```bash
HOME="$(eval echo "~$(id -un)")" git push packvcs main
```
