import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { ApiClient } from "../../../lib/api";
import type { AdminSettings, FlashMessage } from "../../../lib/types";
import {
  parseAgentPresetsDraft,
  parseModelMetadataDraft,
  parseModelRoutersDraft,
  parseModelSliderAgentIdsDraft,
  parseSpecializedModelsDraft
} from "./adminSettingsDrafts";
import type { AdminSettingsResponse } from "./shared";
import {
  useModelConfigDrafts,
  usePromptCachingDrafts,
  useSignupAccessDrafts,
  useTaskSchedulerDrafts,
  useUsageAndRunDrafts
} from "./adminPlatformDraftGroups";

interface UseAdminPlatformSettingsInput {
  api: ApiClient;
  setError: (error: string | null) => void;
  setFlash: (flash: FlashMessage | null) => void;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
}

function useAdminPlatformDraftState() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const { apply: applySignupAccess, ...signupAccess } = useSignupAccessDrafts();
  const { apply: applyPromptCaching, ...promptCaching } = usePromptCachingDrafts();
  const { apply: applyUsageAndRuns, ...usageAndRuns } = useUsageAndRunDrafts();
  const { apply: applyTaskScheduler, ...taskScheduler } = useTaskSchedulerDrafts();
  const { apply: applyModelConfig, ...modelConfig } = useModelConfigDrafts();

  function applyPlatformSettings(nextSettings: AdminSettings): void {
    setSettings(nextSettings);
    applySignupAccess(nextSettings);
    applyPromptCaching(nextSettings);
    applyUsageAndRuns(nextSettings);
    applyTaskScheduler(nextSettings);
    applyModelConfig(nextSettings);
  }

  return {
    settings,
    ...signupAccess,
    ...promptCaching,
    ...usageAndRuns,
    ...taskScheduler,
    ...modelConfig,
    applyPlatformSettings
  };
}

export function useAdminPlatformSettings(input: UseAdminPlatformSettingsInput) {
  const state = useAdminPlatformDraftState();

  async function saveSettings(event: FormEvent): Promise<void> {
    event.preventDefault();
    input.setIsSaving(true);
    input.setError(null);
    try {
      const response = await input.api.patch<AdminSettingsResponse>("/api/admin/settings", {
        allowUserSignup: state.allowUserSignup,
        requireAdminSignupApproval: state.requireAdminSignupApproval,
        enableForgotPassword: state.enableForgotPassword,
        requireEmailVerificationOnSignup: state.requireEmailVerificationOnSignup,
        enablePromptCaching: state.enablePromptCaching,
        idleCompactionMode: state.idleCompactionMode,
        idleCompactionDelaySeconds: state.idleCompactionDelaySeconds,
        cachebeat: state.cachebeat,
        debugMode: state.debugMode,
        defaultFreeMessageLimit: state.defaultFreeMessageLimit,
        maxTaskRunRetries: state.maxTaskRunRetries,
        taskScheduler: {
          defaultEnvironmentConcurrency: state.taskSchedulerDefaultEnvironmentConcurrency,
          maxWorkspaceConcurrency: state.taskSchedulerMaxWorkspaceConcurrency,
          maxQueuedAheadPerWorkspace: state.taskSchedulerMaxQueuedAheadPerWorkspace,
          backgroundAgingMinutes: state.taskSchedulerBackgroundAgingMinutes
        },
        usageRateMultiplier: state.usageRateMultiplier,
        modelMetadata: parseModelMetadataDraft(state.modelMetadataDraft),
        modelRouters: parseModelRoutersDraft(state.modelRoutersDraft),
        modelSliderAgentIds: parseModelSliderAgentIdsDraft(state.modelSliderAgentIdsDraft),
        agentPresets: parseAgentPresetsDraft(state.agentPresetsDraft),
        specializedModels: parseSpecializedModelsDraft(state.specializedModelsDraft)
      });
      state.applyPlatformSettings(response.settings);
      input.api.invalidateGet?.({ pathPrefix: "/api/agents" });
      input.setFlash({ tone: "success", text: "Admin settings saved." });
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      input.setIsSaving(false);
    }
  }

  return { ...state, saveSettings };
}
