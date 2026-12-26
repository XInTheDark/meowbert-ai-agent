import {
  resolveCompatibilityModesForModel,
  resolveContextWindowForModel,
  resolveFallbackModelsForModel,
  resolveFastModelConfig,
  resolveModelTypeForModel
} from "@meowbert/shared";
import type { ServerRunState } from "./bootstrap.js";

// Only the admitted model's configured list can change a run's route.
// Preserve the active payload while resolving the target's model metadata.
export function createModelFallbackActivator(requireRun: () => ServerRunState) {
  let candidates: string[] | null = null;
  const attempted = new Set<string>();
  return async (currentModel: string) => {
    const run = requireRun();
    const { runtime } = run.bootstrap;
    if (currentModel !== runtime.model) return attempted.has(currentModel) ? runtime : null;
    const metadata = run.snapshot.platform_model_metadata;
    candidates ??= resolveFallbackModelsForModel(runtime.model, metadata);
    attempted.add(runtime.model);
    const model = candidates.find((candidate) => !attempted.has(candidate));
    if (!model) return null;
    attempted.add(model);
    const resolvedQuickModel = runtime.providerKind === "platform" && run.snapshot.platform_specialized_models
      ? resolveFastModelConfig({
          specializedModels: run.snapshot.platform_specialized_models,
          fallbackModel: model,
          agentPresets: run.snapshot.platform_agent_presets
        })
      : { model, modelPayload: {} };
    const next = {
      ...runtime,
      model,
      modelType: resolveModelTypeForModel(model, metadata),
      compatibilityModes: resolveCompatibilityModesForModel(model, metadata),
      maxContextTokens: resolveContextWindowForModel(model, metadata),
      quickModel: resolvedQuickModel.model,
      quickModelPayload: resolvedQuickModel.modelPayload,
      quickModelCompatibilityModes: resolveCompatibilityModesForModel(resolvedQuickModel.model, metadata)
    };
    run.bootstrap.runtime = next;
    return next;
  };
}
