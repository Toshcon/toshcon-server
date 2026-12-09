import type { Request, Response } from "express";
import { enquiryAnalyticsQuerySchema } from "../../../../validations/index.js";
import { getEnquiryAnalyticsData } from "./enquiry.service.js";

export async function getEnquiryAnalytics(request: Request, response: Response) {
  const input = enquiryAnalyticsQuerySchema.parse(request.query);
  response.set("Cache-Control", "no-store");
  response.json({ data: await getEnquiryAnalyticsData(input) });
}
