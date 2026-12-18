import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { careers, jobApplications } from "../../../../db/schema/index.js";
import { MAX_PDF_UPLOAD_SIZE } from "../../../../constants/uploads.js";
import { HttpError } from "../../../../utils/http-error.js";
import { createResumeUploadUrl, getFileMetadata, hasPdfHeader } from "../../../../utils/s3.js";
import type { ApplicationCreateInput, ResumeUploadInput } from "../../../../validations/index.js";

function resumeKey(owner: string, jobId: string, applicationId: string) {
  return `careers/resumes/${encodeURIComponent(owner)}/${jobId}/${applicationId}.pdf`;
}

function openJob(id: string) {
  return and(eq(careers.id, id), eq(careers.isActive, true), or(isNull(careers.closesAt), gt(careers.closesAt, sql`now()`)));
}

export async function prepareApplicationResume(jobId: string, owner: string, input: ResumeUploadInput) {
  const [job] = await db.select({ id: careers.id }).from(careers).where(openJob(jobId));
  if (!job) throw new HttpError(409, "This job is no longer accepting applications.");
  try {
    return await createResumeUploadUrl(resumeKey(owner, jobId, input.applicationId), input.name, input.size);
  } catch {
    throw new HttpError(502, "Could not prepare the resume upload. Please try again.");
  }
}

async function existingApplication(input: ApplicationCreateInput) {
  const [application] = await db.select().from(jobApplications).where(eq(jobApplications.id, input.id));
  if (!application) return null;
  if (application.resumeKey !== input.resumeKey || application.name !== input.name || application.email !== input.email ||
      application.mobile !== input.mobile || application.currentLocation !== input.currentLocation) {
    throw new HttpError(409, "This application reference is already in use. Reopen the form to start a new application.");
  }
  return { id: application.id };
}

async function verifyResume(key: string) {
  try {
    const file = await getFileMetadata(key);
    if (!file.ContentLength || file.ContentLength > MAX_PDF_UPLOAD_SIZE || file.ContentType !== "application/pdf" || !await hasPdfHeader(key)) {
      throw new HttpError(400, "Upload a valid PDF resume up to 5 MB.");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const missing = error && typeof error === "object" && "name" in error && ["NotFound", "NoSuchKey"].includes(String(error.name));
    if (missing) throw new HttpError(400, "Upload your resume before submitting the application.");
    throw new HttpError(502, "Could not verify your resume. Please try again.");
  }
}

export async function createApplication(jobId: string, owner: string, input: ApplicationCreateInput) {
  if (input.resumeKey !== resumeKey(owner, jobId, input.id)) throw new HttpError(400, "Invalid resume upload. Please select your resume again.");
  const existing = await existingApplication(input);
  if (existing) return existing;
  await verifyResume(input.resumeKey);
  try {
    return await db.transaction(async (tx) => {
      const [job] = await tx.select().from(careers).where(openJob(jobId)).for("share");
      if (!job) throw new HttpError(409, "This job is no longer accepting applications.");
      const [application] = await tx.insert(jobApplications).values({
        ...input, jobId, jobTitle: job.title, jobReference: job.jobId, jobSlug: job.slug,
      }).returning({ id: jobApplications.id });
      return application!;
    });
  } catch (error) {
    const cause = error instanceof Error && "cause" in error ? error.cause : error;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") {
      const saved = await existingApplication(input);
      if (saved) return saved;
    }
    throw error;
  }
}
