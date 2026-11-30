import { extname } from "node:path";
import { z } from "zod";

export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;
export const uploadKindSchema = z.enum(["images", "documents"]);
export type UploadKind = z.infer<typeof uploadKindSchema>;

const imageTypes: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
};
const documentTypes: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".txt": "text/plain",
  ".csv": "text/csv",
};

export const storageKeySchema = z.string().regex(
  /^products\/(images|documents)\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp|gif|avif|pdf|doc|docx|xls|xlsx|txt|csv)$/,
  "Invalid storage key",
);

export function getUploadType(kind: UploadKind, name: string, mimeType: string) {
  const extension = extname(name).toLowerCase();
  const contentType = (kind === "images" ? imageTypes : documentTypes)[extension];
  const genericType = !mimeType || mimeType === "application/octet-stream";
  const csvType = extension === ".csv" && ["text/plain", "application/vnd.ms-excel"].includes(mimeType);
  if (!contentType || (!genericType && !csvType && mimeType !== contentType)) return null;
  return { extension, contentType };
}
