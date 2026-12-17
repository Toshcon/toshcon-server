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
  await migrate(db, { migrationsFolder: "src/db/migrations" });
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
    description: "Design industrial equipment.", requirements: null,
    linkedinUrl: "https://www.linkedin.com/jobs/view/123", closesAt: null, isActive: true,
  };
  const created = await request("/careers", 201, input, "POST");
  assert.equal(created.jobId, input.jobId);
  assert.equal(created.slug, input.slug);
  assert.equal(created.contactEmail, undefined);
  const duplicateId = await request("/careers", 409, { ...input, slug: "another-engineer" }, "POST");
  assert.equal(duplicateId.message, "This Job ID is already in use.");
  const duplicateSlug = await request("/careers", 409, { ...input, jobId: "TOSH-ENG-002" }, "POST");
  assert.equal(duplicateSlug.message, "This slug is already in use.");
  const second = await request("/careers", 201, { ...input, jobId: "TOSH-ENG-002", slug: "another-engineer" }, "POST");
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

  const [application] = await db.insert(jobApplications).values({
    jobId: created.id, name: "Test applicant", email: "test@example.com", mobile: "+919000000000",
    currentLocation: "Delhi", resumeKey: `careers/resumes/${randomUUID()}.pdf`,
  }).returning();
  assert.ok(application);
  let listed = (await request("/applications", 200)).find((row: { id: string }) => row.id === application.id);
  assert.equal(listed.jobId, created.id);
  assert.equal(listed.jobReference, changed.jobId);
  assert.equal(listed.jobSlug, changed.slug);
  assert.equal(listed.jobTitle, changed.title);
  assert.equal(listed.status, "new");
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
  await assert.rejects(db.delete(careers).where(eq(careers.id, created.id)));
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
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await closeDb();
}
