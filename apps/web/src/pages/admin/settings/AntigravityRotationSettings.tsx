import { useEffect, useState } from "react";
import type {
  AdminAntigravityCredential,
  AntigravityRotationSettings as RotationSettings,
  AntigravityRotationStrategy
} from "@meowbert/shared";

const STRATEGIES: Array<{ id: AntigravityRotationStrategy; label: string; description: string }> = [
  {
    id: "smart",
    label: "Smart",
    description: "Weighs quota left against time to reset and spends quota that would expire first. Stays on active accounts for at least an hour before switching by choice."
  },
  { id: "balanced", label: "Balanced", description: "Uses the account with the most quota left, so all accounts drain evenly." },
  { id: "soonest_reset", label: "Soonest reset", description: "Uses the account whose weekly quota resets first." },
  { id: "fixed_order", label: "Fixed order", description: "Uses the first account in your list that has quota. Drag accounts to set the order." }
];

function ReserveField(props: { value: number; disabled: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => setDraft(String(props.value)), [props.value]);

  function commit() {
    const parsed = Math.round(Number(draft));
    if (!draft.trim() || !Number.isFinite(parsed)) return setDraft(String(props.value));
    const next = Math.min(50, Math.max(0, parsed));
    setDraft(String(next));
    if (next !== props.value) props.onCommit(next);
  }

  return (
    <label className="agy-rotation-reserve">
      <span>Avoid accounts with</span>
      <input type="number" min={0} max={50} value={draft} disabled={props.disabled} aria-label="Avoid accounts at or below this percent of quota"
        onChange={(event) => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      <span>% quota left or less</span>
    </label>
  );
}

function ConcurrencyLimitField(props: {
  value: number | null;
  disabled: boolean;
  onCommit: (value: number | null) => void;
}) {
  const [lastLimit, setLastLimit] = useState(props.value ?? 1);
  const [draft, setDraft] = useState(String(props.value ?? 1));
  useEffect(() => {
    if (props.value !== null) {
      setLastLimit(props.value);
      setDraft(String(props.value));
    }
  }, [props.value]);

  function commit() {
    if (props.value === null) return;
    const parsed = Math.round(Number(draft));
    if (!draft.trim() || !Number.isFinite(parsed)) return setDraft(String(props.value));
    const next = Math.min(50, Math.max(1, parsed));
    setDraft(String(next));
    setLastLimit(next);
    if (next !== props.value) props.onCommit(next);
  }

  const limited = props.value !== null;
  return (
    <div className="agy-rotation-reserve">
      <label className="agy-rotation-toggle">
        <input
          type="checkbox"
          checked={limited}
          disabled={props.disabled}
          onChange={(event) => props.onCommit(event.target.checked ? Math.max(1, lastLimit) : null)}
        />
        <span>Limit concurrent accounts</span>
      </label>
      {limited ? (
        <>
          <span>to</span>
          <input
            type="number"
            min={1}
            max={50}
            value={draft}
            disabled={props.disabled}
            aria-label="Maximum concurrent Antigravity accounts"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
          <span>at once</span>
        </>
      ) : (
        <span className="muted-text">(multiple accounts may run at once)</span>
      )}
    </div>
  );
}

export function AntigravityRotationSettings(props: {
  settings: RotationSettings;
  credentials: AdminAntigravityCredential[];
  disabled: boolean;
  onChange: (change: Partial<RotationSettings>) => Promise<void>;
}) {
  const { settings, disabled } = props;
  const noneIncluded = !props.credentials.some((credential) => credential.rotationIncluded);
  return (
    <div className="agy-rotation">
      <label className="agy-rotation-toggle">
        <input type="checkbox" role="switch" checked={settings.enabled} disabled={disabled}
          onChange={(event) => void props.onChange({ enabled: event.target.checked })} />
        <span>Auto-rotate based on quota</span>
      </label>
      {settings.enabled ? (
        <>
          <fieldset className="agy-rotation-strategies" aria-label="Rotation strategy" disabled={disabled}>
            {STRATEGIES.map((strategy) => (
              <label key={strategy.id} className={settings.strategy === strategy.id ? "is-selected" : undefined}>
                <input type="radio" name="antigravity-rotation-strategy" checked={settings.strategy === strategy.id}
                  onChange={() => void props.onChange({ strategy: strategy.id })} />
                <span>
                  <strong>{strategy.label}</strong>
                  <span className="muted-text">{strategy.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <ReserveField value={settings.reservePercent} disabled={disabled}
            onCommit={(reservePercent) => void props.onChange({ reservePercent })} />
          <ConcurrencyLimitField value={settings.maxConcurrentAccounts ?? null} disabled={disabled}
            onCommit={(maxConcurrentAccounts) => void props.onChange({ maxConcurrentAccounts })} />
          {noneIncluded ? <p className="error-text" role="alert">Include at least one account, or Antigravity runs will fail.</p> : null}
        </>
      ) : null}
    </div>
  );
}
