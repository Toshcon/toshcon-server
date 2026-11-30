import { Router } from "express";
import { getOrganisations } from "./organisation.controller.js";

export const organisationRouter = Router();
organisationRouter.get("/", getOrganisations);
