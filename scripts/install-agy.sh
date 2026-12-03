#!/usr/bin/env bash
# Installs a pinned Antigravity CLI (agy) build into the API and worker images.
# To update: take version, url and sha512 for each platform from
# https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_<amd64|arm64>.json
set -euo pipefail

AGY_VERSION="1.5.22"
AGY_RELEASE_BASE="https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608"
target_dir="${1:-/usr/local/bin}"

case "$(uname -m)" in
  x86_64|amd64)
    url="$AGY_RELEASE_BASE/linux-x64/cli_linux_x64.tar.gz"
    sha512="eeaee801572073a8fa8c1b9faaac62fd2d7e9b76e8b9bd27d5f14707cfa5c64ee8661e08e57ebba8a25efe0714c5fe9d029a29e0412c352eb6714c9699d1fb35"
    ;;
  arm64|aarch64)
    url="$AGY_RELEASE_BASE/linux-arm/cli_linux_arm64.tar.gz"
    sha512="c42f8dbf045f4041634155bcc42ad8297cbe34bf6c3e08da87cb31d9b857556496dc6bb06c57ada81e6010457c750008bacd7a4d6d599b3c951870681a857f2b"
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
