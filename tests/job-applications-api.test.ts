import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { closeDb, db, pool } from "../src/db/index.js";
import { careers, jobApplications } from "../src/db/schema/index.js";
import { s3 } from "../src/utils/s3.js";
import { createTestApp } from "./helpers/admin-api.js";

const jobId = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const owner = "test-user-token";
const key = `careers/resumes/${owner}/${jobId}/${id}.pdf`;
const timestamp = "2026-12-18T00:00:00.000Z";
const job = { id: jobId, jobId: "ENG-001", title: "Engineer", slug: "engineer", isActive: true, createdAt: timestamp, updatedAt: timestamp };
const input = { id, name: "Applicant", email: "applicant@example.com", mobile: "+919000000000", currentLocation: "Delhi", resumeKey: key };
const upload = { applicationId: id, name: "resume.pdf", mimeType: "application/pdf", size: 100 };

function row(table: Table, values: Record<string, unknown>) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}

function database(options: { open?: boolean; type?: string; size?: number; header?: string; missingFile?: boolean } = {}) {
  const state = { saved: null as Record<string, unknown> | null, inserts: 0, storageCalls: 0 };
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    if (query.text.includes('from "careers"')) {
      assert.ok(values.includes(jobId));
      assert.ok(values.includes(true));
      return { rows: options.open === false ? [] : query.text.startsWith('select "id" from') ? [[jobId]] : [row(careers, job)] };
    }
    if (query.text.includes('from "job_applications"')) return { rows: state.saved ? [row(jobApplications, state.saved)] : [] };
    if (query.text.startsWith('insert into "job_applications"')) {
      state.inserts++;
      for (const value of [id, jobId, key, input.name, input.email, job.title, job.jobId, job.slug]) assert.ok(values.includes(value));
      state.saved = { ...input, jobId, jobTitle: job.title, jobReference: job.jobId, jobSlug: job.slug, status: "new", createdAt: timestamp, updatedAt: timestamp };
      return { rows: [[id]] };
    }
    throw new Error("Unexpected application query");
  });
  mock.method(db, "transaction", async (callback: (tx: typeof db) => Promise<unknown>) => callback(db));
  mock.method(s3, "send", async (command: unknown) => {
    state.storageCalls++;
    if (options.missingFile) throw Object.assign(new Error("Not found"), { name: "NotFound" });
    if (command instanceof HeadObjectCommand) return { ContentLength: options.size ?? 100, ContentType: options.type ?? "application/pdf" };
    assert.ok(command instanceof GetObjectCommand);
    assert.equal(command.input.Range, "bytes=0-4");
    return { Body: { transformToString: async () => options.header ?? "%PDF-" } };
  });
  return state;
}

async function withApi(run: (base: string) => Promise<void>) {
  const server = createTestApp().listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}/api/v1/catalog/careers/${jobId}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

function post(base: string, action: string, body: unknown, token = owner) {
  return fetch(`${base}/${action}`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
}

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("signed-in applicants receive PDF upload URLs restricted to their own job and application", async () => {
  database();
  await withApi(async (base) => {
    const response = await post(base, "resume", upload);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.equal(data.key, key);
    assert.equal(data.headers["Content-Type"], "application/pdf");
    assert.equal(data.headers["If-None-Match"], "*");
    const url = new URL(data.uploadUrl);
    assert.ok(url.searchParams.has("X-Amz-Signature"));
    assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /content-length/);
    assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /if-none-match/);
  });
});

test("verified resumes create applications and duplicate retries return the same saved record", async () => {
  const state = database();
  await withApi(async (base) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await post(base, "apply", input);
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { id });
    }
    assert.equal(state.inserts, 1);
    assert.equal(state.storageCalls, 2);
    assert.equal((await post(base, "apply", { ...input, name: "Changed name" })).status, 409);
  });
});

test("authentication, file metadata, ownership and server-controlled fields are validated before writes", async () => {
  const state = database();
  await withApi(async (base) => {
    assert.equal((await post(base, "resume", upload, "")).status, 401);
    assert.equal((await post(base, "apply", input, "")).status, 401);
    for (const file of [{ ...upload, size: 0 }, { ...upload, size: 5 * 1024 * 1024 + 1 }, { ...upload, name: "resume.exe" }, { ...upload, mimeType: "text/html" }, { ...upload, name: "../resume.pdf" }]) {
      assert.equal((await post(base, "resume", file)).status, 400);
    }
    for (const body of [{ ...input, resumeKey: key.replace(owner, "another-user") }, { ...input, name: " " }, { ...input, email: "invalid" }, { ...input, status: "hired" }, { ...input, jobTitle: "Forged title" }]) {
      assert.equal((await post(base, "apply", body)).status, 400);
    }
    assert.equal(state.inserts, 0);
    assert.equal(state.storageCalls, 0);
  });
});

for (const options of [{ type: "text/html" }, { size: 5 * 1024 * 1024 + 1 }, { header: "<html" }, { missingFile: true }]) {
  test(`invalid or missing uploaded resumes cannot create applications: ${JSON.stringify(options)}`, async () => {
    const state = database(options);
    await withApi(async (base) => { assert.equal((await post(base, "apply", input)).status, 400); });
    assert.equal(state.inserts, 0);
  });
}

test("closed or removed jobs reject both upload preparation and application submission", async () => {
  const state = database({ open: false });
  await withApi(async (base) => {
    assert.equal((await post(base, "resume", upload)).status, 409);
    assert.equal((await post(base, "apply", input)).status, 409);
  });
  assert.equal(state.inserts, 0);
});
