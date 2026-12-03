import { createApp } from "../../src/app.js";
import { createCognitoAuth } from "../../src/middlewares/cognito-auth.js";
import { createAdminAuth } from "../../src/middlewares/admin-auth.js";

export const adminHeaders = { Authorization: "Bearer test-admin-token" };
export const createTestApp = () => createApp({
  authenticate: createCognitoAuth(async (token) => {
    if (!["test-admin-token", "test-user-token"].includes(token)) throw new Error("Invalid or expired test token");
    return { sub: token, name: "Test identity", email: token === "test-admin-token" ? "admin@example.com" : "user@example.com", emailVerified: true };
  }),
  authorizeAdmin: createAdminAuth(["admin@example.com"]),
});

export function adminFetch(input: string | URL | Request, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("Authorization", adminHeaders.Authorization);
  return fetch(input, { ...init, headers });
}
