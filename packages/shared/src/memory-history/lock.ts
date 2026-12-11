import fs from "node:fs/promises";
import path from "node:path";
import lockfile from "proper-lockfile";

// The API and worker both write a workspace's history on a shared volume. "repo" serializes
// commits, restores and trimming; "push" keeps two copies to storage from running at once.
export async function withHistoryLock<T>(dir: string, name: "repo" | "push", work: () => Promise<T>, wait = true): Promise<T> {
  // proper-lockfile tracks locks by the locked path, so each name locks its own folder and one
  // can be held inside the other.
  const target = path.join(dir, `${name}-target`);
  await fs.mkdir(target, { recursive: true });
  const release = await lockfile.lock(await fs.realpath(target), {
    lockfilePath: path.join(dir, `${name}.lock`),
    stale: 60_000,
    update: 10_000,
    retries: wait ? { retries: 120, factor: 1.2, minTimeout: 100, maxTimeout: 1_000 } : 0
  });
  try {
    return await work();
  } finally {
    await release();
  }
}

export function isLockedError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ELOCKED";
}
