import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { closeDb, db, pool } from "../src/db/index.js";
import { enquiryAnalyticsQuerySchema } from "../src/validations/index.js";
import { adminHeaders, createTestApp } from "./helpers/admin-api.js";

const id = "00000000-0000-4000-8000-000000000001";
const categoryId = "00000000-0000-4000-8000-000000000002";
const app = createTestApp();
const queries: { text: string; values: unknown[] }[] = [];

afterEach(() => mock.restoreAll());
after(() => closeDb());

function mockDatabase(rows: unknown[][][] = [[], [], [], []]) {
  queries.length = 0;
  mock.method(db, "transaction", async (work: (tx: typeof db) => Promise<unknown>, config: unknown) => {
    assert.deepEqual(config, { isolationLevel: "repeatable read", accessMode: "read only" });
    return work(db);
  });
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries.push({ text: query.text, values });
    return { rows: rows[queries.length - 1] ?? [] };
  });
}

async function withApi(work: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await work(`http://127.0.0.1:${address.port}/api/v1/enquiries/analytics`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("analytics query validation rejects invalid dates, ranges, IDs and unbounded limits", () => {
  for (const input of [
    { from: "2026-02-30" }, { from: "0000-12-01" }, { to: "0001-01-01" },
    { to: "yesterday" }, { from: "2026-12-02", to: "2026-12-01" },
    { from: "2025-01-01", to: "2026-01-02" }, { productId: "invalid" }, { productCategoryId: "invalid" },
    { interval: "year" }, { limit: "0" }, { limit: "51" }, { limit: "1.5" }, { limit: "1e1" },
    { from: ["2026-12-01", "2026-12-02"] }, { unexpected: "value" },
  ]) assert.equal(enquiryAnalyticsQuerySchema.safeParse(input).success, false, JSON.stringify(input));
  const result = enquiryAnalyticsQuerySchema.parse({ to: "2026-12-09" });
  assert.equal(result.from, "2026-11-10");
  assert.equal(result.interval, "day");
  assert.equal(result.limit, 10);
  assert.ok(enquiryAnalyticsQuerySchema.safeParse({ from: "2024-01-01", to: "2024-12-31" }).success);
});

test("default dates follow India midnight and cover exactly 30 calendar days", () => {
  mock.method(Date, "now", () => Date.parse("2026-12-08T18:30:00Z"));
  const { from, to } = enquiryAnalyticsQuerySchema.parse({});
  assert.equal(to, "2026-12-09");
  assert.equal(from, "2026-11-10");
});

test("summary, status counts and charts share parameterized filters and India date boundaries", async () => {
  mockDatabase([
    [["new", "3", "2"], ["resolved", "1", "1"]],
    [["2026-12-01", "3"], ["2026-12-03", "1"]],
    [[id, "Meter", "3"]],
    [[categoryId, "Meters", "3"]],
  ]);
  await withApi(async (base) => {
    const query = new URLSearchParams({ from: "2026-12-01", to: "2026-12-03", productId: id, productCategoryId: categoryId, limit: "5" });
    const response = await fetch(`${base}?${query}`, { headers: adminHeaders });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { data } = await response.json();
    assert.deepEqual(data.summary, { total: 4, productLinked: 3, withoutProductLink: 1 });
    assert.deepEqual(data.byStatus, [
      { status: "new", count: 3 }, { status: "in_progress", count: 0 },
      { status: "resolved", count: 1 }, { status: "closed", count: 0 },
    ]);
    assert.deepEqual(data.trend, [
      { date: "2026-12-01", count: 3 }, { date: "2026-12-02", count: 0 }, { date: "2026-12-03", count: 1 },
    ]);
    assert.deepEqual(data.topProducts, [{ productId: id, name: "Meter", count: 3 }]);
    assert.deepEqual(data.byCategory, [{ categoryId, name: "Meters", count: 3 }]);
    assert.equal(data.filters.timezone, "Asia/Kolkata");
    assert.equal(queries.length, 4);
    for (const query of queries) {
      assert.ok(query.values.includes("2026-12-01"));
      assert.ok(query.values.includes("2026-12-03"));
      assert.ok(query.values.includes("Asia/Kolkata"));
      assert.ok(query.values.includes(id));
      assert.ok(query.values.includes(categoryId));
      assert.ok(!query.text.includes(id));
    }
  });
});

test("empty analytics zero-fill calendar weeks and months across year boundaries", async () => {
  await withApi(async (base) => {
    for (const [interval, expected] of [
      ["week", ["2025-12-29", "2026-01-05"]], ["month", ["2025-12-01", "2026-01-01"]],
    ] as const) {
      mockDatabase();
      const response = await fetch(`${base}?from=2025-12-31&to=2026-01-05&interval=${interval}`, { headers: adminHeaders });
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.deepEqual(data.summary, { total: 0, productLinked: 0, withoutProductLink: 0 });
      assert.deepEqual(data.trend, expected.map((date) => ({ date, count: 0 })));
      assert.ok(data.byStatus.every((row: { count: number }) => row.count === 0));
      assert.deepEqual(data.topProducts, []);
      assert.deepEqual(data.byCategory, []);
      mock.restoreAll();
    }
  });
});

test("invalid analytics queries never access the database", async () => {
  mockDatabase();
  await withApi(async (base) => {
    for (const query of ["from=2026-02-30", "from=2026-12-02&to=2026-12-01", "limit=51", "interval=year", "productId=invalid", "from=2026-12-01&from=2026-12-02"]) {
      const response = await fetch(`${base}?${query}`, { headers: adminHeaders });
      assert.equal(response.status, 400, query);
      assert.equal(typeof (await response.json()).message, "string");
    }
  });
  assert.equal(queries.length, 0);
});

test("trend generation handles leap days and the maximum ISO date", async () => {
  await withApi(async (base) => {
    for (const [from, to, expected] of [
      ["2024-02-28", "2024-03-01", ["2024-02-28", "2024-02-29", "2024-03-01"]],
      ["9999-12-31", "9999-12-31", ["9999-12-31"]],
    ] as const) {
      mockDatabase();
      const response = await fetch(`${base}?from=${from}&to=${to}`, { headers: adminHeaders });
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.deepEqual(data.trend, expected.map((date) => ({ date, count: 0 })));
      mock.restoreAll();
    }
  });
});

test("database failures use the shared safe error response", async () => {
  mock.method(db, "transaction", async () => { throw new Error("private database details"); });
  await withApi(async (base) => {
    const response = await fetch(base, { headers: adminHeaders });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { message: "Unable to load records. Please try again." });
  });
});
