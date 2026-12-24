import { boolean, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./columns.js";

export const seoMetadata = pgTable("seo_metadata", {
  id: uuid("id").defaultRandom().primaryKey(),
  path: text("path").unique().notNull(),
  metaTitle: text("meta_title"),
  metaDescription: text("meta_description"),
  canonicalUrl: text("canonical_url"),
  ogTitle: text("og_title"),
  ogDescription: text("og_description"),
  ogImage: text("og_image"),
  robotsIndex: boolean("robots_index").default(true).notNull(),
  robotsFollow: boolean("robots_follow").default(true).notNull(),
  extraMeta: jsonb("extra_meta"),
  schemaJson: jsonb("schema_json"),
  isActive: boolean("is_active").default(true).notNull(),
  ...timestamps(),
});
