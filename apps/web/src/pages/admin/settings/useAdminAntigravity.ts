import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AdminAntigravityCredential,
  AntigravityCredentialModelsResult,
  AntigravityCredentialUsageResult,
  AntigravityLoginStartResult,
  AntigravityRotationInput,
  AntigravityRotationSettings
} from "@meowbert/shared";
import { DEFAULT_ANTIGRAVITY_ROTATION_SETTINGS } from "@meowbert/shared/antigravity-rotation";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";

interface CredentialsResponse {
  credentials: AdminAntigravityCredential[];
}

interface RotationResponse extends CredentialsResponse {
  rotation: AntigravityRotationSettings;
}

const AUTO_REFRESH_MS = 30_000;

export function useAdminAntigravity() {
  const { api } = useWorkspaceApp();
  const [credentials, setCredentials] = useState<AdminAntigravityCredential[]>([]);
  const [rotation, setRotation] = useState<AntigravityRotationSettings>(DEFAULT_ANTIGRAVITY_ROTATION_SETTINGS);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingLogin, setPendingLogin] = useState<AntigravityLoginStartResult | null>(null);
  const [modelsById, setModelsById] = useState<Record<string, AntigravityCredentialModelsResult>>({});
  const [usageById, setUsageById] = useState<Record<string, AntigravityCredentialUsageResult>>({});
  const busyRef = useRef(false);
  busyRef.current = isBusy;

  const reload = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await api.get<RotationResponse>("/api/admin/antigravity/credentials");
      setCredentials(response.credentials);
      setRotation(response.rotation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsLoading(false);
    }
  }, [api]);

  const reloadSilent = useCallback(async () => {
    if (busyRef.current) return;
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const response = await api.get<RotationResponse>("/api/admin/antigravity/credentials");
      if (busyRef.current) return;
      setCredentials(response.credentials);
      setRotation(response.rotation);
    } catch {
      // Keep the last displayed snapshot on transient poll errors.
    }
  }, [api]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    const timer = setInterval(() => { void reloadSilent(); }, AUTO_REFRESH_MS);
    const onVisibilityChange = () => {
      if (!document.hidden) void reloadSilent();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [reloadSilent]);

  async function runCredentialsMutation(request: () => Promise<CredentialsResponse>): Promise<boolean> {
    setIsBusy(true);
    setError(null);
    try {
      const response = await request();
      setCredentials(response.credentials);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function startLogin(label?: string): Promise<boolean> {
    setIsBusy(true);
    setError(null);
    try {
      const started = await api.post<AntigravityLoginStartResult>("/api/admin/antigravity/login/start", {
        ...(label?.trim() ? { label: label.trim() } : {})
      });
      setPendingLogin(started);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function completeLogin(codeOrCallbackUrl: string): Promise<boolean> {
    if (!pendingLogin) return false;
    const ok = await runCredentialsMutation(() =>
      api.post<CredentialsResponse>("/api/admin/antigravity/login/complete", {
        loginSessionId: pendingLogin.loginSessionId,
        codeOrCallbackUrl
      })
    );
    if (ok) setPendingLogin(null);
    return ok;
  }

  async function cancelLogin(): Promise<void> {
    const current = pendingLogin;
    setPendingLogin(null);
    if (!current) return;
    await api.post("/api/admin/antigravity/login/cancel", { loginSessionId: current.loginSessionId }).catch(() => undefined);
  }

  async function loadModels(credentialId: string): Promise<void> {
    setIsBusy(true);
    setError(null);
    try {
      const result = await api.get<AntigravityCredentialModelsResult>(`/api/admin/antigravity/credentials/${credentialId}/models`);
      setModelsById((prev) => ({ ...prev, [credentialId]: result }));
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsBusy(false);
    }
  }

  async function loadUsage(credentialId: string): Promise<void> {
    setIsBusy(true);
    setError(null);
    try {
      const result = await api.get<AntigravityCredentialUsageResult>(`/api/admin/antigravity/credentials/${credentialId}/usage`);
      setUsageById((prev) => ({ ...prev, [credentialId]: result }));
      // The check also updates the saved reading that rotation ranks by.
      setCredentials((await api.get<CredentialsResponse>("/api/admin/antigravity/credentials")).credentials);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsBusy(false);
    }
  }

  /** Shows the change at once and puts the previous state back if saving fails. */
  async function saveRotation(change: {
    rotation?: AntigravityRotationSettings;
    credentials?: AdminAntigravityCredential[];
  }): Promise<void> {
    const previous = { rotation, credentials };
    const next = { ...previous, ...change };
    setRotation(next.rotation);
    setCredentials(next.credentials);
    setIsBusy(true);
    setError(null);
    try {
      const response = await api.put<RotationResponse>("/api/admin/antigravity/rotation", {
        ...next.rotation,
        accounts: next.credentials.map((credential) => ({ id: credential.id, included: credential.rotationIncluded }))
      } satisfies AntigravityRotationInput);
      setRotation(response.rotation);
      setCredentials(response.credentials);
    } catch (caught) {
      setRotation(previous.rotation);
      setCredentials(previous.credentials);
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    credentials,
    rotation,
    saveRotation,
    isLoading,
    isBusy,
    error,
    pendingLogin,
    modelsById,
    usageById,
    reload,
    startLogin,
    completeLogin,
    cancelLogin,
    selectCredential: (id: string) => runCredentialsMutation(() => api.post<CredentialsResponse>(`/api/admin/antigravity/credentials/${id}/select`)),
    removeCredential: (id: string) => runCredentialsMutation(() => api.delete<CredentialsResponse>(`/api/admin/antigravity/credentials/${id}`)),
    loadModels,
    loadUsage
  };
}
