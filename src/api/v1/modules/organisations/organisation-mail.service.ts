import { and, eq } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, users } from "../../../../db/schema/index.js";
import { mailer, type MailResult } from "../../../../utils/email.js";
import { organisationDecisionMail } from "../../../../utils/email-templates.js";

export type NotificationResult = MailResult | { status: "already_sent" | "not_required" };
export async function notifyOrganisationDecision(organisation: typeof Organisation.$inferSelect): Promise<NotificationResult> {
  if (organisation.approvalStatus === "pending" || !organisation.reviewedAt) return { status: "not_required" };
  const decision = organisation.approvalStatus;
  const reviewedAt = organisation.reviewedAt;
  if (organisation.notificationSentAt) return { status: "already_sent" };
  if (!mailer.isConfigured()) return { status: "not_configured" };
  try {
    // This separate transaction starts after the decision commits. Its row lock
    // prevents concurrent retries from delivering the same notification twice.
    return await db.transaction(async (tx) => {
      const [current] = await tx.select().from(Organisation).where(eq(Organisation.id, organisation.id)).for("update");
      if (!current || current.approvalStatus !== organisation.approvalStatus || current.reviewedAt?.getTime() !== organisation.reviewedAt?.getTime()) return { status: "not_required" } as const;
      if (current.notificationSentAt) return { status: "already_sent" } as const;
      let recipient = current.email;
      if (!recipient) {
        const [owner] = await tx.select({ email: users.email }).from(users).where(and(eq(users.organisationId, organisation.id), eq(users.organisationRole, "admin"), eq(users.isActive, true))).limit(1);
        recipient = owner?.email ?? null;
      }
      if (!recipient) return { status: "failed" } as const;
      const result = await mailer.send({ to: recipient, ...organisationDecisionMail(organisation.name, decision, organisation.rejectionReason ?? undefined) });
      if (result.status === "sent") await tx.update(Organisation).set({ notificationSentAt: new Date() }).where(and(
        eq(Organisation.id, organisation.id), eq(Organisation.approvalStatus, decision), eq(Organisation.reviewedAt, reviewedAt),
      ));
      return result;
    });
  } catch { return { status: "failed" }; }
}
