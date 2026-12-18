import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { careers } from "./careers.js";
import { timestamps } from "./columns.js";
import { jobApplicationStatusEnum } from "./enums.js";

export const jobApplications = pgTable(
  "job_applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .references(() => careers.id, { onDelete: "set null" }),
    jobTitle: text("job_title"),
    jobReference: text("job_reference"),
    jobSlug: text("job_slug"),
    name: text("name").notNull(),
    mobile: text("mobile").notNull(),
    email: text("email").notNull(),
    currentLocation: text("current_location").notNull(),
    resumeKey: text("resume_key").notNull(),
    status: jobApplicationStatusEnum("status").default("new").notNull(),
    ...timestamps(),
  },
  (table) => [
    index("job_applications_job_created_at_idx").on(table.jobId, table.createdAt),
    index("job_applications_status_created_at_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export type JobApplication = typeof jobApplications.$inferSelect;
export type NewJobApplication = typeof jobApplications.$inferInsert;
