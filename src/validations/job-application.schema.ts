import { z } from "zod";
import { MAX_PDF_UPLOAD_SIZE } from "../constants/uploads.js";

export const resumeUploadSchema = z.object({
  applicationId: z.uuid("Invalid application ID."),
  name: z.string().trim().min(1).max(255).regex(/^[^/\\\x00-\x1f\x7f]+\.pdf$/i, "Choose a PDF resume."),
  mimeType: z.enum(["application/pdf", "application/octet-stream", ""]),
  size: z.number().int().min(1, "Choose a non-empty resume.").max(MAX_PDF_UPLOAD_SIZE, "Resume must be 5 MB or smaller."),
}).strict();

export const applicationCreateSchema = z.object({
  id: z.uuid("Invalid application ID."),
  name: z.string().trim().min(1, "Name is required.").max(250),
  email: z.email("Enter a valid email address.").max(320),
  mobile: z.string().trim().min(7, "Enter a valid mobile number.").max(30).regex(/^\+?[0-9() .-]+$/, "Enter a valid mobile number."),
  currentLocation: z.string().trim().min(1, "Current location is required.").max(250),
  resumeKey: z.string().min(1).max(1000),
}).strict();

export type ResumeUploadInput = z.infer<typeof resumeUploadSchema>;
export type ApplicationCreateInput = z.infer<typeof applicationCreateSchema>;
