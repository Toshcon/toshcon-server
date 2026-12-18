CREATE FUNCTION "public"."snapshot_application_job"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."job_id" IS NULL THEN
    RAISE EXCEPTION 'A valid job posting is required for a new application.' USING ERRCODE = '23503';
  END IF;

  SELECT career."title", career."job_id", career."slug"
  INTO NEW."job_title", NEW."job_reference", NEW."job_slug"
  FROM "public"."careers" AS career
  WHERE career."id" = NEW."job_id"
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job posting not found.' USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "job_applications_snapshot_on_insert"
BEFORE INSERT ON "public"."job_applications"
FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_application_job"();
--> statement-breakpoint
UPDATE "job_applications" AS application
SET "job_title" = coalesce(application."job_title", career."title"),
    "job_reference" = coalesce(application."job_reference", career."job_id"),
    "job_slug" = coalesce(application."job_slug", career."slug")
FROM "careers" AS career
WHERE application."job_id" = career."id"
  AND (application."job_title" IS NULL OR application."job_reference" IS NULL OR application."job_slug" IS NULL);
