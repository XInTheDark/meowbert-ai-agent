import { NotebookPen } from "lucide-react";
import type { ProjectFileEntry, ProjectFilePreview } from "../../../lib/types";
import { FilePreviewBody } from "../../../components/files/FilePreviewBody";
import { FILE_PREVIEW_ICON_BUTTON_STYLE, FilePreviewHeaderActions } from "../../../components/files/FilePreviewHeaderActions";

interface ProjectContextPreviewPaneProps {
  selectedEntry: ProjectFileEntry | null;
  selectedCount: number;
  filePreview: ProjectFilePreview | null;
  isLoadingPreview?: boolean;
  isDownloading?: boolean;
  previewDownloadUrl?: string | null;
  previewToken?: string | null;
  onDownload?: (relativePath: string) => void;
  onEditNote?: () => void;
  onClose: () => void;
}

export function ProjectContextPreviewPane(props: ProjectContextPreviewPaneProps) {
  if (props.selectedCount !== 1 || !props.selectedEntry) {
    return null;
  }

  return (
    <div className="file-preview-pane">
      <div className="project-context-preview-header">
        <div className="project-context-preview-header-copy">
          <span className="project-context-preview-title">Preview</span>
          <span className="project-context-preview-path" title={props.selectedEntry.relativePath}>
            {props.selectedEntry.name}
          </span>
        </div>
        <FilePreviewHeaderActions
          className="project-context-preview-actions"
          relativePath={props.selectedEntry.relativePath}
          isDownloading={props.isDownloading}
          onDownload={props.onDownload}
          onClose={props.onClose}
          extraActions={typeof props.onEditNote === "function" ? (
            <button
              className="btn ghost icon-btn"
              type="button"
              title={props.selectedEntry.note ? "Edit note" : "Add note"}
              style={FILE_PREVIEW_ICON_BUTTON_STYLE}
              onClick={() => props.onEditNote?.()}
            >
              <NotebookPen size={14} />
            </button>
          ) : null}
        />
      </div>
      <div className="project-context-preview-body">
        <section className="project-context-note-card">
          <div className="project-context-note-title">Context note</div>
          <div className="muted-text project-context-note-copy">
            {props.selectedEntry.note?.trim().length
              ? props.selectedEntry.note
              : "No note yet. Add one to explain why this file matters or how the agent should use it."}
          </div>
        </section>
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
