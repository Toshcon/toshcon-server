import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { createTestApp } from "./helpers/admin-api.js";
import { closeDb, pool } from "../src/db/index.js";
import { products, productMedia, productDocuments } from "../src/db/schema/index.js";

const id = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const imageKey = `products/images/${id}.png`;
const inlineKey = `products/images/${otherId}.png`;
const documentKey = `products/documents/${id}.pdf`;
const timestamp = "2026-12-08T00:00:00.000Z";
const product = {
  id, zId: "zoho-meter", name: "Digital meter", slug: "digital-meter", sku: "DM-01",
  productCategoryId: id, productTypeId: otherId, productGroup: "Meters", productCode: "DM",
  hsnCode: "9028", gstRate: "18.00", unitPrice: "1250.00", dealerPrice: "1000.00",
  specification: [{ key: "Voltage", value: "230 V" }], stockQuantity: 5,
  bannerImage: imageKey, isActive: true, createdAt: timestamp, updatedAt: timestamp,
  description: `<h2>Meter</h2><p onclick="bad()">Description</p><script>bad()</script><img data-storage-key="${inlineKey}" src="expired">`,
};

function row(table: Table, values: Record<string, unknown>) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}
function database() {
  const queries: string[] = [];
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries.push(query.text);
    if (query.text.includes('from "product_media"')) return { rows: [row(productMedia, { id, productId: id, type: "image", link: imageKey, name: "meter.png", altText: "Digital meter", sortOrder: 0, createdAt: timestamp, updatedAt: timestamp })] };
    if (query.text.includes('from "product_documents"')) return { rows: [row(productDocuments, { id, productId: id, link: documentKey, name: "Manual", mimeType: "application/pdf", sortOrder: 0, createdAt: timestamp, updatedAt: timestamp })] };
    if (query.text.includes('from "products"')) return { rows: values.includes("missing") ? [] : [[...row(products, product), "Instruments", "Digital meters"]] };
    throw new Error("Unexpected catalog query");
  });
  return queries;
}
async function withApi(run: (base: string) => Promise<void>) {
  const server = createTestApp().listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}/api/v1`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}
function read(base: string, path: string, method = "GET") {
  return fetch(base + path, { method, headers: { Authorization: "Bearer test-user-token" } });
}
afterEach(() => mock.restoreAll());
after(() => closeDb());

test("customers read all product fields and slug details without admin privileges", async () => {
  database();
  await withApi(async (base) => {
    const response = await read(base, "/catalog/products");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const [item] = await response.json();
    assert.equal(item.unitPrice, "1250.00");
    assert.equal(item.dealerPrice, "1000.00");
    assert.equal(item.categoryName, "Instruments");
    assert.deepEqual(item.specification, product.specification);
    assert.doesNotMatch(item.description, /onclick|<script|expired|api\/admin/);
    assert.ok(item.description.includes(`/api/catalog/products/${id}/file?`));
    assert.doesNotMatch(item.descriptionText, /<[^>]+>|bad\(\)/);
    const detail = await read(base, "/catalog/products/digital-meter");
    assert.equal(detail.status, 200);
    const body = await detail.json();
    assert.equal(body.images[0].key, imageKey);
    assert.equal(body.documents[0].key, documentKey);
    assert.equal(body.slug, product.slug);
    assert.equal((await read(base, "/catalog/products/missing")).status, 404);
  });
});

test("catalog stays authenticated and read-only and preserves admin route protections", async () => {
  const queries = database();
  await withApi(async (base) => {
    assert.equal((await fetch(base + "/catalog/products")).status, 401);
    assert.equal((await read(base, "/products")).status, 403);
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await read(base, "/catalog/products", method)).status, 404);
    assert.equal((await read(base, "/catalog/products/bad_slug")).status, 400);
    assert.equal((await read(base, `/catalog/products/invalid/file?key=${encodeURIComponent(imageKey)}`)).status, 400);
    assert.equal(queries.length, 0);
  });
});

test("file links allow attached banners, description images and documents and deny unrelated keys", async () => {
  database();
  await withApi(async (base) => {
    for (const key of [imageKey, inlineKey, documentKey]) {
      const response = await read(base, `/catalog/products/${id}/file?key=${encodeURIComponent(key)}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const { url } = await response.json();
      assert.equal(new URL(url).protocol, "https:");
      assert.ok(new URL(url).pathname.endsWith(key));
    }
    const unrelatedKey = `products/documents/${otherId}.pdf`;
    assert.equal((await read(base, `/catalog/products/${id}/file?key=${encodeURIComponent(unrelatedKey)}`)).status, 404);
    for (const key of ["../secret", `organisations/${id}/gst/${id}.pdf`]) assert.equal((await read(base, `/catalog/products/${id}/file?key=${encodeURIComponent(key)}`)).status, 400);
  });
});
