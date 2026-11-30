ALTER TABLE "product_prices" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "product_prices" CASCADE;--> statement-breakpoint
DROP INDEX "products_category_idx";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "z_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "product_group" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "product_code" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "hsn_code" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "gst_rate" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "unit_price" numeric(10, 2) NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "dealer_price" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_z_id_unique" UNIQUE("z_id");