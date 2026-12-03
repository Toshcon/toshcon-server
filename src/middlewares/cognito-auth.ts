import type { RequestHandler } from "express";
import { verifyCognitoIdentity, type CognitoIdentity } from "../utils/cognito.js";
import { HttpError } from "../utils/http-error.js";

export function createCognitoAuth(verify: (token: string) => Promise<CognitoIdentity> = verifyCognitoIdentity): RequestHandler {
  return async (request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    const match = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "");
    if (!match?.[1]) return next(new HttpError(401, "Sign in to continue."));
    try {
      response.locals.identity = await verify(match[1]);
      next();
    } catch (error) {
      next(error instanceof HttpError ? error : new HttpError(401, "Your session has expired. Sign in again."));
    }
  };
}

export const requireCognitoAuth = createCognitoAuth();
