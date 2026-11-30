import { createHmac } from "node:crypto";
import {
  CognitoIdentityProviderClient, SignUpCommand, ConfirmSignUpCommand,
  ResendConfirmationCodeCommand, GetUserCommand,
  InitiateAuthCommand, RespondToAuthChallengeCommand, GetTokensFromRefreshTokenCommand,
  RevokeTokenCommand, ForgotPasswordCommand, ConfirmForgotPasswordCommand,
  type InitiateAuthCommandOutput, type RespondToAuthChallengeCommandOutput,
} from "@aws-sdk/client-cognito-identity-provider";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { env } from "../env.js";
import { HttpError } from "./http-error.js";
import { challengeSchema, type SignUpInput, type LoginInput } from "../validations/index.js";

export interface CognitoIdentity {
  sub: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

function configuration() {
  if (!env.COGNITO_USER_POOL_ID || !env.COGNITO_CLIENT_ID) {
    throw new HttpError(503, "Authentication is not configured yet.");
  }
  return { poolId: env.COGNITO_USER_POOL_ID, clientId: env.COGNITO_CLIENT_ID };
}

export function secretHash(username: string, clientId: string, secret?: string) {
  return secret ? createHmac("sha256", secret).update(username + clientId).digest("base64") : undefined;
}

const client = new CognitoIdentityProviderClient({ region: env.COGNITO_REGION });
let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

function signupParameters(email: string) {
  const { clientId } = configuration();
  const hash = secretHash(email, clientId, env.COGNITO_CLIENT_SECRET);
  return { ClientId: clientId, Username: email, ...(hash ? { SecretHash: hash } : {}) };
}

async function cognitoRequest<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof HttpError) throw error;
    const name = error instanceof Error ? error.name : "";
    const messages: Record<string, [number, string]> = {
      UsernameExistsException: [409, "An account already exists. Sign in or verify your email."],
      InvalidPasswordException: [400, "The password does not meet this user pool's password requirements."],
      CodeMismatchException: [400, "The verification code is incorrect."],
      ExpiredCodeException: [400, "The verification code has expired. Request another code."],
      LimitExceededException: [429, "Too many attempts. Please try again later."],
      TooManyRequestsException: [429, "Too many attempts. Please try again later."],
      UserNotFoundException: [400, "Unable to verify this account. Check the email or sign up again."],
      NotAuthorizedException: [400, "This account cannot be confirmed. Try signing in."],
      InvalidParameterException: [400, "Check the submitted details and try again."],
    };
    const mapped = messages[name];
    if (mapped) throw new HttpError(...mapped);
    throw new HttpError(502, "Unable to contact the authentication service. Please try again.");
  }
}

export async function signUp(input: SignUpInput) {
  const result = await cognitoRequest(() => client.send(new SignUpCommand({
    ...signupParameters(input.email), Password: input.password,
    UserAttributes: [{ Name: "name", Value: input.name }, { Name: "email", Value: input.email }],
  })));
  return { email: input.email, confirmed: result.UserConfirmed ?? false };
}

export async function confirmSignUp(email: string, code: string) {
  await cognitoRequest(() => client.send(new ConfirmSignUpCommand({ ...signupParameters(email), ConfirmationCode: code })));
}

export async function resendCode(email: string) {
  await cognitoRequest(() => client.send(new ResendConfirmationCodeCommand(signupParameters(email))));
}

export async function verifyCognitoIdentity(accessToken: string): Promise<CognitoIdentity> {
  const config = configuration();
  verifier ??= CognitoJwtVerifier.create({ userPoolId: config.poolId, clientId: config.clientId, tokenUse: "access" });
  const payload = await verifier.verify(accessToken);
  const result = await client.send(new GetUserCommand({ AccessToken: accessToken }));
  const attributes = Object.fromEntries((result.UserAttributes ?? []).map((attribute) => [attribute.Name, attribute.Value]));
  if (attributes.sub !== payload.sub || !attributes.email || attributes.email_verified !== "true") {
    throw new HttpError(403, "Verify your email before continuing.");
  }
  return { sub: payload.sub, name: attributes.name || attributes.email, email: attributes.email.toLowerCase(), emailVerified: true };
}

