import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { SESv2Client, SendEmailCommand, type SendEmailCommandInput } from "@aws-sdk/client-sesv2";
import { env } from "../env.js";
import { mailMessageSchema } from "../validations/index.js";

export type MailResult = { status: "sent" | "failed" | "not_configured" };
export const ses = new SESv2Client({ region: env.SES_REGION || env.AWS_REGION,
  maxAttempts: 1, requestHandler: { connectionTimeout: 2000, requestTimeout: 5000 },
  credentials: { accessKeyId: env.AWS_ACCESS_KEY, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
});

const encode = (value: string | Buffer) => Buffer.from(value).toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
function encodeSubject(subject: string) {
  const chunks: string[] = [];
  let chunk = "";
  for (const character of subject) {
    if (Buffer.byteLength(chunk + character) > 42) { chunks.push(chunk); chunk = ""; }
    chunk += character;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((part) => `=?UTF-8?B?${Buffer.from(part).toString("base64")}?=`).join("\r\n ");
}
let logo: Promise<Buffer> | undefined;

export async function createRawMail(input: { to: string; subject: string; html: string; text: string }, from = env.SES_FROM_EMAIL) {
  const message = mailMessageSchema.parse(input);
  logo ??= readFile(new URL("../../assets/Toshcon.png", import.meta.url));
  const related = `related-${randomUUID()}`;
  const alternative = `alternative-${randomUUID()}`;
  return Buffer.from([
    `From: Toshcon <${from}>`, `To: ${message.to}`, `Subject: ${encodeSubject(message.subject)}`,
    "MIME-Version: 1.0", `Content-Type: multipart/related; boundary="${related}"`, "",
    `--${related}`, `Content-Type: multipart/alternative; boundary="${alternative}"`, "",
    `--${alternative}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", encode(message.text),
    `--${alternative}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", encode(message.html),
    `--${alternative}--`, `--${related}`, "Content-Type: image/png; name=\"Toshcon.png\"", "Content-Transfer-Encoding: base64",
    "Content-Disposition: inline; filename=\"Toshcon.png\"", "Content-ID: <toshcon-logo>", "", encode(await logo), `--${related}--`, "",
  ].join("\r\n"));
}

export const mailConfigured = Boolean(env.AWS_ACCESS_KEY && env.AWS_SECRET_ACCESS_KEY);
export function createMailer({ enabled = mailConfigured, from = env.SES_FROM_EMAIL } = {},
  deliver: (input: SendEmailCommandInput) => Promise<unknown> = (input) => ses.send(new SendEmailCommand(input))) {
  return async (input: { to: string; subject: string; html: string; text: string }): Promise<MailResult> => {
    if (!mailMessageSchema.safeParse(input).success) return { status: "failed" };
    if (!enabled) return { status: "not_configured" };
    try {
      await deliver({ FromEmailAddress: from, Destination: { ToAddresses: [input.to] },
        Content: { Raw: { Data: await createRawMail(input, from) } },
      });
      return { status: "sent" };
    } catch {
      // Provider errors can contain recipients or credentials; report only delivery state.
      return { status: "failed" };
    }
  };
}
export const mailer = { send: createMailer(), isConfigured: () => mailConfigured };
