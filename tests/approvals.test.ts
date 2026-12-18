import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, beforeEach, mock, test } from "node:test";
import express from "express";
import { getTableColumns } from "drizzle-orm";
import { app } from "../src/app.js";
import { closeDb, pool } from "../src/db/index.js";
import { Organisation, userDocuments, users } from "../src/db/schema/index.js";
import { createAdminAuth } from "../src/middlewares/admin-auth.js";
import { createCognitoAuth } from "../src/middlewares/cognito-auth.js";
import { errorHandler } from "../src/middlewares/index.js";
import { createUserRouter } from "../src/api/v1/modules/users/user.route.js";
import { createOrganisationRouter } from "../src/api/v1/modules/organisations/organisation.route.js";
import { approveUser } from "../src/api/v1/modules/users/user.service.js";
import { approveOrganisation } from "../src/api/v1/modules/organisations/organisation.service.js";
import {
  attachGstCertificate,
  dealerCertificateUrl,
  listDealerCertificates,
} from "../src/api/v1/modules/users/gst.service.js";
import { createUploadUrl, s3 } from "../src/utils/s3.js";
import { createUploadRouter } from "../src/api/v1/modules/uploads/upload.route.js";
import {
  gstCertificateSchema,
  uploadRequestSchema,
} from "../src/validations/index.js";
import type { CognitoIdentity } from "../src/utils/cognito.js";
import { HttpError } from "../src/utils/http-error.js";
import { mailer } from "../src/utils/email.js";

const userId = "00000000-0000-4000-8000-000000000001";
const orgId = "00000000-0000-4000-8000-000000000002";
const documentId = "00000000-0000-4000-8000-000000000003";
const otherId = "00000000-0000-4000-8000-000000000004";
const key = `organisations/${orgId}/gst/${userId}/${documentId}.pdf`;
const identity: CognitoIdentity = {
  sub: "dealer-sub",
  name: "Dealer",
  email: "dealer@example.com",
  emailVerified: true,
};
const now = "2026-12-03 10:00:00+00";
const user: Record<string, unknown> = {
  id: userId,
  userType: "dealer",
  otherUserType: null,
  name: "Dealer",
  email: identity.email,
  mobileNumber: null,
  isEmailVerified: true,
  isMobileNumberVerified: false,
  isAccountVerified: false,
  totalLoyaltyPoints: 0,
  isActive: true,
  organisationId: orgId,
  organisationRole: "admin",
  authClientId: identity.sub,
  createdAt: now,
  updatedAt: now,
};
const organisation: Record<string, unknown> = {
  id: orgId,
  name: "Dealer organisation",
  gstNumber: "GST-number",
  email: null,
  phone: null,
  address: null,
  state: null,
  city: null,
  pincode: null,
  country: null,
  isVerified: true,
  isActive: true,
  createdAt: now,
  updatedAt: now,
};
const document: Record<string, unknown> = {
  id: documentId,
  userId,
  name: "GST.pdf",
  documentType: "gst_certificate",
  link: key,
  isVerified: false,
  verifiedAt: null,
  createdAt: now,
  updatedAt: now,
};
const userKeys = Object.keys(getTableColumns(users));
const orgKeys = Object.keys(getTableColumns(Organisation));
const docKeys = Object.keys(getTableColumns(userDocuments));
const recordValues = (keys: string[], record: Record<string, unknown>) =>
  keys.map((key) => record[key]);
const status = (expected: number) => (error: unknown) =>
  error instanceof HttpError && error.status === expected;

afterEach(() => mock.restoreAll());
beforeEach(() => {
  mock.method(mailer, "isConfigured", () => false);
  mock.method(mailer, "send", async () => ({
    status: "not_configured" as const,
  }));
});
after(() => closeDb());

