import { useCallback } from "react";
import type { SetStateAction } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import type { ConnectorTab } from "./workspaceConnectorsTypes";

function parseConnectorTab(value: string | null): ConnectorTab | null {
  if (value === "telegram" || value === "discord" || value === "github" || value === "email" || value === "sources") {
    return value;
  }

  return null;
}

/** The selected connector tab, kept in the `tab` query param. */
export function useConnectorTabParam(searchParams: URLSearchParams, setSearchParams: SetURLSearchParams) {
  const activeTab = parseConnectorTab(searchParams.get("tab")) ?? "telegram";
  const setActiveTab = useCallback((nextValue: SetStateAction<ConnectorTab>) => {
    setSearchParams((currentParams) => {
      const currentTab = parseConnectorTab(currentParams.get("tab")) ?? "telegram";
      const nextTab = typeof nextValue === "function"
        ? nextValue(currentTab)
        : nextValue;
      if (nextTab === currentTab && currentParams.get("tab") !== null) {
        return currentParams;
      }

      const nextParams = new URLSearchParams(currentParams);
      nextParams.set("tab", nextTab);
      return nextParams;
    }, { replace: true });
  }, [setSearchParams]);

  return { activeTab, setActiveTab };
}
