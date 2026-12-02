import type { Request, Response } from "express";
import { getFileUrl, createUploadUrl } from "../../../../utils/s3.js";
import { getUploadType, storageKeySchema, uploadKindSchema, uploadRequestSchema } from "../../../../validations/index.js";

export async function createUpload(request: Request, response: Response) {
  const kind = uploadKindSchema.safeParse(request.params.kind);
  const input = uploadRequestSchema.safeParse(request.body);
  response.setHeader("Cache-Control", "no-store");
  if (!kind.success || !input.success) {
    response.status(400).json({ message: !input.success ? input.error.issues[0]?.message : "Choose a valid upload kind." });
    return;
  }
  const file = input.data;
  const type = getUploadType(kind.data, file.name, file.mimeType);
  if (!type) {
    response.status(400).json({ message: "This file type is not supported for this upload." });
    return;
  }
  try {
    const upload = await createUploadUrl(kind.data, type.extension, type.contentType, file.name, file.size);
    response.status(201).json({ ...upload, name: file.name, mimeType: type.contentType, size: file.size });
  } catch {
    response.status(502).json({ message: "Could not prepare the upload. Please try again." });
  }
}

export async function readUpload(request: Request, response: Response) {
  const key = storageKeySchema.safeParse(request.query.key);
  if (!key.success) {
    response.status(400).json({ message: "Invalid storage key." });
    return;
  }
  try {
    response.setHeader("Cache-Control", "no-store");
    response.redirect(await getFileUrl(key.data));
  } catch {
    response.status(502).json({ message: "Could not open the file. Please try again." });
  }
}
