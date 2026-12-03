import { z } from "zod";

export const approvalIdSchema = z.uuid();
export const userApprovalSchema = z.strictObject({ approved: z.boolean() });
export const organisationApprovalSchema = userApprovalSchema.extend({
  certificateIds: z.array(z.uuid()).max(1000),
});
export const gstStorageKeySchema = z.string().regex(
  /^organisations\/[0-9a-f-]{36}\/gst\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|png|jpg|jpeg|webp|gif|avif)$/,
  "Invalid GST certificate key",
);
export const gstCertificateSchema = z.strictObject({
  key: gstStorageKeySchema,
  name: z.string().trim().min(1).max(500).regex(/^[^/\\\x00-\x1f\x7f]+$/),
});
