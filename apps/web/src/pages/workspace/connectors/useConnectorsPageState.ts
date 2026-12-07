import { useState } from "react";
import type { PairCodeState } from "../../../components/connectors/ConnectorSettingsSections";
import type { PairableConnectorType, SharedConnectorStatus } from "./workspaceConnectorsTypes";

/** Page-wide load and save status, issued pair codes and the platform's shared connector status. */
export function useConnectorsPageState() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sharedConnectorStatus, setSharedConnectorStatus] = useState<SharedConnectorStatus | null>(null);
  const [pairCodeByConnector, setPairCodeByConnector] = useState<Record<PairableConnectorType, PairCodeState | null>>({
    telegram: null,
    discord: null,
    github: null
  });

  return {
    isLoading,
    setIsLoading,
    isSaving,
    setIsSaving,
    loadError,
    setLoadError,
    saveError,
    setSaveError,
    sharedConnectorStatus,
    setSharedConnectorStatus,
    pairCodeByConnector,
    setPairCodeByConnector
  };
}
