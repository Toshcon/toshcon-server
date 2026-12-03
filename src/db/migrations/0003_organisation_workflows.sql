ALTER TABLE "organisation" ADD COLUMN "approval_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "notification_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD COLUMN "expires_at" timestamp with time zone DEFAULT now() + interval '7 days' NOT NULL;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD COLUMN "accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD COLUMN "accepted_by" uuid;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD COLUMN "last_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organisation_invite" ADD CONSTRAINT "organisation_invite_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "organisation" SET "approval_status" = 'approved', "reviewed_at" = "updated_at" WHERE "is_verified" = true;--> statement-breakpoint
UPDATE "organisation_invite" SET "expires_at" = "created_at" + interval '7 days';
