import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, userDocuments, users } from "../../../../db/schema/index.js";
import { organisationCertificates } from "../users/gst.service.js";
import { HttpError } from "../../../../utils/http-error.js";
import { getFileUrl } from "../../../../utils/s3.js";
import { notifyOrganisationDecision } from "./organisation-mail.service.js";

export function listOrganisations() {
  return db.select().from(Organisation).orderBy(desc(Organisation.createdAt), Organisation.id);
}

export async function reviewOrganisation(id: string) {
  const [organisation] = await db.select().from(Organisation).where(eq(Organisation.id, id));
  if (!organisation) throw new HttpError(404, "Organisation not found.");
  return { organisation, certificates: await organisationCertificates(id) };
}

export async function organisationCertificateUrl(id: string, documentId: string) {
  const documents = await organisationCertificates(id);
  const document = documents.find((item) => item.id === documentId);
  if (!document) throw new HttpError(404, "Certificate not found.");
  return getFileUrl(document.link);
}

async function setOrganisationDecision(id: string, decision: "approved" | "pending" | "rejected", certificateIds: string[], reviewedBy: string | null, reason: string | null = null) {
  const approved = decision === "approved";
  const result = await db.transaction(async (tx) => {
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, id)).for("update");
    if (!organisation) throw new HttpError(404, "Organisation not found.");
    if (approved && !organisation.isActive) throw new HttpError(409, "An inactive organisation cannot be approved.");
    const documents = await organisationCertificates(id, tx);
    if (decision !== "pending") {
      const reviewed = new Set(certificateIds);
      if (reviewed.size !== documents.length || documents.some((document) => !reviewed.has(document.id))) throw new HttpError(409, "Certificates have changed. Reload the review before deciding.");
    }
    if (approved) {
      const [dealer] = await tx.select({ id: users.id }).from(users).where(and(eq(users.organisationId, id), eq(users.userType, "dealer"))).limit(1);
      if (dealer && !documents.length) throw new HttpError(409, "A dealer must upload a GST certificate before this organisation can be approved.");
    }
    if (organisation.approvalStatus === decision && organisation.rejectionReason === reason) return organisation;
    const now = new Date();
    if (documents.length) await tx.update(userDocuments).set({ isVerified: approved, verifiedAt: approved ? now : null, updatedAt: now }).where(inArray(userDocuments.id, documents.map((item) => item.id)));
    const update = { isVerified: approved, approvalStatus: decision, rejectionReason: reason,
      reviewedAt: decision === "pending" ? null : now, reviewedBy: decision === "pending" ? null : reviewedBy, notificationSentAt: null, updatedAt: now };
    await tx.update(Organisation).set(update).where(eq(Organisation.id, id));
    return { ...organisation, ...update };
  });
  return { notification: await notifyOrganisationDecision(result) };
}

export function approveOrganisation(id: string, approved: boolean, certificateIds: string[], reviewedBy: string | null = null) {
  return setOrganisationDecision(id, approved ? "approved" : "pending", certificateIds, reviewedBy);
}

export function rejectOrganisation(id: string, reason: string, certificateIds: string[], reviewedBy: string) {
  return setOrganisationDecision(id, "rejected", certificateIds, reviewedBy, reason);
}

export async function resendOrganisationNotification(id: string) {
  const [organisation] = await db.select().from(Organisation).where(eq(Organisation.id, id));
  if (!organisation) throw new HttpError(404, "Organisation not found.");
  return { notification: await notifyOrganisationDecision(organisation) };
}
