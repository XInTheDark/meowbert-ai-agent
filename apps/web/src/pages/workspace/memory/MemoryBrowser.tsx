import { useState } from "react";
import { FolderOpen, Trash2 } from "lucide-react";
import type { ApiClient } from "../../../lib/api";
import type { FlashMessage } from "../../../lib/types";
import { ClearHistoryDialog } from "./ClearHistoryDialog";
import { MemoryFilePanel } from "./MemoryFilePanel";
import { MemoryHeader } from "./MemoryHeader";
import { MemoryNav, type MemorySelection } from "./MemoryNav";
import { MEMORY_MAIN_FILE, scopeRecords } from "./memoryNavItems";
import { MemoryRefreshStatus } from "./MemoryRefreshStatus";
import { MemoryRecordsPanel } from "./records/MemoryRecordsPanel";
import { useMemoryRecords } from "./records/useMemoryRecords";
import { useMemoryFiles } from "./useMemoryFiles";
import type { MemoryRefresh } from "./useMemoryOverview";
import { useMemoryRefresh } from "./useMemoryRefresh";

export interface MemoryBrowserProps {
  api: ApiClient;
  workspaceId: string;
  projectId: string | null;
  projects: Array<{ id: string; name: string }>;
  userId: string | null;
  // Set when the files are only reachable on the workspace's device.
  filesNote: string | null;
  canRefresh: boolean;
  isOwner: boolean;
  historyAvailable: boolean;
  latestRefresh: MemoryRefresh | null;
  onScopeChange: (projectId: string | null) => void;
  onOpenHistory: () => void;
  onOpenFiles: () => void;
  onReload: () => Promise<void>;
  setFlash: (flash: FlashMessage) => void;
  onError: (text: string) => void;
}

function useBrowserData(props: MemoryBrowserProps) {
  const [includeInactive, setIncludeInactive] = useState(false);
  const files = useMemoryFiles({ api: props.api, workspaceId: props.workspaceId, projectId: props.projectId, enabled: !props.filesNote, onError: props.onError });
  const records = useMemoryRecords({ api: props.api, workspaceId: props.workspaceId, projectId: props.projectId, includeInactive, onError: props.onError });
  const counts = scopeRecords(records.records.filter((record) => record.status === "active"), props.projectId);
  return { files, records, counts, includeInactive, setIncludeInactive };
}

function moreActions(props: MemoryBrowserProps, clear: () => void) {
  return [
    ...(props.filesNote ? [] : [{ label: "Open in Files", icon: <FolderOpen size={15} />, onSelect: props.onOpenFiles }]),
    ...(props.isOwner && props.historyAvailable ? [{ label: "Delete history…", icon: <Trash2 size={15} />, onSelect: clear }] : [])
  ];
}

export function MemoryBrowser(props: MemoryBrowserProps) {
  const { files, records, counts, includeInactive, setIncludeInactive } = useBrowserData(props);
  const [selection, setSelection] = useState<MemorySelection>(props.filesNote ? { type: "records" } : { type: "file", path: MEMORY_MAIN_FILE });
  const [detailOpen, setDetailOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [clearing, setClearing] = useState(false);
  const { refresh, refreshing } = useMemoryRefresh({ ...props, onQueued: props.onReload });
  const select = (next: MemorySelection) => { setSelection(next); setDetailOpen(true); };

  return (
    <>
      <MemoryHeader projects={props.projects} projectId={props.projectId} onScopeChange={props.onScopeChange}
        onRefresh={props.canRefresh ? () => void refresh() : null} refreshing={refreshing}
        onHistory={props.historyAvailable ? props.onOpenHistory : null} moreActions={moreActions(props, () => setClearing(true))} />
      {props.projectId ? <MemoryRefreshStatus refresh={props.latestRefresh} workspaceId={props.workspaceId} projectId={props.projectId} /> : null}
      <div className={`memory-split${detailOpen ? " detail-open" : ""}`}>
        <div className="memory-list">
          <MemoryNav files={files.files} filesNote={props.filesNote} pinnedCount={counts.pinned.length} otherCount={counts.other.length}
            selection={selection} filter={filter} onFilterChange={setFilter} onSelect={select}
            onOpenWorkspace={props.projectId ? () => props.onScopeChange(null) : null} />
        </div>
        <div className="memory-detail">
          {selection.type === "records" ? (
            <MemoryRecordsPanel state={records} projectId={props.projectId} filter={filter} includeInactive={includeInactive}
              onIncludeInactiveChange={setIncludeInactive} onBack={() => setDetailOpen(false)} />
          ) : (
            <MemoryFilePanel key={selection.path} api={props.api} workspaceId={props.workspaceId} projectId={props.projectId} path={selection.path}
              files={files.files} userId={props.userId} onOpen={(path) => select({ type: "file", path })}
              onBack={() => setDetailOpen(false)} onSaved={() => void files.reload()} />
          )}
        </div>
      </div>
      {clearing ? (
        <ClearHistoryDialog api={props.api} workspaceId={props.workspaceId} onClose={() => setClearing(false)}
          onCleared={() => { setClearing(false); props.setFlash({ tone: "success", text: "Memory history deleted." }); void files.reload(); }} />
      ) : null}
    </>
  );
}
