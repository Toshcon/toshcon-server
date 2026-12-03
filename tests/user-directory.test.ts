import assert from "node:assert/strict";
import { after, afterEach, mock, test } from "node:test";
import { once } from "node:events";
import express from "express";
import cors from "cors";
import { getTableColumns } from "drizzle-orm";
import { env } from "../src/env.js";
import { closeDb, pool } from "../src/db/index.js";
import { Organisation, users } from "../src/db/schema/index.js";
import { listUsers } from "../src/api/v1/modules/users/user.service.js";
import { createUserRouter } from "../src/api/v1/modules/users/user.route.js";
import { createOrganisationRouter } from "../src/api/v1/modules/organisations/organisation.route.js";
import { createCognitoAuth } from "../src/middlewares/cognito-auth.js";
import { createAdminAuth } from "../src/middlewares/admin-auth.js";
import { errorHandler } from "../src/middlewares/index.js";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  userType: "dealer", otherUserType: null, name: "Test user",
  email: "user@example.com", mobileNumber: null,
  isEmailVerified: true, isMobileNumberVerified: false,
  isAccountVerified: false, totalLoyaltyPoints: 10, isActive: true,
  organisationId: "00000000-0000-4000-8000-000000000002",
  organisationRole: "admin", createdAt: "2026-11-30 10:00:00+00", updatedAt: "2026-11-30 10:00:00+00",
};
const organisation = {
  id: user.organisationId, name: "Test organisation", gstNumber: null,
  email: null, phone: null, address: null, state: null, city: null,
  pincode: null, country: null, isVerified: false, isActive: true,
  createdAt: user.createdAt, updatedAt: user.updatedAt,
};
const userKeys = Object.keys(getTableColumns(users)).filter((key) => key !== "authClientId");
const organisationKeys = Object.keys(getTableColumns(Organisation));
function joinedRow(linked: boolean) {
  const record = linked ? user : { ...user, organisationId: null, organisationRole: null };
  return [
    ...userKeys.map((key) => record[key as keyof typeof record]),
    ...organisationKeys.map((key) => linked ? organisation[key as keyof typeof organisation] : null),
  ];
}

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("user query preserves unlinked users and excludes authentication identifiers", async () => {
  const query = listUsers().toSQL();
  assert.match(query.sql, /left join "organisation"/);
  assert.doesNotMatch(query.sql, /auth0_client_id/);
  mock.method(pool, "query", async () => ({ rows: [joinedRow(true), joinedRow(false)] }));
  const result = await listUsers();
  assert.equal(result[0]?.organisation?.name, organisation.name);
  assert.equal(result[0]?.isAccountVerified, false);
  assert.equal(result[1]?.organisation, null);
  assert.equal(result[1]?.organisationId, null);
  assert.equal(result[0]?.createdAt.toISOString(), "2026-11-30T10:00:00.000Z");
  assert.ok(result.every((record) => !("authClientId" in record)));
});

test("API returns user/organisation JSON, empty lists, CORS and safe errors", async () => {
  let mode: "records" | "empty" | "error" = "records";
  mock.method(pool, "query", async (query: { text: string }) => {
    if (mode === "error") throw new Error("private database connection details");
    if (mode === "empty") return { rows: [] };
    return { rows: query.text.includes('left join "organisation"')
      ? [joinedRow(true), joinedRow(false)]
      : [organisationKeys.map((key) => organisation[key as keyof typeof organisation])] };
  });
  const target = express();
  target.use(cors({ origin: env.ADMIN_ORIGIN }));
  const auth = createCognitoAuth(async () => ({ sub: "admin", email: "admin@example.com", name: "Admin", emailVerified: true }));
  const admin = createAdminAuth(["admin@example.com"]);
  target.use("/api/v1/users", createUserRouter(auth, admin));
  target.use("/api/v1/organisations", createOrganisationRouter(auth, admin));
  target.use(errorHandler);
  const server = target.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const headers = { Origin: env.ADMIN_ORIGIN, Authorization: "Bearer admin-token" };
    const response = await fetch(`${base}/api/v1/users`, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), env.ADMIN_ORIGIN);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].organisation.name, organisation.name);
    assert.equal(body.data[1].organisation, null);
    assert.equal(body.data[0].createdAt, "2026-11-30T10:00:00.000Z");
    assert.ok(!JSON.stringify(body).includes("authClientId"));
    const orgResponse = await fetch(`${base}/api/v1/organisations`, { headers });
    assert.equal(orgResponse.status, 200);
    assert.equal((await orgResponse.json()).data[0].name, organisation.name);
    mode = "empty";
    for (const path of ["users", "organisations"]) {
      assert.deepEqual(await (await fetch(`${base}/api/v1/${path}`, { headers })).json(), { data: [] });
    }
    mode = "error";
    const failure = await fetch(`${base}/api/v1/users`, { headers });
    assert.equal(failure.status, 500);
    assert.deepEqual(await failure.json(), { message: "Unable to load records. Please try again." });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
