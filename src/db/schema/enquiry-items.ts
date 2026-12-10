import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { enquiries } from "./enquiries.js";
import { products } from "./products.js";

// Keep the submitted product details even after a catalog edit or deletion.
export const enquiryItems = pgTable("enquiry_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  enquiryId: uuid("enquiry_id").notNull().references(() => enquiries.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  sku: text("sku"),
  categoryName: text("category_name").notNull(),
  productTypeName: text("product_type_name").notNull(),
  quantity: integer("quantity").notNull(),
}, (table) => [index("enquiry_items_enquiry_id_idx").on(table.enquiryId)]);
