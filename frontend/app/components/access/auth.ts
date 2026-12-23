import { ApiError } from "../../lib/api";

export function isLoginRedirect(error: unknown) {
  return error instanceof ApiError && error.status === 401 && !error.reauthUrl;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The request failed. Please retry.";
}
