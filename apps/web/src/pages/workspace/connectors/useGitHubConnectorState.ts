import { useState } from "react";
import type { TaskToolOptions } from "../../../lib/types";
import type { ConnectorBinding, GitHubConnectorStatusResponse } from "./workspaceConnectorsTypes";
import { buildGitHubAppConfigDraft } from "./workspaceConnectorsUtils";

/** Loaded GitHub binding and app status plus the setup and app-config drafts. */
export function useGitHubConnectorState(defaultToolOptions: TaskToolOptions) {
  const [githubBinding, setGithubBinding] = useState<ConnectorBinding | null>(null);
  const [githubDefaultEnvironmentId, setGithubDefaultEnvironmentId] = useState("");
  const [githubAgentId, setGithubAgentId] = useState<string | null>(null);
  const [githubTools, setGithubTools] = useState<TaskToolOptions>(defaultToolOptions);
  const [githubPrefixEnabled, setGithubPrefixEnabled] = useState(true);
  const [githubKeywordEnabled, setGithubKeywordEnabled] = useState(true);
  const [githubLlmFallbackEnabled, setGithubLlmFallbackEnabled] = useState(true);
  const [githubConnector, setGithubConnector] = useState<GitHubConnectorStatusResponse | null>(null);
  const [githubDefaultOrgDraft, setGithubDefaultOrgDraft] = useState("");
  const [githubAppConfigJsonDraft, setGithubAppConfigJsonDraft] = useState(buildGitHubAppConfigDraft(null));

  return {
    githubBinding,
    setGithubBinding,
    githubDefaultEnvironmentId,
    setGithubDefaultEnvironmentId,
    githubAgentId,
    setGithubAgentId,
    githubTools,
    setGithubTools,
    githubPrefixEnabled,
    setGithubPrefixEnabled,
    githubKeywordEnabled,
    setGithubKeywordEnabled,
    githubLlmFallbackEnabled,
    setGithubLlmFallbackEnabled,
    githubConnector,
    setGithubConnector,
    githubDefaultOrgDraft,
    setGithubDefaultOrgDraft,
    githubAppConfigJsonDraft,
    setGithubAppConfigJsonDraft
  };
}
