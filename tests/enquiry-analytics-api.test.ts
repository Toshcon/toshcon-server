import assert from "node:assert/strict";
import { once } from "node:events";
import { after, afterEach, mock, test } from "node:test";
import { closeDb, pool } from "../src/db/index.js";
import { createTestApp, adminHeaders } from "./helpers/admin-api.js";

afterEach(() => mock.restoreAll());
after(() => closeDb());

test("analytics requires admin access, validates filters, and returns uncached aggregates", async () => {
  const queries: { sql: string; values: unknown[] }[] = [];
  mock.method(pool, "query", async (config: { text: string }, values: unknown[]) => {
    queries.push({ sql: config.text, values });
    return { rows: [{ groups: [], products: [] }] };
  });
  const server = createTestApp().listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/v1/enquiries/analytics`;
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: "Bearer test-user-token" } })).status, 403);
    for (const query of ["days=31", "interval=yearly", "days=30&days=90", "asOf=2020-01-01"]) {
      assert.equal((await fetch(`${url}?${query}`, { headers: adminHeaders })).status, 400);
    }
    assert.equal(queries.length, 0);
    for (const days of [30, 60, 90]) for (const interval of ["daily", "weekly", "monthly"]) {
      const response = await fetch(`${url}?days=${days}&interval=${interval}`, { headers: adminHeaders });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const { data } = await response.json();
      assert.equal(data.total, 0);
      assert.equal(data.interval, interval);
      assert.equal(data.timezone, "Asia/Kolkata");
      assert.ok(data.trend.length > 0);
      if (interval === "daily") assert.equal(data.trend.length, days);
      assert.equal((Date.parse(queries.at(-1)!.values[1] as string) - Date.parse(queries.at(-1)!.values[0] as string)) / 86_400_000, days);
    }
    assert.equal(queries.length, 9);
    mock.restoreAll();
    mock.method(pool, "query", async () => { throw new Error("Simulated analytics database failure"); });
    assert.equal((await fetch(url, { headers: adminHeaders })).status, 500);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
