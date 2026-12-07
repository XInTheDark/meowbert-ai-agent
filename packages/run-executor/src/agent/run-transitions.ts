import type { SkillSummary } from "./skill-registry.js";
import type { AgentExecutionState, AgentRunTimingState, PromptEnvelopeState } from "./execution-types.js";
import { appendPromptEnvelopeDelta } from "./prompt-envelope.js";
import { enableRunCapabilities } from "./run-capabilities.js";
import type { PreparedAgentRunContext } from "./runtime.js";

/** Tells the model, once, that a timed task reached its deadline and this turn must wrap it up. */
export function createTimedRunFinalizationInjector(
  promptEnvelope: PromptEnvelopeState,
  runTiming: AgentRunTimingState
): () => void {
  return () => {
    if (runTiming.timedRunFinalizationPromptInjected) {
      return;
    }
    appendPromptEnvelopeDelta(promptEnvelope, {
      reason: "timed-run-finalizing",
      role: "system",
      runScoped: true,
      content: [
        "The timed task's deadline has been reached.",
        "This is the final wrap-up turn.",
        "Do not continue the recurring loop.",
        "`final_response` is now available.",
        "`wait` and `stop_task` are unavailable."
      ].join(" ")
    });
    runTiming.timedRunFinalizationPromptInjected = true;
  };
}

/**
 * Starts the sandbox on demand. In a Quick mode run this also ends Quick mode: the full system
 * prompt and the run's skills and sources are added, and `onFullSystemPrompt` reports the switch.
 */
export function createQuickModeSandboxInitializer(input: {
  prepared: PreparedAgentRunContext;
  promptEnvelope: PromptEnvelopeState;
  state: AgentExecutionState;
  fullSystemPrompt: string;
  enableSkillById: (skillId: string) => Promise<{ doc: string | null; toolNames: string[] }>;
  onDemandCapabilities: SkillSummary[];
  onFullSystemPrompt: (systemPrompt: string) => void;
}): () => Promise<{ alreadyInitialized: boolean }> {
  const { prepared, promptEnvelope, state } = input;
  return async () => {
    const initialized = await prepared.initializeSandbox();
    if (state.quickModeActive) {
      appendPromptEnvelopeDelta(promptEnvelope, {
        reason: "quick-mode-sandbox-initialized",
        role: "system",
        runScoped: true,
        content: [
          "Quick mode has ended. The sandbox and full task tools are now available.",
          "Follow this task system prompt for the rest of the run:",
          input.fullSystemPrompt
        ].join("\n\n")
      });
      await enableRunCapabilities({
        prepared,
        promptEnvelope,
        enableSkillById: input.enableSkillById,
        onDemandCapabilities: input.onDemandCapabilities,
        conversationItems: state.dispatchState.conversationItems
      });
      input.onFullSystemPrompt(input.fullSystemPrompt);
      state.quickModeActive = false;
    }
    return initialized;
  };
}
