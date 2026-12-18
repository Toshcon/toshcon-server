import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { adminFetch as fetch, createTestApp } from "./helpers/admin-api.js";
import {
  MAX_PDF_UPLOAD_SIZE,
  MAX_UPLOAD_SIZE,
} from "../src/constants/uploads.js";
import { s3 } from "../src/utils/s3.js";
import { getUploadType, storageKeySchema } from "../src/validations/index.js";

const server = createTestApp().listen(0, "127.0.0.1");
const originalSend = s3.send;
let storageRequests = 0;
s3.send = (async () => {
  storageRequests++;
  throw new Error("File bytes must go directly to S3");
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
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

function upload(kind: string, input: Record<string, unknown>) {
  return fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, ...input }),
  });
}

test("issues short-lived direct upload URLs bound to type, size and storage key", async () => {
  for (const [kind, name, mimeType] of [
    ["images", "photo.png", "image/png"],
    ["documents", "manual.pdf", "application/pdf"],
  ]) {
    const response = await upload(kind!, { name, mimeType, size: 3 });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.ok(storageKeySchema.safeParse(body.key).success);
    assert.equal(body.name, name);
    assert.equal(body.mimeType, mimeType);
    assert.equal(body.size, 3);
    assert.equal(body.expiresIn, 300);
    assert.equal(body.headers["Content-Type"], mimeType);
    assert.match(
      body.headers["Content-Disposition"],
      kind === "images" ? /^inline;/ : /^attachment;/,
    );
    const url = new URL(body.uploadUrl);
    assert.equal(url.protocol, "https:");
    assert.ok(url.pathname.endsWith(body.key));
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    const headers = url.searchParams.get("X-Amz-SignedHeaders")!.split(";");
    for (const header of [
      "content-type",
      "content-length",
      "content-disposition",
      "host",
    ])
      assert.ok(headers.includes(header));
    assert.equal(url.searchParams.has("x-amz-checksum-crc32"), false);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(storageRequests, 0);
});

test("rejects invalid metadata, unsafe names, unsupported types and extra fields", async () => {
  const valid = { name: "photo.png", mimeType: "image/png", size: 3 };
  for (const input of [
    {},
    { ...valid, size: 0 },
    { ...valid, size: -1 },
    { ...valid, size: MAX_UPLOAD_SIZE + 1 },
    { ...valid, size: 1.5 },
    { ...valid, size: "3" },
    { ...valid, name: "../photo.png" },
    { ...valid, name: "bad\r\n.png" },
    { ...valid, name: "x".repeat(501) },
    { ...valid, name: "file.svg", mimeType: "image/svg+xml" },
    { ...valid, mimeType: "text/html" },
    { ...valid, key: "chosen-by-client.png" },
    { ...valid, file: "base64-data" },
  ]) {
    const response = await upload("images", input);
    assert.equal(response.status, 400, JSON.stringify(input));
    assert.equal((await response.json()).uploadUrl, undefined);
  }
  assert.equal((await upload("other", valid)).status, 400);
  assert.equal((await upload("documents", valid)).status, 400);
  assert.equal(
    (await upload("images", { ...valid, size: MAX_UPLOAD_SIZE })).status,
    201,
  );
  assert.equal(storageRequests, 0);
});

test("rejects multipart file bodies without processing or forwarding them", async () => {
  const form = new FormData();
  form.append(
    "file",
    new Blob(["file bytes"], { type: "image/png" }),
    "photo.png",
  );
  const response = await fetch(baseUrl, { method: "POST", body: form });
  assert.equal(response.status, 400);
  assert.equal(storageRequests, 0);
});

test("uses one signing endpoint and requires an explicit upload kind", async () => {
  const input = { name: "photo.png", mimeType: "image/png", size: 3 };
  const response = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.equal(response.status, 400);
  for (const kind of ["images", "documents"]) {
    const legacyResponse = await fetch(`${baseUrl}/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    assert.equal(legacyResponse.status, 404);
  }
});

test("allows images and documents up to 20 MB and rejects larger files", async () => {
  for (const [kind, name, mimeType, limit] of [
    ["images", "photo.png", "image/png", MAX_UPLOAD_SIZE],
    ["documents", "manual.PDF", "application/pdf", MAX_PDF_UPLOAD_SIZE],
    [
      "documents",
      "manual.pdf",
      "application/octet-stream",
      MAX_PDF_UPLOAD_SIZE,
    ],
    ["documents", "manual.pdf", "", MAX_PDF_UPLOAD_SIZE],
    [
      "documents",
      "manual.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      MAX_UPLOAD_SIZE,
    ],
  ] as const) {
    const accepted = await upload(kind, { name, mimeType, size: limit });
    assert.equal(accepted.status, 201, `${name}: ${await accepted.text()}`);
    const rejected = await upload(kind, { name, mimeType, size: limit + 1 });
    assert.equal(rejected.status, 400, name);
    const body = await rejected.json();
    assert.equal(body.uploadUrl, undefined);
    assert.match(body.message, new RegExp(`${limit / (1024 * 1024)} MB`));
  }
  assert.equal(
    (
      await upload("documents", {
        name: "manual.pdf",
        mimeType: "image/png",
        size: MAX_PDF_UPLOAD_SIZE,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await upload("images", {
        name: "manual.pdf",
        mimeType: "application/pdf",
        size: 3,
      })
    ).status,
    400,
  );
  assert.equal(storageRequests, 0);
});

test("normalizes browser MIME fallbacks and generates unique keys", async () => {
  const input = { name: "PHOTO.JPG", mimeType: "", size: 3 };
  const first = await (await upload("images", input)).json();
  const second = await (await upload("images", input)).json();
  assert.equal(first.mimeType, "image/jpeg");
  assert.equal(first.headers["Content-Type"], "image/jpeg");
  assert.ok(first.key.endsWith(".jpg"));
  assert.notEqual(first.key, second.key);
});

test("signing failures return a useful error without an upload link", async () => {
  s3.middlewareStack.add(
    () => async () => {
      throw new Error("Signing unavailable");
    },
    { step: "initialize", name: "failUploadSigning" },
  );
  try {
    const response = await upload("images", {
      name: "photo.png",
      mimeType: "image/png",
      size: 3,
    });
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.uploadUrl, undefined);
    assert.match(body.message, /try again/i);
  } finally {
    s3.middlewareStack.remove("failUploadSigning");
  }
});

test("read redirects use expiring signed URLs and reject invalid storage keys", async () => {
  const key = "products/images/12345678-1234-4234-8234-123456789abc.png";
  const response = await fetch(
    `${baseUrl}/file?key=${encodeURIComponent(key)}`,
    { redirect: "manual" },
  );
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location")!);
  assert.equal(location.searchParams.get("X-Amz-Expires"), "900");
  assert.equal(response.headers.get("cache-control"), "no-store");
  for (const invalid of [
    "https://example.com/file.pdf",
    "other/file.pdf",
    "products/images/../../secret.txt",
  ]) {
    assert.equal(
      (await fetch(`${baseUrl}/file?key=${encodeURIComponent(invalid)}`))
        .status,
      400,
    );
  }
});

test("file types accept browser fallbacks and uppercase extensions", () => {
  assert.equal(
    getUploadType("images", "PHOTO.JPG", "image/jpeg")?.contentType,
    "image/jpeg",
  );
  assert.equal(
    getUploadType("documents", "data.csv", "application/vnd.ms-excel")
      ?.contentType,
    "text/csv",
  );
  assert.equal(
    getUploadType("documents", "manual.docx", "application/octet-stream")
      ?.extension,
    ".docx",
  );
  assert.equal(getUploadType("images", "image.svg", "image/svg+xml"), null);
});
