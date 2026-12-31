import { z } from "zod";

export const WORKSPACE_TYPES = ["standard", "code"] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

export const workspaceTypeSchema = z.enum(WORKSPACE_TYPES);

export function normalizeWorkspaceType(value: unknown): WorkspaceType {
  return value === "code" ? "code" : "standard";
}
