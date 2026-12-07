import { ApiError } from "../../../lib/api";

export function shouldLogoutForWorkspaceBootstrapError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

// The home page opens the remembered workspace without checking it first, so a workspace the
// user has lost access to sends them back home to pick one from their account.
export function isUnavailableWorkspaceBootstrapError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}
