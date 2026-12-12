import { findStorageBackendById } from "@meowbert/shared/storage-backends";
import { isGoogleDriveRcloneRemote } from "@meowbert/shared/storage-rclone-remote";
import { config } from "../../lib/config.js";

// Whether a run's workspace files are stored on Google Drive, so the run can offer Drive search
// for them. The answer comes from the rclone config and is kept for a few minutes, since
// every run start asks.
const ANSWER_TTL_MS = 5 * 60_000;
const answers = new Map<string, { expiresAt: number; value: Promise<boolean> }>();

export function resolveDriveStorageSearch(storageBackendId: string | undefined): Promise<boolean> {
  const backend = storageBackendId ? findStorageBackendById(config.storage, storageBackendId) : null;
  const rcloneRemote = backend?.rcloneRemote;
  if (!rcloneRemote) return Promise.resolve(false);
  const cached = answers.get(rcloneRemote);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = isGoogleDriveRcloneRemote({ rcloneRemote, rcloneConfigPath: config.storage.rcloneConfigPath });
  answers.set(rcloneRemote, { expiresAt: Date.now() + ANSWER_TTL_MS, value });
  return value;
}
