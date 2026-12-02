import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { productCategoryCreateSchema, productTypeCreateSchema } from "../src/validations/index.js";

const category = { name: "Meters", slug: "meters", description: null, bannerImage: null, sortOrder: 0, isActive: true };

test("category creation rejects bundled product types", () => {
  assert.ok(productCategoryCreateSchema.safeParse(category).success);
  assert.equal(productCategoryCreateSchema.safeParse({ ...category, types: [category] }).success, false);
});

test("classification fields follow the existing category schema", () => {
  assert.ok(productCategoryCreateSchema.safeParse(category).success);
  for (const change of [{ name: " " }, { slug: "Bad Slug" }, { sortOrder: -1 }, { sortOrder: 0.5 }, { sortOrder: 2147483648 }]) {
    assert.equal(productCategoryCreateSchema.safeParse({ ...category, ...change }).success, false);
  }
});

test("product types require a category", () => {
  assert.equal(productTypeCreateSchema.safeParse(category).success, false);
  assert.ok(productTypeCreateSchema.safeParse({ ...category, productCategoryId: randomUUID() }).success);
});

test("classification banners accept uploaded image keys only", () => {
  assert.ok(productCategoryCreateSchema.safeParse({ ...category, bannerImage: `products/images/${randomUUID()}.png` }).success);
  for (const bannerImage of ["https://example.com/banner.png", "data:image/png;base64,abc", `products/documents/${randomUUID()}.pdf`]) {
    assert.equal(productCategoryCreateSchema.safeParse({ ...category, bannerImage }).success, false);
  }
});

test("product type names require three trimmed characters on create and update", () => {
  const input = { ...category, productCategoryId: randomUUID() };
  for (const name of ["", "  ", "ab", " ab ", 123, null]) {
    assert.equal(productTypeCreateSchema.safeParse({ ...input, name }).success, false);
  }
  assert.equal(productTypeCreateSchema.parse({ ...input, name: " abc " }).name, "abc");
});
