import { useEffect, useState } from "react";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";

interface MemoryHistoryBackend {
  id: string;
  label: string;
  compacts: boolean;
  mountPath: string | null;
  rcloneRemote: string | null;
}

interface MemoryHistory {
  enabled: boolean;
  backends: MemoryHistoryBackend[];
}

function useMemoryHistorySettings() {
  const { api } = useWorkspaceApp();
  const [data, setData] = useState<MemoryHistory | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.get<{ memoryHistory: MemoryHistory }>("/api/admin/storage/memory-history")
      .then((response) => { if (current) setData(response.memoryHistory); })
      .catch((loadError) => { if (current) setError(loadError instanceof Error ? loadError.message : "Unable to load Memory history settings."); });
    return () => { current = false; };
  }, [api]);

  // The switch saves as soon as it changes.
  const setEnabled = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const response = await api.put<{ memoryHistory: MemoryHistory }>("/api/admin/storage/memory-history", { enabled });
      setData(response.memoryHistory);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  };

  return { data, saving, error, setEnabled };
}

function backendDetail(backend: MemoryHistoryBackend): string {
  if (backend.rcloneRemote) return `Saved to ${backend.rcloneRemote}`;
  if (backend.mountPath) return `Saved through the mount at ${backend.mountPath}. To let old history be compacted, add rcloneRemote to this backend in the config JSON.`;
  return "Disk on this server";
}

export function MemoryHistorySettings() {
  const { data, saving, error, setEnabled } = useMemoryHistorySettings();
  return (
    <section className="section-card stack-form" style={{ padding: "1rem", marginTop: "1rem", gap: "0.25rem" }}>
      <label className="setting-toggle">
        <span className="setting-toggle-copy">
          <strong>Memory history</strong>
          <span className="muted-text">Save a version of each workspace's memory whenever it changes, so people can restore it. Applies to every workspace.</span>
        </span>
        <input type="checkbox" className="switch" checked={data?.enabled ?? false} disabled={!data || saving}
          onChange={(event) => void setEnabled(event.target.checked)} />
      </label>
      {data?.enabled ? data.backends.map((backend) => (
        <div key={backend.id} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", padding: "0.6rem 0", borderTop: "1px solid var(--border-subtle)" }}>
          <div>
            <strong>{backend.label}</strong>
            <p className="muted-text" style={{ margin: 0, overflowWrap: "anywhere" }}>{backendDetail(backend)}</p>
          </div>
          <span className={`badge ${backend.compacts ? "good" : "warning"}`}>{backend.compacts ? "Ready" : "Not compacted"}</span>
        </div>
      )) : null}
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </section>
  );
}
