import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { closeDb, db, pool } from "../src/db/index.js";
import { careers, jobApplications } from "../src/db/schema/index.js";
import { adminFetch, createTestApp } from "./helpers/admin-api.js";

const id = "00000000-0000-4000-8000-000000000001";
const timestamp = "2026-12-17T00:00:00.000Z";
const input = {
  jobId: "TOSH-ENG-001", title: "Mechanical Engineer", slug: "mechanical-engineer", department: "Engineering",
  location: "Delhi", employmentType: "full_time", experience: "3 years",
  description: "Design industrial equipment.", requirements: null,
  linkedinUrl: "https://www.linkedin.com/jobs/view/123",
  closesAt: null, isActive: true,
};
const career = { ...input, id, createdAt: timestamp, updatedAt: timestamp };
const application = {
  id, jobId: id, name: "Test applicant", mobile: "+919000000000", email: "applicant@example.com",
  currentLocation: "Delhi", resumeKey: `careers/resumes/${id}.pdf`, status: "new",
  createdAt: timestamp, updatedAt: timestamp,
};

function row(table: Table, values: Record<string, unknown>) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}

async function withApi(run: (base: string) => Promise<void>) {
  const server = createTestApp().listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}/api/v1`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

function write(base: string, path: string, method: string, body: unknown) {
  return adminFetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("job creation, edits and reloads keep referral IDs and slugs separate", async () => {
  let saved = { ...career };
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    if (query.text.startsWith('insert into "careers"')) {
      const columns = query.text.slice(0, query.text.indexOf("values"));
      assert.equal(columns.match(/"slug"/g)?.length, 1);
      assert.equal(columns.match(/"job_id"/g)?.length, 1);
      assert.doesNotMatch(columns, /"contact_email"/);
      assert.match(columns, /"linkedin_url"/);
      assert.ok(values.includes(input.jobId));
      assert.ok(values.includes(input.slug));
      return { rows: [row(careers, saved)] };
    }
    if (query.text.startsWith('update "careers"')) {
      assert.ok(values.includes("Updated engineer"));
      assert.ok(values.includes(id));
      assert.match(query.text, /"updated_at"/);
      saved = { ...saved, title: "Updated engineer" };
      return { rows: [row(careers, saved)] };
    }
    assert.match(query.text, /from "careers"/);
    return { rows: [row(careers, saved)] };
  });
  await withApi(async (base) => {
    const created = await write(base, "/careers", "POST", input);
    assert.equal(created.status, 201);
    const createdJob = await created.json();
    assert.equal(createdJob.jobId, input.jobId);
    assert.equal(createdJob.slug, input.slug);
    assert.equal(createdJob.contactEmail, undefined);
    const updated = await write(base, `/careers/${id}`, "PUT", { ...input, title: "Updated engineer" });
    assert.equal(updated.status, 200);
    const reloaded = await adminFetch(base + "/careers");
    assert.equal(reloaded.headers.get("cache-control"), "no-store");
    assert.equal((await reloaded.json())[0].title, "Updated engineer");
  });
});

test("applications include job details, persist status, and resolve stored resume keys", async () => {
  let status = "new";
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    if (query.text.startsWith('update "job_applications"')) {
      assert.ok(values.includes("shortlisted"));
      assert.ok(values.includes(id));
      assert.match(query.text, /"updated_at"/);
      status = "shortlisted";
      return { rows: [row(jobApplications, { ...application, status })] };
    }
    if (query.text.includes('left join "careers"')) {
      return { rows: [row(jobApplications, { ...application, status, jobTitle: career.title, jobSlug: career.slug, jobReference: career.jobId })] };
    }
    assert.ok(values.includes(id));
    return { rows: [[application.resumeKey]] };
  });
  await withApi(async (base) => {
    const initial = await adminFetch(base + "/applications");
    assert.equal(initial.status, 200);
    assert.equal(initial.headers.get("cache-control"), "no-store");
    const [listed] = await initial.json();
    assert.equal(listed.jobTitle, career.title);
    assert.equal(listed.jobId, id);
    assert.equal(listed.jobReference, career.jobId);
    assert.equal(listed.jobSlug, career.slug);
    const saved = await write(base, `/applications/${id}/status`, "PATCH", { status: "shortlisted" });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).status, "shortlisted");
    assert.equal((await (await adminFetch(base + "/applications")).json())[0].status, "shortlisted");
    const file = await adminFetch(base + `/applications/${id}/file`);
    assert.equal(file.status, 200);
    const url = new URL((await file.json()).url);
    assert.ok(url.pathname.endsWith(application.resumeKey));
    assert.ok(url.searchParams.has("X-Amz-Signature"));
    assert.equal(url.searchParams.get("response-content-disposition"), "inline");
    assert.equal(file.headers.get("cache-control"), "no-store");
  });
});

test("invalid jobs, statuses and IDs are rejected before database access", async () => {
  let calls = 0;
  mock.method(pool, "query", async () => { calls++; throw new Error("Should not query"); });
  await withApi(async (base) => {
    for (const body of [
      { ...input, title: "  " }, { ...input, slug: "Invalid ID" }, { ...input, jobId: "  " }, { ...input, jobId: "wrong id" }, { ...input, contactEmail: "removed@example.com" },
      { ...input, linkedinUrl: "not-a-url" }, { ...input, linkedinUrl: "javascript:alert(1)" },
      { ...input, linkedinUrl: "https://linkedin.com.evil.example/" },
      { ...input, closesAt: "invalid" }, { ...input, employmentType: "unknown" }, { ...input, applicationEmail: "old@example.com" },
    ]) assert.equal((await write(base, "/careers", "POST", body)).status, 400);
    assert.equal((await write(base, `/applications/${id}/status`, "PATCH", { status: "offered" })).status, 400);
    assert.equal((await write(base, `/applications/${id}/status`, "PATCH", { status: "hired", name: "Changed" })).status, 400);
    assert.equal((await write(base, "/careers/invalid", "PUT", input)).status, 400);
    assert.equal((await adminFetch(base + "/applications/invalid/file")).status, 400);
    assert.equal((await adminFetch(base + "/careers/invalid", { method: "DELETE" })).status, 400);
  });
  assert.equal(calls, 0);
});

test("duplicate Job IDs return a conflict, and missing applications return 404", async () => {
  let constraint = "careers_job_idx";
  mock.method(pool, "query", async (query: { text: string }) => {
    if (query.text.startsWith("insert")) throw Object.assign(new Error("duplicate"), { code: "23505", constraint });
    return { rows: [] };
  });
  await withApi(async (base) => {
    const duplicate = await write(base, "/careers", "POST", input);
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).message, "This Job ID is already in use.");
    constraint = "careers_slug_idx";
    const duplicateSlug = await write(base, "/careers", "POST", input);
    assert.equal(duplicateSlug.status, 409);
    assert.equal((await duplicateSlug.json()).message, "This slug is already in use.");
    assert.equal((await write(base, `/careers/${id}`, "PUT", input)).status, 404);
    assert.equal((await write(base, `/applications/${id}/status`, "PATCH", { status: "hired" })).status, 404);
    assert.equal((await adminFetch(base + `/applications/${id}/file`)).status, 404);
  });
});

test("all career and application endpoints hide unexpected database failures", async () => {
  mock.method(db, "transaction", async (callback: (tx: typeof db) => Promise<unknown>) => callback(db));
  mock.method(pool, "query", async () => { throw new Error("private connection details"); });
  await withApi(async (base) => {
    for (const [path, method, body] of [
      ["/careers", "GET", undefined], ["/careers", "POST", input],
      [`/careers/${id}`, "PUT", input], [`/careers/${id}`, "DELETE", undefined], ["/applications", "GET", undefined],
      [`/applications/${id}/status`, "PATCH", { status: "shortlisted" }],
      [`/applications/${id}/file`, "GET", undefined],
    ] as const) {
      const response = body === undefined ? await adminFetch(base + path, { method }) : await write(base, path, method, body);
      assert.equal(response.status, 500);
      const result = await response.json();
      assert.equal(typeof result.message, "string");
      assert.doesNotMatch(result.message, /private|connection/);
    }
  });
});


test("job deletion removes only the career without rewriting application snapshots", async () => {
  const queries: string[] = [];
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries.push(query.text);
    assert.ok(values.includes(id));
    return { rows: [[id]] };
  });
  await withApi(async (base) => {
    const response = await adminFetch(base + `/careers/${id}`, { method: "DELETE" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id });
  });
  assert.equal(queries.length, 1);
  assert.match(queries[0]!, /^delete from "careers"/);
  assert.ok(queries.every((query) => !query.includes('"job_applications"')));
});

test("deleting a missing job returns 404 without modifying applications", async () => {
  mock.method(db, "transaction", async (callback: (tx: typeof db) => Promise<unknown>) => callback(db));
  let queries = 0;
  mock.method(pool, "query", async () => { queries++; return { rows: [] }; });
  await withApi(async (base) => {
    assert.equal((await adminFetch(base + `/careers/${id}`, { method: "DELETE" })).status, 404);
  });
  assert.equal(queries, 1);
});

test("customer job listings are authenticated, read-only and filter active jobs before their closing date", async () => {
  let queries = 0;
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries++;
    assert.match(query.text, /"is_active" = \$/);
    assert.ok(values.includes(true));
    assert.match(query.text, /"closes_at" is null/);
    assert.match(query.text, /"closes_at" > now\(\)/);
    return { rows: [row(careers, { ...career, description: '<p onclick="bad()">Real job</p><script>bad()</script>' })] };
  });
  await withApi(async (base) => {
    const response = await fetch(base + "/catalog/careers", { headers: { Authorization: "Bearer test-user-token" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const [job] = await response.json();
    assert.equal(job.id, id);
    assert.equal(job.jobId, career.jobId);
    assert.equal(job.title, career.title);
    assert.equal(job.description, "<p>Real job</p>");
    assert.equal((await fetch(base + "/catalog/careers")).status, 401);
    assert.equal((await fetch(base + "/careers", { headers: { Authorization: "Bearer test-user-token" } })).status, 403);
    assert.equal((await fetch(base + "/catalog/careers", { method: "POST", headers: { Authorization: "Bearer test-user-token" } })).status, 404);
  });
  assert.equal(queries, 1);
});
