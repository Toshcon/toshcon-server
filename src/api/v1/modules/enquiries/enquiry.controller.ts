import type { Request, Response } from "express";
import { enquiryAnalyticsQuerySchema, enquiryCreateSchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { createEnquiry, listEnquiries } from "./enquiry.service.js";
import { getEnquiryAnalytics } from "./enquiry-analytics.service.js";

export async function enquiryAnalytics(request: Request, response: Response) {
  const input = enquiryAnalyticsQuerySchema.safeParse(request.query);
  if (!input.success) throw new HttpError(400, "Choose 30, 60, or 90 days and a daily, weekly, or monthly interval.");
  response.json({ data: await getEnquiryAnalytics(input.data) });
}

export async function submitEnquiry(request: Request, response: Response) {
  const input = enquiryCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, "Add 1–50 different products with valid quantities, a subject and a message.");
  response.status(201).json({ data: await createEnquiry(response.locals.identity, input.data) });
}

export async function indexEnquiries(_request: Request, response: Response) {
  response.json({ data: await listEnquiries() });
}
