import type {
  EnvironmentFileEntry,
  EnvironmentFileLiveSyncStatus,
  EnvironmentFilePreview
} from "../../lib/types";
import { FileLiveSyncCard } from "./FileLiveSyncCard";
import { FilePreviewBody } from "./FilePreviewBody";
import { FilePreviewHeaderActions } from "./FilePreviewHeaderActions";

interface FilePreviewPaneProps {
  selectedEntry: EnvironmentFileEntry | null;
  filePreview: EnvironmentFilePreview | null;
  selectedCount: number;
  isLoadingPreview?: boolean;
  previewDownloadUrl?: string | null;
  previewToken?: string | null;
  liveSyncStatus: EnvironmentFileLiveSyncStatus | null;
  isLiveSyncStatusLoading: boolean;
  isLiveSyncMutating: boolean;
  isDownloading?: boolean;
  onDownload?: (relativePath: string) => void;
  onLiveSyncPull?: (force?: boolean) => void;
  onLiveSyncPush?: (force?: boolean) => void;
  onLiveSyncOpenRemote?: () => void;
  onLiveSyncUnlink?: () => void;
  onClose: () => void;
}

export function FilePreviewPane(props: FilePreviewPaneProps) {
  if (props.selectedCount !== 1 || !props.selectedEntry) {
    return null;
  }

  return (
    <div className="file-preview-pane">
      <div
        style={{
          padding: "0.5rem",
          borderBottom: "1px solid var(--border)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "var(--surface-muted)"
        }}
      >
        <span style={{ fontWeight: 600, fontSize: "0.9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Preview
        </span>
        <FilePreviewHeaderActions
          style={{ display: "flex", gap: "0.5rem" }}
          relativePath={props.selectedEntry.relativePath}
          isDownloading={props.isDownloading}
          onDownload={props.onDownload}
          onClose={props.onClose}
        />
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: "1rem" }}>
        {props.selectedEntry.liveSync ? (
          <FileLiveSyncCard
            summary={props.selectedEntry.liveSync}
            status={props.liveSyncStatus}
            isStatusLoading={props.isLiveSyncStatusLoading}
            isMutating={props.isLiveSyncMutating}
            onPull={props.onLiveSyncPull}
            onPush={props.onLiveSyncPush}
            onOpenRemote={props.onLiveSyncOpenRemote}
            onUnlink={props.onLiveSyncUnlink}
          />
        ) : null}

        <FilePreviewBody
          entry={props.selectedEntry}
          preview={props.filePreview}
          isLoading={props.isLoadingPreview}
          previewDownloadUrl={props.previewDownloadUrl}
          previewToken={props.previewToken}
        />
      </div>
    </div>
  );
}
