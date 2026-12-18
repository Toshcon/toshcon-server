import {
  boolean,
  decimal,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./columns.js";
import { productCategories } from "./product-categories.js";
import { productTypes } from "./product-types.js";

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    zId: text("z_id").unique().notNull(),
    productCategoryId: uuid("product_category_id")
      .notNull()
      .references(() => productCategories.id, { onDelete: "restrict" }),
    productTypeId: uuid("product_type_id").notNull(),
    productGroup: text("product_group"),
    productCode: text("product_code"),
    hsnCode: text("hsn_code"),
    gstRate: decimal("gst_rate", {
      precision: 10,
      scale: 2,
    }),
    unitPrice: decimal("unit_price", {
      precision: 10,
      scale: 2,
    }).notNull(),
    dealerPrice: decimal("dealer_price", {
      precision: 10,
      scale: 2,
    }),
    specification: jsonb("specification"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sku: text("sku").unique(),
    description: text("description"),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    keywords: text("keywords"),
    metaTags: text("meta_tags"),
    metaSchema: jsonb("meta_schema"),
    stockQuantity: integer("stock_quantity").default(0).notNull(),
    bannerImage: text("banner_image"),
    youtubeUrl: text("youtube_url"),
    isActive: boolean("is_active").default(true).notNull(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "products_type_category_fk",
      columns: [table.productTypeId, table.productCategoryId],
      foreignColumns: [productTypes.id, productTypes.productCategoryId],
    }).onDelete("restrict"),
    uniqueIndex("products_slug_idx").on(table.slug),
    index("products_type_category_idx").on(
      table.productTypeId,
      table.productCategoryId,
    ),
    index("products_created_at_idx").on(table.createdAt),
    index("products_name_idx").on(table.name),
  ],
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
