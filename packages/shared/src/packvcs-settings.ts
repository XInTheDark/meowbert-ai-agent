// A workspace's packvcs setup: the rclone config its tasks use and where its repositories live.

export const PACKVCS_RCLONE_CONFIG_MAX_LENGTH = 64 * 1024;
export const PACKVCS_REPOSITORIES_MAX_LENGTH = 500;

// What a run needs to set the workspace up. A null config means the setup was removed.
export interface PackvcsRunSettings {
  revision: number;
  // The packvcs installation id that every project in the workspace shares.
  installationId: string;
  rcloneConfig: string | null;
  repositories: string | null;
}

// What the settings page shows. The config holds credentials and is never sent back.
export interface WorkspacePackvcsSettings {
  configured: boolean;
  remotes: string[];
  repositories: string | null;
  installationId: string | null;
  updatedAt: string | null;
}

export interface WorkspacePackvcsCopySource {
  workspaceId: string;
  name: string;
}

export class PackvcsSettingsError extends Error {}

export function listRcloneRemoteNames(config: string): string[] {
  const names = new Set<string>();
  for (const line of config.split(/\r?\n/)) {
    const match = line.trim().match(/^\[([^\]\r\n]+)\]$/);
    if (match) names.add(match[1].trim());
  }
  return [...names];
}

export function normalizePackvcsRcloneConfig(input: string): string {
  const config = input.replace(/\r\n?/g, "\n").trim();
  if (config.length > PACKVCS_RCLONE_CONFIG_MAX_LENGTH) {
    throw new PackvcsSettingsError("rclone.conf is larger than 64 KB.");
  }
  if (/^RCLONE_ENCRYPT_V\d+:/m.test(config)) {
    throw new PackvcsSettingsError("This rclone.conf is encrypted. Paste a decrypted copy, from rclone config show.");
  }
  if (listRcloneRemoteNames(config).length === 0) {
    throw new PackvcsSettingsError("rclone.conf has no remotes. Paste the whole file, including its [name] lines.");
  }
  return config + "\n";
}

// An rclone:// folder on one of the config's remotes, or on an on-the-fly remote such as :local:.
export function normalizePackvcsRepositories(input: string | null, remotes: string[]): string | null {
  const address = input?.trim() ?? "";
  if (!address) return null;
  if (address.length > PACKVCS_REPOSITORIES_MAX_LENGTH || /[\r\n]/.test(address)) {
    throw new PackvcsSettingsError("The repository folder must be a single line of at most 500 characters.");
  }
  const match = address.match(/^rclone:\/\/(:?)([^:]+):(.*)$/);
  if (!match) {
    throw new PackvcsSettingsError("The repository folder must look like rclone://remote:folder.");
  }
  if (!match[1] && !remotes.includes(match[2])) {
    throw new PackvcsSettingsError(`rclone.conf has no remote named ${match[2]}.`);
  }
  return address.replace(/\/+$/, "");
}
