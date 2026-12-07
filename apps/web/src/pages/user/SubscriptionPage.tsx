import { FormEvent, useEffect, useState } from "react";
import { InlineProgressBar } from "../../components/InlineProgressBar";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { ChatGptDeviceAuthModal } from "./components/ChatGptDeviceAuthModal";
import { ChatGptByoSection } from "./components/ChatGptByoSection";
import { CustomApiByoSection } from "./components/CustomApiByoSection";

const ACCESS_MODE_LABELS = {
  admin_exempt: "Admin, no limits",
  byo: "Your own provider",
  subscription: "Subscription",
  free: "Free messages"
} as const;

interface AssignedPlan {
  id: string;
  name: string;
  monthlyTokenQuota: number;
  usageLimits: Array<{ weightedTokens: number; durationDays: number }>;
  notes: string | null;
  isActive: boolean;
  assignedAt: string;
}

interface SubscriptionSummaryResponse {
  mode: "admin_exempt" | "byo" | "subscription" | "free";
  monthStartUtc: string;
  monthEndUtc: string;
  usage: {
    weightedTokensUsed: number;
    weightedTokensLimit: number;
    weightedTokensRemaining: number;
    limits: Array<{
      weightedTokens: number;
      durationDays: number;
      used: number;
      remaining: number;
      percentUsed: number;
      percentRemaining: number;
      windowStartUtc: string;
      resetAtUtc: string;
      exceeded: boolean;
    }>;
    freeMessagesUsed: number;
    freeMessageLimit: number | null;
    freeMessagesRemaining: number | null;
  };
  plans: AssignedPlan[];
  byo: {
    enabled: boolean;
    provider: "openai_compatible" | "chatgpt_oauth";
    baseUrl: string | null;
    model: string | null;
    hasApiKey: boolean;
    chatgpt?: {
      isConnected: boolean;
      email: string | null;
      accountId: string | null;
      forcedModel: string | null;
      expiresAt: string | null;
    } | null;
  };
}

function formatResetTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Reset time unavailable";
  return `Resets ${date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  })}`;
}

