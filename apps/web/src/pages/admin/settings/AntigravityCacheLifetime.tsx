import { useEffect } from "react";
import type {
  AdminAntigravityCredential,
  AntigravityCacheLifetimeBucket,
  AntigravityCacheLifetimeModel,
  AntigravityIdleGapBucketKey
} from "@meowbert/shared";
import {
  ANTIGRAVITY_CACHE_LIFETIME_WINDOW_DAYS,
  ANTIGRAVITY_IDLE_GAP_BUCKETS,
  antigravityCacheHitRate
} from "@meowbert/shared/antigravity-cache-lifetime";
import { useAntigravityCacheLifetime, type CacheLifetimeFilters } from "./useAntigravityCacheLifetime";

const GAP_LABELS: Record<AntigravityIdleGapBucketKey, string> = {
  under_1m: "Under 1 min",
  "1m_5m": "1 to 5 min",
  "5m_15m": "5 to 15 min",
  "15m_30m": "15 to 30 min",
  "30m_60m": "30 to 60 min",
  over_60m: "Over 60 min"
};

const HOUR_RANGES = [
  { from: 0, to: 6 },
  { from: 6, to: 12 },
  { from: 12, to: 18 },
  { from: 18, to: 24 }
];

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

function formatLifetime(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  const hours = seconds / 3600;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`;
}

function formatWindow(days: number): string {
  return days === 1 ? "Last 24 hours" : `Last ${days} days`;
}

/** Whether a gap range starts at or past the configured lifetime, where parked sessions are already closed. */
function isBeyondLifetime(key: AntigravityIdleGapBucketKey, lifetimeSeconds: number): boolean {
  const index = ANTIGRAVITY_IDLE_GAP_BUCKETS.findIndex((bucket) => bucket.key === key);
  const rangeStartSeconds = index > 0 ? ANTIGRAVITY_IDLE_GAP_BUCKETS[index - 1]!.maxSeconds ?? 0 : 0;
  return rangeStartSeconds >= lifetimeSeconds;
}

function IdleGapRow(props: { bucket: AntigravityCacheLifetimeBucket; lifetimeSeconds: number }) {
  const { bucket } = props;
  const hitRate = antigravityCacheHitRate(bucket);
  const percent = hitRate === null ? null : Math.round(hitRate * 100);
  const emptyLabel = isBeyondLifetime(bucket.key, props.lifetimeSeconds) ? "Not sampled" : "No requests";
  return (
    <div className="agy-quota-bucket">
      <div className="agy-quota-bucket-header">
        <span>{GAP_LABELS[bucket.key]}</span>
        <span className="agy-quota-bucket-meta">
          {percent === null ? <span className="muted-text">{emptyLabel}</span> : (
            <>
              <strong>{percent}% cached</strong>
              <span className="muted-text">, {bucket.requests.toLocaleString()} {bucket.requests === 1 ? "request" : "requests"}</span>
            </>
          )}
        </span>
      </div>
      {percent !== null ? (
        <div className="agy-quota-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
          aria-label={`${GAP_LABELS[bucket.key]} cache hit rate`}>
          <div className="agy-quota-bar-fill" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function ModelCacheLifetime(props: { model: AntigravityCacheLifetimeModel }) {
  const { model } = props;
  const lifetime = formatLifetime(model.promptCacheTtlSeconds);
  return (
    <div className="agy-quota-group">
      <div className="agy-quota-bucket-header">
        <span className="agy-quota-group-name">{model.model}</span>
        <span className="muted-text">Configured lifetime {lifetime}</span>
      </div>
      <div className="agy-quota-buckets">
        {model.buckets.map((bucket) => (
          <IdleGapRow key={bucket.key} bucket={bucket} lifetimeSeconds={model.promptCacheTtlSeconds} />
        ))}
      </div>
      <p className="muted-text agy-cache-note">
        Idle sessions are closed after {lifetime}, so longer gaps are not sampled.
      </p>
    </div>
  );
}

function CacheLifetimeFilterBar(props: {
  filters: CacheLifetimeFilters;
  credentials: AdminAntigravityCredential[];
  onChange: (change: Partial<CacheLifetimeFilters>) => void;
}) {
  const { filters } = props;
  const selectedHours = filters.hours ? String(filters.hours.from) : "";
  return (
    <div className="agy-cache-filters">
      <select aria-label="Time window" value={filters.days}
        onChange={(event) => props.onChange({ days: Number(event.target.value) })}>
        {ANTIGRAVITY_CACHE_LIFETIME_WINDOW_DAYS.map((days) => <option key={days} value={days}>{formatWindow(days)}</option>)}
      </select>
      <select aria-label="Account" value={filters.credentialId}
        onChange={(event) => props.onChange({ credentialId: event.target.value })}>
        <option value="">All accounts</option>
        {props.credentials.map((credential) => <option key={credential.id} value={credential.id}>{credential.label}</option>)}
      </select>
      <select aria-label="Time of day" value={selectedHours}
        onChange={(event) => props.onChange({
          hours: HOUR_RANGES.find((range) => String(range.from) === event.target.value) ?? null
        })}>
        <option value="">All day</option>
        {HOUR_RANGES.map((range) => (
          <option key={range.from} value={range.from}>{formatHour(range.from)} to {formatHour(range.to)}</option>
        ))}
      </select>
    </div>
  );
}

export function AntigravityCacheLifetime(props: { credentials: AdminAntigravityCredential[] }) {
  const state = useAntigravityCacheLifetime();
  const { filters, report, changeFilters } = state;
  const selectedAccountRemoved = filters.credentialId !== ""
    && !props.credentials.some((credential) => credential.id === filters.credentialId);

  useEffect(() => {
    if (selectedAccountRemoved) changeFilters({ credentialId: "" });
  }, [selectedAccountRemoved, changeFilters]);

  return (
    <div className="agy-cache" aria-labelledby="antigravity-cache-title">
      <div className="agy-cache-header">
        <h3 id="antigravity-cache-title">Cache lifetime</h3>
        <CacheLifetimeFilterBar filters={filters} credentials={props.credentials} onChange={changeFilters} />
      </div>
      <p className="muted-text">
        Share of prompt tokens served from cache, by how long a session sat idle before the request.
      </p>
      {state.error ? (
        <div className="row-actions">
          <p className="error-text" role="alert">{state.error}</p>
          <button type="button" className="btn ghost" onClick={state.reload}>Retry</button>
        </div>
      ) : null}
      {!report && state.isLoading ? <p role="status">Loading cache stats…</p> : null}
      {report && report.models.length === 0 ? <p className="muted-text">No requests sampled in this window.</p> : null}
      {report?.models.map((model) => <ModelCacheLifetime key={model.model} model={model} />)}
      {report && report.unmatchedRequests > 0 ? (
        <p className="muted-text" role="status">
          {report.unmatchedRequests.toLocaleString()} sampled {report.unmatchedRequests === 1 ? "request comes" : "requests come"} from
          prompts whose per-request tokens did not add up to the prompt total Antigravity reported.
        </p>
      ) : null}
    </div>
  );
}
