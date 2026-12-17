import { Router } from "express";
import { editApplicationStatus, editCareer, indexApplications, indexCareers, showApplicationResume, storeCareer } from "./career.controller.js";

export const careerRouter = Router();
careerRouter.get("/", indexCareers);
careerRouter.post("/", storeCareer);
careerRouter.put("/:id", editCareer);

export const applicationRouter = Router();
applicationRouter.get("/", indexApplications);
applicationRouter.patch("/:id/status", editApplicationStatus);
applicationRouter.get("/:id/file", showApplicationResume);