export function SubscriptionPage() {
  const { api, setFlash, refreshWorkspaces } = useWorkspaceApp();
  const [summary, setSummary] = useState<SubscriptionSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"chatgpt" | "custom">("chatgpt");
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [byoBaseUrlDraft, setByoBaseUrlDraft] = useState("");
  const [byoModelDraft, setByoModelDraft] = useState("");
  const [byoApiKeyDraft, setByoApiKeyDraft] = useState("");
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);

  async function loadSummary(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<SubscriptionSummaryResponse>("/api/subscription");
      setSummary(response);
      setActiveTab(response.byo.provider === "chatgpt_oauth" ? "chatgpt" : "custom");
      setByoBaseUrlDraft(response.byo.baseUrl ?? "");
      setByoModelDraft(response.byo.model ?? "");
      setByoApiKeyDraft("");
      setFetchedModels([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadSummary(); }, []);

  async function saveCustomByo(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.patch<{ byo: SubscriptionSummaryResponse["byo"] }>("/api/subscription/byo", {
        enabled: true,
        provider: "openai_compatible",
        baseUrl: byoBaseUrlDraft.trim() || null,
        model: byoModelDraft.trim() || null,
        ...(byoApiKeyDraft.trim().length > 0 ? { apiKey: byoApiKeyDraft.trim() } : {})
      });
      await loadSummary();
      setFlash({ tone: "success", text: "Custom API key BYO settings saved and activated." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function fetchModels(): Promise<void> {
    setFetchingModels(true);
    setError(null);
    try {
      const res = await api.post<{ models: string[] }>("/api/subscription/byo/models", {
        baseUrl: byoBaseUrlDraft.trim() || undefined,
        apiKey: byoApiKeyDraft.trim() || undefined
      });
      setFetchedModels(res.models);
      if (!res.models.includes(byoModelDraft) && res.models.length > 0) {
        setByoModelDraft(res.models[0]);
      }
      setFlash({ tone: "success", text: `Fetched ${res.models.length} model(s).` });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetchingModels(false);
    }
  }

  async function handleToggleByo(enabled: boolean): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await api.patch("/api/subscription/byo", {
        enabled,
        provider: activeTab === "chatgpt" ? "chatgpt_oauth" : "openai_compatible"
      });
      await loadSummary();
      setFlash({ tone: "success", text: enabled ? "BYO provider activated." : "BYO provider disabled." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnectChatGpt(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await api.post("/api/subscription/byo/chatgpt/disconnect", {});
      await loadSummary();
      setFlash({ tone: "success", text: "ChatGPT account disconnected." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleChatGptForceDefaultModelChange(model: string): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await api.patch("/api/subscription/byo/chatgpt/force-model", { model: model.trim() || null });
      await loadSummary();
      void refreshWorkspaces().catch(() => {});
      setFlash({ tone: "success", text: "ChatGPT force-default model updated." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="page-content settings-page">
        <article className="section-card">
          <div className="section-head">
            <h3>Subscription</h3>
          </div>
          <InlineProgressBar pin="top" />
        </article>
      </section>
    );
  }

  if (!summary) {
    return (
      <section className="page-content settings-page">
        <article className="section-card empty-card">
          <h3>Subscription unavailable</h3>
          <p>{error ?? "Unable to load subscription details."}</p>
        </article>
      </section>
    );
  }

  const isChatGptActive = summary.byo.enabled && summary.byo.provider === "chatgpt_oauth";
  const isCustomApiActive = summary.byo.enabled && summary.byo.provider === "openai_compatible";

  return (
    <section className="page-content settings-page">
      <article className="section-card">
        <div className="section-head">
          <h3>Subscription</h3>
        </div>

        <div className="subscription-summary-grid">
          <div className="subscription-stat-card">
            <span className="subscription-stat-label">Access mode</span>
            <strong className="subscription-stat-value">{ACCESS_MODE_LABELS[summary.mode]}</strong>
          </div>
          {summary.usage.limits.length > 0 ? summary.usage.limits.map((limit) => (
            <div key={limit.durationDays} className="subscription-usage-limit-card">
              <span className="subscription-stat-label">{limit.durationDays}-day usage limit</span>
              <p className="subscription-usage-limit-percent">
                {limit.percentRemaining}% <span>remaining</span>
              </p>
              <div className="subscription-usage-limit-meter" aria-hidden="true">
                <span style={{ width: `${limit.percentRemaining}%` }} />
              </div>
              <p className="muted-text subscription-stat-sub">{formatResetTime(limit.resetAtUtc)}</p>
            </div>
          )) : (
            <div className="subscription-stat-card">
              <span className="subscription-stat-label">Usage limits</span>
              <strong className="subscription-stat-value">No active limit</strong>
            </div>
          )}
          <div className="subscription-stat-card">
            <span className="subscription-stat-label">Messages</span>
            {summary.usage.freeMessageLimit === null ? (
              <strong className="subscription-stat-value">Unlimited</strong>
            ) : (
              <>
                <strong className="subscription-stat-value">
                  {summary.usage.freeMessagesUsed} / {summary.usage.freeMessageLimit}
                </strong>
                <p className="muted-text subscription-stat-sub">{summary.usage.freeMessagesRemaining} remaining</p>
              </>
            )}
          </div>
        </div>

        <div className="subscription-section">
          <h4 className="subscription-section-title">Assigned plans</h4>
          {summary.plans.length > 0 ? (
            <div className="subscription-plan-list">
              {summary.plans.map((plan) => (
                <div key={plan.id} className="subscription-plan-card">
                  <div className="subscription-plan-head">
                    <strong>{plan.name}</strong>
                    <span className={`badge ${plan.isActive ? "good" : "muted"}`}>{plan.isActive ? "Active" : "Inactive"}</span>
                  </div>
                  <p className="muted-text subscription-plan-meta">
                    {(plan.usageLimits.length > 0 ? plan.usageLimits : [{ weightedTokens: plan.monthlyTokenQuota, durationDays: 30 }])
                      .map((limit) => `${limit.durationDays}-day limit`)
                      .join(" · ")}
                  </p>
                  {plan.notes ? <p className="muted-text subscription-plan-meta">{plan.notes}</p> : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="muted-text">No subscription plans assigned.</p>
          )}
        </div>

        <div className="subscription-section">
          <div className="subscription-section-head">
            <h4 className="subscription-section-title">Bring your own provider</h4>
            {summary.byo.enabled ? (
              <button className="btn ghost danger" type="button" onClick={() => void handleToggleByo(false)} disabled={saving}>
                Disable BYO
              </button>
            ) : null}
          </div>

          <div className="tab-row">
            <button
              className={`tab-btn ${activeTab === "chatgpt" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("chatgpt")}
            >
              ChatGPT{isChatGptActive ? " (Active)" : ""}
            </button>
            <button
              className={`tab-btn ${activeTab === "custom" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("custom")}
            >
              Custom API Key{isCustomApiActive ? " (Active)" : ""}
            </button>
          </div>

          {activeTab === "chatgpt" ? (
            <ChatGptByoSection
              chatgpt={summary.byo.chatgpt}
              isCurrentProvider={isChatGptActive}
              onOpenAuthModal={() => setShowAuthModal(true)}
              onDisconnect={handleDisconnectChatGpt}
              onEnable={() => handleToggleByo(true)}
              onForceDefaultModelChange={handleChatGptForceDefaultModelChange}
              disabled={saving}
            />
          ) : (
            <CustomApiByoSection
              baseUrl={byoBaseUrlDraft}
              model={byoModelDraft}
              apiKey={byoApiKeyDraft}
              hasApiKey={summary.byo.hasApiKey}
              isCurrentProvider={isCustomApiActive}
              fetchedModels={fetchedModels}
              saving={saving}
              fetchingModels={fetchingModels}
              onBaseUrlChange={setByoBaseUrlDraft}
              onModelChange={setByoModelDraft}
              onApiKeyChange={setByoApiKeyDraft}
              onFetchModels={fetchModels}
              onSave={saveCustomByo}
            />
          )}

          {error ? <p className="error-text">{error}</p> : null}
        </div>
      </article>

      {showAuthModal ? (
        <ChatGptDeviceAuthModal
          api={api}
          onClose={() => setShowAuthModal(false)}
          onSuccess={() => {
            setShowAuthModal(false);
            void loadSummary();
            setFlash({ tone: "success", text: "Successfully connected ChatGPT subscription!" });
          }}
        />
      ) : null}
    </section>
  );
}
