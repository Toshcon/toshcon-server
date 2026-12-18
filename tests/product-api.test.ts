import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { adminFetch as fetch, createTestApp } from "./helpers/admin-api.js";
import { closeDb, db, pool } from "../src/db/index.js";
import { products, productMedia, productDocuments, productCategories, productTypes } from "../src/db/schema/index.js";

const id = "00000000-0000-4000-8000-000000000001";
const app = createTestApp();
const timestamp = "2026-12-02T00:00:00.000Z";
const product = { id, name: "Meter", slug: "meter", zId: "zoho-meter", unitPrice: "100.00", createdAt: timestamp, updatedAt: timestamp };
const image = { id, productId: id, type: "image", link: `products/images/${id}.png`, name: "meter.png", altText: "Meter", sortOrder: 0, createdAt: timestamp };
const document = { id, productId: id, link: `products/documents/${id}.pdf`, name: "Manual", mimeType: "application/pdf", sortOrder: 0, createdAt: timestamp };
const queries: { text: string; values?: unknown[] }[] = [];

function row(table: Table, values: Record<string, unknown>) {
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

test("saves SEO to the product columns and reads it back through product details", async () => {
  const schema = { "@type": "Product", name: "Meter" };
  const seo = { metaTitle: "Meter", metaDescription: "Digital meter", keywords: "meter", metaTags: " ", metaSchema: JSON.stringify(schema) };
  let stored: Record<string, unknown> = {};
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    if (query.text.startsWith('update "products"')) {
      const fields = query.text.match(/"\w+" = \$\d+/g) ?? [];
      assert.deepEqual(fields.map((field) => field.split(" ")[0]), [
        '"meta_title"', '"meta_description"', '"keywords"', '"meta_tags"', '"meta_schema"', '"updated_at"', '"id"',
      ]);
      assert.equal(values.at(-1), id);
      const [metaTitle, metaDescription, keywords, metaTags, metaSchema] = values;
      stored = { metaTitle, metaDescription, keywords, metaTags, metaSchema: JSON.parse(String(metaSchema)) };
      return { rows: [[timestamp]] };
    }
    return { rows: [[...row(products, { ...product, ...stored }), "Category", "Type"]] };
  });
  await withApi(async (base) => {
    const url = `${base}/products/${id}`;
    const save = (metaSchema: string) => fetch(`${url}/seo`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...seo, metaSchema }),
    });
    assert.equal((await save("{")).status, 400);
    assert.deepEqual(stored, {});
    assert.equal((await save(seo.metaSchema)).status, 200);
    const loaded = await (await fetch(url)).json();
    assert.equal(loaded.metaTitle, seo.metaTitle);
    assert.equal(loaded.metaDescription, seo.metaDescription);
    assert.equal(loaded.keywords, seo.keywords);
    assert.equal(loaded.metaTags, null);
    assert.deepEqual(loaded.metaSchema, schema);
    const cleared = await fetch(`${url}/seo`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ metaTitle: "", metaDescription: null, keywords: "", metaTags: null, metaSchema: null }),
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual(stored, { metaTitle: null, metaDescription: null, keywords: null, metaTags: null, metaSchema: null });
  });
});

test("catalog reads return categories, all types per category, and matching product options", async () => {
  const otherId = "00000000-0000-4000-8000-000000000002";
  const secondTypeId = "00000000-0000-4000-8000-000000000003";
  const classification = { description: null, bannerImage: null, sortOrder: 0, isActive: true, createdAt: timestamp, updatedAt: timestamp };
  const categories = [
    { ...classification, id, name: "Meters", slug: "meters" },
    { ...classification, id: otherId, name: "Sensors", slug: "sensors" },
  ];
  const types = [
    { ...classification, id, productCategoryId: id, name: "Digital meter", slug: "digital-meter" },
    { ...classification, id: secondTypeId, productCategoryId: id, name: "Analog meter", slug: "analog-meter" },
    { ...classification, id: otherId, productCategoryId: otherId, name: "Temperature sensor", slug: "temperature-sensor" },
  ];
  queries.length = 0;
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries.push({ ...query, values });
    if (query.text.includes('from "product_categories"')) {
      const selected = values.length ? categories.filter((category) => values.includes(category.id)) : categories;
      return { rows: selected.map((category) => query.text.startsWith('select "id", "name" from') ? [category.id, category.name] : row(productCategories, category)) };
    }
    if (query.text.includes('from "product_types"')) {
      const selected = query.text.includes('where "product_types"."product_category_id"') ? types.filter((type) => values.includes(type.productCategoryId))
        : values.length ? types.filter((type) => values.includes(type.id)) : types;
      return { rows: selected.map((type) => query.text.startsWith('select "id", "name", "product_category_id" from') ? [type.id, type.name, type.productCategoryId]
        : query.text.includes("inner join") ? [...row(productTypes, type), categories.find((category) => category.id === type.productCategoryId)!.name] : row(productTypes, type)) };
    }
    if (query.text.includes('from "products"')) return { rows: [[...row(products, { ...product, productCategoryId: id, productTypeId: id }), "Meters", "Digital meter"]] };
    throw new Error("Unexpected catalog query");
  });
  await withApi(async (base) => {
    async function read(path: string) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("cache-control"), "no-store", path);
      return response.json();
    }
    assert.equal((await read("/products"))[0].categoryName, "Meters");
    assert.equal((await read("/product-categories")).length, 2);
    assert.equal((await read(`/product-categories/${id}`)).id, id);
    assert.equal((await read("/product-types")).length, 3);
    assert.equal((await read(`/product-types/${secondTypeId}`)).name, "Analog meter");
    const scoped = await read(`/product-types?categoryId=${id}`);
    assert.deepEqual(scoped.map((type: { id: string }) => type.id), [id, secondTypeId]);
    assert.ok(scoped.every((type: { productCategoryId: string }) => type.productCategoryId === id));
    const other = await read(`/product-types?categoryId=${otherId}`);
    assert.deepEqual(other.map((type: { id: string }) => type.id), [otherId]);
    const options = await read("/products/options");
    assert.deepEqual(options.categories, categories.map(({ id, name }) => ({ id, name })));
    assert.deepEqual(options.types, types.map(({ id, name, productCategoryId }) => ({ id, name, productCategoryId })));

    queries.length = 0;
    for (const path of ["/products/invalid", "/product-categories/invalid", "/product-types/invalid", "/product-types?categoryId=invalid"]) {
      assert.equal((await fetch(base + path)).status, 400, path);
    }
    assert.equal(queries.length, 0);
  });
});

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

