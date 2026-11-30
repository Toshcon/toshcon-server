import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { productCategoryCreateSchema, productCategoryWithTypesSchema, productTypeCreateSchema } from "../src/validations/index.js";

const category = { name: "Meters", slug: "meters", description: null, bannerImage: null, sortOrder: 0, isActive: true };

test("categories accept types together and preserve category-only creation", () => {
  assert.deepEqual(productCategoryWithTypesSchema.parse(category).types, []);
  assert.ok(productCategoryWithTypesSchema.safeParse({ ...category, types: [{ ...category, name: "Digital meters", slug: "digital-meters" }] }).success);
  assert.equal(productCategoryWithTypesSchema.safeParse({ ...category, types: [{ ...category, slug: "Bad Slug" }] }).success, false);
  assert.equal(productCategoryWithTypesSchema.safeParse({ ...category, types: [category, { ...category, slug: " meters " }] }).success, false);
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
