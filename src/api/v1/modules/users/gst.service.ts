import { and, desc, eq, like } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, userDocuments, users } from "../../../../db/schema/index.js";
import { MAX_PDF_UPLOAD_SIZE, MAX_UPLOAD_SIZE } from "../../../../constants/uploads.js";
import { getProfile } from "../auth/auth.service.js";
import type { CognitoIdentity } from "../../../../utils/cognito.js";
import { HttpError } from "../../../../utils/http-error.js";
import { getFileMetadata, getFileUrl } from "../../../../utils/s3.js";
import { getUploadType } from "../../../../validations/index.js";

export async function requireDealer(identity: CognitoIdentity) {
  const user = await getProfile(identity);
  if (!user || user.userType !== "dealer" || !user.organisationId || !user.organisation?.isActive) {
    throw new HttpError(403, "GST certificates can only be uploaded by active dealers with an active organisation.");
  }
  return user;
}

export function gstPrefix(organisationId: string, userId: string) {
  return `organisations/${organisationId}/gst/${userId}/`;
}

export async function listDealerCertificates(identity: CognitoIdentity) {
  const user = await requireDealer(identity);
  return db.select().from(userDocuments).where(and(eq(userDocuments.userId, user.id),
    eq(userDocuments.documentType, "gst_certificate"), like(userDocuments.link, `${gstPrefix(user.organisationId!, user.id)}%`)))
    .orderBy(desc(userDocuments.createdAt), userDocuments.id);
}

export async function attachGstCertificate(identity: CognitoIdentity, file: { key: string; name: string }) {
  const user = await requireDealer(identity);
  if (!file.key.startsWith(gstPrefix(user.organisationId!, user.id))) throw new HttpError(403, "This certificate belongs to another account or organisation.");
  const type = getUploadType("gst", file.key, "");
  if (!type) throw new HttpError(400, "Choose a PDF or supported image.");
  let metadata;
  try { metadata = await getFileMetadata(file.key); }
  catch { throw new HttpError(400, "The uploaded certificate could not be found. Upload it again."); }
  const limit = type.extension === ".pdf" ? MAX_PDF_UPLOAD_SIZE : MAX_UPLOAD_SIZE;
  if (!metadata.ContentLength || metadata.ContentLength > limit || metadata.ContentType !== type.contentType) {
    throw new HttpError(400, "The uploaded certificate has an invalid size or file type.");
  }
  return db.transaction(async (tx) => {
    // Serialize submissions with organisation approval so a new file always resets review.
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, user.organisationId!)).for("update");
    const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for("update");
    if (!organisation?.isActive || !current?.isActive || current.userType !== "dealer" || current.organisationId !== organisation.id) throw new HttpError(403, "Your organisation membership has changed. Refresh and try again.");
    const [existing] = await tx.select().from(userDocuments).where(and(eq(userDocuments.userId, user.id), eq(userDocuments.link, file.key), eq(userDocuments.documentType, "gst_certificate")));
    if (existing) return existing;
    const [document] = await tx.insert(userDocuments).values({ userId: user.id, name: file.name, documentType: "gst_certificate", link: file.key }).returning();
    await tx.update(Organisation).set({ isVerified: false, approvalStatus: "pending", rejectionReason: null,
      reviewedAt: null, reviewedBy: null, notificationSentAt: null, updatedAt: new Date() }).where(eq(Organisation.id, organisation.id));
    return document;
  });
}

export async function dealerCertificateUrl(identity: CognitoIdentity, id: string) {
  const documents = await listDealerCertificates(identity);
  const document = documents.find((item) => item.id === id);
  if (!document) throw new HttpError(404, "Certificate not found.");
  return getFileUrl(document.link);
}

export function organisationCertificates(organisationId: string, reader: Pick<typeof db, "select"> = db) {
  return reader.select({ id: userDocuments.id, name: userDocuments.name, link: userDocuments.link,
    userId: users.id, uploadedBy: users.name, isVerified: userDocuments.isVerified,
    createdAt: userDocuments.createdAt, verifiedAt: userDocuments.verifiedAt })
    .from(userDocuments).innerJoin(users, eq(users.id, userDocuments.userId))
    .where(and(eq(users.organisationId, organisationId), eq(userDocuments.documentType, "gst_certificate"),
      like(userDocuments.link, `organisations/${organisationId}/gst/%`)))
    .orderBy(desc(userDocuments.createdAt), userDocuments.id);
}