function database(
  options: {
    user?: Record<string, unknown>;
    organisation?: Record<string, unknown>;
    noUser?: boolean;
    noOrganisation?: boolean;
    noCertificates?: boolean;
    existing?: boolean;
  } = {},
) {
  // Some cases restore all mocks mid-test; keep live mail disabled for every fixture.
  mock.method(mailer, "isConfigured", () => false);
  mock.method(mailer, "send", async () => ({
    status: "not_configured" as const,
  }));
  const person = { ...user, ...options.user };
  const org = { ...organisation, ...options.organisation };
  const queries: { text: string; values: unknown[] }[] = [];
  const query = async (
    input: string | { text: string },
    values: unknown[] = [],
  ) => {
    const text = typeof input === "string" ? input : input.text;
    queries.push({ text, values });
    if (text.includes('left join "organisation"'))
      return {
        rows: options.noUser
          ? []
          : [
              [
                ...recordValues(
                  userKeys.filter((key) => key !== "authClientId"),
                  person,
                ),
                ...recordValues(orgKeys, org),
              ],
            ],
      };
    if (text.includes('from "organisation"'))
      return {
        rows: options.noOrganisation ? [] : [recordValues(orgKeys, org)],
      };
    if (text.includes('from "user_documents" inner join'))
      return {
        rows: options.noCertificates
          ? []
          : [
              [
                documentId,
                document.name,
                key,
                userId,
                person.name,
                false,
                now,
                null,
              ],
            ],
      };
    if (text.includes('from "user_documents"'))
      return {
        rows: options.existing ? [recordValues(docKeys, document)] : [],
      };
    if (text.startsWith('select "id" from "users"'))
      return { rows: person.userType === "dealer" ? [[userId]] : [] };
    if (text.includes('from "users"'))
      return { rows: options.noUser ? [] : [recordValues(userKeys, person)] };
    if (text.startsWith('insert into "user_documents"'))
      return { rows: [recordValues(docKeys, document)] };
    return { rows: [] };
  };
  mock.method(pool, "query", query);
  mock.method(pool, "connect", async () => ({ query, release() {} }));
  return queries;
}

async function withHttp(
  target: express.Express,
  work: (base: string) => Promise<void>,
) {
  const server = target.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await work(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function authenticatedApp(emails = ["ADMIN@example.com"]) {
  const target = express();
  target.use(express.json());
  const auth = createCognitoAuth(async (token) => {
    if (!["admin", "dealer", "unverified"].includes(token))
      throw new Error("Invalid token");
    return {
      ...identity,
      email: token === "admin" ? "admin@example.com" : identity.email,
      emailVerified: token !== "unverified",
    };
  });
  const admin = createAdminAuth(emails);
  target.use("/users", createUserRouter(auth, admin));
  target.use("/organisations", createOrganisationRouter(auth, admin));
  target.use("/uploads", createUploadRouter(auth, admin));
  target.use(errorHandler);
  return target;
}

test("admin directory, review and approval routes reject missing, invalid and non-admin identities", async () => {
  const queries = database();
  await withHttp(authenticatedApp(), async (base) => {
    for (const [path, method] of [
      ["/users", "GET"],
      ["/organisations", "GET"],
      [`/organisations/${orgId}/review`, "GET"],
      [`/users/${userId}/approval`, "PATCH"],
      [`/organisations/${orgId}/approval`, "PATCH"],
      [`/organisations/${orgId}/certificates/${documentId}/file`, "GET"],
    ]) {
      for (const [token, code] of [
        ["", 401],
        ["invalid", 401],
        ["dealer", 403],
        ["unverified", 401],
      ] as const) {
        const response = await fetch(`${base}${path}`, {
          method: method!,
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            "Content-Type": "application/json",
          },
          ...(method === "PATCH"
            ? {
                body: JSON.stringify({
                  approved: true,
                  certificateIds: [documentId],
                }),
              }
            : {}),
        });
        assert.equal(response.status, code, `${path}: ${token}`);
      }
    }
    const response = await fetch(`${base}/organisations/${orgId}/review`, {
      headers: { Authorization: "Bearer admin" },
    });
    assert.equal(response.status, 200);
    const review = (await response.json()).data;
    assert.equal(review.certificates[0].id, documentId);
    assert.equal(review.certificates[0].uploadedBy, "Dealer");
  });
  assert.ok(queries.length > 0);
});

test("an empty admin allowlist fails closed and production routers require a bearer token", async () => {
  await withHttp(authenticatedApp([]), async (base) =>
    assert.equal(
      (
        await fetch(`${base}/users`, {
          headers: { Authorization: "Bearer admin" },
        })
      ).status,
      503,
    ),
  );
  await withHttp(app, async (base) => {
    for (const path of [
      "/api/v1/users",
      "/api/v1/organisations",
      "/api/v1/users/me/gst-certificates",
      "/api/v1/auth/admin-session",
    ]) {
      assert.equal((await fetch(`${base}${path}`)).status, 401);
    }
    assert.equal(
      (
        await fetch(`${base}/api/v1/uploads`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "gst",
            name: "gst.pdf",
            mimeType: "application/pdf",
            size: 3,
          }),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(
          `${base}/api/v1/uploads/file?key=${encodeURIComponent(key)}`,
          { redirect: "manual" },
        )
      ).status,
      401,
    );
  });
});

