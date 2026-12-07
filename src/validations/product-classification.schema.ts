import { z } from "zod";
import { storageKeySchema } from "./upload.schema.js";

export const productCategoryCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(250),
  slug: z.string().trim().min(1).max(250).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and single hyphens for the slug"),
  description: z.string().max(50000).nullable(),
  bannerImage: storageKeySchema.refine((key) => key.startsWith("products/images/"), "Choose an uploaded image").nullable(),
  sortOrder: z.number().int().min(0).max(2147483647),
  isActive: z.boolean(),
}).strict();

export const productTypeCreateSchema = productCategoryCreateSchema.extend({
  name: z.string().trim().min(3, "Product type name must have at least 3 characters").max(250),
  productCategoryId: z.uuid("Choose a category"),
});

export const productTypeOrderSchema = z.object({
  productCategoryId: z.uuid("Choose a category"),
  orderedIds: z.array(z.uuid()).min(1).max(10000)
    .refine((ids) => new Set(ids).size === ids.length, "Product types must not be repeated"),
}).strict();

export type ProductCategoryCreateInput = z.infer<typeof productCategoryCreateSchema>;
export type ProductTypeCreateInput = z.infer<typeof productTypeCreateSchema>;
export type ProductTypeOrderInput = z.infer<typeof productTypeOrderSchema>;
