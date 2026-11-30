import type { Request, Response } from "express";
import { signUpSchema, confirmSignUpSchema, resendCodeSchema, onboardingSchema } from "../../../../validations/index.js";
import { signUp, confirmSignUp, resendCode, type CognitoIdentity } from "../../../../utils/cognito.js";
import { getProfile, completeOnboarding } from "./auth.service.js";
import { loginSchema, refreshSessionSchema, resetPasswordSchema } from "../../../../validations/index.js";
import { authenticate, refreshSession, revokeSession, forgotPassword, resetPassword } from "../../../../utils/cognito.js";

export async function login(request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await authenticate(loginSchema.parse(request.body)) });
}
export async function refresh(request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await refreshSession(refreshSessionSchema.parse(request.body).refreshToken) });
}
export async function logout(request: Request, response: Response) {
  await revokeSession(refreshSessionSchema.parse(request.body).refreshToken);
  response.json({ message: "Signed out." });
}
export async function forgot(request: Request, response: Response) {
  await forgotPassword(resendCodeSchema.parse(request.body).email);
  response.json({ message: "If an eligible account exists, a password reset code has been sent." });
}
export async function reset(request: Request, response: Response) {
  const input = resetPasswordSchema.parse(request.body);
  await resetPassword(input.email, input.code, input.password);
  response.json({ message: "Password updated. You can now sign in." });
}

export async function register(request: Request, response: Response) {
  response.status(201).json({ data: await signUp(signUpSchema.parse(request.body)) });
}
export async function confirm(request: Request, response: Response) {
  const { email, code } = confirmSignUpSchema.parse(request.body);
  await confirmSignUp(email, code);
  response.json({ message: "Email verified. Sign in to complete your profile." });
}
export async function resend(request: Request, response: Response) {
  await resendCode(resendCodeSchema.parse(request.body).email);
  response.json({ message: "A new verification code has been sent." });
}
export async function me(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  const data = await getProfile(response.locals.identity as CognitoIdentity);
  response.json({ data, onboardingRequired: !data });
}
export async function onboarding(request: Request, response: Response) {
  const input = onboardingSchema.parse(request.body);
  response.set("Cache-Control", "no-store");
  response.json({ data: await completeOnboarding(response.locals.identity as CognitoIdentity, input) });
}
