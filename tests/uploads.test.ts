import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { app } from "../src/app.js";
import { s3 } from "../src/utils/s3.js";
import { getUploadType, MAX_UPLOAD_SIZE, storageKeySchema } from "../src/validations/index.js";

const server = app.listen(0, "127.0.0.1");
const writes: PutObjectCommand[] = [];
let failUpload = false;
const originalSend = s3.send;
s3.send = (async (command: unknown) => {
  assert.ok(command instanceof PutObjectCommand || command instanceof GetObjectCommand);
  if (failUpload) throw new Error("Storage unavailable");
  if (command instanceof PutObjectCommand) writes.push(command);
  return {};
}) as typeof s3.send;
let baseUrl: string;

before(async () => {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}/api/v1/uploads`;
});

after(async () => {
  s3.send = originalSend;
  server.close();
  await once(server, "close");
});

function upload(kind: string, name: string, type: string, body = new Uint8Array([1, 2, 3])) {
  const form = new FormData();
  form.append("file", new Blob([body], { type }), name);
  return fetch(`${baseUrl}/${kind}`, { method: "POST", body: form });
}

test("uploads images and documents and returns only storage references", async () => {
  for (const [kind, name, type] of [["images", "photo.png", "image/png"], ["documents", "manual.pdf", "application/pdf"]]) {
    const response = await upload(kind!, name!, type!);
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.ok(storageKeySchema.safeParse(body.key).success);
    assert.equal(body.name, name);
    assert.equal(body.mimeType, type);
    assert.equal(body.size, 3);
    assert.equal(body.url, undefined);
    assert.equal(writes.at(-1)?.input.Key, body.key);
    assert.equal(writes.at(-1)?.input.ContentType, type);
    assert.ok(writes.at(-1)?.input.ContentDisposition?.includes(name!));
  }
});

test("rejects empty, oversized, unsupported, and mismatched files before S3", async () => {
  const count = writes.length;
  for (const [kind, name, type, bytes] of [
    ["images", "empty.png", "image/png", new Uint8Array()],
    ["images", "large.png", "image/png", new Uint8Array(MAX_UPLOAD_SIZE + 1)],
    ["images", "manual.pdf", "application/pdf", new Uint8Array([1])],
    ["documents", "bad.exe", "application/octet-stream", new Uint8Array([1])],
    ["images", "fake.png", "text/html", new Uint8Array([1])],
    ["other", "photo.png", "image/png", new Uint8Array([1])],
  ] as const) {
    assert.equal((await upload(kind, name, type, bytes)).status, 400);
  }
  assert.equal(writes.length, count);
});

test("rejects missing files and multiple files", async () => {
  assert.equal((await fetch(`${baseUrl}/images`, { method: "POST" })).status, 400);
  const form = new FormData();
  form.append("file", new Blob(["one"], { type: "image/png" }), "one.png");
  form.append("file", new Blob(["two"], { type: "image/png" }), "two.png");
  assert.equal((await fetch(`${baseUrl}/images`, { method: "POST", body: form })).status, 400);
});

test("storage failures return a useful error without saving a reference", async () => {
  failUpload = true;
  try {
    const response = await upload("images", "photo.png", "image/png");
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.key, undefined);
    assert.match(body.message, /try again/i);
  } finally {
    failUpload = false;
  }
});

test("read redirects use expiring signed URLs and reject URLs or other bucket keys", async () => {
  const key = "products/images/12345678-1234-4234-8234-123456789abc.png";
  const response = await fetch(`${baseUrl}/file?key=${encodeURIComponent(key)}`, { redirect: "manual" });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location")!);
  assert.equal(location.searchParams.get("X-Amz-Expires"), "900");
  assert.equal(response.headers.get("cache-control"), "no-store");
  for (const invalid of ["https://example.com/file.pdf", "other/file.pdf", "products/images/../../secret.txt"]) {
    assert.equal((await fetch(`${baseUrl}/file?key=${encodeURIComponent(invalid)}`)).status, 400);
  }
});

test("file types accept browser fallbacks and uppercase extensions", () => {
  assert.equal(getUploadType("images", "PHOTO.JPG", "image/jpeg")?.contentType, "image/jpeg");
  assert.equal(getUploadType("documents", "data.csv", "application/vnd.ms-excel")?.contentType, "text/csv");
  assert.equal(getUploadType("documents", "manual.docx", "application/octet-stream")?.extension, ".docx");
  assert.equal(getUploadType("images", "image.svg", "image/svg+xml"), null);
});
