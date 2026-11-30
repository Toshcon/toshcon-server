import type { Request, Response } from "express";
import { listUsers } from "./user.service.js";

export async function getUsers(_request: Request, response: Response) {
  response.set("Cache-Control", "no-store");
  response.json({ data: await listUsers() });
}
