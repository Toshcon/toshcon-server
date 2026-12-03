import type { Request, Response } from "express";
import { approveOrganisation, rejectOrganisation, resendOrganisationNotification, listOrganisations, organisationCertificateUrl, reviewOrganisation } from "./organisation.service.js";
import { approvalIdSchema, organisationApprovalSchema, organisationRejectionSchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";

export async function getOrganisations(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await listOrganisations() });
}

export async function getOrganisationReview(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid organisation.");
  response.set("Cache-Control", "no-store");
  response.json({ data: await reviewOrganisation(id.data) });
}

export async function updateOrganisationApproval(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  const input = organisationApprovalSchema.safeParse(request.body);
  if (!id.success || !input.success) throw new HttpError(400, "Choose a valid organisation and approval decision.");
  const result = await approveOrganisation(id.data, input.data.approved, input.data.certificateIds, response.locals.identity.sub);
  response.json({ message: input.data.approved ? "Organisation approved." : "Organisation returned to pending approval.", ...result });
}

export async function rejectOrganisationRequest(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  const input = organisationRejectionSchema.safeParse(request.body);
  if (!id.success || !input.success) throw new HttpError(400, input.success ? "Invalid organisation." : input.error.issues[0]?.message ?? "Give a valid rejection reason.");
  const result = await rejectOrganisation(id.data, input.data.reason, input.data.certificateIds, response.locals.identity.sub);
  response.json({ message: "Organisation rejected.", ...result });
}

export async function retryOrganisationNotification(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid organisation.");
  response.json(await resendOrganisationNotification(id.data));
}

export async function readOrganisationCertificate(request: Request, response: Response) {
  const id = approvalIdSchema.safeParse(request.params.id);
  const documentId = approvalIdSchema.safeParse(request.params.documentId);
  if (!id.success || !documentId.success) throw new HttpError(400, "Invalid certificate.");
  response.set("Cache-Control", "no-store");
  response.json({ url: await organisationCertificateUrl(id.data, documentId.data) });
}
