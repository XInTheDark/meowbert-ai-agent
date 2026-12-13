# syntax=docker/dockerfile:1.7
# deep-ai-search ships as TypeScript; compile it here so only its output reaches the image.
# The compile needs the optional puppeteer packages' types; --ignore-scripts skips their Chrome
# download. The runtime stage below still leaves them out.
FROM node:22.23.4-trixie-slim AS deep-ai-search-builder
WORKDIR /build
COPY skills/deep-ai-search/package.json skills/deep-ai-search/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --ignore-scripts
COPY skills/deep-ai-search/tsconfig.json ./
COPY skills/deep-ai-search/src ./src
RUN npm run build

# trixie: packvcs needs git 2.40 or later, and bookworm has 2.39.
FROM node:22.23.4-trixie-slim
WORKDIR /app
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends \
  bash \
  ca-certificates \
  curl \
  git \
  jq \
  less \
  nfs-common \
  procps \
  python3 \
  python3-pip \
  unzip \
  util-linux \
  wget \
  xfsprogs \
  zip \
  && rm -rf /var/lib/apt/lists/*
RUN python3 -m pip install --no-cache-dir --break-system-packages pypdf
COPY scripts/install-agy.sh /tmp/install-agy.sh
RUN bash /tmp/install-agy.sh /usr/local/bin && rm -f /tmp/install-agy.sh
ENV AGY_CLI_DISABLE_AUTO_UPDATE=true
# rclone and packvcs copy Memory history to workspace storage.
RUN set -eu; \
  case "$TARGETARCH" in \
    amd64) rclone_sha=349ac8fba6ff65d6247043f1750cdcb518ec5d500ef91463a10d37c0ccdf3702 ;; \
    arm64) rclone_sha=7e1e8d69654941b7b7df84ee74c5f7fb09cce7d5496947fb7bf16b55ff427d10 ;; \
    *) echo "Unsupported rclone architecture: $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  rclone_name="rclone-v1.75.2-linux-${TARGETARCH}"; \
  curl -fsSL "https://github.com/rclone/rclone/releases/download/v1.75.2/${rclone_name}.zip" -o /tmp/rclone.zip; \
  echo "$rclone_sha  /tmp/rclone.zip" | sha256sum --check -; \
  unzip -q /tmp/rclone.zip "${rclone_name}/rclone" -d /tmp; \
  install -m 755 "/tmp/${rclone_name}/rclone" /usr/local/bin/rclone; \
  mkdir -p /usr/local/share/licenses/rclone; \
  curl -fsSL "https://raw.githubusercontent.com/rclone/rclone/v1.75.2/COPYING" -o /usr/local/share/licenses/rclone/COPYING; \
  rclone version; \
  rm -rf /tmp/rclone.zip "/tmp/${rclone_name}"
# packvcs is always the latest release. Its checksum file changes with each one, which re-runs the install.
ADD https://github.com/XInTheDark/packvcs/releases/latest/download/packvcs-x86_64-unknown-linux-musl.tar.gz.sha256 /tmp/packvcs-latest
RUN set -eu; \
  case "$TARGETARCH" in \
    amd64) packvcs_arch=x86_64 ;; \
    arm64) packvcs_arch=aarch64 ;; \
    *) echo "Unsupported packvcs architecture: $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  archive="packvcs-${packvcs_arch}-unknown-linux-musl.tar.gz"; \
  url=https://github.com/XInTheDark/packvcs/releases/latest/download; \
  mkdir /tmp/packvcs; cd /tmp/packvcs; \
  curl -fsSLO "$url/$archive"; \
  curl -fsSLO "$url/$archive.sha256"; \
  sha256sum --check "$archive.sha256"; \
  tar -xzf "$archive"; \
  install -m 755 packvcs git-remote-packvcs /usr/local/bin/; \
  install -D -m 644 LICENSE /usr/local/share/licenses/packvcs/LICENSE; \
  packvcs --version; \
  cd /; rm -rf /tmp/packvcs /tmp/packvcs-latest
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/backend-core/package.json packages/backend-core/package.json
COPY packages/run-executor/package.json packages/run-executor/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY stubs stubs
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci --workspace packages/shared --workspace packages/backend-core --workspace packages/run-executor --workspace apps/worker --include-workspace-root=false
COPY packages/shared/tsconfig.json packages/shared/tsconfig.json
COPY packages/shared/src packages/shared/src
COPY packages/backend-core/tsconfig.json packages/backend-core/tsconfig.json
COPY packages/backend-core/src packages/backend-core/src
COPY packages/run-executor/tsconfig.json packages/run-executor/tsconfig.json
COPY packages/run-executor/src packages/run-executor/src
COPY apps/worker/tsconfig.json apps/worker/tsconfig.json
COPY apps/worker/src apps/worker/src
RUN npm run build --workspace packages/shared && npm run build --workspace packages/backend-core && npm run build --workspace packages/run-executor && npm run build --workspace apps/worker
COPY prompt-texts prompt-texts
COPY skills skills
COPY --from=deep-ai-search-builder /build/dist skills/deep-ai-search/dist
RUN cd /app/skills/deep-ai-search && npm ci --omit=dev --omit=optional
COPY apps/worker/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["npm", "run", "start", "--workspace", "apps/worker"]
