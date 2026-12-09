import { z } from "zod";

const dayMilliseconds = 86_400_000;
const calendarDateSchema = z.iso.date().refine((date) => date >= "0001-01-01", "Choose a date in year 0001 or later.");

export const enquiryAnalyticsQuerySchema = z.object({
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  interval: z.enum(["day", "week", "month"]).default("day"),
  productId: z.uuid().optional(),
  productCategoryId: z.uuid().optional(),
  limit: z.string().regex(/^\d+$/, "Limit must be an integer.")
    .transform(Number).pipe(z.number().int().min(1).max(50)).default(10),
}).strict().transform((input) => {
  // India has a fixed UTC offset. Calendar arithmetic below uses UTC dates.
  const to = input.to ?? new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const from = input.from ?? new Date(Date.parse(to) - 29 * dayMilliseconds).toISOString().slice(0, 10);
  return { ...input, from, to };
}).superRefine(({ from, to }, context) => {
  if (from < "0001-01-01") context.addIssue({ code: "custom", path: ["from"], message: "Choose a date in year 0001 or later." });
  const days = (Date.parse(to) - Date.parse(from)) / dayMilliseconds;
  if (days < 0) context.addIssue({ code: "custom", path: ["from"], message: "From must be on or before to." });
  if (days >= 366) context.addIssue({ code: "custom", path: ["to"], message: "Choose a date range of at most 366 days." });
});

export type EnquiryAnalyticsQuery = z.infer<typeof enquiryAnalyticsQuerySchema>;
