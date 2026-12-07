export interface RegistrationStatus {
  enabled: boolean;
  allowUserSignup: boolean;
  requireAdminSignupApproval: boolean;
  requireEmailVerificationOnSignup: boolean;
  forgotPasswordEnabled: boolean;
  hasUsers: boolean;
}

export type AuthScreen = "login" | "register" | "verify" | "forgot" | "reset" | "unsubscribe";

/** Links from emails open the reset-password or unsubscribe screen with the token they carry. */
export function resolveScreenFromQuery(search: string): {
  screen: AuthScreen | null;
  token: string | null;
} {
  const params = new URLSearchParams(search);
  const mode = params.get("mode");
  const token = params.get("token");
  if (mode === "reset-password" && token) {
    return { screen: "reset", token };
  }
  if (mode === "unsubscribe" && token) {
    return { screen: "unsubscribe", token };
  }
  return { screen: null, token: null };
}

export function authScreenTitle(screen: AuthScreen): string {
  switch (screen) {
    case "register":
      return "Create your account";
    case "verify":
      return "Verify your email";
    case "forgot":
      return "Forgot your password?";
    case "reset":
      return "Reset your password";
    case "unsubscribe":
      return "Newsletter preferences";
    default:
      return "Welcome back";
  }
}

export function authScreenSubtitle(screen: AuthScreen, registrationStatus: RegistrationStatus | null): string {
  switch (screen) {
    case "register":
      return registrationStatus?.hasUsers === false
        ? "Create the first account. It becomes this server's admin."
        : "Get started — it only takes a moment.";
    case "verify":
      return "Enter the code sent to your inbox.";
    case "forgot":
      return "We'll send you a secure reset link.";
    case "reset":
      return "Set a new password for your account.";
    case "unsubscribe":
      return "Manage your email updates.";
    default:
      return "Sign in to your workspace.";
  }
}
