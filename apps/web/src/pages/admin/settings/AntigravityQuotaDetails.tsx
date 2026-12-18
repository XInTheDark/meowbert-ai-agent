import type {
  AntigravityCredentialUsageResult,
  AntigravityUsageBucket,
  AntigravityUsageGroup
} from "@meowbert/shared";
import { isUnstartedAntigravityWindow, knownAntigravityWindowHours } from "@meowbert/shared/antigravity-rotation";

function formatPercent(value: number): string {
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`;
}

export function formatResetTime(value: string): { label: string; title: string } {
  const parsedMs = Date.parse(value);
  if (!Number.isFinite(parsedMs)) {
    return { label: `Resets ${value}`, title: value };
  }
  const date = new Date(parsedMs);
  const title = date.toLocaleString();
  const diffMs = parsedMs - Date.now();
  if (diffMs <= 0) {
    return { label: "Resets soon", title };
  }
  const totalMinutes = Math.round(diffMs / 60_000);
  if (totalMinutes < 60) {
    return { label: `Resets in ${totalMinutes}m`, title };
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return { label: remMinutes > 0 ? `Resets in ${totalHours}h ${remMinutes}m` : `Resets in ${totalHours}h`, title };
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return { label: remHours > 0 ? `Resets in ${days}d ${remHours}h` : `Resets in ${days}d`, title };
}

function QuotaMeterRow(props: {
  label: string;
  remainingPercent: number | null;
  resetTime: string | null;
  windowHours?: number | null;
}) {
  const pct = props.remainingPercent;
  const unstarted = pct === 100 && isUnstartedAntigravityWindow({
    remainingPercent: pct,
    resetTime: props.resetTime,
    windowHours: props.windowHours ?? null,
    now: Date.now()
  });
  const reset = !unstarted && props.resetTime ? formatResetTime(props.resetTime) : null;
  const lowClass = pct !== null && pct <= 15 ? " is-low" : "";

  return (
    <div className="agy-quota-bucket">
      <div className="agy-quota-bucket-header">
        <span>{props.label}</span>
        <span className="agy-quota-bucket-meta">
          <strong>{pct !== null ? `${formatPercent(pct)} left` : "Unknown"}</strong>
          {unstarted
            ? <span className="muted-text" title="Window starts counting down on first use">, not started</span>
            : reset
              ? <span className="muted-text" title={reset.title}>, {reset.label.toLowerCase()}</span>
              : null}
        </span>
      </div>
      {pct !== null ? (
        <div className="agy-quota-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={`agy-quota-bar-fill${lowClass}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function QuotaGroupCard(props: { group: AntigravityUsageGroup }) {
  const { group } = props;
  const buckets: AntigravityUsageBucket[] = group.buckets;
  const hasStructuredQuota = buckets.length > 0 || group.remainingPercent !== null;

  return (
    <div className="agy-quota-group">
      <div className="agy-quota-group-name">{group.name}</div>
      {buckets.length > 0 ? (
        <div className="agy-quota-buckets">
          {buckets.map((bucket) => (
            <QuotaMeterRow
              key={bucket.id}
              label={bucket.label}
              remainingPercent={bucket.remainingPercent}
              resetTime={bucket.resetTime}
              windowHours={knownAntigravityWindowHours(bucket)}
            />
          ))}
        </div>
      ) : group.remainingPercent !== null ? (
        <QuotaMeterRow label="Quota" remainingPercent={group.remainingPercent} resetTime={group.resetTime} />
      ) : null}
      {!hasStructuredQuota ? (
        <details className="muted-text">
          <summary>Quota details (raw)</summary>
          <pre className="agy-quota-raw">{JSON.stringify(group.raw, null, 2)}</pre>
        </details>
      ) : null}
    </div>
  );
}

export function AntigravityQuotaDetails(props: { usage: AntigravityCredentialUsageResult }) {
  const { usage } = props;
  return (
    <div className="agy-quota-panel">
      {usage.groups.length > 0 ? (
        <div className="agy-quota-groups">
          {usage.groups.map((group, index) => (
            <QuotaGroupCard key={`${group.name}-${index}`} group={group} />
          ))}
        </div>
      ) : (
        <div className="muted-text">No quota groups reported</div>
      )}
      {typeof usage.creditsRemaining === "number" ? (
        <div className="muted-text">AI credits remaining: {usage.creditsRemaining}</div>
      ) : null}
    </div>
  );
}
