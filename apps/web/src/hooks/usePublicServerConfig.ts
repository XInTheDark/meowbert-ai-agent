import { useCallback, useEffect, useState } from "react";
import { fetchPublicServerConfig, type PublicServerConfig } from "../desktop/platform";

/** The selected server's public config (docs and app URLs), reloaded when the server changes. */
export function usePublicServerConfig(serverBaseUrl: string | null) {
  const [config, setConfig] = useState<PublicServerConfig | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setConfig(serverBaseUrl ? await fetchPublicServerConfig(serverBaseUrl) : null);
  }, [serverBaseUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!serverBaseUrl) {
      setConfig(null);
      return;
    }
    void fetchPublicServerConfig(serverBaseUrl).then((next) => {
      if (!cancelled) setConfig(next);
    });
    return () => {
      cancelled = true;
    };
  }, [serverBaseUrl]);

  return { config, refresh };
}
