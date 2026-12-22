import { desc, eq } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { events } from "../../../../db/schema/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { sanitizeRichText } from "../../../../utils/rich-text.js";
import type { EventInput, ProductSeoInput } from "../../../../validations/index.js";

function sanitizeEvent<T extends { content: string }>(event: T): T {
  return { ...event, content: sanitizeRichText(event.content) ?? "" };
}

export async function listEvents() {
  const rows = await db
    .select()
    .from(events)
    .orderBy(desc(events.eventDate), desc(events.createdAt), desc(events.id));
  return rows.map(sanitizeEvent);
}

export async function saveEvent(input: EventInput, id?: string) {
  const [event] = id
    ? await db.update(events).set(input).where(eq(events.id, id)).returning()
    : await db.insert(events).values(input).returning();
  if (!event) throw new HttpError(404, "Event not found.");
  return sanitizeEvent(event);
}

export async function saveEventSeo(id: string, input: ProductSeoInput) {
  const [updated] = await db
    .update(events)
    .set(input)
    .where(eq(events.id, id))
    .returning({ updatedAt: events.updatedAt });
  if (!updated) throw new HttpError(404, "Event not found.");
  return updated;
}

export async function deleteEvent(id: string) {
  const [event] = await db
    .delete(events)
    .where(eq(events.id, id))
    .returning({ id: events.id });
  if (!event) throw new HttpError(404, "Event not found.");
  return event;
}
