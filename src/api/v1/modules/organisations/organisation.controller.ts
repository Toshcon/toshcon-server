import type { Request, Response } from "express";
import { listOrganisations } from "./organisation.service.js";

export async function getOrganisations(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await listOrganisations() });
}
