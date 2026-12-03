import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { requireDealer } from "../users/gst.service.js";
import { getFileUrl, createUploadUrl } from "../../../../utils/s3.js";
import { getUploadType, storageKeySchema, uploadRequestSchema } from "../../../../validations/index.js";

export async function createUpload(request: Request, response: Response) {
  const input = uploadRequestSchema.safeParse(request.body);
  response.setHeader("Cache-Control", "no-store");
  if (!input.success) {
    throw new HttpError(400, input.error.issues[0]?.message ?? "Check the file details.");
  }
  const file = input.data;
  const type = getUploadType(file.kind, file.name, file.mimeType);
  if (!type) {
    throw new HttpError(400, "This file type is not supported for this upload.");
  }
  const dealer = file.kind === "gst" ? await requireDealer(response.locals.identity) : null;
  try {
    const upload = await createUploadUrl(file.kind, type.extension, type.contentType, file.name, file.size,
      dealer ? { organisationId: dealer.organisationId!, userId: dealer.id } : undefined);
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
