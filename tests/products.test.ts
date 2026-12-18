import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { productCreateSchema, productDetailsSchema, productDocumentsSchema, productImagesSchema } from "../src/validations/index.js";

const details = {
  name: "Test product", slug: "test-product", sku: null, description: null,
  stockQuantity: 5, productCategoryId: randomUUID(), productTypeId: randomUUID(),
  bannerImage: null, isActive: true,
  unitPrice: "125.50", dealerPrice: null, gstRate: null, productGroup: null, productCode: null, hsnCode: null,
};
const file = { key: `products/images/${randomUUID()}.png`, name: "photo.png", displayName: "Photo", mimeType: "image/png" };

test("create and edit accept specification pairs, removal, and older requests without specifications", () => {
  const specification = [{ key: " Voltage ", value: " 230 V " }, { key: "Material", value: "Steel" }];
  for (const [schema, input] of [[productCreateSchema, { ...details, zId: "zoho-item-123" }], [productDetailsSchema, details]] as const) {
    assert.deepEqual(schema.parse({ ...input, specification }).specification, [{ key: "Voltage", value: "230 V" }, { key: "Material", value: "Steel" }]);
    assert.deepEqual(schema.parse({ ...input, specification: [] }).specification, []);
    assert.equal(schema.parse({ ...input, specification: null }).specification, null);
    assert.equal(schema.parse(input).specification, undefined);
    for (const invalid of [[{ key: " ", value: "230 V" }], [{ key: "Voltage", value: " " }], [{ key: "Voltage" }], { Voltage: "230 V" }, [{ key: "Voltage", value: 230 }]]) {
      assert.equal(schema.safeParse({ ...input, specification: invalid }).success, false);
    }
  }
});

test("creation requires a Zoho ID and reuses product detail validation", () => {
  assert.equal(productCreateSchema.safeParse(details).success, false);
  assert.equal(productCreateSchema.safeParse({ ...details, zId: "   " }).success, false);
  assert.ok(productCreateSchema.safeParse({ ...details, zId: "zoho-item-123" }).success);
  assert.equal(productCreateSchema.safeParse({ ...details, zId: "zoho-item-123", unitPrice: "-1" }).success, false);
});

test("validates price precision and database integer limits", () => {
  assert.ok(productDetailsSchema.safeParse(details).success);
  for (const price of ["-1", "1.001", "100000000.00", "NaN"]) {
    assert.equal(productDetailsSchema.safeParse({ ...details, unitPrice: price }).success, false);
  }
  assert.equal(productDetailsSchema.safeParse({ ...details, stockQuantity: 2147483648 }).success, false);
});

test("accepts storage keys and rejects URLs and the wrong file collection", () => {
  assert.ok(productImagesSchema.safeParse([file]).success);
  assert.equal(productImagesSchema.safeParse([{ ...file, key: "https://example.com/photo.png" }]).success, false);
  assert.equal(productDocumentsSchema.safeParse([file]).success, false);
  assert.equal(productDetailsSchema.safeParse({ ...details, bannerImage: "data:image/png;base64,abc" }).success, false);
  assert.ok(productDocumentsSchema.safeParse([{ ...file, key: `products/documents/${randomUUID()}.pdf`, mimeType: "application/pdf" }]).success);
});

test("storage keys reject extensions outside their upload collection", () => {
  assert.equal(productImagesSchema.safeParse([{ ...file, key: `products/images/${randomUUID()}.pdf` }]).success, false);
  assert.equal(productDocumentsSchema.safeParse([{ ...file, key: `products/documents/${randomUUID()}.png` }]).success, false);
  assert.equal(productDetailsSchema.safeParse({ ...details, bannerImage: `products/images/${randomUUID()}.pdf` }).success, false);
});

test("detail updates accept a valid Zoho ID and preserve older requests that omit it", () => {
  assert.equal(productDetailsSchema.parse({ ...details, zId: " replacement-id " }).zId, "replacement-id");
  assert.equal("zId" in productDetailsSchema.parse(details), false);
  for (const zId of ["", "   ", "x".repeat(251), null]) {
    assert.equal(productDetailsSchema.safeParse({ ...details, zId }).success, false);
  }
});

test("create and edit accept optional YouTube URLs, normalize empty values, and reject non-YouTube links", () => {
  for (const [schema, input] of [[productCreateSchema, { ...details, zId: "zoho-item-123" }], [productDetailsSchema, details]] as const) {
    assert.equal(schema.parse(input).youtubeUrl, undefined);
    assert.equal(schema.parse({ ...input, youtubeUrl: null }).youtubeUrl, null);
    assert.equal(schema.parse({ ...input, youtubeUrl: "" }).youtubeUrl, null);
    assert.equal(schema.parse({ ...input, youtubeUrl: "   " }).youtubeUrl, null);
    assert.equal(
      schema.parse({ ...input, youtubeUrl: " https://www.youtube.com/watch?v=dQw4w9WgXcQ " }).youtubeUrl,
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
    assert.equal(
      schema.parse({ ...input, youtubeUrl: "https://youtu.be/dQw4w9WgXcQ" }).youtubeUrl,
      "https://youtu.be/dQw4w9WgXcQ",
    );
    for (const invalid of ["not-a-url", "https://example.com/watch?v=123", "javascript:alert(1)", "ftp://youtube.com/watch?v=123"]) {
      assert.equal(schema.safeParse({ ...input, youtubeUrl: invalid }).success, false);
    }
  }
});
