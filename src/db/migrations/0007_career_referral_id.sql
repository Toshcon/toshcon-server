DROP INDEX "careers_job_idx";--> statement-breakpoint
ALTER TABLE "careers" ADD COLUMN "job_id" text;--> statement-breakpoint
UPDATE "careers" SET "job_id" = "slug";--> statement-breakpoint
ALTER TABLE "careers" ALTER COLUMN "job_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "careers_job_idx" ON "careers" USING btree ("job_id");--> statement-breakpoint
ALTER TABLE "careers" DROP COLUMN "contact_email";
