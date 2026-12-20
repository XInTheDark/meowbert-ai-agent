import { useState, type FormEvent } from "react";
import { ExternalLink, Plus, X } from "lucide-react";
import { useAdminAntigravity } from "./useAdminAntigravity";
import { AntigravityAccountList } from "./AntigravityAccountList";
import { AntigravityCacheLifetime } from "./AntigravityCacheLifetime";
import { AntigravityRotationSettings } from "./AntigravityRotationSettings";

function AntigravityLoginPanel(props: {
  disabled: boolean;
  pendingLogin: { loginSessionId: string; authUrl: string; expiresAt: string } | null;
  onStart: (label?: string) => Promise<boolean>;
  onComplete: (codeOrCallbackUrl: string) => Promise<boolean>;
  onCancel: () => Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [codeInput, setCodeInput] = useState("");

  async function handleStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await props.onStart(label)) {
      setLabel("");
    }
  }

  async function handleComplete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!codeInput.trim()) return;
    if (await props.onComplete(codeInput.trim())) {
      setCodeInput("");
    }
  }

  if (props.pendingLogin) {
    return (
      <form className="stack-form" onSubmit={(event) => void handleComplete(event)}>
        <div className="row-actions">
          <a className="btn secondary" href={props.pendingLogin.authUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={16} /> Open Google sign-in
          </a>
          <button type="button" className="btn ghost icon-btn" title="Cancel sign-in" aria-label="Cancel sign-in"
            disabled={props.disabled} onClick={() => void props.onCancel()}>
            <X size={16} />
          </button>
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
          <span>Authorization code or callback URL</span>
          <input
            type="text"
            required
            placeholder="Paste the code or full callback URL from Google"
            value={codeInput}
            onChange={(event) => setCodeInput(event.target.value)}
            disabled={props.disabled}
          />
        </label>
        <div className="row-actions">
          <button type="submit" className="btn primary" disabled={props.disabled || !codeInput.trim()}>
            Complete sign-in
          </button>
        </div>
      </form>
    );
  }

  return (
    <form className="admin-ai-provider-form" onSubmit={(event) => void handleStart(event)}>
      <label>
        <span>Account label (optional)</span>
        <input
          type="text"
          maxLength={120}
          placeholder="Personal Google"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          disabled={props.disabled}
        />
      </label>
      <button type="submit" className="btn primary" disabled={props.disabled}>
        <Plus size={16} /> Connect Google
      </button>
    </form>
  );
}

export function AntigravityTab() {
  const state = useAdminAntigravity();
  const disabled = state.isLoading || state.isBusy;

  return (
    <section className="admin-ai-providers" aria-labelledby="antigravity-title">
      <div>
        <h2 id="antigravity-title">Antigravity</h2>
        <p className="muted-text">
          Connect personal Google accounts for worker-managed <code>agy_acp</code> models.
        </p>
      </div>
      {state.isLoading ? <p role="status">Loading accounts…</p> : (
        <>
          {state.credentials.length > 0 ? (
            <>
              <AntigravityRotationSettings
                settings={state.rotation}
                credentials={state.credentials}
                disabled={disabled}
                onChange={(change) => state.saveRotation({ rotation: { ...state.rotation, ...change } })}
              />
              <AntigravityAccountList state={state} disabled={disabled} />
            </>
          ) : <p className="muted-text">No Antigravity accounts connected yet.</p>}
          {!state.rotation.enabled && state.credentials.length > 0 && !state.credentials.some((c) => c.selected)
            ? <p role="status">Select an account to enable Antigravity ACP runs.</p> : null}
        </>
      )}
      <AntigravityLoginPanel
        disabled={disabled}
        pendingLogin={state.pendingLogin}
        onStart={state.startLogin}
        onComplete={state.completeLogin}
        onCancel={state.cancelLogin}
      />
      {state.error ? (
        <div className="row-actions">
          <p className="error-text" role="alert">{state.error}</p>
          <button type="button" className="btn ghost" disabled={disabled} onClick={() => void state.reload()}>
            Reload
          </button>
        </div>
      ) : null}
      {state.credentials.length > 0 ? <AntigravityCacheLifetime credentials={state.credentials} /> : null}
    </section>
  );
}
