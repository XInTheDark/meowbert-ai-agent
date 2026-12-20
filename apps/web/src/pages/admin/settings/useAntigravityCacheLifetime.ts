import { useCallback, useEffect, useState } from "react";
import type { AntigravityCacheLifetimeReport } from "@meowbert/shared";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";

export interface CacheLifetimeFilters {
  days: number;
  /** Empty for all accounts. */
  credentialId: string;
  /** Hours of the viewer's local day, or null for the whole day. */
  hours: { from: number; to: number } | null;
}

const DEFAULT_FILTERS: CacheLifetimeFilters = { days: 7, credentialId: "", hours: null };

function buildReportPath(filters: CacheLifetimeFilters): string {
  const params = new URLSearchParams({ days: String(filters.days) });
  if (filters.credentialId) params.set("credentialId", filters.credentialId);
  if (filters.hours) {
    params.set("hourFrom", String(filters.hours.from));
    params.set("hourTo", String(filters.hours.to));
    params.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }
  return `/api/admin/antigravity/cache-lifetime?${params.toString()}`;
}

/** Loads the cache lifetime report and reloads it whenever a filter changes. */
export function useAntigravityCacheLifetime() {
  const { api } = useWorkspaceApp();
  const [filters, setFilters] = useState<CacheLifetimeFilters>(DEFAULT_FILTERS);
  const [report, setReport] = useState<AntigravityCacheLifetimeReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    // A slower response for earlier filters must not replace the report for the current ones.
    let superseded = false;
    setIsLoading(true);
    setError(null);
    api.get<AntigravityCacheLifetimeReport>(buildReportPath(filters))
      .then((response) => {
        if (!superseded) setReport(response);
      })
      .catch((caught) => {
        if (superseded) return;
        setReport(null);
        setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        if (!superseded) setIsLoading(false);
      });
    return () => { superseded = true; };
  }, [api, filters, reloadCount]);

  const changeFilters = useCallback((change: Partial<CacheLifetimeFilters>) => {
    setFilters((current) => ({ ...current, ...change }));
  }, []);
  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return { filters, report, isLoading, error, changeFilters, reload };
}
