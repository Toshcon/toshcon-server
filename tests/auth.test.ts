import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import express from "express";
import { getTableColumns } from "drizzle-orm";
import { app } from "../src/app.js";
import { pool, closeDb } from "../src/db/index.js";
import { users, Organisation } from "../src/db/schema/index.js";
import { onboardingSchema, signUpSchema, confirmSignUpSchema } from "../src/validations/index.js";
import { createCognitoAuth } from "../src/middlewares/cognito-auth.js";
import { completeOnboarding } from "../src/api/v1/modules/auth/auth.service.js";
import { secretHash, signUp, type CognitoIdentity } from "../src/utils/cognito.js";
import { env } from "../src/env.js";
import { HttpError } from "../src/utils/http-error.js";

const identity: CognitoIdentity = { sub: "cognito-test-subject", email: "verified@example.com", name: "Verified user", emailVerified: true };
const organisation = { name: "Example organisation", email: "office@example.com", phone: "+91 9000012345", address: "Example address", city: "Delhi", state: "Delhi", pincode: "110001", country: "India" };
const id = "00000000-0000-4000-8000-000000000001";
const orgId = "00000000-0000-4000-8000-000000000002";

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("onboarding accepts all five types and enforces conditional details", () => {
  assert.equal(onboardingSchema.parse({ userType: "normal" }).userType, "normal");
  assert.equal(onboardingSchema.parse({ userType: "other", otherUserType: "  Consultant  " }).otherUserType, "Consultant");
  for (const userType of ["dealer", "oem", "epc"]) {
    assert.equal(onboardingSchema.safeParse({ userType }).success, false);
    assert.equal(onboardingSchema.safeParse({ userType, organisation }).success, true);
  }
  for (const input of [
    { userType: "other", otherUserType: " " },
    { userType: "normal", organisation },
    { userType: "normal", isAccountVerified: true },
    { userType: "normal", organisationRole: "admin" },
    { userType: "normal", email: "attacker@example.com" },
    { userType: "dealer", organisation: { ...organisation, isVerified: true } },
  ]) assert.equal(onboardingSchema.safeParse(input).success, false);
});

test("signup and OTP validate input without accepting identity or verification overrides", () => {
  assert.equal(signUpSchema.safeParse({ name: "Test", email: "test@example.com", password: "short" }).success, false);
  assert.equal(signUpSchema.safeParse({ name: "Test", email: "test@example.com", password: "StrongPass1!", emailVerified: true }).success, false);
  assert.equal(confirmSignUpSchema.safeParse({ email: "test@example.com", code: "123456" }).success, true);
  assert.equal(confirmSignUpSchema.safeParse({ email: "test@example.com", code: "123" }).success, false);
  const expected = createHmac("sha256", "client-secret").update("test@example.comclient-id").digest("base64");
  assert.equal(secretHash("test@example.com", "client-id", "client-secret"), expected);
  assert.equal(secretHash("test@example.com", "client-id"), undefined);
});

test("missing Cognito configuration fails closed with 503", { skip: Boolean(env.COGNITO_CLIENT_ID && env.COGNITO_USER_POOL_ID) }, async () => {
  await assert.rejects(signUp({ name: "Test", email: "test@example.com", password: "StrongPass1!" }),
    (error: unknown) => error instanceof HttpError && error.status === 503);
});

