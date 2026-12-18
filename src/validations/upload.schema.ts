import { extname } from "node:path";
import { z } from "zod";
import {
  DOCUMENT_TYPES,
  IMAGE_TYPES,
  MAX_PDF_UPLOAD_SIZE,
  MAX_UPLOAD_SIZE,
} from "../constants/uploads.js";

export const uploadKindSchema = z.enum(["images", "documents", "gst"]);
export type UploadKind = z.infer<typeof uploadKindSchema>;

export const uploadRequestSchema = z
  .strictObject({
    kind: uploadKindSchema,
    name: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .regex(/^[^/\\\x00-\x1f\x7f]+$/, "Invalid file name"),
    mimeType: z.string().trim().max(150),
    size: z
      .number()
      .int()
      .min(1, "Choose a non-empty file.")
      .max(MAX_PDF_UPLOAD_SIZE, "Files must be 20 MB or smaller."),
  })
  .superRefine((file, context) => {
    const isPdf =
      file.kind !== "images" && extname(file.name).toLowerCase() === ".pdf";
    const limit = isPdf ? MAX_PDF_UPLOAD_SIZE : MAX_UPLOAD_SIZE;
    if (file.size > limit) {
      context.addIssue({
        code: "custom",
        path: ["size"],
        message: `Files must be ${limit / (1024 * 1024)} MB or smaller.`,
      });
    }
  });

export const storageKeySchema = z
  .string()
  .regex(
    /^products\/(images\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp|gif|avif)|documents\/[0-9a-f-]{36}\.(pdf|doc|docx|xls|xlsx|txt|csv))$/,
    "Invalid storage key",
  );

export function getUploadType(
  kind: UploadKind,
  name: string,
  mimeType: string,
) {
  const extension = extname(name).toLowerCase();
  const contentType = (
    kind === "gst"
      ? { ...IMAGE_TYPES, ".pdf": "application/pdf" }
      : kind === "images"
        ? IMAGE_TYPES
        : DOCUMENT_TYPES
  )[extension];
  const genericType = !mimeType || mimeType === "application/octet-stream";
  const csvType =
    extension === ".csv" &&
    ["text/plain", "application/vnd.ms-excel"].includes(mimeType);
  if (!contentType || (!genericType && !csvType && mimeType !== contentType))
    return null;
  return { extension, contentType };
}
