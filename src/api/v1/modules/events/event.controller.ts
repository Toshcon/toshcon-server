import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { eventInputSchema, productSeoSchema, uuidSchema } from "../../../../validations/index.js";
import { deleteEvent, listEvents, saveEvent, saveEventSeo } from "./event.service.js";

function parseId(request: Request) {
  const id = uuidSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid event ID.");
  return id.data;
}

async function writeEvent(request: Request, response: Response, id?: string) {
  const input = eventInputSchema.safeParse(request.body);
  if (!input.success) {
    throw new HttpError(400, input.error.issues[0]?.message || "Check the event details.");
  }
  response.status(id ? 200 : 201).json(await saveEvent(input.data, id));
}

export async function indexEvents(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listEvents());
}

export async function storeEvent(request: Request, response: Response) {
  await writeEvent(request, response);
}

export async function editEvent(request: Request, response: Response) {
  await writeEvent(request, response, parseId(request));
}

export async function updateEventSeo(request: Request, response: Response) {
  const id = parseId(request);
  const input = productSeoSchema.safeParse(request.body);
  if (!input.success) {
    throw new HttpError(400, input.error.issues[0]?.message || "Check the event SEO details.");
  }
  response.json(await saveEventSeo(id, input.data));
}

export async function destroyEvent(request: Request, response: Response) {
  response.json(await deleteEvent(parseId(request)));
}
