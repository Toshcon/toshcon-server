import { Router, type RequestHandler } from "express";
import { enquiryAnalytics, indexEnquiries, submitEnquiry } from "./enquiry.controller.js";

export function createEnquiryRouter(authorizeAdmin: RequestHandler) {
  const router = Router();
  router.post("/", submitEnquiry);
  router.get("/", authorizeAdmin, indexEnquiries);
  router.get("/analytics", authorizeAdmin, enquiryAnalytics);
  return router;
}
