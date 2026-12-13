import type { ResponseInputItem } from "openai/resources/responses/responses";
import { isSandboxCapacityError } from "@meowbert/shared/docker-sandbox";
import { getToolGroupSummary } from "../agent-tools/index.js";
import { appendPromptEnvelopeDelta, type PromptEnvelope } from "./prompt-envelope.js";
import type { PreparedAgentRunContext } from "./runtime.js";
import { isSkillEnabledByConfig } from "@meowbert/shared";
import { isCodeModeRun } from "./run-code-mode.js";
import { getAvailableSkills, getSkillEntry } from "./skill-registry.js";
import type { LoadableCapability } from "../code-mode/tools-prompt.js";
import { buildSkillEnabledPromptDelta, findEnabledTools, findSkillsEnabledInHistory } from "./skill-prompt.js";

type EnableSkill = (skillId: string) => Promise<{ doc: string | null; toolNames: string[] }>;

export interface RunCapabilityInput {
  prepared: PreparedAgentRunContext;
  promptEnvelope: PromptEnvelope;
  // enable_skill entry point for this run, including on-demand built-in tool groups.
  enableSkillById: EnableSkill;
  conversationItems: ResponseInputItem[];
}

function isExpectedEnableFailure(message: string): boolean {
  return message.startsWith("Skill not found:") || message.startsWith("Skill disabled in server config:");
}

// A stopped run ends here, and once the host had no sandbox slot to spare, later skills would only wait again.
// True when the remaining skills and sources should be skipped.
function sandboxUnavailable(input: RunCapabilityInput, error: unknown): boolean {
  input.prepared.cancellationMonitor.signal.throwIfAborted();
  return isSandboxCapacityError(error);
}

// Each returns false once the sandbox is unavailable, so the next ones are skipped.
async function autoEnableSelectedSkills(input: RunCapabilityInput): Promise<boolean> {
  for (const skillId of input.prepared.runToolOptions.enabledSkills) {
    try {
      const enabledSkill = await input.enableSkillById(skillId);
      appendPromptEnvelopeDelta(input.promptEnvelope, {
        reason: "skill_enabled",
        role: "system",
        runScoped: true,
        content: buildSkillEnabledPromptDelta({
          skillId,
          doc: enabledSkill.doc,
          tools: findEnabledTools(enabledSkill.toolNames, input.prepared.activeSkillTools),
          insideExec: isCodeModeRun(input.prepared)
        })
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isExpectedEnableFailure(message)) {
        console.warn(`Failed to auto-enable skill ${skillId}: ${message}`);
      }
      if (sandboxUnavailable(input, error)) return false;
    }
  }
  return true;
}

async function autoEnableSelectedSources(input: RunCapabilityInput): Promise<boolean> {
  for (const sourceId of input.prepared.runToolOptions.enabledSources) {
    try {
      const enabledSource = await input.prepared.enableSourceById(sourceId);
      appendPromptEnvelopeDelta(input.promptEnvelope, {
        reason: "skill_enabled",
        role: "system",
        runScoped: true,
        content: buildSkillEnabledPromptDelta({
          skillId: sourceId,
          doc: enabledSource.doc,
          tools: findEnabledTools(enabledSource.toolNames, input.prepared.activeSkillTools),
          insideExec: isCodeModeRun(input.prepared),
          kindLabel: "Source"
        })
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.startsWith("Source not found:")) {
        console.warn(`Failed to auto-enable source ${sourceId}: ${message}`);
      }
      if (sandboxUnavailable(input, error)) return false;
    }
  }
  return true;
}

// History already carries these skills' prompt updates, so only their tools come back.
async function restoreSkillsEnabledInHistory(input: RunCapabilityInput): Promise<void> {
  const selected = new Set(input.prepared.runToolOptions.enabledSkills);
  for (const skillId of findSkillsEnabledInHistory(input.conversationItems)) {
    if (selected.has(skillId)) continue;
    try {
      await input.enableSkillById(skillId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isExpectedEnableFailure(message)) {
        console.warn(`Failed to restore skill ${skillId}: ${message}`);
      }
      if (sandboxUnavailable(input, error)) return;
    }
  }
}

// The skills a run may load that the composer did not already select, in catalog order. The prompt
// describes a skill whose manifest asks for that, or that this run was offered for a reason (a file the
// user attached, say), and only names the rest under their catalog group.
function listCatalogSkills(prepared: PreparedAgentRunContext): LoadableCapability[] {
  const rootDir = prepared.skillsRootDir;
  if (!rootDir) return [];
  const selected = new Set(prepared.runToolOptions.enabledSkills);
  return getAvailableSkills(rootDir, prepared.resolvedRunActorIsSuperAdmin, {
    isSkillEnabled: (manifest) => isSkillEnabledByConfig(prepared.settings, manifest.id)
      && (!prepared.settings.hostMode || manifest.host === "supported")
  }).filter((skill) => !selected.has(skill.id)).map((skill) => {
    const described = prepared.onDemandSkills.includes(skill.id) || getSkillEntry(rootDir, skill.id)?.manifest.listInPrompt === true;
    return { id: skill.id, name: skill.name, description: skill.description, ...(described ? {} : { listedUnder: skill.catalogGroup ?? "custom" }) };
  });
}

// Everything enable_skill can load in this run: catalog skills, skills offered only to this run (which
// the catalog may hide), and built-in tool groups. The tools section of the prompt lists them on every
// run, loaded or not, so the cached prompt prefix stays the same across runs.
export function resolveOnDemandCapabilities(prepared: PreparedAgentRunContext, onDemandToolGroups: string[]): LoadableCapability[] {
  // The Project Master has no enable_skill tool.
  if (prepared.isProjectMaster === true) return [];
  const catalog = listCatalogSkills(prepared);
  const listed = new Set(catalog.map((skill) => skill.id));
  const runSkills = prepared.onDemandSkills.filter((skillId) => !listed.has(skillId)).flatMap((skillId) => {
    const manifest = prepared.skillsRootDir ? getSkillEntry(prepared.skillsRootDir, skillId)?.manifest : undefined;
    return manifest ? [{ id: skillId, name: manifest.name, description: manifest.description }] : [];
  });
  const toolGroups = onDemandToolGroups.flatMap((groupId) => {
    const summary = getToolGroupSummary(groupId);
    return summary ? [{ id: groupId, ...summary }] : [];
  });
  return [...catalog, ...runSkills, ...toolGroups];
}

export async function enableRunCapabilities(input: RunCapabilityInput): Promise<void> {
  if (input.prepared.skillsRootDir) {
    if (!(await autoEnableSelectedSkills(input)) || !(await autoEnableSelectedSources(input))) return;
  }
  await restoreSkillsEnabledInHistory(input);
}