export async function authenticate(input: LoginInput, verifyIdentity = verifyCognitoIdentity) {
  const { clientId } = configuration();
  let result: InitiateAuthCommandOutput | RespondToAuthChallengeCommandOutput;
  try {
    if (input.challenge) {
      const { name, session, username } = input.challenge;
      const hash = secretHash(username, clientId, env.COGNITO_CLIENT_SECRET);
      const responseKey = { SMS_MFA: "SMS_MFA_CODE", SOFTWARE_TOKEN_MFA: "SOFTWARE_TOKEN_MFA_CODE", EMAIL_OTP: "EMAIL_OTP_CODE", SMS_OTP: "SMS_OTP_CODE", NEW_PASSWORD_REQUIRED: "NEW_PASSWORD" }[name];
      result = await client.send(new RespondToAuthChallengeCommand({
        ClientId: clientId, ChallengeName: name, Session: session,
        ChallengeResponses: { USERNAME: username, [responseKey]: name === "NEW_PASSWORD_REQUIRED" ? input.newPassword! : input.code!, ...(hash ? { SECRET_HASH: hash } : {}) },
      }));
    } else {
      const hash = secretHash(input.email, clientId, env.COGNITO_CLIENT_SECRET);
      result = await client.send(new InitiateAuthCommand({
        ClientId: clientId, AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: { USERNAME: input.email, PASSWORD: input.password!, ...(hash ? { SECRET_HASH: hash } : {}) },
      }));
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (["NotAuthorizedException", "UserNotFoundException"].includes(name)) throw new HttpError(401, "Incorrect email or password, or the sign-in session has expired.");
    if (name === "UserNotConfirmedException") throw new HttpError(403, "Verify your email before signing in.");
    if (name === "PasswordResetRequiredException") throw new HttpError(409, "Reset your password before signing in.");
    if (name === "InvalidParameterException") throw new HttpError(503, "Password sign-in is not available for this app client. Enable ALLOW_USER_PASSWORD_AUTH in Cognito.");
    return cognitoRequest(() => Promise.reject(error));
  }
  if (result.ChallengeName) {
    const parsed = challengeSchema.safeParse({ name: result.ChallengeName, session: result.Session,
      username: result.ChallengeParameters?.USERNAME ?? result.ChallengeParameters?.USER_ID_FOR_SRP ?? input.challenge?.username ?? input.email });
    if (!parsed.success || (result.ChallengeName === "NEW_PASSWORD_REQUIRED" && result.ChallengeParameters?.requiredAttributes && result.ChallengeParameters.requiredAttributes !== "[]")) {
      throw new HttpError(400, "This account requires additional authentication setup. Contact support.");
    }
    return { kind: "challenge" as const, challenge: parsed.data };
  }
  const tokens = result.AuthenticationResult;
  if (!tokens?.AccessToken || !tokens.RefreshToken || !tokens.ExpiresIn) throw new HttpError(502, "Unable to complete sign-in. Please try again.");
  const identity = await verifyIdentity(tokens.AccessToken);
  return { kind: "authenticated" as const, user: { id: identity.sub, name: identity.name, email: identity.email, emailVerified: identity.emailVerified },
    accessToken: tokens.AccessToken, refreshToken: tokens.RefreshToken, expiresIn: tokens.ExpiresIn };
}

export async function refreshSession(refreshToken: string) {
  const { clientId } = configuration();
  const result = await cognitoRequest(() => client.send(new GetTokensFromRefreshTokenCommand({
    ClientId: clientId, RefreshToken: refreshToken,
    ...(env.COGNITO_CLIENT_SECRET ? { ClientSecret: env.COGNITO_CLIENT_SECRET } : {}),
  })));
  const tokens = result.AuthenticationResult;
  if (!tokens?.AccessToken || !tokens.ExpiresIn) throw new HttpError(401, "Your session has expired. Sign in again.");
  return { access_token: tokens.AccessToken, expires_in: tokens.ExpiresIn, ...(tokens.RefreshToken ? { refresh_token: tokens.RefreshToken } : {}) };
}

export async function revokeSession(refreshToken: string) {
  const { clientId } = configuration();
  await cognitoRequest(() => client.send(new RevokeTokenCommand({
    ClientId: clientId, Token: refreshToken, ...(env.COGNITO_CLIENT_SECRET ? { ClientSecret: env.COGNITO_CLIENT_SECRET } : {}),
  })));
}

export async function forgotPassword(email: string) {
  try { await client.send(new ForgotPasswordCommand(signupParameters(email))); }
  catch (error) {
    if (error instanceof Error && error.name === "UserNotFoundException") return;
    await cognitoRequest(() => Promise.reject(error));
  }
}

export async function resetPassword(email: string, code: string, password: string) {
  await cognitoRequest(() => client.send(new ConfirmForgotPasswordCommand({
    ...signupParameters(email), ConfirmationCode: code, Password: password,
  })));
}
