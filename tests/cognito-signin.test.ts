import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { CognitoIdentityProviderClient, InitiateAuthCommand, RespondToAuthChallengeCommand,
  GetTokensFromRefreshTokenCommand, RevokeTokenCommand, ForgotPasswordCommand, ConfirmForgotPasswordCommand } from "@aws-sdk/client-cognito-identity-provider";
import { authenticate, refreshSession, revokeSession, forgotPassword, resetPassword } from "../src/utils/cognito.js";
import { loginSchema } from "../src/validations/index.js";
import { HttpError } from "../src/utils/http-error.js";
import { env } from "../src/env.js";

const configured = Boolean(env.COGNITO_CLIENT_ID && env.COGNITO_USER_POOL_ID);
const identity = { sub: "test-subject", name: "Test user", email: "test@example.com", emailVerified: true };
afterEach(() => mock.restoreAll());

test("sign-in requires a password or a valid challenge answer", () => {
  assert.equal(loginSchema.safeParse({ email: "test@example.com" }).success, false);
  assert.equal(loginSchema.safeParse({ email: "test@example.com", password: "Password123!" }).success, true);
  assert.equal(loginSchema.safeParse({ email: "test@example.com", password: "Password123!", isAccountVerified: true }).success, false);
  const challenge = { name: "SOFTWARE_TOKEN_MFA", session: "session", username: "username" };
  assert.equal(loginSchema.safeParse({ email: "test@example.com", challenge }).success, false);
  assert.equal(loginSchema.safeParse({ email: "test@example.com", challenge, code: "123456" }).success, true);
});

test("password sign-in calls Cognito and returns only verified identity", { skip: !configured }, async () => {
  mock.method(CognitoIdentityProviderClient.prototype, "send", async (command: InitiateAuthCommand) => {
    assert.ok(command instanceof InitiateAuthCommand);
    assert.equal(command.input.AuthFlow, "USER_PASSWORD_AUTH");
    assert.equal(command.input.AuthParameters?.USERNAME, "test@example.com");
    return { AuthenticationResult: { AccessToken: "access", RefreshToken: "refresh", ExpiresIn: 3600 } };
  });
  const result = await authenticate({ email: "test@example.com", password: "Password123!" }, async (token) => {
    assert.equal(token, "access"); return identity;
  });
  assert.equal(result.kind, "authenticated");
  if (result.kind === "authenticated") {
    assert.equal(result.user.id, identity.sub);
    assert.equal(result.user.emailVerified, true);
    assert.equal(result.refreshToken, "refresh");
  }
});

test("MFA challenge is returned without issuing a session, then answered with Cognito", { skip: !configured }, async () => {
  let stage = 0;
  mock.method(CognitoIdentityProviderClient.prototype, "send", async (command: InitiateAuthCommand | RespondToAuthChallengeCommand) => {
    if (!stage++) return { ChallengeName: "SOFTWARE_TOKEN_MFA", Session: "opaque-session", ChallengeParameters: { USERNAME: "canonical-username" } };
    assert.ok(command instanceof RespondToAuthChallengeCommand);
    assert.equal(command.input.ChallengeResponses?.USERNAME, "canonical-username");
    assert.equal(command.input.ChallengeResponses?.SOFTWARE_TOKEN_MFA_CODE, "123456");
    return { AuthenticationResult: { AccessToken: "access", RefreshToken: "refresh", ExpiresIn: 3600 } };
  });
  const first = await authenticate({ email: identity.email, password: "Password123!" }, async () => { throw new Error("must not verify before MFA"); });
  assert.equal(first.kind, "challenge");
  if (first.kind !== "challenge") throw new Error("Expected challenge");
  assert.equal(first.challenge.username, "canonical-username");
  const result = await authenticate({ email: identity.email, challenge: first.challenge, code: "123456" }, async () => identity);
  assert.equal(result.kind, "authenticated");
});

test("wrong passwords and unconfirmed users are rejected safely", { skip: !configured }, async () => {
  for (const [name, status] of [["NotAuthorizedException", 401], ["UserNotFoundException", 401], ["UserNotConfirmedException", 403], ["InvalidParameterException", 503]] as const) {
    mock.restoreAll();
    mock.method(CognitoIdentityProviderClient.prototype, "send", async () => { throw Object.assign(new Error("private service details"), { name }); });
    await assert.rejects(authenticate({ email: identity.email, password: "Password123!" }), (error: unknown) => error instanceof HttpError && error.status === status && !error.message.includes("private service details"));
  }
});

test("refresh uses the Cognito SDK and supports refresh-token rotation", { skip: !configured }, async () => {
  mock.method(CognitoIdentityProviderClient.prototype, "send", async (command: GetTokensFromRefreshTokenCommand) => {
    assert.ok(command instanceof GetTokensFromRefreshTokenCommand);
    assert.equal(command.input.RefreshToken, "refresh");
    return { AuthenticationResult: { AccessToken: "new-access", RefreshToken: "rotated", ExpiresIn: 3600 } };
  });
  assert.deepEqual(await refreshSession("refresh"), { access_token: "new-access", refresh_token: "rotated", expires_in: 3600 });
});

test("sign-out revokes the refresh token; password recovery uses Cognito APIs", { skip: !configured }, async () => {
  const commands: string[] = [];
  mock.method(CognitoIdentityProviderClient.prototype, "send", async (command: RevokeTokenCommand | ForgotPasswordCommand | ConfirmForgotPasswordCommand) => {
    commands.push(command.constructor.name);
    return {};
  });
  await revokeSession("refresh");
  await forgotPassword(identity.email);
  await resetPassword(identity.email, "123456", "NewPassword123!");
  assert.deepEqual(commands, ["RevokeTokenCommand", "ForgotPasswordCommand", "ConfirmForgotPasswordCommand"]);
});
