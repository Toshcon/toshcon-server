import { z } from "zod";
import { sanitizeRichText } from "../utils/rich-text.js";
import { productSeoSchema } from "./product.schema.js";
import { storageKeySchema } from "./upload.schema.js";

const imageKey = storageKeySchema.refine(
  (key) => key.startsWith("products/images/"),
  "Choose an uploaded image",
);

function hasRichTextContent(value: string) {
  const plainText = value
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
    .trim();
  return plainText.length > 0 || /<img\b/i.test(value);
}

export const eventInputSchema = z.strictObject({
  title: z.string().trim().min(1, "Event title is required").max(250),
  slug: z
    .string()
    .trim()
    .min(1, "Slug is required")
    .max(250)
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      "Use lowercase letters, numbers, and single hyphens for the slug.",
    ),
  eventDate: z.coerce
    .date()
    .refine((date) => !Number.isNaN(date.getTime()), "Enter a valid event date."),
  bannerImage: imageKey.nullable().optional().transform((value) => value ?? null),
  content: z
    .string()
    .max(50000, "Event content must be 50,000 characters or fewer.")
    .transform((value) => sanitizeRichText(value) ?? "")
    .refine(hasRichTextContent, "Event content is required."),
  ...productSeoSchema.partial().shape,
});

export type EventInput = z.infer<typeof eventInputSchema>;
