import { Router } from "express";
import { indexCatalog, showCatalogFile, showCatalogProduct } from "./catalog.controller.js";
import { indexOpenCareers } from "../careers/career.controller.js";
import { submitApplication, uploadApplicationResume } from "../careers/application.controller.js";

export const catalogRouter = Router();
catalogRouter.get("/careers", indexOpenCareers);
catalogRouter.post("/careers/:id/resume", uploadApplicationResume);
catalogRouter.post("/careers/:id/apply", submitApplication);
catalogRouter.get("/products", indexCatalog);
catalogRouter.get("/products/:id/file", showCatalogFile);
catalogRouter.get("/products/:slug", showCatalogProduct);
