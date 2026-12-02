import assert from "node:assert/strict";
import { test } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { errorHandler } from "../src/middlewares/index.js";
import { HttpError } from "../src/utils/http-error.js";

function handle(error: unknown, url = "/api/v1/users") {
  let status = 0;
  let body: unknown;
  const response = {
    headersSent: false,
    status(value: number) { status = value; return this; },
    json(value: unknown) { body = value; },
  } as Response;
  errorHandler(error, { originalUrl: url } as Request, response, () => assert.fail("Unexpected forwarding"));
  return { status, body };
}

test("shared middleware preserves explicit HTTP and Zod validation errors", () => {
  assert.deepEqual(handle(new HttpError(502, "Could not prepare the upload. Please try again.")), {
    status: 502, body: { message: "Could not prepare the upload. Please try again." },
  });
  const parsed = z.string().min(3, "Use at least three characters.").safeParse("ab");
  assert.equal(parsed.success, false);
  assert.deepEqual(handle(parsed.error), { status: 400, body: { message: "Use at least three characters." } });
});

test("shared middleware preserves catalog duplicate and foreign key responses", () => {
  for (const [resource, message] of [
    ["products", "A product already uses this Zoho ID, SKU, or slug."],
    ["product-categories", "A category already uses this slug."],
    ["product-types", "A product type in this category already uses this slug."],
  ]) {
    assert.deepEqual(handle({ cause: { code: "23505" } }, `/api/v1/${resource}?filter=active`), { status: 409, body: { message } });
  }
  assert.equal(handle({ code: "23503" }, "/api/v1/products").status, 400);
  assert.deepEqual(handle({ cause: { code: "23503", constraint: "products_type_category_fk" } }, "/api/v1/product-types/type-id"), {
    status: 409, body: { message: "This product type is used by products and cannot be moved to another category." },
  });
  assert.equal(handle({ code: "23503" }, "/api/v1/product-categories").status, 400);
});

test("shared middleware handles parser failures and hides unexpected error details", () => {
  assert.deepEqual(handle({ type: "entity.parse.failed", body: "private request" }), { status: 400, body: { message: "Invalid JSON body." } });
  assert.equal(handle({ type: "entity.too.large" }).status, 413);
  for (const resource of ["users", "products", "product-categories", "product-types", "uploads"]) {
    const result = handle(new Error("private connection and storage details"), `/api/v1/${resource}`);
    assert.equal(result.status, 500);
    assert.doesNotMatch(JSON.stringify(result.body), /private|connection|storage/);
  }
});

test("shared middleware forwards errors when response headers are already sent", () => {
  const error = new Error("stream failed");
  let forwarded: unknown;
  errorHandler(error, {} as Request, { headersSent: true } as Response, ((value: unknown) => { forwarded = value; }) as NextFunction);
  assert.equal(forwarded, error);
});
