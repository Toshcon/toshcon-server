import { desc, eq, getTableColumns } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { careers, jobApplications, type JobApplication } from "../../../../db/schema/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { getFileUrl } from "../../../../utils/s3.js";
import type { CareerInput } from "../../../../validations/index.js";

export function listCareers() {
  return db.select().from(careers).orderBy(desc(careers.createdAt), desc(careers.id));
}

export async function saveCareer(input: CareerInput, id?: string) {
  const [career] = id
    ? await db.update(careers).set(input).where(eq(careers.id, id)).returning()
    : await db.insert(careers).values(input).returning();
  if (!career) throw new HttpError(404, "Job posting not found.");
  return career;
}

const applicationColumns = {
  ...getTableColumns(jobApplications),
  jobTitle: careers.title,
  jobSlug: careers.slug,
  jobReference: careers.jobId,
};

export function listApplications() {
  return db.select(applicationColumns).from(jobApplications)
    .innerJoin(careers, eq(jobApplications.jobId, careers.id))
    .orderBy(desc(jobApplications.createdAt), desc(jobApplications.id));
}

export async function updateApplicationStatus(id: string, status: JobApplication["status"]) {
  const [application] = await db.update(jobApplications).set({ status })
    .where(eq(jobApplications.id, id)).returning();
  if (!application) throw new HttpError(404, "Application not found.");
  return application;
}

export async function getApplicationResume(id: string) {
  const [application] = await db.select({ resumeKey: jobApplications.resumeKey })
    .from(jobApplications).where(eq(jobApplications.id, id));
  if (!application) throw new HttpError(404, "Application not found.");
  if (!application.resumeKey) throw new HttpError(404, "No resume is available for this application.");
  try {
    return { url: await getFileUrl(application.resumeKey, { disposition: "inline" }) };
  } catch {
    throw new HttpError(502, "Could not open the resume. Please try again.");
  }
}
