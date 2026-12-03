import type { RequestHandler } from "express";
import { env } from "../env.js";
import { HttpError } from "../utils/http-error.js";
import type { CognitoIdentity } from "../utils/cognito.js";

export function createAdminAuth(emails: readonly string[] = env.ADMIN_EMAILS): RequestHandler {
  const allowed = new Set(emails.map((email) => email.trim().toLowerCase()));
  return (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    const identity = response.locals.identity as CognitoIdentity | undefined;
    if (!identity?.emailVerified) return next(new HttpError(401, "Sign in with a verified account."));
    if (!allowed.size) return next(new HttpError(503, "Admin access is not configured. Contact support."));
    if (!allowed.has(identity.email.toLowerCase())) return next(new HttpError(403, "This account does not have admin access."));
    next();
  };
}

export const requireAdmin = createAdminAuth();