test("admin approval endpoints validate decisions and persist the reviewed snapshot", async () => {
  const queries = database();
  await withHttp(authenticatedApp(), async (base) => {
    const headers = {
      Authorization: "Bearer admin",
      "Content-Type": "application/json",
    };
    const patch = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
    assert.equal(
      (await patch(`/users/${userId}/approval`, { approved: true })).status,
      200,
    );
    assert.equal(
      (
        await patch(`/organisations/${orgId}/approval`, {
          approved: true,
          certificateIds: [documentId],
        })
      ).status,
      200,
    );
    for (const body of [
      {},
      { approved: "true" },
      { approved: true, isEmailVerified: true },
    ])
      assert.equal(
        (await patch(`/users/${userId}/approval`, body)).status,
        400,
      );
    assert.equal(
      (await patch(`/users/invalid/approval`, { approved: true })).status,
      400,
    );
    assert.equal(
      (await patch(`/organisations/${orgId}/approval`, { approved: true }))
        .status,
      400,
    );
    assert.equal(
      (
        await patch(`/organisations/${orgId}/approval`, {
          approved: true,
          certificateIds: [],
        })
      ).status,
      409,
    );
  });
  assert.ok(queries.some((query) => query.text.startsWith('update "users"')));
  assert.ok(
    queries.some((query) => query.text.startsWith('update "organisation"')),
  );
});

test("user approval changes only account verification and can be returned to pending", async () => {
  const queries = database();
  await approveUser(userId, true);
  await approveUser(userId, false);
  const updates = queries.filter((query) =>
    query.text.startsWith('update "users"'),
  );
  assert.deepEqual(
    updates.map((query) => query.values[0]),
    [true, false],
  );
  assert.ok(
    updates.every(
      (query) =>
        !query.text.includes('"is_email_verified" =') &&
        !query.text.includes('"organisation_id" ='),
    ),
  );
  for (const patch of [{ isActive: false }, { isEmailVerified: false }]) {
    mock.restoreAll();
    const blocked = database({ user: patch });
    await assert.rejects(approveUser(userId, true), status(409));
    assert.equal(blocked.at(-1)?.text, "rollback");
  }
  mock.restoreAll();
  database({ noUser: true });
  await assert.rejects(approveUser(userId, true), status(404));
});

test("manual account approval and return-to-pending are restricted to dealers", async () => {
  for (const userType of ["normal", "oem", "epc", "other"]) {
    mock.restoreAll();
    const queries = database({ user: { userType, isAccountVerified: true } });
    for (const approved of [true, false])
      await assert.rejects(approveUser(userId, approved), status(409));
    assert.ok(
      !queries.some((query) => query.text.startsWith('update "users"')),
    );
  }
});

