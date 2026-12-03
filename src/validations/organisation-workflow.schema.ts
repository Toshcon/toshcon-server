import { z } from "zod";

export const organisationRejectionSchema = z.strictObject({
  reason: z.string().trim().min(5, "Give a rejection reason of at least 5 characters.").max(2000),
  certificateIds: z.array(z.uuid()).max(1000),
});
export const organisationInvitationSchema = z.strictObject({ email: z.string().trim().email().toLowerCase().max(254) });
export const mailMessageSchema = z.strictObject({
  to: z.email(), subject: z.string().min(1).max(500), html: z.string().min(1), text: z.string().min(1),
});
