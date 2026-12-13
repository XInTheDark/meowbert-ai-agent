import type { CSSProperties, ReactNode } from "react";
import { Download, Loader2, X } from "lucide-react";

export const FILE_PREVIEW_ICON_BUTTON_STYLE = { width: "1.8rem", height: "1.8rem" } as const;

/** The preview header's buttons: any pane-specific actions, then Download (when offered) and Close. */
export function FilePreviewHeaderActions(props: {
  className?: string;
  style?: CSSProperties;
  relativePath: string;
  extraActions?: ReactNode;
  isDownloading?: boolean;
  onDownload?: (relativePath: string) => void;
  onClose: () => void;
}) {
  const { onDownload } = props;
  return (
    <div className={props.className} style={props.style}>
      {props.extraActions}
      {typeof onDownload === "function" ? (
        <button
          className="btn ghost icon-btn"
          type="button"
          title={props.isDownloading ? "Preparing download..." : "Download"}
          aria-label={props.isDownloading ? "Preparing download" : "Download"}
          disabled={props.isDownloading}
          style={FILE_PREVIEW_ICON_BUTTON_STYLE}
          onClick={() => onDownload(props.relativePath)}
        >
          {props.isDownloading ? <Loader2 className="spin" size={14} /> : <Download size={14} />}
        </button>
      ) : null}
      <button className="btn ghost icon-btn" onClick={props.onClose} title="Close preview" style={FILE_PREVIEW_ICON_BUTTON_STYLE}>
        <X size={14} />
      </button>
    </div>
  );
}