test("organisation approval requires certificates for dealers and refuses stale review snapshots", async () => {
  let queries = database({ noCertificates: true });
  await assert.rejects(approveOrganisation(orgId, true, []), status(409));
  assert.equal(queries.at(-1)?.text, "rollback");
  mock.restoreAll();
  queries = database();
  for (const ids of [[], [otherId], [otherId, documentId]])
    await assert.rejects(approveOrganisation(orgId, true, ids), status(409));
  assert.ok(!queries.some((query) => query.text.startsWith("update")));
  await approveOrganisation(orgId, true, [documentId]);
  assert.ok(
    queries.some(
      (query) =>
        query.text.includes('from "organisation"') &&
        query.text.endsWith("for update"),
    ),
  );
  const orgUpdate = queries.find((query) =>
    query.text.startsWith('update "organisation"'),
  )!;
  assert.equal(orgUpdate.values[0], true);
  const docUpdate = queries.find((query) =>
    query.text.startsWith('update "user_documents"'),
  )!;
  assert.equal(docUpdate.values[0], true);
  assert.ok(docUpdate.values.includes(documentId));
  await approveOrganisation(orgId, false, []);
  const pending = queries
    .filter((query) => query.text.startsWith('update "user_documents"'))
    .at(-1)!;
  assert.equal(pending.values[0], false);
  assert.equal(pending.values[1], null);
  assert.equal(queries.at(-1)?.text, "commit");
});

test("non-dealer organisations can be reviewed without GST and inactive organisations cannot be approved", async () => {
  database({ user: { userType: "oem" }, noCertificates: true });
  await approveOrganisation(orgId, true, []);
  mock.restoreAll();
  database({ organisation: { isActive: false } });
  await assert.rejects(
    approveOrganisation(orgId, true, [documentId]),
    status(409),
  );
  mock.restoreAll();
  database({ noOrganisation: true });
  await assert.rejects(approveOrganisation(orgId, true, []), status(404));
});

test("GST submission checks ownership, actual S3 metadata and resets organisation approval atomically", async () => {
  const queries = database();
  const storage = mock.method(s3, "send", async () => ({
    ContentLength: 20 * 1024 * 1024,
    ContentType: "application/pdf",
  }));
  await assert.rejects(
    attachGstCertificate(identity, {
      key: key.replace(userId, otherId),
      name: "GST.pdf",
    }),
    status(403),
  );
  assert.equal(storage.mock.callCount(), 0);
  const result = await attachGstCertificate(identity, { key, name: "GST.pdf" });
  assert.equal(result?.id, documentId);
  const insert = queries.find((query) =>
    query.text.startsWith('insert into "user_documents"'),
  )!;
  assert.ok(
    insert.values.includes(userId) &&
      insert.values.includes(key) &&
      insert.values.includes("gst_certificate"),
  );
  assert.match(insert.text, /default/);
  const reset = queries.find((query) =>
    query.text.startsWith('update "organisation"'),
  )!;
  assert.equal(reset.values[0], false);
  assert.ok(reset.values.includes(orgId));
  assert.ok(
    queries.some(
      (query) =>
        query.text.includes('from "organisation"') &&
        query.text.endsWith("for update"),
    ),
  );
  assert.equal(queries.at(-1)?.text, "commit");
});

test("duplicate certificate attachment retries do not create records or reset an existing review", async () => {
  const queries = database({ existing: true });
  mock.method(s3, "send", async () => ({
    ContentLength: 3,
    ContentType: "application/pdf",
  }));
  assert.equal(
    (await attachGstCertificate(identity, { key, name: "GST.pdf" }))?.id,
    documentId,
  );
  assert.ok(
    !queries.some(
      (query) =>
        query.text.startsWith("insert") || query.text.startsWith("update"),
    ),
  );
});

