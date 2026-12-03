import type { Request, Response } from "express";
import { approveUser, listUsers } from "./user.service.js";
import { approvalIdSchema, gstCertificateSchema, userApprovalSchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { attachGstCertificate, dealerCertificateUrl, listDealerCertificates } from "./gst.service.js";

export async function getUsers(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await listUsers() });
}

export async function updateUserApproval(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  const input = userApprovalSchema.safeParse(request.body);
  if (!id.success || !input.success) throw new HttpError(400, "Choose a valid user and approval decision.");
  await approveUser(id.data, input.data.approved);
  response.json({ message: input.data.approved ? "User approved." : "User returned to pending approval." });
}

export async function getGstCertificates(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await listDealerCertificates(response.locals.identity) });
}

export async function saveGstCertificate(request: Request, response: Response) {
  const input = gstCertificateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, "Choose a valid uploaded GST certificate.");
  response.status(201).json({ data: await attachGstCertificate(response.locals.identity, input.data) });
}

export async function readGstCertificate(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid certificate.");
  response.set("Cache-Control", "no-store");
  response.json({ url: await dealerCertificateUrl(response.locals.identity, id.data) });
}
