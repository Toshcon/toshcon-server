import { z } from "zod";

export const envSchema = z.object({
  AWS_ACCESS_KEY: z.string().trim().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().trim().min(1),
  AWS_BUCKET: z.string().trim().min(1),
  AWS_REGION: z.string().trim().min(1),
  SES_REGION: z.string().trim().optional(),
  SES_FROM_EMAIL: z.email().default("toshcon@avtechnosys.com"),
  EMAIL_APP_URL: z.url().refine((value) => /^https?:\/\//.test(value)).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.string().url().refine((value) => /^https?:\/\//.test(value)).transform((value) => new URL(value).origin).default("http://localhost:3001"),
  COGNITO_REGION: z.string().trim().default("ap-south-1"),
  COGNITO_USER_POOL_ID: z.string().trim().optional(),
  COGNITO_CLIENT_ID: z.string().trim().optional(),
  COGNITO_CLIENT_SECRET: z.string().trim().optional(),
  ADMIN_EMAILS: z.string().default("").transform((value) => value.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.email())),
  ADMIN_ORIGIN: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//.test(value), {
      message: "ADMIN_ORIGIN must use http:// or https://",
    })
    .transform((value) => new URL(value).origin)
    .default("http://localhost:3000"),
  DATABASE_URL: z
    .string({ error: "DATABASE_URL is required" })
    .trim()
    .min(1, "DATABASE_URL is required")
    .url(
      "DATABASE_URL must be a valid URL. URL-encode special characters in its password.",
    )
    .refine(
      (value) => /^postgres(?:ql)?:\/\//.test(value),
      "DATABASE_URL must use postgres:// or postgresql://",
    ),
});

export type Env = z.infer<typeof envSchema>;
