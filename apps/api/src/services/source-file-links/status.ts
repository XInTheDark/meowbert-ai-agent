import type {
  SourceFileLink,
  SourceFileLinkLocalSnapshot,
  SourceFileLinkProvider,
  SourceFileLinkRemoteSnapshot,
  SourceFileLinkStatusDetails,
  SourceFileLinkSyncStatus
} from "./types.js";

function getProviderLabel(provider: SourceFileLinkProvider): string {
  if (provider === "google-drive") {
    return "Google Drive";
  }
  if (provider === "pcloud") {
    return "pCloud";
  }
  if (provider === "rclone") {
    return "rclone";
  }
  return "OneDrive";
}

function getLinkNoun(link: SourceFileLink): string {
  return link.linkKind === "folder" ? "folder" : "file";
}

function hasLocalBaseline(link: SourceFileLink): boolean {
  return Boolean(
    link.lastSyncedLocalHash
      || link.lastSyncedLocalModifiedAt
      || link.lastSyncedLocalSizeBytes !== null
  );
}

function hasRemoteBaseline(link: SourceFileLink): boolean {
  return Boolean(
    link.lastSyncedRemoteEtag
      || link.lastSyncedRemoteCtag
      || link.lastSyncedRemoteModifiedAt
      || link.lastSyncedRemoteSizeBytes !== null
  );
}

function compareNullableString(left: string | null, right: string | null): boolean {
  return (left ?? null) === (right ?? null);
}

function compareNullableNumber(left: number | null, right: number | null): boolean {
  return (left ?? null) === (right ?? null);
}

export function didSourceFileLinkLocalChange(
  link: SourceFileLink,
  local: SourceFileLinkLocalSnapshot
): boolean {
  if (!local.exists) {
    return hasLocalBaseline(link);
  }
  if (local.kind !== link.linkKind) {
    return true;
  }

  if (link.lastSyncedLocalHash && local.hash) {
    return link.lastSyncedLocalHash !== local.hash;
  }

  return !(
    compareNullableNumber(link.lastSyncedLocalSizeBytes, local.sizeBytes)
    && compareNullableString(link.lastSyncedLocalModifiedAt, local.modifiedAt)
  );
}

export function didSourceFileLinkRemoteChange(
  link: SourceFileLink,
  remote: SourceFileLinkRemoteSnapshot | null
): boolean {
  if (!remote) {
    return hasRemoteBaseline(link);
  }
  if (remote.kind !== link.linkKind) {
    return true;
  }

  if (link.lastSyncedRemoteEtag && remote.eTag) {
    return link.lastSyncedRemoteEtag !== remote.eTag;
  }

  if (link.lastSyncedRemoteCtag && remote.cTag) {
    return link.lastSyncedRemoteCtag !== remote.cTag;
  }

  return !(
    compareNullableString(link.lastSyncedRemoteModifiedAt, remote.modifiedAt)
    && compareNullableNumber(link.lastSyncedRemoteSizeBytes, remote.sizeBytes)
  );
}

type SyncVerdict = Pick<
  SourceFileLinkStatusDetails,
  "status" | "canPull" | "canPush" | "supportsForcePull" | "supportsForcePush" | "message"
>;

function syncVerdict(
  status: SourceFileLinkSyncStatus,
  message: string | null,
  actions: { pull?: boolean; push?: boolean; forcePull?: boolean; forcePush?: boolean } = {}
): SyncVerdict {
  return {
    status,
    canPull: actions.pull ?? false,
    canPush: actions.push ?? false,
    supportsForcePull: actions.forcePull ?? false,
    supportsForcePush: actions.forcePush ?? false,
    message
  };
}

/** Which side changed decides the status and the sync actions it allows; missing copies and fetch errors come first. */
function decideSyncVerdict(
  input: {
    link: SourceFileLink;
    local: SourceFileLinkLocalSnapshot;
    remote: SourceFileLinkRemoteSnapshot | null;
    remoteFetchError?: string | null;
  },
  changes: { localChanged: boolean; remoteChanged: boolean }
): SyncVerdict {
  const providerLabel = getProviderLabel(input.link.provider);
  const noun = getLinkNoun(input.link);

  if (input.remoteFetchError) {
    return syncVerdict("error", input.remoteFetchError);
  }
  if (!input.local.exists && input.remote === null) {
    return syncVerdict("error", `Both the local working copy and the remote ${providerLabel} ${noun} are missing.`);
  }
  if (!input.local.exists) {
    return syncVerdict(
      "missing_local",
      input.remote
        ? `The local working copy is missing. Pull to restore it from ${providerLabel}.`
        : "The local working copy is missing.",
      { pull: input.remote !== null }
    );
  }
  if (input.remote === null) {
    return syncVerdict("missing_remote", `The remote ${providerLabel} ${noun} no longer exists.`);
  }
  if (changes.localChanged && changes.remoteChanged) {
    return syncVerdict(
      "conflict",
      `Both the local ${noun} and the ${providerLabel} ${noun} changed since the last sync.`,
      { pull: true, push: true, forcePull: true, forcePush: true }
    );
  }
  if (changes.localChanged) {
    return syncVerdict(
      "local_modified",
      `The local working copy changed and can be pushed back to ${providerLabel}.`,
      { pull: true, push: true, forcePull: true }
    );
  }
  if (changes.remoteChanged) {
    return syncVerdict(
      "remote_modified",
      `The ${providerLabel} ${noun} changed and can be pulled into the local working copy.`,
      { pull: true, forcePush: true }
    );
  }
  return syncVerdict("synced", null);
}

export function buildSourceFileLinkStatus(input: {
  link: SourceFileLink;
  local: SourceFileLinkLocalSnapshot;
  remote: SourceFileLinkRemoteSnapshot | null;
  remoteFetchError?: string | null;
}): SourceFileLinkStatusDetails {
  const localChanged = didSourceFileLinkLocalChange(input.link, input.local);
  const remoteChanged = didSourceFileLinkRemoteChange(input.link, input.remote);
  const verdict = decideSyncVerdict(input, { localChanged, remoteChanged });
  return {
    link: input.link,
    status: verdict.status,
    local: input.local,
    remote: input.remote,
    localChanged,
    remoteChanged,
    canPull: verdict.canPull,
    canPush: verdict.canPush,
    supportsForcePull: verdict.supportsForcePull,
    supportsForcePush: verdict.supportsForcePush,
    message: verdict.message
  };
}
