import type { ReactNode } from "react";
import { Activity, Cpu, Trash2 } from "lucide-react";
import type {
  AdminAntigravityCredential,
  AntigravityCredentialModelsResult,
  AntigravityCredentialUsageResult
} from "@meowbert/shared";
import { AntigravityQuotaDetails } from "./AntigravityQuotaDetails";
import { AntigravityRotationStatus } from "./AntigravityRotationStatus";
import type { FamilyStatus } from "./antigravityRotationPreview";

function CredentialDetailsPanel(props: {
  models?: AntigravityCredentialModelsResult;
  usage?: AntigravityCredentialUsageResult;
}) {
  if (!props.models && !props.usage) return null;
  return (
    <div className="stack-form" style={{ marginTop: "0.5rem", fontSize: "0.875rem" }}>
      {props.models ? (
        <div>
          <strong>Models:</strong>{" "}
          {props.models.models.length > 0
            ? props.models.models.map((m) => m.value).join(", ")
            : "None reported"}
          {props.models.thinkingLevels.length > 0 ? (
            <div className="muted-text">
              Thinking levels: {props.models.thinkingLevels.map((t) => t.value).join(", ")}
            </div>
          ) : null}
        </div>
      ) : null}
      {props.usage ? <AntigravityQuotaDetails usage={props.usage} /> : null}
    </div>
  );
}

export function AntigravityAccountRow(props: {
  credential: AdminAntigravityCredential;
  disabled: boolean;
  now: number;
  models?: AntigravityCredentialModelsResult;
  usage?: AntigravityCredentialUsageResult;
  rotation: {
    families: FamilyStatus[];
    handle: ReactNode;
    onInclude: (id: string, included: boolean) => void;
  } | null;
  isDragging: boolean;
  onSelect: (id: string) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  onLoadModels: (id: string) => Promise<void>;
  onLoadUsage: (id: string) => Promise<void>;
}) {
  const { credential, rotation } = props;
  const subtitleParts = [
    credential.email,
    credential.tierName,
    credential.selected && !rotation ? "Selected" : null
  ].filter(Boolean);

  return (
    <li className={`admin-ai-provider-row agy-account-row${props.isDragging ? " is-dragging" : ""}`} data-account-id={credential.id}>
      <div className="agy-account-main">
        {rotation?.handle}
        <label className="admin-ai-provider-choice">
          {rotation ? (
            <input
              type="checkbox"
              checked={credential.rotationIncluded}
              disabled={props.disabled}
              onChange={(event) => rotation.onInclude(credential.id, event.target.checked)}
              aria-label={`Include ${credential.label} in rotation`}
            />
          ) : (
            <input
              type="radio"
              name="antigravity-credential"
              checked={credential.selected}
              disabled={props.disabled}
              onChange={() => void props.onSelect(credential.id)}
              aria-label={`Use ${credential.label}`}
            />
          )}
          <span className="admin-ai-provider-details">
            <span className="admin-ai-provider-url">{credential.label}</span>
            <span className="muted-text">{subtitleParts.join(", ") || "Personal Google account"}</span>
            {credential.lastError ? <span className="error-text">{credential.lastError}</span> : null}
          </span>
        </label>
        <div className="row-actions">
          <button type="button" className="btn ghost icon-btn" disabled={props.disabled}
            title="Inspect models" aria-label={`Inspect models for ${credential.label}`}
            onClick={() => void props.onLoadModels(credential.id)}>
            <Cpu size={16} />
          </button>
          <button type="button" className="btn ghost icon-btn" disabled={props.disabled}
            title="Check quota" aria-label={`Check quota for ${credential.label}`}
            onClick={() => void props.onLoadUsage(credential.id)}>
            <Activity size={16} />
          </button>
          <button type="button" className="btn ghost icon-btn" disabled={props.disabled}
            title="Remove account" aria-label={`Remove ${credential.label}`}
            onClick={() => void props.onRemove(credential.id)}>
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {rotation && credential.rotationIncluded
        ? <AntigravityRotationStatus credential={credential} families={rotation.families} now={props.now} /> : null}
      <CredentialDetailsPanel models={props.models} usage={props.usage} />
    </li>
  );
}
