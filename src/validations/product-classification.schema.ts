import { z } from "zod";
import { storageKeySchema } from "./upload.schema.js";

export const productCategoryCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(250),
  slug: z.string().trim().min(1).max(250).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and single hyphens for the slug"),
  description: z.string().max(50000).nullable(),
  bannerImage: storageKeySchema.refine((key) => key.startsWith("products/images/"), "Choose an uploaded image").nullable(),
  sortOrder: z.number().int().min(0).max(2147483647),
  isActive: z.boolean(),
});

export const productTypeCreateSchema = productCategoryCreateSchema.extend({
  productCategoryId: z.uuid("Choose a category"),
});

export const productCategoryWithTypesSchema = productCategoryCreateSchema.extend({
  types: z.array(productCategoryCreateSchema).max(100).default([]).refine(
    (types) => new Set(types.map((type) => type.slug)).size === types.length,
    "Each product type must have a unique slug within the category",
  ),
});

export type ProductCategoryCreateInput = z.infer<typeof productCategoryCreateSchema>;
export type ProductTypeCreateInput = z.infer<typeof productTypeCreateSchema>;
export type ProductCategoryWithTypesInput = z.infer<typeof productCategoryWithTypesSchema>;
