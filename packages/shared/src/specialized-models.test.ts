import { describe, expect, it } from "vitest";
import type { PlatformAgentPreset } from "./agent-presets.js";
import {
  normalizePlatformSpecializedModels,
  resolveFastModel,
  resolveFastModelConfig,
  resolveInternalModel,
  resolveInternalModelConfig
} from "./specialized-models.js";

const presets: PlatformAgentPreset[] = [
  {
    id: "internal-mini",
    name: "internal-mini",
    description: "Internal mini",
    requiresSuperAdmin: false,
    hidden: true,
    payload: {
      model: "gpt-6.2-sol",
      responses: {
        reasoning: { effort: "low" }
      }
    }
  },
  {
    id: "swarm-preset",
    name: "Swarm",
    description: "Swarm preset",
    requiresSuperAdmin: false,
    mode: "agent_swarm",
    leaderAgentId: "internal-mini",
    payload: { model: "should-not-resolve" }
  }
];

describe("platform specialized models", () => {
  it("normalizes only non-empty model identifiers", () => {
    expect(normalizePlatformSpecializedModels({
      fastModel: "  gpt-fast  ",
      memorySynthesisAgent: "  memory-refresh  ",
      reviewerAgent: "  quality-review  "
    })).toEqual({
      internalModel: null,
      fastModel: "gpt-fast",
      memorySynthesisAgent: "memory-refresh",
      reviewerAgent: "quality-review",
      subagentFastAgent: null
    });
  });

  it("falls back to the resolved task model when no fast model is configured", () => {
    expect(resolveFastModel({
      specializedModels: { internalModel: null, fastModel: null, memorySynthesisAgent: null, reviewerAgent: null, subagentFastAgent: null },
      fallbackModel: "gpt-task"
    })).toBe("gpt-task");
    expect(resolveFastModel({
      specializedModels: { internalModel: null, fastModel: "gpt-fast", memorySynthesisAgent: "memory-refresh", reviewerAgent: "quality-review", subagentFastAgent: null },
      fallbackModel: "gpt-task"
    })).toBe("gpt-fast");
  });

  it("uses the configured internal model, or the server default when none is set", () => {
    const unset = normalizePlatformSpecializedModels({});
    expect(resolveInternalModel({ specializedModels: unset, fallbackModel: "config-default" })).toBe("config-default");
    expect(resolveInternalModel({
      specializedModels: normalizePlatformSpecializedModels({ internalModel: " gpt-mini " }),
      fallbackModel: "config-default"
    })).toBe("gpt-mini");
  });

  it("resolves Agent Preset IDs to their model and responses payload for fastModel and internalModel", () => {
    const specializedModels = normalizePlatformSpecializedModels({
      fastModel: "internal-mini",
      internalModel: "internal-mini"
    });

    expect(resolveFastModelConfig({ specializedModels, fallbackModel: "gpt-task", agentPresets: presets })).toEqual({
      model: "gpt-6.2-sol",
      modelPayload: { reasoning: { effort: "low", summary: "detailed" } }
    });
    expect(resolveInternalModelConfig({ specializedModels, fallbackModel: "config-default", agentPresets: presets })).toEqual({
      model: "gpt-6.2-sol",
      modelPayload: { reasoning: { effort: "low", summary: "detailed" } }
    });
    expect(resolveFastModel({ specializedModels, fallbackModel: "gpt-task", agentPresets: presets })).toBe("gpt-6.2-sol");
    expect(resolveInternalModel({ specializedModels, fallbackModel: "config-default", agentPresets: presets })).toBe("gpt-6.2-sol");
  });

  it("ignores agent_swarm presets and leaves raw model IDs unchanged", () => {
    const specializedModels = normalizePlatformSpecializedModels({
      fastModel: "swarm-preset",
      internalModel: "gpt-raw"
    });

    expect(resolveFastModelConfig({ specializedModels, fallbackModel: "gpt-task", agentPresets: presets })).toEqual({
      model: "swarm-preset",
      modelPayload: {}
    });
    expect(resolveInternalModelConfig({ specializedModels, fallbackModel: "config-default", agentPresets: presets })).toEqual({
      model: "gpt-raw",
      modelPayload: {}
    });
  });
});
