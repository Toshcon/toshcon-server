import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { app } from "../src/app.js";
import { closeDb, db, pool } from "../src/db/index.js";
import { s3 } from "../src/utils/s3.js";
import { adminHeaders, createTestApp } from "./helpers/admin-api.js";

const id = "00000000-0000-4000-8000-000000000001";
const routes: [string, string, unknown?][] = [
  ["GET", "/admin/health"], ["GET", "/users"], ["PATCH", `/users/${id}/approval`, { approved: true }],
  ["GET", "/organisations"], ["GET", `/organisations/${id}/review`],
  ["PATCH", `/organisations/${id}/approval`, { approved: true, certificateIds: [] }],
  ["PATCH", `/organisations/${id}/rejection`, { reason: "Please upload a readable certificate.", certificateIds: [] }],
  ["POST", `/organisations/${id}/notification`, {}],
  ["GET", `/organisations/${id}/certificates/${id}/file`],
  ["GET", "/products"], ["POST", "/products", {}], ["GET", "/products/options"], ["GET", `/products/${id}`],
  ...(["details", "images", "documents"] as const).map((section): [string, string, unknown] => ["PUT", `/products/${id}/${section}`, {}]),
  ["GET", `/products/${id}/images`], ["GET", `/products/${id}/documents`],
  ["PUT", "/product-types/order", { productCategoryId: id, orderedIds: [id] }],
  ["GET", "/careers"], ["POST", "/careers", {}], ["PUT", `/careers/${id}`, {}], ["DELETE", `/careers/${id}`],
  ["GET", "/applications"], ["PATCH", `/applications/${id}/status`, { status: "hired" }],
  ["GET", `/applications/${id}/file`],
  ...["product-categories", "product-types"].flatMap((resource): [string, string, unknown?][] => [
    ["GET", `/${resource}`], ["POST", `/${resource}`, {}], ["GET", `/${resource}/${id}`], ["PUT", `/${resource}/${id}`, {}],
  ]),
  ["POST", "/uploads", { kind: "images", name: "photo.png", mimeType: "image/png", size: 3 }],
  ["POST", "/uploads", { kind: "documents", name: "manual.pdf", mimeType: "application/pdf", size: 3 }],
  ["GET", `/uploads/file?key=products/images/${id}.png`],
];

afterEach(() => mock.restoreAll());
after(() => closeDb());

async function withApi(target: typeof app, work: (base: string) => Promise<void>) {
  const server = target.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await work(`http://127.0.0.1:${address.port}/api/v1`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("every admin API requires a token before accessing the database or storage", async () => {
  let downstreamCalls = 0;
  const blocked = async () => { downstreamCalls++; throw new Error("Unauthorised handler reached"); };
  mock.method(pool, "query", blocked);
  mock.method(db, "transaction", blocked);
  mock.method(s3, "send", blocked);
  await withApi(app, async (base) => {
    for (const [method, path, body] of routes) {
      const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "manual" });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });
  assert.equal(downstreamCalls, 0);
});

test("valid non-admin Cognito users cannot call admin APIs or impersonate an allowlisted email", async () => {
  let downstreamCalls = 0;
  const blocked = async () => { downstreamCalls++; throw new Error("Unauthorised handler reached"); };
  mock.method(pool, "query", blocked);
  mock.method(db, "transaction", blocked);
  mock.method(s3, "send", blocked);
  await withApi(createTestApp(), async (base) => {
    for (const [method, path, body] of routes) {
      for (const [token, expected] of [["test-user-token", 403], ["expired-token", 401]] as const) {
        const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Admin-Email": "admin@example.com" },
          ...(body ? { body: JSON.stringify(body) } : {}), redirect: "manual" });
        assert.equal(response.status, expected, `${method} ${path}, ${token}`);
      }
    }
  });
  assert.equal(downstreamCalls, 0);
});

test("allowlisted admins can use catalog reads and uploads with real authorization middleware", async () => {
  mock.method(pool, "query", async () => ({ rows: [] }));
  await withApi(createTestApp(), async (base) => {
    for (const path of ["/products", "/product-categories", "/product-types", "/users", "/organisations", "/admin/health"]) {
      const response = await fetch(base + path, { headers: adminHeaders });
      assert.equal(response.status, 200, path);
    }
    const response = await fetch(`${base}/uploads`, { method: "POST", headers: { ...adminHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ kind: "images", name: "photo.png", mimeType: "image/png", size: 3 }) });
    assert.equal(response.status, 201);
    assert.ok((await response.json()).uploadUrl);
    const file = await fetch(`${base}/uploads/file?key=products/images/${id}.png`, { headers: adminHeaders, redirect: "manual" });
    assert.equal(file.status, 302);
    assert.match(file.headers.get("location")!, /X-Amz-Signature=/);
    // The general operational probe is distinct from the panel's authenticated probe.
    assert.equal((await fetch(base.replace("/api/v1", "/health"))).status, 200);
  });
});
