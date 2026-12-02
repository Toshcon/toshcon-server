import { z } from "zod";

const email = z.string().trim().email().toLowerCase().max(254);
export const signUpSchema = z.object({
  name: z.string().trim().min(1).max(150),
  email,
  password: z.string().min(8).max(256),
}).strict();
export const confirmSignUpSchema = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the six-digit verification code."),
}).strict();
export const resendCodeSchema = z.object({ email }).strict();
export const challengeSchema = z.object({
  name: z.enum(["SMS_MFA", "SOFTWARE_TOKEN_MFA", "EMAIL_OTP", "SMS_OTP", "NEW_PASSWORD_REQUIRED"]),
  session: z.string().min(1).max(4096),
  username: z.string().min(1).max(256),
}).strict();
export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(256).optional(),
  challenge: challengeSchema.optional(),
  code: z.string().trim().regex(/^\d{6}$/).optional(),
  newPassword: z.string().min(8).max(256).optional(),
}).strict().superRefine((input, ctx) => {
  if (!input.challenge && !input.password) ctx.addIssue({ code: "custom", path: ["password"], message: "Enter your password." });
  if (input.challenge?.name === "NEW_PASSWORD_REQUIRED" && !input.newPassword) ctx.addIssue({ code: "custom", path: ["newPassword"], message: "Enter a new password." });
  if (input.challenge && input.challenge.name !== "NEW_PASSWORD_REQUIRED" && !input.code) ctx.addIssue({ code: "custom", path: ["code"], message: "Enter your verification code." });
});
export const refreshSessionSchema = z.object({ refreshToken: z.string().min(1).max(8192) }).strict();
export const resetPasswordSchema = z.object({ email, code: z.string().trim().regex(/^\d{6}$/), password: z.string().min(8).max(256) }).strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const organisationInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  gstNumber: z.string().trim().max(15).optional(),
  email: z.string().trim().email().toLowerCase().max(254),
  phone: z.string().trim().min(7).max(30),
  address: z.string().trim().min(1).max(500),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  pincode: z.string().trim().min(3).max(12),
  country: z.string().trim().min(1).max(100),
}).strict();

export const onboardingSchema = z.discriminatedUnion("userType", [
  z.object({ userType: z.literal("normal") }).strict(),
  z.object({ userType: z.literal("other"), otherUserType: z.string().trim().min(1).max(120) }).strict(),
  ...(["dealer", "oem", "epc"] as const).map((userType) => z.object({
    userType: z.literal(userType), organisation: organisationInputSchema,
  }).strict()),
]);

export type SignUpInput = z.infer<typeof signUpSchema>;
export type OnboardingInput = z.infer<typeof onboardingSchema>;
