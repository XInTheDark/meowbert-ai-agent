import {
  findPlatformAgentPresetById,
  resolvePlatformAgentPresetMode,
  type PlatformAgentPreset
} from "./agent-presets.js";
import { extractResponsesApiPayload } from "./responses-settings.js";

export interface PlatformSpecializedModels {
  internalModel: string | null;
  fastModel: string | null;
  memorySynthesisAgent: string | null;
  reviewerAgent: string | null;
  subagentFastAgent: string | null;
}

export interface ResolvedSpecializedModel {
  model: string;
  modelPayload: Record<string, unknown>;
}

function normalizeIdentifier(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function resolveConfiguredModelTarget(input: {
  configuredId: string | null;
  fallbackModel: string;
  agentPresets?: PlatformAgentPreset[];
}): ResolvedSpecializedModel {
  if (!input.configuredId) {
    return { model: input.fallbackModel, modelPayload: {} };
  }

  if (input.agentPresets && input.agentPresets.length > 0) {
    const preset = findPlatformAgentPresetById(input.agentPresets, input.configuredId);
    if (preset && resolvePlatformAgentPresetMode(preset) !== "agent_swarm") {
      const presetModel = normalizeIdentifier(preset.payload.model);
      if (presetModel) {
        return {
          model: presetModel,
          modelPayload: extractResponsesApiPayload(preset.payload)
        };
      }
    }
  }

  return { model: input.configuredId, modelPayload: {} };
}

export function normalizePlatformSpecializedModels(value: unknown): PlatformSpecializedModels {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { internalModel: null, fastModel: null, memorySynthesisAgent: null, reviewerAgent: null, subagentFastAgent: null };
  }

  const record = value as Record<string, unknown>;
  return {
    internalModel: normalizeIdentifier(record.internalModel),
    fastModel: normalizeIdentifier(record.fastModel),
    memorySynthesisAgent: normalizeIdentifier(record.memorySynthesisAgent),
    reviewerAgent: normalizeIdentifier(record.reviewerAgent),
    subagentFastAgent: normalizeIdentifier(record.subagentFastAgent)
  };
}

export function resolveFastModelConfig(input: {
  specializedModels: PlatformSpecializedModels;
  fallbackModel: string;
  agentPresets?: PlatformAgentPreset[];
}): ResolvedSpecializedModel {
  return resolveConfiguredModelTarget({
    configuredId: input.specializedModels.fastModel,
    fallbackModel: input.fallbackModel,
    agentPresets: input.agentPresets
  });
}

export function resolveFastModel(input: {
  specializedModels: PlatformSpecializedModels;
  fallbackModel: string;
  agentPresets?: PlatformAgentPreset[];
}): string {
  return resolveFastModelConfig(input).model;
}

// The internal model handles background work such as connector routing and default fallback selection.
export function resolveInternalModelConfig(input: {
  specializedModels: PlatformSpecializedModels;
  fallbackModel: string;
  agentPresets?: PlatformAgentPreset[];
}): ResolvedSpecializedModel {
  return resolveConfiguredModelTarget({
    configuredId: input.specializedModels.internalModel,
    fallbackModel: input.fallbackModel,
    agentPresets: input.agentPresets
  });
}

export function resolveInternalModel(input: {
  specializedModels: PlatformSpecializedModels;
  fallbackModel: string;
  agentPresets?: PlatformAgentPreset[];
}): string {
  return resolveInternalModelConfig(input).model;
}
