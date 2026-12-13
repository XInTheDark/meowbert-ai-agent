import type { FormEvent } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { ApiClient } from "../../lib/api";
import type { FlashMessage } from "../../lib/types";
import type { AuthScreen } from "./authScreens";
import type { AuthFormFields, AuthRequestState } from "./useAuthFormState";

interface AuthSuccessResponse {
  token?: string;
  pendingApproval?: boolean;
  pendingEmailVerification?: boolean;
  message?: string;
}

export interface AuthSubmitContext {
  api: ApiClient;
  screen: AuthScreen;
  setScreen: (screen: AuthScreen) => void;
  queryToken: string | null;
  setQueryToken: (token: string | null) => void;
  canRegister: boolean;
  fields: AuthFormFields;
  request: AuthRequestState;
  navigate: NavigateFunction;
  onToken: (token: string) => void;
  setFlash: (flash: FlashMessage) => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Runs a form request with the shared busy flag set and any failure shown as the form error. */
async function runSubmit(context: AuthSubmitContext, submit: () => Promise<void>): Promise<void> {
  context.request.setIsSubmitting(true);
  try {
    await submit();
  } catch (err) {
    context.request.setError(errorMessage(err));
  } finally {
    context.request.setIsSubmitting(false);
  }
}

function signIn(context: AuthSubmitContext, token: string | undefined, welcome: string): void {
  if (!token) {
    throw new Error("Missing authentication token.");
  }

  context.onToken(token);
  // The sign-in route itself leaves for the remembered page, or home, once the token is stored.
  context.setFlash({ tone: "success", text: welcome });
}

/** A new account may still need its email verified or an admin's approval before it can sign in. */
function handleRegistrationPending(context: AuthSubmitContext, result: AuthSuccessResponse): boolean {
  const { fields, setFlash, setScreen } = context;
  if (result.pendingEmailVerification) {
    fields.setPendingVerificationEmail(fields.email.trim().toLowerCase());
    fields.setVerificationCode("");
    setScreen("verify");
    setFlash({ tone: "success", text: result.message ?? "Account created. Check your email for a verification code." });
    fields.setPassword("");
    return true;
  }
  if (result.pendingApproval) {
    setFlash({ tone: "success", text: result.message ?? "Signup submitted. Your account is pending admin approval." });
    setScreen("login");
    fields.setPassword("");
    return true;
  }
  return false;
}

async function submitLoginOrRegister(context: AuthSubmitContext, event: FormEvent): Promise<void> {
  event.preventDefault();
  const { api, fields, screen } = context;
  context.request.setError(null);

  if (screen === "register" && !context.canRegister) {
    context.request.setError("New user sign ups are currently disabled.");
    return;
  }

  await runSubmit(context, async () => {
    const endpoint = screen === "login" ? "/api/auth/login" : "/api/auth/register";
    const payload =
      screen === "login"
        ? { email: fields.email, password: fields.password }
        : { email: fields.email, password: fields.password, workspaceName: fields.workspaceName.trim() || undefined };

    const result = await api.post<AuthSuccessResponse>(endpoint, payload);
    if (screen === "register" && handleRegistrationPending(context, result)) {
      return;
    }
    signIn(context, result.token, screen === "login" ? "Welcome back." : "Account created successfully.");
  });
}

async function submitVerifyEmail(context: AuthSubmitContext, event: FormEvent): Promise<void> {
  event.preventDefault();
  const { fields } = context;
  context.request.setError(null);
  await runSubmit(context, async () => {
    const result = await context.api.post<AuthSuccessResponse>("/api/auth/signup/verify-code", {
      email: fields.pendingVerificationEmail || fields.email,
      code: fields.verificationCode
    });

    if (result.pendingApproval) {
      context.setFlash({ tone: "success", text: result.message ?? "Email verified. Your account is pending admin approval." });
      context.setScreen("login");
      return;
    }
    signIn(context, result.token, "Email verified. Welcome to Meowbert.");
  });
}

async function resendVerificationCode(context: AuthSubmitContext): Promise<void> {
  const { fields, request } = context;
  request.setError(null);
  request.setIsResendingCode(true);
  try {
    const result = await context.api.post<{ ok: boolean; message: string }>("/api/auth/signup/resend-code", {
      email: fields.pendingVerificationEmail || fields.email
    });
    context.setFlash({ tone: "success", text: result.message ?? "A new verification code has been sent." });
  } catch (err) {
    request.setError(errorMessage(err));
  } finally {
    request.setIsResendingCode(false);
  }
}

async function submitForgotPassword(context: AuthSubmitContext, event: FormEvent): Promise<void> {
  event.preventDefault();
  context.request.setError(null);
  await runSubmit(context, async () => {
    const result = await context.api.post<{ ok: boolean; message: string }>("/api/auth/password/forgot", { email: context.fields.email });
    context.setFlash({ tone: "success", text: result.message ?? "If your account exists, reset instructions were sent." });
    context.setScreen("login");
  });
}

async function submitResetPassword(context: AuthSubmitContext, event: FormEvent): Promise<void> {
  event.preventDefault();
  const { fields, queryToken, request } = context;
  request.setError(null);
  if (!queryToken) {
    request.setError("Reset token is missing.");
    return;
  }
  if (fields.resetPassword !== fields.resetConfirm) {
    request.setError("Passwords do not match.");
    return;
  }

  await runSubmit(context, async () => {
    const result = await context.api.post<{ ok: boolean; message: string }>("/api/auth/password/reset", {
      token: queryToken,
      password: fields.resetPassword
    });
    context.setFlash({ tone: "success", text: result.message ?? "Password reset successfully. Please sign in." });
    context.setScreen("login");
    fields.setResetPassword("");
    fields.setResetConfirm("");
    context.setQueryToken(null);
    context.navigate("/auth", { replace: true });
  });
}

/** The auth forms' submit and resend actions, bound to the current screen and fields. */
export function createAuthSubmitHandlers(context: AuthSubmitContext) {
  return {
    handleLoginOrRegisterSubmit: (event: FormEvent) => submitLoginOrRegister(context, event),
    handleVerifySubmit: (event: FormEvent) => submitVerifyEmail(context, event),
    handleResendCode: () => resendVerificationCode(context),
    handleForgotPasswordSubmit: (event: FormEvent) => submitForgotPassword(context, event),
    handleResetPasswordSubmit: (event: FormEvent) => submitResetPassword(context, event)
  };
}

export type AuthSubmitHandlers = ReturnType<typeof createAuthSubmitHandlers>;
