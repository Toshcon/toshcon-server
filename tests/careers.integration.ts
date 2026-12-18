import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { env } from "../src/env.js";
import { closeDb, db, pool } from "../src/db/index.js";
import { careers, jobApplications } from "../src/db/schema/index.js";
import { adminFetch, createTestApp } from "./helpers/admin-api.js";

const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(databaseUrl.hostname));
assert.equal(databaseUrl.pathname, "/toshcon_career_test", "Use the isolated career test database only.");

const server = createTestApp().listen(0, "127.0.0.1");
try {
  const folder = await mkdtemp(join(tmpdir(), "toshcon-career-migrations-"));
  const journal = JSON.parse(await readFile("src/db/migrations/meta/_journal.json", "utf8"));
  journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx < 7);
  await mkdir(join(folder, "meta"));
  await writeFile(join(folder, "meta/_journal.json"), JSON.stringify(journal));
  for (const entry of journal.entries) {
    await copyFile(`src/db/migrations/${entry.tag}.sql`, join(folder, `${entry.tag}.sql`));
  }
  await migrate(db, { migrationsFolder: folder });
  const legacyId = randomUUID();
  await pool.query('insert into "careers" ("id", "title", "slug", "location", "description", "contact_email") values ($1, $2, $3, $4, $5, $6)',
    [legacyId, "Legacy engineer", "legacy-engineer", "Delhi", "Existing job", "legacy@example.com"]);
  const legacyApplicationId = randomUUID();
  await pool.query('insert into "job_applications" ("id", "job_id", "name", "email", "mobile", "current_location", "resume_key") values ($1, $2, $3, $4, $5, $6, $7)',
    [legacyApplicationId, legacyId, "Legacy applicant", "legacy@example.com", "9000000000", "Delhi", "careers/resumes/legacy.pdf"]);
  const priorJournal = JSON.parse(await readFile("src/db/migrations/meta/_journal.json", "utf8"));
  priorJournal.entries = priorJournal.entries.filter((entry: { idx: number }) => entry.idx < 9);
  await writeFile(join(folder, "meta/_journal.json"), JSON.stringify(priorJournal));
  for (const entry of priorJournal.entries) {
    await copyFile(`src/db/migrations/${entry.tag}.sql`, join(folder, `${entry.tag}.sql`));
  }
  await migrate(db, { migrationsFolder: folder });
  await pool.query('update "job_applications" set "job_title" = $1, "job_reference" = null, "job_slug" = null where "id" = $2',
    ["Original application title", legacyApplicationId]);
  const [archived] = await db.insert(jobApplications).values({
    jobId: null, jobTitle: "Archived job", jobReference: "ARCHIVE-001", jobSlug: "archived-job",
    name: "Archived applicant", email: "archive@example.com", mobile: "9000000000",
    currentLocation: "Delhi", resumeKey: "careers/resumes/archive.pdf",
  }).returning();
  assert.ok(archived);
  await migrate(db, { migrationsFolder: "src/db/migrations" });
  const [legacyApplication] = await db.select().from(jobApplications).where(eq(jobApplications.id, legacyApplicationId));
  assert.equal(legacyApplication?.jobTitle, "Original application title");
  assert.equal(legacyApplication.jobReference, "legacy-engineer");
  assert.equal(legacyApplication.jobSlug, "legacy-engineer");
  const [retainedArchive] = await db.select().from(jobApplications).where(eq(jobApplications.id, archived.id));
  assert.equal(retainedArchive?.jobTitle, "Archived job");
  assert.equal(retainedArchive.jobReference, "ARCHIVE-001");
  console.log("PASS: snapshot backfill fills missing values without replacing saved details or orphaned applications.");
  const [legacy] = await db.select().from(careers).where(eq(careers.id, legacyId));
  assert.equal(legacy?.jobId, "legacy-engineer");
  assert.equal(legacy.slug, "legacy-engineer");
  const columns = await pool.query("select column_name, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'careers'");
  assert.ok(!columns.rows.some((column) => column.column_name === "contact_email"));
  assert.ok(columns.rows.some((column) => column.column_name === "job_id" && column.is_nullable === "NO"));
  console.log("PASS: migration preserves existing jobs, backfills Job IDs, and removes contact email.");

  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  async function request(path: string, expected: number, body?: unknown, method = "GET") {
    const response = await adminFetch(base + path, {
      method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${data.message ?? "Unexpected status"}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return data;
  }
  const input = {
    jobId: "TOSH-ENG-001", title: "Mechanical Engineer", slug: "mechanical-engineer",
    department: "Engineering", location: "Delhi", employmentType: "full_time", experience: "3 years",
    description: '<h2>Responsibilities</h2><p onclick="bad()"><strong>Design</strong> industrial equipment.</p><script>bad()</script>', requirements: null,
    linkedinUrl: "https://www.linkedin.com/jobs/view/123", closesAt: null, isActive: true,
  };
  const created = await request("/careers", 201, input, "POST");
  assert.equal(created.jobId, input.jobId);
  assert.equal(created.slug, input.slug);
  assert.equal(created.contactEmail, undefined);
  assert.equal(created.description, "<h2>Responsibilities</h2><p><strong>Design</strong> industrial equipment.</p>");
  const duplicateId = await request("/careers", 409, { ...input, slug: "another-engineer" }, "POST");
  assert.equal(duplicateId.message, "This Job ID is already in use.");
  const duplicateSlug = await request("/careers", 409, { ...input, jobId: "TOSH-ENG-002" }, "POST");
  assert.equal(duplicateSlug.message, "This slug is already in use.");
  const second = await request("/careers", 201, { ...input, jobId: "TOSH-ENG-002", slug: "another-engineer" }, "POST");
  const [application] = await db.insert(jobApplications).values({
    jobId: created.id, name: "Test applicant", email: "test@example.com", mobile: "+919000000000",
    currentLocation: "Delhi", resumeKey: `careers/resumes/${randomUUID()}.pdf`,
  }).returning();
  assert.ok(application);
  assert.equal(application.jobTitle, input.title);
  assert.equal(application.jobReference, input.jobId);
  assert.equal(application.jobSlug, input.slug);
  const forged = await pool.query(
    'insert into "job_applications" ("job_id", "job_title", "job_reference", "job_slug", "name", "email", "mobile", "current_location", "resume_key") values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning "job_title", "job_reference", "job_slug"',
    [second.id, "Forged title", "FAKE-ID", "fake-slug", "Another applicant", "another@example.com", "9000000000", "Delhi", "careers/resumes/another.pdf"],
  );
  assert.equal(forged.rows[0].job_title, second.title);
  assert.equal(forged.rows[0].job_reference, second.jobId);
  assert.equal(forged.rows[0].job_slug, second.slug);
  const invalidApplication = {
    name: "Invalid applicant", email: "invalid@example.com", mobile: "9000000000",
    currentLocation: "Delhi", resumeKey: "careers/resumes/invalid.pdf",
  };
  await assert.rejects(db.insert(jobApplications).values({ ...invalidApplication, jobId: null }));
  await assert.rejects(db.insert(jobApplications).values({ ...invalidApplication, jobId: randomUUID() }));
  console.log("PASS: application creation snapshots trusted job values for ORM and direct SQL inserts and rejects missing jobs.");

  const changed = { ...input, jobId: "TOSH-ENG-003", slug: "senior-mechanical-engineer", title: "Senior Mechanical Engineer", isActive: false, closesAt: "2027-01-31T23:59:59.999Z" };
  const edited = await request(`/careers/${created.id}`, 200, changed, "PUT");
  assert.equal(edited.jobId, changed.jobId);
  assert.equal(edited.slug, changed.slug);
  assert.equal(edited.isActive, false);
  assert.equal(edited.closesAt, changed.closesAt);
  assert.ok(new Date(edited.updatedAt).getTime() > new Date(created.updatedAt).getTime());
  await request(`/careers/${created.id}`, 409, { ...changed, jobId: second.jobId }, "PUT");
  await request(`/careers/${created.id}`, 409, { ...changed, slug: second.slug }, "PUT");
  const reloaded = (await request("/careers", 200)).find((job: { id: string }) => job.id === created.id);
  assert.equal(reloaded.jobId, changed.jobId);
  assert.equal(reloaded.slug, changed.slug);
  console.log("PASS: job creation, editing, uniqueness and reloads use independent Job IDs and slugs.");

  let listed = (await request("/applications", 200)).find((row: { id: string }) => row.id === application.id);
  assert.equal(listed.jobId, created.id);
  assert.equal(listed.jobReference, input.jobId);
  assert.equal(listed.jobSlug, input.slug);
  assert.equal(listed.jobTitle, input.title);
  assert.equal(listed.status, "new");
  console.log("PASS: editing a career does not change an existing application snapshot or its displayed job details.");
  for (const status of ["under_review", "shortlisted", "rejected", "hired", "new"]) {
    const saved = await request(`/applications/${application.id}/status`, 200, { status }, "PATCH");
    assert.equal(saved.status, status);
    listed = (await request("/applications", 200)).find((row: { id: string }) => row.id === application.id);
    assert.equal(listed.status, status);
    assert.ok(new Date(saved.updatedAt).getTime() > application.createdAt.getTime());
  }
  const file = await request(`/applications/${application.id}/file`, 200);
  const signed = new URL(file.url);
  assert.ok(signed.pathname.endsWith(application.resumeKey));
  assert.ok(signed.searchParams.has("X-Amz-Signature"));
  assert.equal(signed.searchParams.get("response-content-disposition"), "inline");
  console.log("PASS: applications retain their job relation, all statuses persist, and resume keys produce signed inline S3 URLs.");

  for (const body of [{ ...input, jobId: " " }, { ...input, slug: "Invalid" }, { ...input, contactEmail: "removed@example.com" }]) {
    await request("/careers", 400, body, "POST");
  }
  await request(`/applications/${application.id}/status`, 400, { status: "offered" }, "PATCH");
  await request(`/applications/${application.id}/status`, 400, { status: "hired", email: "changed@example.com" }, "PATCH");
  await request(`/applications/${randomUUID()}/status`, 404, { status: "new" }, "PATCH");
  await request(`/applications/${randomUUID()}/file`, 404);
  await request(`/careers/${randomUUID()}`, 404, input, "PUT");
  console.log("PASS: invalid inputs, unsupported statuses and missing records return safe errors.");
  const creating = await pool.connect();
  const deleting = await pool.connect();
  try {
    await creating.query("begin");
    await creating.query(
      'insert into "job_applications" ("job_id", "name", "email", "mobile", "current_location", "resume_key") values ($1,$2,$3,$4,$5,$6)',
      [second.id, "Concurrent applicant", "concurrent@example.com", "9000000000", "Delhi", "careers/resumes/concurrent.pdf"],
    );
    await deleting.query("begin");
    await deleting.query("set local lock_timeout = '150ms'");
    await assert.rejects(deleting.query('delete from "careers" where "id" = $1', [second.id]), { code: "55P03" });
  } finally {
    await creating.query("rollback");
    await deleting.query("rollback");
    creating.release();
    deleting.release();
  }
  console.log("PASS: application creation locks its source job against concurrent deletion until the insert completes.");
  const emptyJob = await request("/careers", 201, { ...input, jobId: "EMPTY-001", slug: "empty-job" }, "POST");
  await request(`/careers/${emptyJob.id}`, 200, undefined, "DELETE");
  await request(`/careers/${second.id}`, 200, undefined, "DELETE");
  await request(`/careers/${created.id}`, 200, undefined, "DELETE");
  const remainingJobs = await request("/careers", 200);
  assert.ok(!remainingJobs.some((job: { id: string }) => job.id === created.id || job.id === second.id));
  const retained = (await request("/applications", 200)).find((row: { id: string }) => row.id === application.id);
  assert.equal(retained.jobId, null);
  assert.equal(retained.jobTitle, input.title);
  assert.equal(retained.jobReference, input.jobId);
  assert.equal(retained.jobSlug, input.slug);
  assert.equal(retained.resumeKey, application.resumeKey);
  assert.equal(retained.name, application.name);
  await request(`/applications/${application.id}/status`, 200, { status: "shortlisted" }, "PATCH");
  const retainedFile = await request(`/applications/${application.id}/file`, 200);
  assert.ok(new URL(retainedFile.url).pathname.endsWith(application.resumeKey));
  await request(`/careers/${created.id}`, 404, undefined, "DELETE");
  await pool.query('delete from "careers" where "id" = $1', [legacyId]);
  const directlyDeleted = (await request("/applications", 200)).find((row: { id: string }) => row.id === legacyApplicationId);
  assert.equal(directlyDeleted.jobId, null);
  assert.equal(directlyDeleted.jobTitle, "Original application title");
  assert.equal(directlyDeleted.jobReference, "legacy-engineer");
  await request("/careers", 201, { ...input, title: "Replacement role" }, "POST");
  const afterReuse = (await request("/applications", 200)).find((row: { id: string }) => row.id === application.id);
  assert.equal(afterReuse.jobId, null);
  assert.equal(afterReuse.jobTitle, input.title);
  assert.equal(afterReuse.jobReference, input.jobId);
  console.log("PASS: API and direct SQL deletion preserve snapshots and resume access; reused referral codes do not relink old applications.");
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await closeDb();
}