test("product creation and editing save Zoho IDs and specifications, including removing all pairs", async () => {
  const details = {
    ...product, sku: null, description: null, stockQuantity: 5,
    productCategoryId: id, productTypeId: id, bannerImage: null, isActive: true,
    dealerPrice: null, gstRate: null, productGroup: null, productCode: null, hsnCode: null,
  };
  let specification: unknown = null;
  let youtubeUrl: string | null = null;
  let zId = product.zId;
  queries.length = 0;
  mock.method(pool, "query", async (query: { text: string }, values: unknown[] = []) => {
    queries.push({ ...query, values });
    if (query.text.includes('from "product_types"')) return { rows: [[id]] };
    if (query.text.startsWith('insert into "products"') || query.text.startsWith('update "products"')) {
      assert.match(query.text, /"z_id"/);
      const zohoId = values.find((value) => typeof value === "string" && value.startsWith("zoho-"));
      assert.equal(typeof zohoId, "string", "Zoho ID must reach the database write");
      zId = zohoId as string;
      assert.match(query.text, /"specification"/);
      const json = values.find((value) => typeof value === "string" && value.startsWith("["));
      assert.equal(typeof json, "string", "Specifications must reach the database write");
      specification = JSON.parse(json as string);
      assert.match(query.text, /"youtube_url"/);
      const videoUrl = values.find((value) => typeof value === "string" && value.includes("youtu"));
      youtubeUrl = (videoUrl as string | undefined) ?? null;
      return { rows: [[id]] };
    }
    if (query.text.includes('from "products"')) return { rows: [[...row(products, { ...details, zId, specification, youtubeUrl }), "Category", "Type"]] };
    throw new Error("Unexpected specification query");
  });
  mock.method(db, "transaction", async (callback: (tx: typeof db) => Promise<unknown>) => callback(db));
  await withApi(async (base) => {
    for (const [method, path, pairs, videoUrl] of [
      ["POST", "/products", [{ key: "Voltage", value: "230 V" }, { key: "Material", value: "Steel" }], "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
      ["PUT", `/products/${id}/details`, [{ key: "Voltage", value: "110 V" }], "https://youtu.be/dQw4w9WgXcQ"],
      ["PUT", `/products/${id}/details`, [], null],
    ] as const) {
      const expectedZohoId = method === "POST" ? "zoho-created" : "zoho-updated";
      const response = await fetch(base + path, {
        method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...details, zId: expectedZohoId, specification: pairs, youtubeUrl: videoUrl }),
      });
      assert.equal(response.status, method === "POST" ? 201 : 200);
      const saved = await response.json();
      assert.equal(saved.zId, expectedZohoId);
      assert.deepEqual(saved.specification, pairs);
      assert.equal(saved.youtubeUrl, videoUrl);
      const reloaded = await fetch(`${base}/products/${id}`);
      assert.equal(reloaded.status, 200);
      const body = await reloaded.json();
      assert.equal(body.zId, expectedZohoId);
      assert.deepEqual(body.specification, pairs);
      assert.equal(body.youtubeUrl, videoUrl);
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
    for (const path of ["/products", "/products/options", `/products/${id}`, `/products/${id}/images`, `/products/${id}/documents`, "/product-categories", `/product-categories/${id}`, "/product-types", `/product-types/${id}`, `/product-types?categoryId=${id}`]) {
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
