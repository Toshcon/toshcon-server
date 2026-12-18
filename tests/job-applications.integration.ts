import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { env } from "../src/env.js";
import { closeDb, db } from "../src/db/index.js";
import { careers, jobApplications } from "../src/db/schema/index.js";
import { s3 } from "../src/utils/s3.js";
import { createTestApp } from "./helpers/admin-api.js";

const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(databaseUrl.hostname));
assert.equal(databaseUrl.pathname, "/toshcon_career_test", "Use the isolated test database only.");

function testPdf() {
  const text = "BT /F1 12 Tf 40 760 Td (Disposable application integration test) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

const server = createTestApp().listen(0, "127.0.0.1");
let uploadedKey: string | null = null;
try {
  await migrate(db, { migrationsFolder: "src/db/migrations" });
  const suffix = randomUUID();
  const [job] = await db.insert(careers).values({
    jobId: `TEST-${suffix}`, title: "Integration test job", slug: `test-${suffix}`,
    location: "Test location", description: "Temporary integration test job.", isActive: true,
  }).returning();
  assert.ok(job);
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  async function request(path: string, status: number, token: string, body?: unknown, method = "POST") {
    const response = await fetch(base + path, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, data.message ?? `${method} ${path}`);
    return data;
  }
  const id = randomUUID();
  const file = testPdf();
  const upload = await request(`/catalog/careers/${job.id}/resume`, 201, "test-user-token", {
    applicationId: id, name: "integration-test.pdf", mimeType: "application/pdf", size: file.length,
  });
  const preflight = await fetch(upload.uploadUrl, { method: "OPTIONS", headers: {
    Origin: env.CLIENT_ORIGIN, "Access-Control-Request-Method": "PUT",
    "Access-Control-Request-Headers": "content-type,content-disposition,if-none-match",
  } });
  assert.equal(preflight.status, 200);
  assert.ok([env.CLIENT_ORIGIN, "*"].includes(preflight.headers.get("access-control-allow-origin") ?? ""));
  const sent = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: file });
  assert.equal(sent.status, 200);
  uploadedKey = upload.key;
  const overwrite = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: file });
  assert.equal(overwrite.status, 412);
  console.log("PASS: real S3 browser preflight, PDF upload, and overwrite protection.");

  const input = { id, name: "Integration applicant", email: "applicant@example.invalid", mobile: "+919000000000", currentLocation: "Test location", resumeKey: upload.key };
  await db.update(careers).set({ isActive: false }).where(eq(careers.id, job.id));
  await request(`/catalog/careers/${job.id}/apply`, 409, "test-user-token", input);
  assert.deepEqual(await db.select().from(jobApplications).where(eq(jobApplications.id, id)), []);
  await db.update(careers).set({ isActive: true }).where(eq(careers.id, job.id));
  for (let attempt = 0; attempt < 2; attempt++) {
    const saved = await request(`/catalog/careers/${job.id}/apply`, 201, "test-user-token", input);
    assert.equal(saved.id, id);
  }
  const applications = await db.select().from(jobApplications).where(eq(jobApplications.id, id));
  assert.equal(applications.length, 1);
  assert.equal(applications[0]!.resumeKey, uploadedKey);
  assert.equal(applications[0]!.jobTitle, job.title);
  assert.equal(applications[0]!.jobReference, job.jobId);
  assert.equal(applications[0]!.status, "new");
  console.log("PASS: application is saved with snapshots; closed jobs reject it and retries create no duplicates.");

  const adminList = await request("/applications", 200, "test-admin-token", undefined, "GET");
  assert.ok(adminList.some((application: { id: string }) => application.id === id));
  const resume = await request(`/applications/${id}/file`, 200, "test-admin-token", undefined, "GET");
  const opened = await fetch(resume.url);
  assert.equal(opened.status, 200);
  assert.match(opened.headers.get("content-disposition") ?? "", /^inline/);
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), file);
  await request(`/careers/${job.id}`, 200, "test-admin-token", undefined, "DELETE");
  const [retained] = await db.select().from(jobApplications).where(eq(jobApplications.id, id));
  assert.equal(retained?.jobId, null);
  assert.equal(retained.jobTitle, job.title);
  const retainedResume = await request(`/applications/${id}/file`, 200, "test-admin-token", undefined, "GET");
  assert.equal((await fetch(retainedResume.url)).status, 200);
  console.log("PASS: admin sees the saved application and opens the actual S3 resume, including after job deletion.");
} finally {
  if (uploadedKey) {
    await s3.send(new DeleteObjectCommand({ Bucket: env.AWS_BUCKET, Key: uploadedKey }));
    console.log("PASS: disposable S3 test resume removed.");
  }
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await closeDb();
}
