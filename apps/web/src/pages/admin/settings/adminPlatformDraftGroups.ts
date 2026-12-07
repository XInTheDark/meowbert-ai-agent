import { DEFAULT_IDLE_COMPACTION_MODE, type IdleCompactionMode } from "@meowbert/shared/idle-compaction-settings";
import { DEFAULT_CACHEBEAT_SETTINGS, type CachebeatSettings } from "@meowbert/shared/cachebeat-settings";
import { useState } from "react";
import type { AdminSettings } from "../../../lib/types";

// Each hook below holds the form drafts for one group of platform settings, and `apply` loads the group
// from saved settings.

export function useSignupAccessDrafts() {
  const [allowUserSignup, setAllowUserSignup] = useState(true);
  const [requireAdminSignupApproval, setRequireAdminSignupApproval] = useState(false);
  const [enableForgotPassword, setEnableForgotPassword] = useState(true);
  const [requireEmailVerificationOnSignup, setRequireEmailVerificationOnSignup] = useState(true);

  function apply(settings: AdminSettings): void {
    setAllowUserSignup(settings.allowUserSignup);
    setRequireAdminSignupApproval(settings.requireAdminSignupApproval);
    setEnableForgotPassword(settings.enableForgotPassword);
    setRequireEmailVerificationOnSignup(settings.requireEmailVerificationOnSignup);
  }

  return {
    allowUserSignup,
    setAllowUserSignup,
    requireAdminSignupApproval,
    setRequireAdminSignupApproval,
    enableForgotPassword,
    setEnableForgotPassword,
    requireEmailVerificationOnSignup,
    setRequireEmailVerificationOnSignup,
    apply
  };
}

export function usePromptCachingDrafts() {
  const [enablePromptCaching, setEnablePromptCaching] = useState(true);
  const [idleCompactionMode, setIdleCompactionMode] = useState<IdleCompactionMode>(DEFAULT_IDLE_COMPACTION_MODE);
  const [idleCompactionDelaySeconds, setIdleCompactionDelaySeconds] = useState<number | null>(null);
  const [cachebeat, setCachebeat] = useState<CachebeatSettings>(DEFAULT_CACHEBEAT_SETTINGS);

  function apply(settings: AdminSettings): void {
    setEnablePromptCaching(settings.enablePromptCaching);
    setIdleCompactionMode(settings.idleCompactionMode);
    setIdleCompactionDelaySeconds(settings.idleCompactionDelaySeconds);
    setCachebeat(settings.cachebeat);
  }

  return {
    enablePromptCaching,
    setEnablePromptCaching,
    idleCompactionMode,
    setIdleCompactionMode,
    idleCompactionDelaySeconds,
    setIdleCompactionDelaySeconds,
    cachebeat,
    setCachebeat,
    apply
  };
}

export function useUsageAndRunDrafts() {
  const [debugMode, setDebugMode] = useState(false);
  const [defaultFreeMessageLimit, setDefaultFreeMessageLimit] = useState<number | null>(null);
  const [maxTaskRunRetries, setMaxTaskRunRetries] = useState(5);
  const [usageRateMultiplier, setUsageRateMultiplier] = useState(1);

  function apply(settings: AdminSettings): void {
    setDebugMode(settings.debugMode);
    setDefaultFreeMessageLimit(settings.defaultFreeMessageLimit);
    setMaxTaskRunRetries(settings.maxTaskRunRetries);
    setUsageRateMultiplier(settings.usageRateMultiplier);
  }

  return {
    debugMode,
    setDebugMode,
    defaultFreeMessageLimit,
    setDefaultFreeMessageLimit,
    maxTaskRunRetries,
    setMaxTaskRunRetries,
    usageRateMultiplier,
    setUsageRateMultiplier,
    apply
  };
}

export function useTaskSchedulerDrafts() {
  const [taskSchedulerDefaultEnvironmentConcurrency, setTaskSchedulerDefaultEnvironmentConcurrency] = useState(4);
  const [taskSchedulerMaxWorkspaceConcurrency, setTaskSchedulerMaxWorkspaceConcurrency] = useState(20);
  const [taskSchedulerMaxQueuedAheadPerWorkspace, setTaskSchedulerMaxQueuedAheadPerWorkspace] = useState(1);
  const [taskSchedulerBackgroundAgingMinutes, setTaskSchedulerBackgroundAgingMinutes] = useState(15);

  function apply(settings: AdminSettings): void {
    setTaskSchedulerDefaultEnvironmentConcurrency(settings.taskScheduler.defaultEnvironmentConcurrency);
    setTaskSchedulerMaxWorkspaceConcurrency(settings.taskScheduler.maxWorkspaceConcurrency);
    setTaskSchedulerMaxQueuedAheadPerWorkspace(settings.taskScheduler.maxQueuedAheadPerWorkspace);
    setTaskSchedulerBackgroundAgingMinutes(settings.taskScheduler.backgroundAgingMinutes);
  }

  return {
    taskSchedulerDefaultEnvironmentConcurrency,
    setTaskSchedulerDefaultEnvironmentConcurrency,
    taskSchedulerMaxWorkspaceConcurrency,
    setTaskSchedulerMaxWorkspaceConcurrency,
    taskSchedulerMaxQueuedAheadPerWorkspace,
    setTaskSchedulerMaxQueuedAheadPerWorkspace,
    taskSchedulerBackgroundAgingMinutes,
    setTaskSchedulerBackgroundAgingMinutes,
    apply
  };
}

/** Model metadata, routers, slider agents, presets and specialized models, edited as JSON text. */
export function useModelConfigDrafts() {
  const [modelMetadataDraft, setModelMetadataDraft] = useState("{}");
  const [modelRoutersDraft, setModelRoutersDraft] = useState("[]");
  const [modelSliderAgentIdsDraft, setModelSliderAgentIdsDraft] = useState("[]");
  const [agentPresetsDraft, setAgentPresetsDraft] = useState("[]");
  const [specializedModelsDraft, setSpecializedModelsDraft] = useState('{"internalModel":null,"fastModel":null,"memorySynthesisAgent":null,"reviewerAgent":null,"subagentFastAgent":null}');

  function apply(settings: AdminSettings): void {
    setModelMetadataDraft(JSON.stringify(settings.modelMetadata, null, 2));
    setModelRoutersDraft(JSON.stringify(settings.modelRouters, null, 2));
    setModelSliderAgentIdsDraft(JSON.stringify(settings.modelSliderAgentIds, null, 2));
    setAgentPresetsDraft(JSON.stringify(settings.agentPresets, null, 2));
    setSpecializedModelsDraft(JSON.stringify(settings.specializedModels, null, 2));
  }

  return {
    modelMetadataDraft,
    setModelMetadataDraft,
    modelRoutersDraft,
    setModelRoutersDraft,
    modelSliderAgentIdsDraft,
    setModelSliderAgentIdsDraft,
    agentPresetsDraft,
    setAgentPresetsDraft,
    specializedModelsDraft,
    setSpecializedModelsDraft,
    apply
  };
}
