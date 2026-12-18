import { z } from "zod";
import { sanitizeRichText } from "../utils/rich-text.js";
import { jobApplicationStatusEnum } from "../db/schema/enums.js";

const optionalText = (max: number) => z.string().trim().max(max).nullable();

export const careerIdSchema = z.uuid("Invalid job or application ID.");

export const careerInputSchema = z.object({
  jobId: z.string().trim().min(1, "Job ID is required.").max(250)
    .regex(/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/, "Use letters, numbers, hyphens or underscores for the Job ID."),
  title: z.string().trim().min(1, "Job title is required.").max(250),
  slug: z.string().trim().min(1).max(250)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens for the slug."),
  department: optionalText(250),
  location: z.string().trim().min(1, "Location is required.").max(250),
  employmentType: z.enum(["full_time", "part_time", "contract", "internship"]),
  experience: optionalText(250),
  description: z.string().trim().min(1, "Description is required.").max(50000)
    .transform((value) => sanitizeRichText(value, { allowImages: false }) ?? "")
    .refine((value) => value.replace(/<[^>]*>/g, "").replace(/&(?:nbsp|#160|#xA0);/gi, " ").trim().length > 0,
      "Description is required."),
  requirements: optionalText(50000),
  linkedinUrl: z.url("Enter a valid LinkedIn URL.").max(2000).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "linkedin.com" || url.hostname.endsWith(".linkedin.com"));
  }, "Enter an HTTPS LinkedIn URL.").nullable(),
  closesAt: z.iso.datetime({ offset: true }).nullable().transform((value) => value ? new Date(value) : null),
  isActive: z.boolean(),
}).strict();

export const applicationStatusSchema = z.object({
  status: z.enum(jobApplicationStatusEnum.enumValues),
}).strict();

export type CareerInput = z.infer<typeof careerInputSchema>;
