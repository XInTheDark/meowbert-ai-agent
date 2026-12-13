import { resolveCodeModeForModel } from "@meowbert/shared";
import type { PreparedAgentRunContext } from "./runtime.js";

export function isBridgeRun(prepared: PreparedAgentRunContext): boolean {
  return prepared.settings.bridgeMode === true || prepared.runtimeModelType === "agy_acp";
}

// Code mode is a workspace experiment that each model can opt out of; the Master never uses it.
// Bridge runs always use it: the Desktop MCP tool list is fixed to the code-mode layout, and the
// task's model, whose opt-out this is, never sees the tools there.
export function isCodeModeRun(prepared: PreparedAgentRunContext): boolean {
  if (isBridgeRun(prepared)) return true;
  return prepared.snapshot.code_mode_enabled === true
    && prepared.isProjectMaster !== true
    && resolveCodeModeForModel(prepared.runtimeModel, prepared.snapshot.platform_model_metadata);
}
