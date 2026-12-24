import { Router } from "express";
import { showPageSeo } from "./page-seo.controller.js";

export const pageSeoRouter = Router();
pageSeoRouter.get("/", showPageSeo);
