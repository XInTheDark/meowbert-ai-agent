import type { AdminAntigravityCredential } from "@meowbert/shared";
import { antigravityQuotaFamily } from "@meowbert/shared/antigravity-rotation";
import { formatResetTime } from "./AntigravityQuotaDetails";
import type { FamilyStatus } from "./antigravityRotationPreview";

function statusText(status: FamilyStatus): string {
  if (status.isNext) return "Next up";
  if (status.availability === "ready") return "Ready";
  if (status.availability === "low") return "Almost out";
  if (status.availability === "unknown") return "Quota unknown";
  return status.availableAt ? `Out, ${formatResetTime(status.availableAt).label.toLowerCase()}` : "Out of quota";
}

function quotaSummary(credential: AdminAntigravityCredential, status: FamilyStatus): string {
  return (credential.quota.groups ?? [])
    .filter((group) => antigravityQuotaFamily(group.name) === status.family)
    .flatMap((group) => group.buckets.length > 0 ? group.buckets : [{ label: "Quota", remainingPercent: group.remainingPercent }])
    .filter((bucket) => bucket.remainingPercent !== null)
    .map((bucket) => `${bucket.label} ${Math.round(bucket.remainingPercent!)}%`)
    .join(", ");
}

export function AntigravityRotationStatus(props: { credential: AdminAntigravityCredential; families: FamilyStatus[] }) {
  const { quota } = props.credential;
  return (
    <div className="agy-rotation-status">
      {!quota.checkedAt && !quota.error ? <span className="muted-text">Quota not checked yet</span> : null}
      {quota.checkedAt ? props.families.map((status) => (
        <div key={status.family} className="agy-rotation-status-row">
          <span>{status.label}</span>
          <span className="muted-text">{quotaSummary(props.credential, status)}</span>
          <span className={`agy-rotation-state is-${status.isNext ? "next" : status.availability}`}>{statusText(status)}</span>
        </div>
      )) : null}
      {quota.error ? <span className="error-text">Last quota check failed: {quota.error}</span> : null}
    </div>
  );
}
