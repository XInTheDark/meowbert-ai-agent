import { useState } from "react";

/** What the user has typed into the auth forms; kept while they move between screens. */
export function useAuthFormFields() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string>("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  return {
    email,
    setEmail,
    password,
    setPassword,
    workspaceName,
    setWorkspaceName,
    verificationCode,
    setVerificationCode,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    resetPassword,
    setResetPassword,
    resetConfirm,
    setResetConfirm
  };
}

export type AuthFormFields = ReturnType<typeof useAuthFormFields>;

/** The request in flight on the auth screens and the error the last one left. */
export function useAuthRequestState() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResendingCode, setIsResendingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return { isSubmitting, setIsSubmitting, isResendingCode, setIsResendingCode, error, setError };
}

export type AuthRequestState = ReturnType<typeof useAuthRequestState>;
