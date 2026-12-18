import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { applicationStatusSchema, careerIdSchema, careerInputSchema } from "../../../../validations/index.js";
import { deleteCareer, getApplicationResume, listApplications, listCareers, listOpenCareers, saveCareer, updateApplicationStatus } from "./career.service.js";

function parseId(request: Request) {
  const id = careerIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid job or application ID.");
  return id.data;
}

export async function indexCareers(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listCareers());
}

export async function indexOpenCareers(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listOpenCareers());
}

export async function storeCareer(request: Request, response: Response) {
  await writeCareer(request, response);
}

export async function editCareer(request: Request, response: Response) {
  await writeCareer(request, response, parseId(request));
}

export async function destroyCareer(request: Request, response: Response) {
  response.json(await deleteCareer(parseId(request)));
}

async function writeCareer(request: Request, response: Response, id?: string) {
  const input = careerInputSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the job details.");
  response.status(id ? 200 : 201).json(await saveCareer(input.data, id));
}

export async function indexApplications(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listApplications());
}

export async function editApplicationStatus(request: Request, response: Response) {
  const id = parseId(request);
  const input = applicationStatusSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, "Choose a valid application status.");
  response.json(await updateApplicationStatus(id, input.data.status));
}

export async function showApplicationResume(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await getApplicationResume(parseId(request)));
}
