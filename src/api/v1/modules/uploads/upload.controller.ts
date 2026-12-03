import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { getFileUrl, createUploadUrl } from "../../../../utils/s3.js";
import { getUploadType, storageKeySchema, uploadKindSchema, uploadRequestSchema } from "../../../../validations/index.js";

export async function createUpload(request: Request, response: Response) {
  const kind = uploadKindSchema.safeParse(request.params.kind);
  const input = uploadRequestSchema.safeParse(request.body);
  response.setHeader("Cache-Control", "no-store");
  if (!kind.success || !input.success) {
    throw new HttpError(400, !input.success ? input.error.issues[0]?.message ?? "Check the file details." : "Choose a valid upload kind.");
  }
  const file = input.data;
  const type = getUploadType(kind.data, file.name, file.mimeType);
  if (!type) {
    throw new HttpError(400, "This file type is not supported for this upload.");
  }
  try {
    const upload = await createUploadUrl(kind.data, type.extension, type.contentType, file.name, file.size);
    response.status(201).json({ ...upload, name: file.name, mimeType: type.contentType, size: file.size });
  } catch {
    throw new HttpError(502, "Could not prepare the upload. Please try again.");
  }
}

export async function readUpload(request: Request, response: Response) {
  const key = storageKeySchema.safeParse(request.query.key);
  if (!key.success) {
    throw new HttpError(400, "Invalid storage key.");
  }
  try {
    response.setHeader("Cache-Control", "no-store");
    response.redirect(await getFileUrl(key.data));
  } catch {
    throw new HttpError(502, "Could not open the file. Please try again.");
  }
}
