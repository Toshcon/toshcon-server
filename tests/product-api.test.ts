import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns } from "drizzle-orm";
import { adminFetch as fetch, createTestApp } from "./helpers/admin-api.js";
import { closeDb, db, pool } from "../src/db/index.js";
import { products, productMedia, productDocuments } from "../src/db/schema/index.js";

const id = "00000000-0000-4000-8000-000000000001";
const app = createTestApp();
const timestamp = "2026-12-02T00:00:00.000Z";
const product = { id, name: "Meter", slug: "meter", zId: "zoho-meter", unitPrice: "100.00", createdAt: timestamp, updatedAt: timestamp };
const image = { id, productId: id, type: "image", link: `products/images/${id}.png`, name: "meter.png", altText: "Meter", sortOrder: 0, createdAt: timestamp };
const document = { id, productId: id, link: `products/documents/${id}.pdf`, name: "Manual", mimeType: "application/pdf", sortOrder: 0, createdAt: timestamp };
const queries: { text: string; values?: unknown[] }[] = [];

function row(table: typeof products | typeof productMedia | typeof productDocuments, values: Record<string, unknown>) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}

function mockDatabase() {
  queries.length = 0;
  mock.method(pool, "query", async (query: { text: string }, values?: unknown[]) => {
    queries.push({ ...query, values });
    if (query.text.startsWith('update "products"')) return { rows: [[timestamp]] };
    if (query.text.includes('from "product_media"')) return { rows: [row(productMedia, image)] };
    if (query.text.includes('from "product_documents"')) return { rows: [row(productDocuments, document)] };
    if (query.text.includes('from "products"')) return { rows: query.text.includes('inner join') ? [[...row(products, product), "Category", "Type"]] : [[id]] };
    return { rows: [] };
  });
  mock.method(db, "transaction", async (callback: (tx: typeof db) => Promise<unknown>) => callback(db));
}

async function withApi(run: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}/api/v1`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("product read endpoints return only the requested section", async () => {
  mockDatabase();
  await withApi(async (base) => {
    for (const section of ["", "/images", "/documents"]) {
      queries.length = 0;
      const response = await fetch(`${base}/products/${id}${section}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      if (!section) {
        assert.equal(body.id, id);
        assert.equal(body.images, undefined);
        assert.equal(queries.length, 1);
      } else {
        assert.equal(body[0].key, section === "/images" ? image.link : document.link);
        const unrelated = section === "/images" ? '"product_documents"' : '"product_media"';
        assert.ok(queries.every((query) => !query.text.includes(unrelated)));
      }
    }
  });
});

test("file saves persist S3 keys and touch only their own collection", async () => {
  mockDatabase();
  await withApi(async (base) => {
    for (const kind of ["images", "documents"]) {
      queries.length = 0;
      const file = kind === "images" ? image : document;
      const response = await fetch(`${base}/products/${id}/${kind}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify([{ key: file.link, name: file.name, displayName: file.name, mimeType: kind === "images" ? "image/png" : document.mimeType }]),
      });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body[kind][0].key, file.link);
      assert.equal(body.updatedAt, timestamp);
      assert.equal(body[kind === "images" ? "documents" : "images"], undefined);
      assert.ok(queries.some((query) => query.text.startsWith("insert") && query.values?.includes(file.link)));
      assert.ok(queries.every((query) => !query.text.includes(kind === "images" ? '"product_documents"' : '"product_media"')));
      if (kind === "images") {
        assert.ok(queries.find((query) => query.text.startsWith("delete"))?.values?.includes("image"));
      }
    }
  });
});

test("category, type and file validation rejects invalid requests before database access", async () => {
  mockDatabase();
  await withApi(async (base) => {
    const classification = { name: "Meter", slug: "meter", description: null, bannerImage: null, sortOrder: 0, isActive: true };
    for (const [path, method, body] of [
      ["/product-categories", "POST", { ...classification, types: [classification] }],
      ["/product-types", "POST", { ...classification, productCategoryId: id, name: " ab " }],
      [`/product-types/${id}`, "PUT", { ...classification, productCategoryId: id, name: 123 }],
      [`/products/${id}/images`, "PUT", [{ key: document.link, name: "manual.pdf", displayName: "Manual", mimeType: "application/pdf" }]],
    ] as const) {
      const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert.equal(response.status, 400);
    }
    assert.equal(queries.length, 0);
  });
});

test("route failures reach shared middleware with safe JSON responses", async () => {
  mock.method(pool, "query", async () => { throw new Error("private database details"); });
  await withApi(async (base) => {
    for (const path of ["/products", "/product-categories", "/product-types"]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 500);
      const body = await response.json();
      assert.equal(typeof body.message, "string");
      assert.doesNotMatch(body.message, /private database details/);
    }
    const response = await fetch(`${base}/products`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{bad" });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { message: "Invalid JSON body." });
  });
});
