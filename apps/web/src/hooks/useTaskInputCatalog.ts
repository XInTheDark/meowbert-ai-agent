import { useEffect, useMemo, useState } from "react";
import type { ApiClient } from "../lib/api";
import { API_CACHE_TTLS } from "../lib/api-cache";
import type { AgentSummary } from "../components/tasks/AgentDropdown";
import type { SkillSummary } from "../components/tasks/ToolOptionsDropdown";
import {
  canAttachWorkspaceSource,
  type WorkspaceSourceListResponse,
  type WorkspaceSourceSummary
} from "../sources/sourceTypes";

interface TaskInputCatalog {
  availableAgents: AgentSummary[];
  availableSkills: SkillSummary[];
  availableSources: WorkspaceSourceSummary[];
  attachableSources: WorkspaceSourceSummary[];
  defaultAgentId: string | null;
  modelSliderAgentIds?: string[];
  // The platform's model routers, offered as the Agent Swarm lane router.
  modelRouterIds: string[];
}

type AgentCatalogResponse = {
  agents: AgentSummary[];
  defaultAgentId: string | null;
  modelSliderAgentIds?: string[];
  modelRouterIds?: string[];
};

export function useTaskInputCatalog(api: ApiClient | null, workspaceId: string | null, isSuperAdmin = false): TaskInputCatalog {
  const [availableAgents, setAvailableAgents] = useState<AgentSummary[]>([]);
  const [availableSkills, setAvailableSkills] = useState<SkillSummary[]>([]);
  const [availableSources, setAvailableSources] = useState<WorkspaceSourceSummary[]>([]);
  const [defaultAgentId, setDefaultAgentId] = useState<string | null>(null);
  const [modelSliderAgentIds, setModelSliderAgentIds] = useState<string[] | undefined>(undefined);
  const [modelRouterIds, setModelRouterIds] = useState<string[]>([]);

  useEffect(() => {
    if (!api) {
      setAvailableSkills([]);
      return;
    }

    const snapshot = api.cachedGet?.<{ skills: SkillSummary[] }>("/api/skills", { ttlMs: API_CACHE_TTLS.catalog });
    if (snapshot?.data) {
      setAvailableSkills(snapshot.data.skills);
    }

    void (snapshot?.promise ?? api.get<{ skills: SkillSummary[] }>("/api/skills"))
      .then((response) => setAvailableSkills(response.skills))
      .catch(() => setAvailableSkills([]));
  }, [api, workspaceId]);

  useEffect(() => {
    if (!api) {
      setAvailableAgents([]);
      setDefaultAgentId(null);
      setModelSliderAgentIds(undefined);
      setModelRouterIds([]);
      return;
    }

    const agentsPath = workspaceId ? `/api/agents?workspaceId=${encodeURIComponent(workspaceId)}` : "/api/agents";
    const applyCatalog = (catalog: AgentCatalogResponse) => {
      setAvailableAgents(catalog.agents);
      setDefaultAgentId(catalog.defaultAgentId);
      setModelSliderAgentIds(isSuperAdmin ? catalog.modelSliderAgentIds : undefined);
      setModelRouterIds(catalog.modelRouterIds ?? []);
    };
    const snapshot = api.cachedGet?.<AgentCatalogResponse>(agentsPath, { ttlMs: API_CACHE_TTLS.catalog });
    if (snapshot?.data) {
      applyCatalog(snapshot.data);
    }

    void (snapshot?.promise ?? api.get<AgentCatalogResponse>(agentsPath))
      .then(applyCatalog)
      .catch(() => applyCatalog({ agents: [], defaultAgentId: null }));
  }, [api, isSuperAdmin, workspaceId]);

  useEffect(() => {
    if (!api || !workspaceId) {
      setAvailableSources([]);
      return;
    }

    const path = `/api/workspaces/${workspaceId}/sources`;
    const snapshot = api.cachedGet?.<WorkspaceSourceListResponse>(path, { ttlMs: API_CACHE_TTLS.catalog });
    if (snapshot?.data) {
      setAvailableSources(snapshot.data.sources);
    }

    void (snapshot?.promise ?? api.get<WorkspaceSourceListResponse>(path))
      .then((response) => setAvailableSources(response.sources))
      .catch(() => setAvailableSources([]));
  }, [api, workspaceId]);

  const attachableSources = useMemo(
    () => availableSources.filter((source) => canAttachWorkspaceSource(source)),
    [availableSources]
  );

  return {
    availableAgents,
    availableSkills,
    availableSources,
    attachableSources,
    defaultAgentId,
    modelSliderAgentIds,
    modelRouterIds
  };
}
