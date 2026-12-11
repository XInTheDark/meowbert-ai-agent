import fs from "node:fs/promises";
import path from "node:path";
import { readLiveMountEntries } from "../docker-sandbox-mounts.js";

// Whether a path sits on an rclone FUSE mount. packvcs must not treat such a folder as a local
// disk: it would count uploads as stored while they are still waiting, and could then delete the
// history they replace.
export async function isOnRcloneMount(target: string, mountInfoPath = "/proc/self/mountinfo"): Promise<boolean> {
  const mountInfo = await fs.readFile(mountInfoPath, "utf8").catch(() => null);
  if (mountInfo === null) return false;
  const resolved = path.resolve(target);
  // Entries come deepest first, so the first containing one is the file system in use.
  const mount = readLiveMountEntries(mountInfo).find((entry) =>
    resolved === entry.mountPoint || resolved.startsWith(entry.mountPoint.endsWith("/") ? entry.mountPoint : `${entry.mountPoint}/`));
  return mount?.filesystemType.startsWith("fuse.rclone") ?? false;
}
