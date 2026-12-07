import { useEffect, useState } from "react";
import { CheckCircle2, LogOut, Sparkles } from "lucide-react";

interface ChatGptByoSectionProps {
  chatgpt?: {
    isConnected: boolean;
    email: string | null;
    accountId: string | null;
    forcedModel: string | null;
    expiresAt: string | null;
  } | null;
  isCurrentProvider: boolean;
  onOpenAuthModal: () => void;
  onDisconnect: () => Promise<void>;
  onEnable: () => Promise<void>;
  onForceDefaultModelChange: (model: string) => Promise<void>;
  disabled: boolean;
}

export function ChatGptByoSection(props: ChatGptByoSectionProps) {
  const [forcedModel, setForcedModel] = useState(props.chatgpt?.forcedModel ?? "");
  const [updatingModel, setUpdatingModel] = useState(false);
  const isConnected = props.chatgpt?.isConnected === true;

  useEffect(() => {
    setForcedModel(props.chatgpt?.forcedModel ?? "");
  }, [props.chatgpt?.forcedModel]);

  async function handleForceDefaultModelSave() {
    if (updatingModel) return;
    setUpdatingModel(true);
    try {
      await props.onForceDefaultModelChange(forcedModel);
    } finally {
      setUpdatingModel(false);
    }
  }

  if (!isConnected) {
    return (
      <div className="info-panel byo-panel">
        <div>
          <strong>Sign in with ChatGPT</strong>
          <p className="muted-text byo-panel-desc">
            Connect your ChatGPT Plus, Pro, or Team subscription via OAuth.
          </p>
        </div>
        <div>
          <button className="btn primary" type="button" onClick={props.onOpenAuthModal} disabled={props.disabled}>
            <Sparkles size={15} />
            <span>Sign in with ChatGPT</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="info-panel byo-panel">
      <div className="byo-panel-head">
        <div>
          <div className="byo-status-row">
            <CheckCircle2 size={15} color="var(--success)" />
            <strong>ChatGPT Connected</strong>
          </div>
          <p className="muted-text byo-panel-desc">
            {props.chatgpt?.email || props.chatgpt?.accountId || "Authorized"}
          </p>
        </div>
        <button className="btn ghost danger" type="button" onClick={() => void props.onDisconnect()} disabled={props.disabled} title="Disconnect account">
          <LogOut size={14} />
          <span>Disconnect</span>
        </button>
      </div>

      <div className="byo-model-row">
        <label className="byo-model-field">
          Force default model
          <input
            type="text"
            value={forcedModel}
            onChange={(event) => setForcedModel(event.target.value)}
            placeholder="Leave blank to use the task model"
            disabled={props.disabled || updatingModel}
          />
        </label>
        <div>
          <button className="btn ghost" type="button" onClick={() => void handleForceDefaultModelSave()} disabled={props.disabled || updatingModel}>
            {updatingModel ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {!props.isCurrentProvider ? (
        <div>
          <button className="btn primary" type="button" onClick={() => void props.onEnable()} disabled={props.disabled}>
            Activate ChatGPT
          </button>
        </div>
      ) : null}
    </div>
  );
}
