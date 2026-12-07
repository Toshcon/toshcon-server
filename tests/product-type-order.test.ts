import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns } from "drizzle-orm";
import { closeDb, pool } from "../src/db/index.js";
import { productTypes } from "../src/db/schema/index.js";
import { adminFetch, createTestApp } from "./helpers/admin-api.js";

const categoryId = "00000000-0000-4000-8000-000000000001";
const firstId = "00000000-0000-4000-8000-000000000002";
const secondId = "00000000-0000-4000-8000-000000000003";
const foreignId = "00000000-0000-4000-8000-000000000004";
const app = createTestApp();
afterEach(() => mock.restoreAll());
after(() => closeDb());

async function withApi(run: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}/api/v1`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

function fixture({ missingCategory = false, failUpdate = false } = {}) {
  const common = { slug: "type", description: null, bannerImage: null, isActive: true, createdAt: "2026-12-07T00:00:00.000Z", updatedAt: "2026-12-07T00:00:00.000Z" };
  let types = [
    { ...common, id: firstId, name: "First meter", productCategoryId: categoryId, sortOrder: 8 },
    { ...common, id: secondId, name: "Second meter", productCategoryId: categoryId, sortOrder: 8 },
    { ...common, id: foreignId, name: "Other category type", productCategoryId: foreignId, sortOrder: 5 },
  ];
  let snapshot = structuredClone(types);
  const queries: { text: string; values: unknown[] }[] = [];
  const record = (type: typeof types[number]) => Object.keys(getTableColumns(productTypes)).map((key) => type[key as keyof typeof type]);
  async function query(input: string | { text: string }, values: unknown[] = []) {
    const text = typeof input === "string" ? input : input.text;
    queries.push({ text, values });
    if (text === "begin") snapshot = structuredClone(types);
    if (text === "rollback") types = snapshot;
    if (text.includes('from "product_categories"')) return { rows: missingCategory ? [] : [[categoryId]] };
    if (text.includes('from "product_types"')) {
      const selected = types.filter((type) => type.productCategoryId === values[0]);
      return { rows: text.includes("inner join") ? selected.sort((a, b) => a.sortOrder - b.sortOrder).map((type) => [...record(type), "Meters"]) : selected.map((type) => [type.id]) };
    }
    if (text.startsWith('update "product_types"')) {
      for (const type of types.filter((type) => type.productCategoryId === categoryId)) {
        const index = values.indexOf(type.id);
        assert.ok(index >= 0);
        type.sortOrder = values[index + 1] as number;
      }
      if (failUpdate) throw new Error("Failed database update");
      return { rows: types.filter((type) => type.productCategoryId === categoryId).map(record) };
    }
    return { rows: [] };
  }
  mock.method(pool, "query", query);
  mock.method(pool, "connect", async () => ({ query, release() {} }));
  return { queries, types: () => types };
}

const reorder = (base: string, orderedIds: unknown, productCategoryId = categoryId) => adminFetch(`${base}/product-types/order`, {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productCategoryId, orderedIds }),
});

test("reordering saves contiguous positions atomically and persists category-scoped read order", async () => {
  const data = fixture();
  await withApi(async (base) => {
    const response = await reorder(base, [secondId, firstId]);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.map((type: { id: string; sortOrder: number }) => [type.id, type.sortOrder]), [[secondId, 0], [firstId, 1]]);
    const reloaded = await (await adminFetch(`${base}/product-types?categoryId=${categoryId}`)).json();
    assert.deepEqual(reloaded.map((type: { id: string }) => type.id), [secondId, firstId]);
    assert.equal(data.types().find((type) => type.id === foreignId)!.sortOrder, 5);
    assert.ok(data.queries.some((query) => query.text === "commit"));
    const writes = data.queries.filter((query) => query.text.startsWith("update"));
    assert.equal(writes.length, 1);
    assert.match(writes[0]!.text, /where "product_types"\."product_category_id" =/);
    assert.doesNotMatch(writes[0]!.text, /"(?:name|slug|product_category_id)" =.*where/);
  });
});

test("duplicate, empty and invalid order payloads fail before accessing the database", async () => {
  const data = fixture();
  await withApi(async (base) => {
    for (const orderedIds of [[firstId, firstId], [], ["invalid"], "invalid"]) assert.equal((await reorder(base, orderedIds)).status, 400);
    assert.equal((await reorder(base, [firstId], "invalid")).status, 400);
    assert.equal(data.queries.length, 0);
  });
});

test("stale or cross-category lists are rejected without changing any positions", async () => {
  const data = fixture();
  await withApi(async (base) => {
    for (const ids of [[firstId], [firstId, foreignId], [firstId, secondId, foreignId]]) assert.equal((await reorder(base, ids)).status, 409);
    assert.ok(data.queries.every((query) => !query.text.startsWith("update")));
    assert.deepEqual(data.types().map((type) => type.sortOrder), [8, 8, 5]);
    assert.equal(data.queries.filter((query) => query.text === "rollback").length, 3);
  });
});

test("missing categories and failed writes roll back cleanly", async () => {
  const missing = fixture({ missingCategory: true });
  await withApi(async (base) => assert.equal((await reorder(base, [secondId, firstId])).status, 404));
  assert.ok(missing.queries.every((query) => !query.text.startsWith("update")));
  mock.restoreAll();
  const failed = fixture({ failUpdate: true });
  await withApi(async (base) => assert.equal((await reorder(base, [secondId, firstId])).status, 500));
  assert.deepEqual(failed.types().map((type) => type.sortOrder), [8, 8, 5]);
  assert.ok(failed.queries.some((query) => query.text === "rollback"));
});
