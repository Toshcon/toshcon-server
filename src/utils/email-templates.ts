import { env } from "../env.js";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
const appUrl = (path: string) => new URL(path, env.EMAIL_APP_URL || env.CLIENT_ORIGIN).toString();

function template(title: string, paragraphs: string[], action: string, href: string) {
  const content = paragraphs.map((paragraph) => `<p style="margin:0 0 18px;line-height:1.7;white-space:pre-wrap">${escapeHtml(paragraph)}</p>`).join("");
  return { subject: title, text: `${title}\n\n${paragraphs.join("\n\n")}\n\n${action}: ${href}\n\nToshcon`,
    html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f1f5f9;color:#153047;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #dce5ed;border-radius:16px"><tr><td style="padding:32px;border-bottom:1px solid #e7edf3"><img src="cid:toshcon-logo" alt="Toshcon" width="180" style="display:block;width:180px;max-width:100%;height:auto"></td></tr><tr><td style="padding:32px"><h1 style="font-size:24px;line-height:1.35;margin:0 0 24px;color:#003154">${escapeHtml(title)}</h1>${content}<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:8px;background:#086cae"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 24px;color:#fff;text-decoration:none;font-weight:bold">${escapeHtml(action)}</a></td></tr></table><p style="margin:24px 0 0;color:#6a7b8b;font-size:12px;line-height:1.6">This message was sent by Toshcon. If you were not expecting it, you can ignore it.</p></td></tr></table></td></tr></table></body></html>` };
}

export function organisationInvitationMail(organisation: string, invitedBy: string, expiresAt: Date) {
  return template(`You’re invited to join ${organisation}`, [
    `${invitedBy} has invited you to join ${organisation} on Toshcon.`,
    "Sign in or create an account using this email address, then open Invitations to accept. Accepting adds you as an organisation member.",
    `This invitation expires on ${expiresAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST.`,
  ], "View invitation", appUrl("/invitations"));
}

export function organisationDecisionMail(organisation: string, decision: "approved" | "rejected", reason?: string) {
  return template(`Organisation ${decision}: ${organisation}`, decision === "approved" ? [
    `Your organisation, ${organisation}, has been approved by Toshcon.`, "Sign in to view your organisation and manage its members.",
  ] : [`Your organisation request for ${organisation} has been rejected.`, `Reason: ${reason ?? "Contact support for details."}`,
    "Please review the reason in your dashboard. If requested, submit corrected GST certificates to request another review, or contact support for help."], "Open dashboard", appUrl("/"));
}
