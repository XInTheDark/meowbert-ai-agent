import { useState } from "react";
import type { TaskToolOptions } from "../../../lib/types";
import type { ConnectorBinding, EmailConnectorStatusResponse } from "./workspaceConnectorsTypes";

/** Loaded email binding and status plus the setup form's draft values. */
export function useEmailConnectorState(defaultToolOptions: TaskToolOptions) {
  const [emailBinding, setEmailBinding] = useState<ConnectorBinding | null>(null);
  const [emailConnectorStatus, setEmailConnectorStatus] = useState<EmailConnectorStatusResponse | null>(null);
  const [emailLocalPartDraft, setEmailLocalPartDraft] = useState("");
  const [emailSenderPolicy, setEmailSenderPolicy] = useState<"allow_any" | "trusted_only">("allow_any");
  const [emailTrustedAddressesDraft, setEmailTrustedAddressesDraft] = useState("");
  const [emailDefaultEnvironmentId, setEmailDefaultEnvironmentId] = useState("");
  const [emailAgentId, setEmailAgentId] = useState<string | null>(null);
  const [emailTools, setEmailTools] = useState<TaskToolOptions>(defaultToolOptions);
  const [emailPrefixEnabled, setEmailPrefixEnabled] = useState(true);
  const [emailKeywordEnabled, setEmailKeywordEnabled] = useState(true);
  const [emailLlmFallbackEnabled, setEmailLlmFallbackEnabled] = useState(true);

  return {
    emailBinding,
    setEmailBinding,
    emailConnectorStatus,
    setEmailConnectorStatus,
    emailLocalPartDraft,
    setEmailLocalPartDraft,
    emailSenderPolicy,
    setEmailSenderPolicy,
    emailTrustedAddressesDraft,
    setEmailTrustedAddressesDraft,
    emailDefaultEnvironmentId,
    setEmailDefaultEnvironmentId,
    emailAgentId,
    setEmailAgentId,
    emailTools,
    setEmailTools,
    emailPrefixEnabled,
    setEmailPrefixEnabled,
    emailKeywordEnabled,
    setEmailKeywordEnabled,
    emailLlmFallbackEnabled,
    setEmailLlmFallbackEnabled
  };
}
