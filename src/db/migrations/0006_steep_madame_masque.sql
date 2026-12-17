CREATE TYPE "public"."job_application_status" AS ENUM('new', 'under_review', 'shortlisted', 'rejected', 'hired');--> statement-breakpoint
CREATE TABLE "job_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mobile" text NOT NULL,
	"email" text NOT NULL,
	"current_location" text NOT NULL,
	"resume_key" text NOT NULL,
	"status" "job_application_status" DEFAULT 'new' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "careers" RENAME COLUMN "application_email" TO "contact_email";--> statement-breakpoint
ALTER TABLE "careers" RENAME COLUMN "application_link" TO "linkedin_url";--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_id_careers_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."careers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_applications_job_created_at_idx" ON "job_applications" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "job_applications_status_created_at_idx" ON "job_applications" USING btree ("status","created_at");