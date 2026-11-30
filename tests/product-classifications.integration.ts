import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { app } from "../src/app.js";
import { db, closeDb } from "../src/db/index.js";
import { productCategories } from "../src/db/schema/index.js";
import { createProductCategory } from "../src/api/v1/modules/product-categories/product-category.service.js";

const server = app.listen(0, "127.0.0.1");
const original = { insert: db.insert, select: db.select, update: db.update, transaction: db.transaction };
const rollback = new Error("Rollback catalog fixtures");
const prefix = `test-${randomUUID()}`;
try {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  await db.transaction(async (tx) => {
    async function request(path: string, expected: number, body?: unknown, method = "POST") {
      const rejected = new Error("Rollback rejected request");
      let result: unknown;
      try {
        return await tx.transaction(async (savepoint) => {
        db.insert = savepoint.insert.bind(savepoint) as typeof db.insert;
        db.select = savepoint.select.bind(savepoint) as typeof db.select;
        db.update = savepoint.update.bind(savepoint) as typeof db.update;
        db.transaction = savepoint.transaction.bind(savepoint) as typeof db.transaction;
        try {
          const response = await fetch(base + path, body === undefined ? {} : {
            method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
          });
          const data = await response.json();
          assert.equal(response.status, expected, JSON.stringify(data));
          result = data;
          if (expected >= 400) throw rejected;
          return data;
        } finally {
          Object.assign(db, original);
        }
        });
      } catch (error) {
        if (error !== rejected) throw error;
        return result as Awaited<ReturnType<Response["json"]>>;
      }
    }
    const input = { name: "Test category", slug: prefix, description: "Test description", bannerImage: `products/images/${randomUUID()}.png`, sortOrder: 3, isActive: true };
    const category = await request("/product-categories", 201, input);
    assert.equal(category.bannerImage, input.bannerImage);
    assert.equal(category.sortOrder, 3);
    const bundled = await request("/product-categories", 201, { ...input, slug: `${prefix}-bundle`, types: [
      { ...input, name: "First type", slug: "first-type", sortOrder: 1 },
      { ...input, name: "Second type", slug: "second-type", sortOrder: 2, isActive: false },
    ] });
    const bundledTypes = await request(`/product-types?categoryId=${bundled.id}`, 200);
    assert.equal(bundledTypes.length, 2);
    assert.ok(bundledTypes.every((type: { productCategoryId: string }) => type.productCategoryId === bundled.id));
    assert.equal(bundledTypes[0].name, "First type");
    assert.equal(bundledTypes[1].isActive, false);
    await request("/product-categories", 400, { ...input, slug: `${prefix}-invalid`, types: [input, input] });
    await tx.transaction(async (savepoint) => {
      db.transaction = savepoint.transaction.bind(savepoint) as typeof db.transaction;
      try {
        await assert.rejects(createProductCategory({ ...input, slug: `${prefix}-atomic`, types: [input, input] }));
        const leftovers = await savepoint.select().from(productCategories).where(eq(productCategories.slug, `${prefix}-atomic`));
        assert.equal(leftovers.length, 0);
      } finally {
        Object.assign(db, original);
      }
    });
    const other = await request("/product-categories", 201, { ...input, slug: `${prefix}-other` });
    await request("/product-categories", 409, input);
    const typeInput = { ...input, productCategoryId: category.id };
    const type = await request("/product-types", 201, typeInput);
    assert.equal(type.productCategoryId, category.id);
    await request("/product-types", 409, typeInput);
    await request("/product-types", 201, { ...typeInput, productCategoryId: other.id });
    await request("/product-types", 400, { ...typeInput, productCategoryId: randomUUID() });
    await request("/product-categories", 400, { ...input, bannerImage: "https://example.com/image.png" });
    const categories = await request("/product-categories", 200);
    assert.ok(categories.some((row: { id: string }) => row.id === category.id));
    const types = await request("/product-types", 200);
    assert.ok(types.some((row: { id: string; categoryName: string }) => row.id === type.id && row.categoryName === input.name));
    const categoryTypes = await request(`/product-types?categoryId=${category.id}`, 200);
    assert.equal(categoryTypes.length, 1);
    assert.ok(categoryTypes.every((row: { productCategoryId: string }) => row.productCategoryId === category.id));
    assert.equal(categoryTypes[0].id, type.id);
    const otherTypes = await request(`/product-types?categoryId=${other.id}`, 200);
    assert.equal(otherTypes.length, 1);
    assert.ok(otherTypes.every((row: { productCategoryId: string }) => row.productCategoryId === other.id));
    await request("/product-types?categoryId=invalid", 400);
    const options = await request("/products/options", 200);
    assert.ok(options.categories.some((row: { id: string }) => row.id === category.id));
    assert.ok(options.types.some((row: { id: string }) => row.id === type.id));
    const product = await request("/products", 201, {
      zId: prefix, name: "Test product", slug: prefix, sku: null, description: null,
      stockQuantity: 0, productCategoryId: category.id, productTypeId: type.id,
      bannerImage: null, isActive: true, unitPrice: "100.00", dealerPrice: null,
      gstRate: null, productGroup: null, productCode: null, hsnCode: null,
    });
    assert.equal(product.product.productCategoryId, category.id);
    assert.equal(product.product.productTypeId, type.id);
    const updatedCategory = { ...input, name: "Renamed category", isActive: false, sortOrder: 8 };
    await request(`/product-categories/${category.id}`, 200, updatedCategory, "PUT");
    const categoryReloaded = await request(`/product-categories/${category.id}`, 200);
    assert.equal(categoryReloaded.name, updatedCategory.name);
    assert.equal(categoryReloaded.isActive, false);
    assert.equal(categoryReloaded.sortOrder, 8);
    await request(`/product-categories/${other.id}`, 409, updatedCategory, "PUT");
    const updatedType = { ...typeInput, name: "Renamed type", sortOrder: 6 };
    await request(`/product-types/${type.id}`, 200, updatedType, "PUT");
    const typeReloaded = await request(`/product-types/${type.id}`, 200);
    assert.equal(typeReloaded.name, updatedType.name);
    assert.equal(typeReloaded.sortOrder, 6);
    await request(`/product-types/${type.id}`, 409, { ...updatedType, slug: `${prefix}-move`, productCategoryId: other.id }, "PUT");
    assert.equal((await request(`/product-types/${type.id}`, 200)).productCategoryId, category.id);
    await request(`/product-categories/${randomUUID()}`, 404);
    await request(`/product-types/${randomUUID()}`, 404, updatedType, "PUT");
    await request("/product-categories/invalid", 400);
    const updatedOptions = await request("/products/options", 200);
    assert.ok(updatedOptions.categories.some((row: { id: string; name: string }) => row.id === category.id && row.name === updatedCategory.name));
    assert.ok(updatedOptions.types.some((row: { id: string; name: string }) => row.id === type.id && row.name === updatedType.name));
    console.log("PASS: category-scoped types, category/type create and edit, duplicate handling, product FK protection, and product options");
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) {
    console.error("Catalog integration failed:", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  } else console.log("PASS: all catalog and product test records rolled back");
} finally {
  Object.assign(db, original);
  server.close();
  await once(server, "close");
  await closeDb();
}