test("GST rejects empty, oversized, mismatched and missing storage objects and non-dealer accounts", async () => {
  for (const metadata of [
    { ContentLength: 0, ContentType: "application/pdf" },
    { ContentLength: 20 * 1024 * 1024 + 1, ContentType: "application/pdf" },
    { ContentLength: 3, ContentType: "image/png" },
    null,
  ]) {
    mock.restoreAll();
    const queries = database();
    mock.method(s3, "send", async () => {
      if (!metadata) throw new Error("Not found");
      return metadata;
    });
    await assert.rejects(
      attachGstCertificate(identity, { key, name: "GST.pdf" }),
      status(400),
    );
    assert.ok(!queries.some((query) => query.text.startsWith("insert")));
  }
  for (const options of [
    { user: { userType: "normal" } },
    { user: { organisationId: null } },
    { organisation: { isActive: false } },
    { user: { isActive: false } },
  ]) {
    mock.restoreAll();
    database(options);
    await assert.rejects(
      attachGstCertificate(identity, { key, name: "GST.pdf" }),
      status(403),
    );
  }
});

test("dealer certificate reads remain scoped to the current user and organisation", async () => {
  const queries = database({ existing: true });
  assert.equal((await listDealerCertificates(identity))[0]?.id, documentId);
  const query = queries.find((query) =>
    query.text.includes('from "user_documents"'),
  )!;
  assert.ok(query.values.includes(userId));
  assert.ok(query.values.includes(`organisations/${orgId}/gst/${userId}/%`));
  await assert.rejects(dealerCertificateUrl(identity, otherId), status(404));
  assert.match(
    await dealerCertificateUrl(identity, documentId),
    /X-Amz-Expires=900/,
  );
});

test("GST signing uses immutable organisation/user-scoped keys and enforces image/PDF limits", async () => {
  const signed = await createUploadUrl(
    "gst",
    ".pdf",
    "application/pdf",
    "GST.pdf",
    3,
    { organisationId: orgId, userId },
  );
  assert.ok(signed.key.startsWith(`organisations/${orgId}/gst/${userId}/`));
  assert.equal(signed.headers["If-None-Match"], "*");
  assert.match(
    new URL(signed.uploadUrl).searchParams.get("X-Amz-SignedHeaders")!,
    /if-none-match/,
  );
  assert.ok(
    gstCertificateSchema.safeParse({ key: signed.key, name: "GST.pdf" })
      .success,
  );
  for (const [name, mimeType, max] of [
    ["GST.PDF", "application/pdf", 20],
    ["GST.png", "image/png", 20],
  ] as const) {
    assert.ok(
      uploadRequestSchema.safeParse({
        kind: "gst",
        name,
        mimeType,
        size: max * 1024 * 1024,
      }).success,
    );
    assert.equal(
      uploadRequestSchema.safeParse({
        kind: "gst",
        name,
        mimeType,
        size: max * 1024 * 1024 + 1,
      }).success,
      false,
    );
  }
  await assert.rejects(
    createUploadUrl("gst", ".pdf", "application/pdf", "GST.pdf", 3),
    /require an owner/,
  );
});

test("dealer signing validates role and type before returning a private presigned URL", async () => {
  database();
  await withHttp(authenticatedApp(), async (base) => {
    const headers = {
      Authorization: "Bearer dealer",
      "Content-Type": "application/json",
    };
    const response = await fetch(`${base}/uploads`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind: "gst",
        name: "GST.pdf",
        mimeType: "application/pdf",
        size: 3,
      }),
    });
    assert.equal(response.status, 201);
    assert.ok(
      (await response.json()).key.startsWith(
        `organisations/${orgId}/gst/${userId}/`,
      ),
    );
    const bad = await fetch(`${base}/uploads`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind: "gst",
        name: "GST.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: 3,
      }),
    });
    assert.equal(bad.status, 400);
  });
});
