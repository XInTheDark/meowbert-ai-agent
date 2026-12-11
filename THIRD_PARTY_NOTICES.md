# Third-Party Notices

Meowbert is licensed under the GNU Affero General Public License v3.0 (see `LICENSE`). This repository also includes the third-party material below, which remains under its original license. npm dependencies are not vendored; their licenses ship with each package.

| Path | Source | License |
| --- | --- | --- |
| `skills/openai-doc/` | OpenAI curated skills ([openai/skills](https://github.com/openai/skills)), with local modifications | Apache License 2.0, see `skills/openai-doc/LICENSE.txt` |
| `packages/run-executor/src/context-management-v2/token-budget.ts`, `token-usage.ts`, `token-estimation.ts` | Budget and token-estimation logic adapted from [openai/codex](https://github.com/openai/codex/tree/970111f6cb62cc02fe36a82ea7d71b37a2889c97/codex-rs/core/src), Copyright 2025 OpenAI, with local modifications | Apache License 2.0, see `packages/run-executor/src/context-management-v2/CODEX-LICENSE.txt` |
| `skills/google-workspace/` | Portions derived from [google_workspace_mcp](https://github.com/taylorwilsdon/google_workspace_mcp) by Taylor Wilsdon, with local modifications | MIT, see `skills/google-workspace/LICENSE.google-workspace-mcp` |
| `promo-website/assets/fonts/google-sans.woff2` | [Google Sans](https://github.com/googlefonts/googlesans) (Latin subset from Google Fonts) | SIL Open Font License 1.1, see `promo-website/assets/fonts/OFL-google-sans.txt` |
| `promo-website/assets/fonts/google-sans-code.woff2` | [Google Sans Code](https://github.com/googlefonts/googlesans-code) (Latin subset from Google Fonts) | SIL Open Font License 1.1, see `promo-website/assets/fonts/OFL-google-sans-code.txt` |

## proper-lockfile

The run executor uses proper-lockfile 4.1.2 for cooperative Memory write coordination. It is licensed under MIT, copyright (c) 2018 Made With MOXY Lda. The complete license ships in the npm package.

## rclone

Meowbert Desktop bundles rclone 1.75.2 for macOS live Google Drive folders, and the sandbox runtime and worker images include the Linux build of the same version.

- Project: https://rclone.org/ and https://github.com/rclone/rclone
- License: MIT
- Copyright: (C) 2012 Nick Craig-Wood
- The complete MIT license and rclone README ship alongside the bundled binaries.
- Build downloads are pinned by version and SHA-256 for macOS and Linux, amd64 and arm64. In the sandbox and worker images the license is at `/usr/local/share/licenses/rclone/`.

## packvcs

The sandbox runtime and worker images include the latest packvcs release.

- Project: https://github.com/XInTheDark/packvcs
- License: MIT, shipped at `/usr/local/share/licenses/packvcs/LICENSE`.

## Sparkle

Meowbert Desktop uses electron-sparkle 0.2.0 (MIT) to integrate Sparkle 2.9.6 on macOS.

- Bridge: https://github.com/biw/electron-sparkle; its MIT license ships in the npm package.
- Framework: https://github.com/sparkle-project/Sparkle; its complete license and component notices ship in the app at `Contents/Resources/ThirdPartyLicenses/Sparkle-LICENSE.txt`.
- The pinned npm package includes the Sparkle distribution and native bridge; packaging verifies the framework archive's SHA-256 before extraction.
