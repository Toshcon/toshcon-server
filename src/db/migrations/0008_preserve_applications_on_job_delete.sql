ALTER TABLE "job_applications" DROP CONSTRAINT "job_applications_job_id_careers_id_fk";
--> statement-breakpoint
ALTER TABLE "job_applications" ALTER COLUMN "job_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "job_title" text;--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "job_reference" text;--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "job_slug" text;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_id_careers_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."careers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
UPDATE "job_applications" AS application
SET "job_title" = career."title", "job_reference" = career."job_id", "job_slug" = career."slug"
FROM "careers" AS career
WHERE application."job_id" = career."id";
