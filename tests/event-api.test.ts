import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { adminFetch as fetch, createTestApp } from "./helpers/admin-api.js";
import { closeDb, pool } from "../src/db/index.js";
import { events } from "../src/db/schema/index.js";

const id = "00000000-0000-4000-8000-000000000010";
const timestamp = "2026-12-21T00:00:00.000Z";
const app = createTestApp();

function row(table: Table, values: Record<string, unknown>) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}

async function withApi(run: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}/api/v1`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("events API supports list, create, update, delete, and duplicate slug conflict handling", async () => {
  const stored = {
    id,
    title: "Automation Summit",
    slug: "automation-summit",
    eventDate: timestamp,
    bannerImage: `products/images/${id}.png`,
    content: "<p>Event details</p>",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  mock.method(pool, "query", async (query: { text: string }) => {
    if (query.text.startsWith('update "events"') && query.text.includes('returning "updated_at"')) {
      return { rows: [[timestamp]] };
    }
    if (query.text.startsWith('insert into "events"') || query.text.startsWith('update "events"')) {
      return { rows: [row(events, stored)] };
    }
    if (query.text.startsWith('delete from "events"')) {
      return { rows: [[id]] };
    }
    if (query.text.includes('from "events"')) {
      return { rows: [row(events, stored)] };
    }
    throw new Error(`Unexpected query: ${query.text}`);
  });

  await withApi(async (base) => {
    const listRes = await fetch(`${base}/events`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers.get("cache-control"), "no-store");
    const list = await listRes.json();
    assert.equal(list[0].slug, "automation-summit");

    const payload = {
      title: stored.title,
      slug: stored.slug,
      eventDate: timestamp,
      bannerImage: stored.bannerImage,
      content: stored.content,
    };
    const createRes = await fetch(`${base}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(createRes.status, 201);
    assert.equal((await createRes.json()).id, id);

    const updateRes = await fetch(`${base}/events/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(updateRes.status, 200);
    assert.equal((await updateRes.json()).title, "Automation Summit");

    const seoRes = await fetch(`${base}/events/${id}/seo`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        metaTitle: "Automation Summit | Toshcon",
        metaDescription: "Join us",
        keywords: "automation, expo",
        metaTags: null,
        metaSchema: '{"@type":"Event"}',
      }),
    });
    assert.equal(seoRes.status, 200);
    assert.equal((await seoRes.json()).updatedAt, timestamp);

    const badSeoRes = await fetch(`${base}/events/${id}/seo`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        metaTitle: null,
        metaDescription: null,
        keywords: null,
        metaTags: null,
        metaSchema: "not-json",
      }),
    });
    assert.equal(badSeoRes.status, 400);

    const deleteRes = await fetch(`${base}/events/${id}`, { method: "DELETE" });
    assert.equal(deleteRes.status, 200);
    assert.equal((await deleteRes.json()).id, id);

    const badIdRes = await fetch(`${base}/events/not-a-uuid`, { method: "DELETE" });
    assert.equal(badIdRes.status, 400);
  });

  mock.restoreAll();
  mock.method(pool, "query", async () => {
    const err = Object.assign(new Error("duplicate key"), {
      code: "23505",
      constraint: "events_slug_idx",
    });
    throw err;
  });

  await withApi(async (base) => {
    const duplicateRes = await fetch(`${base}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Automation Summit",
        slug: "automation-summit",
        eventDate: timestamp,
        bannerImage: null,
        content: "<p>Event details</p>",
      }),
    });
    assert.equal(duplicateRes.status, 409);
  });
});
