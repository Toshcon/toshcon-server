import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./columns.js";

export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    eventDate: timestamp("event_date", { withTimezone: true }).notNull(),
    bannerImage: text("banner_image"),
    content: text("content").notNull(),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    keywords: text("keywords"),
    metaTags: text("meta_tags"),
    metaSchema: jsonb("meta_schema"),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("events_slug_idx").on(table.slug),
    index("events_event_date_idx").on(table.eventDate),
    index("events_created_at_idx").on(table.createdAt),
  ],
);

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
