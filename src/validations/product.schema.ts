import { z } from "zod";
import { storageKeySchema } from "./upload.schema.js";
import { sanitizeRichText } from "../utils/rich-text.js";

export const productIdSchema = z.uuid();
const imageKey = storageKeySchema.refine((key) => key.startsWith("products/images/"), "Choose an uploaded image");
const documentKey = storageKeySchema.refine((key) => key.startsWith("products/documents/"), "Choose an uploaded document");
const priceSchema = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter a valid amount with up to two decimal places");
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

function isValidYoutubeUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && YOUTUBE_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const youtubeUrlSchema = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .transform((value) => value || null)
  .refine((value) => value === null || isValidYoutubeUrl(value), "Enter a valid YouTube video URL");

export const productSpecificationSchema = z.array(z.object({
  key: z.string().trim().min(1, "Specification key is required").max(250),
  value: z.string().trim().min(1, "Specification value is required").max(5000),
})).max(100);

export const productCreateSchema = z.object({
  zId: z.string().trim().min(1, "Zoho ID is required").max(250),
  name: z.string().trim().min(1).max(250),
  slug: z.string().trim().min(1).max(250).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  sku: z.string().trim().max(250).nullable().transform((value) => value || null),
  description: z.string().max(50000).nullable().transform((value) => sanitizeRichText(value)),
  specification: productSpecificationSchema.nullable().optional(),
  stockQuantity: z.number().int().min(0).max(2147483647),
  productCategoryId: z.uuid(),
  productTypeId: z.uuid(),
  bannerImage: imageKey.nullable(),
  youtubeUrl: youtubeUrlSchema.optional(),
  isActive: z.boolean(),
  productGroup: z.string().trim().max(250).nullable(),
  productCode: z.string().trim().max(250).nullable(),
  hsnCode: z.string().trim().max(100).nullable(),
  gstRate: priceSchema.nullable(),
  unitPrice: priceSchema,
  dealerPrice: priceSchema.nullable(),
});

export const productDetailsSchema = productCreateSchema.partial({ zId: true });

const nullableSeoText = z.string().nullable().transform((value) => value?.trim() ? value : null);

export const productSeoSchema = z.strictObject({
  metaTitle: nullableSeoText,
  metaDescription: nullableSeoText,
  keywords: nullableSeoText,
  metaTags: nullableSeoText,
  metaSchema: z.string().nullable().transform((value, context) => {
    if (!value?.trim()) return null;
    try {
      const schema: unknown = JSON.parse(value);
      if (schema !== null && typeof schema === "object") return schema;
    } catch {
      // Report invalid JSON as a field error.
    }
    context.addIssue({ code: "custom", message: "Meta schema must be a valid JSON object or array." });
    return z.NEVER;
  }),
});
export type ProductSeoInput = z.infer<typeof productSeoSchema>;

const fileSchema = z.object({
  key: storageKeySchema,
  name: z.string().trim().min(1).max(500),
  displayName: z.string().trim().min(1).max(500),
  mimeType: z.string().max(150),
});
export const productImagesSchema = z.array(fileSchema.extend({ key: imageKey })).max(100);
export const productDocumentsSchema = z.array(fileSchema.extend({ key: documentKey })).max(100);
export type ProductDetailsInput = z.infer<typeof productDetailsSchema>;
export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductFilesInput = z.infer<typeof productImagesSchema>;
