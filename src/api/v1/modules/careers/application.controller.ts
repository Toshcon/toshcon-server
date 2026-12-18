import type { Request, Response } from "express";
import { applicationCreateSchema, careerIdSchema, resumeUploadSchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { createApplication, prepareApplicationResume } from "./application.service.js";

function jobId(request: Request) {
  const parsed = careerIdSchema.safeParse(request.params.id);
  if (!parsed.success) throw new HttpError(400, "Invalid job ID.");
  return parsed.data;
}

export async function uploadApplicationResume(request: Request, response: Response) {
  const id = jobId(request);
  const input = resumeUploadSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message ?? "Check your resume details.");
  response.setHeader("Cache-Control", "no-store");
  response.status(201).json(await prepareApplicationResume(id, response.locals.identity.sub, input.data));
}

export async function submitApplication(request: Request, response: Response) {
  const id = jobId(request);
  const input = applicationCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message ?? "Check your application details.");
  response.setHeader("Cache-Control", "no-store");
  response.status(201).json(await createApplication(id, response.locals.identity.sub, input.data));
}
