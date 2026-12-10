import { z } from "zod";

export const enquiryCreateSchema = z.object({
  requestId: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(5000),
  phone: z.string().trim().max(30).regex(/^[+\d\s().-]*$/).default(""),
  items: z.array(z.object({
    productId: z.uuid(), quantity: z.number().int().min(1).max(100000),
  }).strict()).min(1).max(50),
}).strict().refine((input) => new Set(input.items.map((item) => item.productId)).size === input.items.length, {
  message: "Each product must appear only once.", path: ["items"],
});

export type EnquiryCreateInput = z.infer<typeof enquiryCreateSchema>;

export const enquiryAnalyticsQuerySchema = z.object({
  days: z.enum(["30", "60", "90"]).default("30").transform(Number),
  interval: z.enum(["daily", "weekly", "monthly"]).default("daily"),
}).strict();

export type EnquiryAnalyticsQuery = z.infer<typeof enquiryAnalyticsQuerySchema>;
