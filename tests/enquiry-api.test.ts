import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns } from "drizzle-orm";
import { closeDb, pool } from "../src/db/index.js";
import { enquiries, enquiryItems } from "../src/db/schema/index.js";
import { createTestApp } from "./helpers/admin-api.js";

const id = "00000000-0000-4000-8000-000000000001";
const secondId = "00000000-0000-4000-8000-000000000002";
const userId = "00000000-0000-4000-8000-000000000003";
const requestId = "00000000-0000-4000-8000-000000000004";
const input = { requestId, subject: "Pricing request", message: "Please quote for these products", phone: "+91 12345 67890", items: [{ productId: id, quantity: 2 }, { productId: secondId, quantity: 5 }] };
const createdAt = new Date("2026-12-08T00:00:00.000Z");

function database({ inactiveUser = false, missingUser = false, unavailableProduct = false, itemFailure = false } = {}) {
  const queries: string[] = [];
  const inserts: { sql: string; values: unknown[] }[] = [];
  let persisted = false;
  const query = async (config: string | { text: string }, values: unknown[] = []) => {
    const sql = typeof config === "string" ? config : config.text;
    queries.push(sql);
    if (/^(begin|commit|rollback|savepoint|release)/i.test(sql) || sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (sql.includes('from "users"')) return { rows: missingUser ? [] : [[userId, "Trusted customer", "trusted@example.com", !inactiveUser, "Trusted company"]] };
    if (sql.includes('from "products"')) return { rows: [[id, "Meter", "M-1", !unavailableProduct, "Instruments", "Meters"], [secondId, "Sensor", "S-1", true, "Instruments", "Sensors"]] };
    if (sql.includes('insert into "enquiries"')) { inserts.push({ sql, values }); persisted = true; return { rows: [] }; }
    if (sql.includes('insert into "enquiry_items"')) {
      if (itemFailure) throw new Error("Simulated item insert failure");
      inserts.push({ sql, values }); return { rows: [] };
    }
    if (sql.includes('from "enquiries"')) {
      if (!persisted) return { rows: [] };
      if (!sql.includes('"created_at"')) return { rows: [[requestId, userId]] };
      const row: Record<string, unknown> = { id: requestId, userId, productId: null, name: "Trusted customer", email: "trusted@example.com", phone: input.phone, companyName: "Trusted company", subject: input.subject, message: input.message, status: "new", createdAt, updatedAt: createdAt };
      return { rows: [Object.keys(getTableColumns(enquiries)).map((key) => row[key])] };
    }
    if (sql.includes('from "enquiry_items"')) {
      return { rows: input.items.map((item, index) => {
        const row: Record<string, unknown> = { id: index ? secondId : id, enquiryId: requestId, productId: item.productId, name: index ? "Sensor" : "Meter", sku: index ? "S-1" : "M-1", categoryName: "Instruments", productTypeName: index ? "Sensors" : "Meters", quantity: item.quantity };
        return Object.keys(getTableColumns(enquiryItems)).map((key) => row[key]);
      }) };
    }
    throw new Error("Unexpected enquiry query");
  };
  mock.method(pool, "connect", async () => ({ query, release() {} }));
  mock.method(pool, "query", query);
  return { queries, inserts };
}

async function withApi(run: (base: string) => Promise<void>) {
  const server = createTestApp().listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}/api/v1/enquiries`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}
function send(base: string, body: unknown = input, token = "test-user-token") {
  return fetch(base, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
afterEach(() => mock.restoreAll());
after(() => closeDb());

test("multi-product submission uses trusted customer/product snapshots and retries return one enquiry", async () => {
  const { inserts, queries } = database();
  await withApi(async (base) => {
    for (let retry = 0; retry < 2; retry++) {
      const response = await send(base);
      assert.equal(response.status, 201);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { data: { id: requestId } });
    }
    assert.equal(inserts.length, 2);
    assert.ok(inserts[0].values.includes("Trusted customer"));
    assert.ok(inserts[0].values.includes("trusted@example.com"));
    assert.ok(inserts[1].values.includes("Meter") && inserts[1].values.includes("Sensor"));
    assert.ok(inserts[1].values.includes(2) && inserts[1].values.includes(5));
    assert.equal(queries.filter((sql) => sql === "commit").length, 2);
    const admin = await fetch(base, { headers: { Authorization: "Bearer test-admin-token" } });
    assert.equal(admin.status, 200);
    const { data } = await admin.json();
    assert.equal(data.length, 1);
    assert.equal(data[0].status, "new");
    assert.deepEqual(data[0].products.map((product: { name: string; quantity: number }) => [product.name, product.quantity]), [["Meter", 2], ["Sensor", 5]]);
  });
});

test("enquiries require authentication, deny customer access to admin list and reject invalid or forged submissions", async () => {
  const { queries } = database();
  await withApi(async (base) => {
    assert.equal((await fetch(base)).status, 401);
    assert.equal((await fetch(base, { method: "POST" })).status, 401);
    assert.equal((await fetch(base, { headers: { Authorization: "Bearer test-user-token" } })).status, 403);
    for (const change of [{ items: [] }, { items: [...input.items, input.items[0]] }, { items: [{ productId: id, quantity: 0 }] }, { items: [{ productId: id, quantity: 1.5 }] }, { items: [{ productId: id, quantity: 100001 }] }, { subject: " " }, { message: "" }, { userId }, { status: "closed" }, { name: "Forged customer" }, { items: [{ productId: id, quantity: 1, name: "Forged product" }] }]) {
      assert.equal((await send(base, { ...input, ...change })).status, 400);
    }
    assert.equal(queries.length, 0);
  });
});

test("inactive and incomplete accounts and unavailable products cannot create enquiries", async () => {
  for (const options of [{ inactiveUser: true }, { missingUser: true }, { unavailableProduct: true }]) {
    const { inserts, queries } = database(options);
    await withApi(async (base) => assert.equal((await send(base)).status, options.unavailableProduct ? 409 : 403));
    assert.equal(inserts.length, 0);
    assert.ok(queries.includes("rollback"));
    mock.restoreAll();
  }
});

test("item insertion failure rolls back the entire enquiry instead of confirming a partial request", async () => {
  const { queries } = database({ itemFailure: true });
  await withApi(async (base) => assert.equal((await send(base)).status, 500));
  assert.ok(queries.includes("rollback"));
  assert.ok(!queries.includes("commit"));
});
