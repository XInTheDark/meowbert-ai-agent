import { describe, expect, it } from "vitest";
import { parseRcloneRemoteAddress } from "./storage-rclone-remote.js";

describe("parseRcloneRemoteAddress", () => {
  it("splits a remote into its config name and folder", () => {
    expect(parseRcloneRemoteAddress("gdrive:meowbert-data")).toEqual({ name: "gdrive", path: "meowbert-data" });
    expect(parseRcloneRemoteAddress("gdrive:")).toEqual({ name: "gdrive", path: "" });
    expect(parseRcloneRemoteAddress("gdrive:/data/files/")).toEqual({ name: "gdrive", path: "data/files" });
  });

  it("has no config section for inline remotes and plain paths", () => {
    expect(parseRcloneRemoteAddress(":drive:data")).toBeNull();
    expect(parseRcloneRemoteAddress("gdrive,root_folder_id=abc:data")).toBeNull();
    expect(parseRcloneRemoteAddress("/mnt/storage")).toBeNull();
  });
});
