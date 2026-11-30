import type { Request, Response } from "express";
import { getFileUrl, uploadFile } from "../../../../utils/s3.js";
import { getUploadType, storageKeySchema, uploadKindSchema } from "../../../../validations/index.js";

export async function createUpload(request: Request, response: Response) {
  const kind = uploadKindSchema.safeParse(request.params.kind);
  const file = request.file;
  if (!kind.success || !file || file.size === 0) {
    response.status(400).json({ message: "Choose a non-empty file and a valid upload kind." });
    return;
  }
  const type = getUploadType(kind.data, file.originalname, file.mimetype);
  if (!type) {
    response.status(400).json({ message: "This file type is not supported for this upload." });
    return;
  }
  try {
    const key = await uploadFile(file.buffer, kind.data, type.extension, type.contentType, file.originalname);
    response.status(201).json({ key, name: file.originalname, mimeType: type.contentType, size: file.size });
  } catch {
    response.status(502).json({ message: "Could not upload the file to storage. Please try again." });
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
