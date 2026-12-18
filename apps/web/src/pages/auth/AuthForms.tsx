import type { JSX } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { AuthScreen, RegistrationStatus } from "./authScreens";
import type { AuthSubmitHandlers } from "./authSubmitHandlers";
import type { AuthFormFields, AuthRequestState } from "./useAuthFormState";

export interface AuthFormProps {
  screen: AuthScreen;
  setScreen: (screen: AuthScreen) => void;
  fields: AuthFormFields;
  request: AuthRequestState;
  handlers: AuthSubmitHandlers;
  registrationStatus: RegistrationStatus | null;
  canRegister: boolean;
  forgotPasswordEnabled: boolean;
  unsubscribeMessage: string | null;
  navigate: NavigateFunction;
}

function VerifyEmailForm(props: AuthFormProps): JSX.Element {
  const { fields, request } = props;
  return (
    <form onSubmit={props.handlers.handleVerifySubmit} className="stack-form">
      <label>
        Email
        <input type="email" value={fields.pendingVerificationEmail || fields.email} onChange={(event) => fields.setPendingVerificationEmail(event.target.value)} required />
      </label>
      <label>
        Verification code
        <input
          type="text"
          inputMode="numeric"
          value={fields.verificationCode}
          onChange={(event) => fields.setVerificationCode(event.target.value)}
          required
        />
      </label>
      {request.error ? <p className="error-text">{request.error}</p> : null}
      <button className="btn primary full" disabled={request.isSubmitting} type="submit">
        {request.isSubmitting ? "Verifying..." : "Verify email"}
      </button>
      <button className="btn ghost full" type="button" onClick={() => void props.handlers.handleResendCode()} disabled={request.isResendingCode}>
        {request.isResendingCode ? "Sending..." : "Resend code"}
      </button>
      <button className="btn ghost full" type="button" onClick={() => props.setScreen("login")} disabled={request.isSubmitting || request.isResendingCode}>
        Back to sign in
      </button>
    </form>
  );
}

function ForgotPasswordForm(props: AuthFormProps): JSX.Element {
  const { fields, request } = props;
  return (
    <form onSubmit={props.handlers.handleForgotPasswordSubmit} className="stack-form">
      <label>
        Email
        <input type="email" required value={fields.email} onChange={(event) => fields.setEmail(event.target.value)} />
      </label>
      {request.error ? <p className="error-text">{request.error}</p> : null}
      <button className="btn primary full" disabled={request.isSubmitting} type="submit">
        {request.isSubmitting ? "Sending..." : "Send reset link"}
      </button>
      <button className="btn ghost full" type="button" onClick={() => props.setScreen("login")} disabled={request.isSubmitting}>
        Back to sign in
      </button>
    </form>
  );
}

function ResetPasswordForm(props: AuthFormProps): JSX.Element {
  const { fields, request } = props;
  return (
    <form onSubmit={props.handlers.handleResetPasswordSubmit} className="stack-form">
      <label>
        New password
        <input type="password" required minLength={8} value={fields.resetPassword} onChange={(event) => fields.setResetPassword(event.target.value)} />
      </label>
      <label>
        Confirm password
        <input type="password" required minLength={8} value={fields.resetConfirm} onChange={(event) => fields.setResetConfirm(event.target.value)} />
      </label>
      {request.error ? <p className="error-text">{request.error}</p> : null}
      <button className="btn primary full" disabled={request.isSubmitting} type="submit">
        {request.isSubmitting ? "Resetting..." : "Reset password"}
      </button>
      <button className="btn ghost full" type="button" onClick={() => props.setScreen("login")} disabled={request.isSubmitting}>
        Back to sign in
      </button>
    </form>
  );
}

function UnsubscribeStatus(props: AuthFormProps): JSX.Element {
  const { request } = props;
  return (
    <div className="stack-form">
      {request.isSubmitting ? <p>Updating your subscription...</p> : null}
      {props.unsubscribeMessage ? <p>{props.unsubscribeMessage}</p> : null}
      {request.error ? <p className="error-text">{request.error}</p> : null}
      <button
        className="btn ghost full"
        type="button"
        onClick={() => {
          props.setScreen("login");
          props.navigate("/auth", { replace: true });
        }}
      >
        Continue to sign in
      </button>
    </div>
  );
}

function LoginOrRegisterForm(props: AuthFormProps): JSX.Element {
  const { fields, request, screen, canRegister, registrationStatus } = props;
  const isRegister = screen === "register";
  const toggleScreen = () => {
    if (screen === "login") {
      if (!canRegister) {
        request.setError("New user sign ups are currently disabled.");
        return;
      }
      props.setScreen("register");
      return;
    }
    props.setScreen("login");
  };
  return (
    <form onSubmit={props.handlers.handleLoginOrRegisterSubmit} className="stack-form">
      <label>
        Email
        <input type="email" required value={fields.email} onChange={(event) => fields.setEmail(event.target.value)} />
      </label>
      <label>
        Password
        <input type="password" required minLength={8} value={fields.password} onChange={(event) => fields.setPassword(event.target.value)} />
      </label>
      {isRegister ? (
        <label>
          Workspace name <span className="field-hint">(optional)</span>
          <input
            type="text"
            placeholder="My Workspace"
            value={fields.workspaceName}
            onChange={(event) => fields.setWorkspaceName(event.target.value)}
          />
        </label>
      ) : null}
      {request.error ? <p className="error-text">{request.error}</p> : null}
      <button className="btn primary full" disabled={request.isSubmitting} type="submit">
        {request.isSubmitting ? "Please wait..." : isRegister ? "Create account" : "Sign in"}
      </button>
      {screen !== "login" || canRegister ? (
        <button className="btn ghost full" type="button" onClick={toggleScreen} disabled={request.isSubmitting}>
          {screen === "login"
            ? "Don't have an account? Sign up"
            : "Already have an account? Sign in"}
        </button>
      ) : null}
      {screen === "login" && props.forgotPasswordEnabled ? (
        <button className="btn ghost full" type="button" onClick={() => props.setScreen("forgot")} disabled={request.isSubmitting}>
          Forgot password?
        </button>
      ) : null}
      {screen === "register" && registrationStatus?.requireAdminSignupApproval ? (
        <p className="muted-text">
          {registrationStatus.requireEmailVerificationOnSignup
            ? "New accounts require admin approval after email verification."
            : "New accounts need admin approval before they can sign in."}
        </p>
      ) : null}
      {!canRegister ? <p className="muted-text">New sign ups are disabled.</p> : null}
    </form>
  );
}

/** The form for the current auth screen. */
export function AuthScreenForm(props: AuthFormProps): JSX.Element {
  switch (props.screen) {
    case "verify":
      return <VerifyEmailForm {...props} />;
    case "forgot":
      return <ForgotPasswordForm {...props} />;
    case "reset":
      return <ResetPasswordForm {...props} />;
    case "unsubscribe":
      return <UnsubscribeStatus {...props} />;
    default:
      return <LoginOrRegisterForm {...props} />;
  }
}