async function withHttp(target: express.Express, callback: (base: string) => Promise<void>) {
  const server = target.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await callback(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("auth routes reject missing tokens, malformed signup and OTP before calling Cognito", async () => {
  await withHttp(app, async (base) => {
    for (const [path, method] of [["me", "GET"], ["onboarding", "POST"]]) {
      const response = await fetch(`${base}/api/v1/auth/${path}`, { method });
      assert.equal(response.status, 401);
    }
    for (const path of ["signup", "confirm", "resend"]) {
      const response = await fetch(`${base}/api/v1/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      assert.equal(response.status, 400);
    }
  });
});

test("authentication middleware trusts only verified identity and rejects bad/expired tokens", async () => {
  const target = express();
  const verify = mock.fn(async (token: string) => {
    if (token !== "valid-token") throw new Error("invalid signature or expired token");
    return identity;
  });
  target.get("/protected", createCognitoAuth(verify), (_request, response) => response.json({ sub: response.locals.identity.sub }));
  target.use(((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    response.status(error instanceof HttpError ? error.status : 500).json({ message: error instanceof Error ? error.message : "Failure" });
  }) as express.ErrorRequestHandler);
  await withHttp(target, async (base) => {
    assert.equal((await fetch(`${base}/protected`)).status, 401);
    assert.equal(verify.mock.callCount(), 0);
    assert.equal((await fetch(`${base}/protected`, { headers: { Authorization: "Bearer expired-token" } })).status, 401);
    assert.deepEqual(await (await fetch(`${base}/protected`, { headers: { Authorization: "Bearer valid-token" } })).json(), { sub: identity.sub });
  });
});

function mockDatabase(options: { existing?: boolean; inactive?: boolean; failUserInsert?: boolean; duplicate?: boolean } = {}) {
  const queries: { text: string; values: unknown[] }[] = [];
  const userColumns = Object.keys(getTableColumns(users)).filter((key) => key !== "authClientId");
  const orgColumns = Object.keys(getTableColumns(Organisation));
  const row = { id, authClientId: identity.sub, name: identity.name, email: identity.email, userType: "dealer", otherUserType: null,
    mobileNumber: null, isEmailVerified: true, isMobileNumberVerified: false, isAccountVerified: false, totalLoyaltyPoints: 0,
    isActive: true, organisationId: orgId, organisationRole: "admin", createdAt: "2026-11-30T10:00:00Z", updatedAt: "2026-11-30T10:00:00Z" };
  const org = { ...organisation, id: orgId, gstNumber: null, isVerified: false, isActive: true, createdAt: row.createdAt, updatedAt: row.updatedAt };
  const connection = {
    async query(query: string | { text: string }, values: unknown[] = []) {
      const text = typeof query === "string" ? query : query.text;
      queries.push({ text, values });
      if (text.startsWith('select "id", "is_active"')) return { rows: options.existing ? [[id, !options.inactive]] : [] };
      if (text.startsWith('insert into "organisation"')) {
        if (options.duplicate) throw Object.assign(new Error("duplicate"), { code: "23505" });
        return { rows: [[orgId]] };
      }
      if (text.startsWith('insert into "users"') && options.failUserInsert) throw new Error("user insert failure");
      return { rows: [] };
    }, release() {},
  };
  mock.method(pool, "connect", async () => connection);
  mock.method(pool, "query", async () => ({ rows: [[
    ...userColumns.map((key) => row[key as keyof typeof row]),
    ...orgColumns.map((key) => org[key as keyof typeof org]),
  ]] }));
  return queries;
}

function insertedValue(query: { text: string; values: unknown[] }, column: string) {
  const match = query.text.match(/insert into "[^"]+" \(([^)]+)\) values \(([^)]+)\)/);
  assert.ok(match, query.text);
  const index = match[1]!.split(",").map((value) => value.trim().replaceAll('"', "")).indexOf(column);
  assert.ok(index >= 0, column);
  const parameter = match[2]!.split(",")[index]!.trim();
  return parameter === "default" ? undefined : query.values[Number(parameter.slice(1)) - 1];
}

test("business onboarding saves organisation and trusted identity atomically without granting verification", async () => {
  const queries = mockDatabase();
  const result = await completeOnboarding(identity, onboardingSchema.parse({ userType: "dealer", organisation }));
  assert.equal(result?.name, identity.name);
  assert.ok(queries.some((query) => query.text.includes("pg_advisory_xact_lock")));
  const orgInsert = queries.findIndex((query) => query.text.startsWith('insert into "organisation"'));
  const userInsert = queries.findIndex((query) => query.text.startsWith('insert into "users"'));
  assert.ok(orgInsert > 0 && userInsert > orgInsert);
  assert.ok(queries[userInsert]?.values.includes(identity.sub));
  assert.ok(queries[userInsert]?.values.includes(identity.email));
  assert.ok(queries[userInsert]?.values.includes(orgId));
  assert.equal(result?.isAccountVerified, false);
  assert.equal(insertedValue(queries[userInsert]!, "is_account_verified"), false);
  assert.equal(insertedValue(queries[orgInsert]!, "is_verified"), false);
  assert.equal(insertedValue(queries[orgInsert]!, "approval_status"), "pending");
  assert.equal(queries.at(-1)?.text, "commit");
});

test("repeated onboarding does not create another user or organisation", async () => {
  const queries = mockDatabase({ existing: true });
  await completeOnboarding(identity, { userType: "dealer", organisation });
  assert.ok(!queries.some((query) => query.text.startsWith("insert")));
});

test("normal and Other onboarding do not create organisations", async () => {
  for (const input of [{ userType: "normal" }, { userType: "other", otherUserType: "Consultant" }] as const) {
    mock.restoreAll();
    const queries = mockDatabase();
    await completeOnboarding(identity, input);
    assert.ok(!queries.some((query) => query.text.startsWith('insert into "organisation"')));
    assert.ok(queries.some((query) => query.text.startsWith('insert into "users"')));
  }
});

test("all non-dealer types are automatically approved during onboarding", async () => {
  for (const input of [{ userType: "normal" }, { userType: "other", otherUserType: "Consultant" },
    { userType: "oem", organisation }, { userType: "epc", organisation }] as const) {
    mock.restoreAll();
    const queries = mockDatabase();
    await completeOnboarding(identity, input);
    const userInsert = queries.find((query) => query.text.startsWith('insert into "users"'))!;
    assert.equal(insertedValue(userInsert, "is_account_verified"), true, input.userType);
    const orgInsert = queries.find((query) => query.text.startsWith('insert into "organisation"'));
    if ("organisation" in input) {
      assert.ok(orgInsert);
      assert.equal(insertedValue(orgInsert, "is_verified"), true);
      assert.equal(insertedValue(orgInsert, "approval_status"), "approved");
    } else assert.equal(orgInsert, undefined);
    assert.equal(queries.at(-1)?.text, "commit");
  }
});

test("failed user creation rolls back the organisation and duplicate organisations return conflict", async () => {
  let queries = mockDatabase({ failUserInsert: true });
  await assert.rejects(completeOnboarding(identity, { userType: "dealer", organisation }));
  assert.equal(queries.at(-1)?.text, "rollback");
  mock.restoreAll();
  queries = mockDatabase({ duplicate: true });
  await assert.rejects(completeOnboarding(identity, { userType: "dealer", organisation }), (error: unknown) => error instanceof HttpError && error.status === 409);
  assert.equal(queries.at(-1)?.text, "rollback");
});

test("inactive accounts cannot repeat onboarding", async () => {
  mockDatabase({ existing: true, inactive: true });
  await assert.rejects(completeOnboarding(identity, { userType: "normal" }), (error: unknown) => error instanceof HttpError && error.status === 403);
});
