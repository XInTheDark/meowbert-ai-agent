#!/usr/bin/env bash
# Installs a pinned Antigravity CLI (agy) build into the API and worker images.
# To update: take version, url and sha512 for each platform from
# https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_<amd64|arm64>.json
set -euo pipefail

AGY_VERSION="1.6.4"
AGY_RELEASE_BASE="https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512"
target_dir="${1:-/usr/local/bin}"

case "$(uname -m)" in
  x86_64|amd64)
    url="$AGY_RELEASE_BASE/linux-x64/cli_linux_x64.tar.gz"
    sha512="ec5844c3130cd78b9ccdb10ec9bf6f6ec960933b4cc3efe7c23c6a80b4635591d2a4b3cc9d8e25c5afe0b60adddca3452cbea67112bade42f09240ad5e1d3272"
    ;;
  arm64|aarch64)
    url="$AGY_RELEASE_BASE/linux-arm/cli_linux_arm64.tar.gz"
    sha512="4ccca64dd7eb8aafcc0513350f4d7f3b46c71c2a71751eca329a0c492b4c59fe627d9e741786dcba0fb02c70143747392eb1380573ce0629690868afee409265"
    ;;
  *)
    echo "Unsupported architecture for agy: $(uname -m)" >&2
    exit 1
    ;;
esac

staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

curl -fsSL -o "$staging/agy.tar.gz" "$url"
echo "$sha512  $staging/agy.tar.gz" | sha512sum -c -
tar -xzf "$staging/agy.tar.gz" -C "$staging" antigravity
install -m 0755 "$staging/antigravity" "$target_dir/agy"

installed="$("$target_dir/agy" --version)"
echo "Installed agy: $installed"
case "$installed" in
  *"$AGY_VERSION"*) ;;
  *) echo "Expected agy $AGY_VERSION" >&2; exit 1 ;;
esac
