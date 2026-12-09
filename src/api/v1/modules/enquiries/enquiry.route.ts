import { Router } from "express";
import { getEnquiryAnalytics } from "./enquiry.controller.js";

export const enquiryRouter = Router();
enquiryRouter.get("/analytics", getEnquiryAnalytics);
