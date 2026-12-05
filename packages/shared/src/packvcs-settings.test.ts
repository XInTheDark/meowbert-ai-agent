import { describe, expect, it } from "vitest";
import { packvcsConfigCipher } from "./packvcs-crypto.js";
import {
  PackvcsSettingsError,
  listRcloneRemoteNames,
  normalizePackvcsRcloneConfig,
  normalizePackvcsRepositories
} from "./packvcs-settings.js";
import { createSecretCipher } from "./secret-crypto.js";

describe("packvcs settings", () => {
  it("accepts a pasted rclone.conf and lists its remotes", () => {
    const config = normalizePackvcsRcloneConfig("\r\n# mine\r\n[gdrive]\r\ntype = drive\r\n\r\n[backup]\r\ntype = local\r\n");
    expect(config).toBe("# mine\n[gdrive]\ntype = drive\n\n[backup]\ntype = local\n");
    expect(listRcloneRemoteNames(config)).toEqual(["gdrive", "backup"]);
  });

  it("refuses a file that tasks couldn't use", () => {
    expect(() => normalizePackvcsRcloneConfig("type = drive")).toThrow(PackvcsSettingsError);
    expect(() => normalizePackvcsRcloneConfig("# Encrypted rclone configuration File\nRCLONE_ENCRYPT_V0:\nabc")).toThrow(/encrypted/);
    expect(() => normalizePackvcsRcloneConfig("[a]\n" + "x".repeat(70_000))).toThrow(/64 KB/);
  });

  it("checks the repository folder against the config's remotes", () => {
    expect(normalizePackvcsRepositories(" rclone://gdrive:repos/ ", ["gdrive"])).toBe("rclone://gdrive:repos");
    expect(normalizePackvcsRepositories("rclone://:local:/srv/repos", [])).toBe("rclone://:local:/srv/repos");
    expect(normalizePackvcsRepositories("  ", ["gdrive"])).toBeNull();
    expect(() => normalizePackvcsRepositories("rclone://other:repos", ["gdrive"])).toThrow(/no remote named other/);
    expect(() => normalizePackvcsRepositories("gdrive:repos", ["gdrive"])).toThrow(PackvcsSettingsError);
  });

  it("encrypts the config so that only its own purpose and secret read it", () => {
    const stored = packvcsConfigCipher.encrypt("[gdrive]\ntoken = secret\n", "server-secret");
    expect(stored).not.toContain("secret\n");
    expect(packvcsConfigCipher.decrypt(stored, "server-secret")).toBe("[gdrive]\ntoken = secret\n");
    expect(() => packvcsConfigCipher.decrypt(stored, "other-secret")).toThrow();
    expect(() => createSecretCipher({ salt: "another-purpose", label: "other" }).decrypt(stored, "server-secret")).toThrow();
  });
});
