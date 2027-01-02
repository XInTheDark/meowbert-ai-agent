import type { AdminAntigravityCredential } from "@meowbert/shared";
import { antigravityQuotaFamily, effectiveAntigravityBucketState } from "@meowbert/shared/antigravity-rotation";
import { formatResetTime } from "./AntigravityQuotaDetails";
import type { FamilyStatus } from "./antigravityRotationPreview";

function statusText(status: FamilyStatus): string {
  if (status.isNext) return "Next up";
  if (status.availability === "ready") return "Ready";
  if (status.availability === "low") return "Almost out";
  if (status.availability === "unknown") return "Quota unknown";
  return status.availableAt ? `Out, ${formatResetTime(status.availableAt).label.toLowerCase()}` : "Out of quota";
}

function formatCompactDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) return remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function formatCheckedAge(checkedAt: string, now: number): string {
  const parsed = Date.parse(checkedAt);
  if (!Number.isFinite(parsed)) return "";
  const ageMs = Math.max(0, now - parsed);
  if (ageMs < 60_000) return "Checked just now";
  return `Checked ${formatCompactDuration(ageMs)} ago`;
}

function quotaSummary(credential: AdminAntigravityCredential, status: FamilyStatus, now: number): string {
  const checkedAtMs = credential.quota.checkedAt ? Date.parse(credential.quota.checkedAt) : null;
  return (credential.quota.groups ?? [])
    .filter((group) => antigravityQuotaFamily(group.name) === status.family)
    .flatMap((group) => group.buckets.length > 0
      ? group.buckets
      : [{ id: group.name, label: "Quota", window: null, remainingPercent: group.remainingPercent, resetTime: group.resetTime }])
    .map((bucket) => {
      const effective = effectiveAntigravityBucketState(bucket, now, checkedAtMs);
      if (effective.remainingPercent === null) return null;
      const pct = `${bucket.label} ${Math.round(effective.remainingPercent)}%`;
      if (effective.unstarted || !effective.resetTime) return pct;
      const resetMs = Date.parse(effective.resetTime);
      if (!Number.isFinite(resetMs) || resetMs <= now) return pct;
      return `${pct} (${formatCompactDuration(resetMs - now)})`;
    })
    .filter((part): part is string => part !== null)
    .join(", ");
}

export function AntigravityRotationStatus(props: {
  credential: AdminAntigravityCredential;
  families: FamilyStatus[];
  now: number;
}) {
  const { quota } = props.credential;
  const checkedAge = quota.checkedAt ? formatCheckedAge(quota.checkedAt, props.now) : "";
  return (
    <div className="agy-rotation-status">
      {!quota.checkedAt && !quota.error ? <span className="muted-text">Quota not checked yet</span> : null}
      {quota.checkedAt ? props.families.map((status) => (
        <div key={status.family} className="agy-rotation-status-row">
          <span>{status.label}</span>
          <span className="muted-text">{quotaSummary(props.credential, status, props.now)}</span>
          <span className={`agy-rotation-state is-${status.isNext ? "next" : status.availability}`}>{statusText(status)}</span>
        </div>
      )) : null}
      {checkedAge ? (
        <span className="muted-text" title={new Date(quota.checkedAt!).toLocaleString()}>{checkedAge}</span>
      ) : null}
      {quota.error ? <span className="error-text">Last quota check failed: {quota.error}</span> : null}
    </div>
  );
}
