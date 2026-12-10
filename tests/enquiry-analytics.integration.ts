import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, closeDb } from "../src/db/index.js";
import { getEnquiryAnalytics } from "../src/api/v1/modules/enquiries/enquiry-analytics.service.js";

const originalExecute = db.execute.bind(db);
const rollback = new Error("Rollback temporary analytics fixtures");
const now = new Date("2026-12-10T06:30:00Z");
try {
  await db.transaction(async (tx) => {
    // Temporary tables shadow application tables only on this transaction's connection.
    // No application records or migrations are changed, and all fixtures are rolled back.
    await tx.execute(sql.raw(`
      create temporary table enquiries (id text, user_id text, product_id text, status text, created_at timestamptz) on commit drop;
      create temporary table users (id text, user_type text) on commit drop;
      create temporary table products (id text, name text) on commit drop;
      create temporary table enquiry_items (enquiry_id text, product_id text, name text, sku text, quantity int) on commit drop;
      insert into pg_temp.users values ('dealer', 'dealer'), ('normal', 'normal');
      insert into pg_temp.products values ('meter', 'Current meter'), ('sensor', 'Sensor'), ('legacy', 'Legacy product');
      insert into pg_temp.enquiries values
        ('multi', 'dealer', 'meter', 'new', '2026-12-09T18:30:00Z'),
        ('overdue', 'normal', null, 'in_progress', '2026-11-24T18:30:00Z'),
        ('resolved', 'dealer', null, 'resolved', '2026-12-07T18:30:00Z'),
        ('closed', 'normal', null, 'closed', '2026-11-19T18:30:00Z'),
        ('legacy', 'normal', 'legacy', 'new', '2026-11-10T18:30:00Z'),
        ('deleted', null, null, 'new', '2026-12-10T18:29:59.999Z'),
        ('general', null, null, 'new', '2026-12-09T18:29:59.999Z'),
        ('before', 'dealer', 'sensor', 'new', '2026-11-10T18:29:59.999Z'),
        ('after', 'dealer', 'sensor', 'new', '2026-12-10T18:30:00Z');
      insert into pg_temp.enquiry_items values
        ('multi', 'meter', 'Snapshot meter', 'M', 100),
        ('multi', 'sensor', 'Snapshot sensor', 'S', 7),
        ('multi', 'meter', 'Snapshot meter', 'M', 1),
        ('overdue', 'meter', 'Older meter name', 'M', 2),
        ('resolved', 'sensor', 'Snapshot sensor', 'S', 2),
        ('deleted', null, 'Deleted product', 'D', 5),
        ('before', 'sensor', 'Snapshot sensor', 'S', 1),
        ('after', 'sensor', 'Snapshot sensor', 'S', 1);
    `));
    db.execute = tx.execute.bind(tx) as typeof db.execute;
    const report = await getEnquiryAnalytics({ days: 30, interval: "daily" }, now);
    assert.equal(report.total, 7);
    assert.equal(report.open, 5);
    assert.equal(report.overdue, 2);
    assert.deepEqual(report.statuses.map((item) => item.count), [4, 1, 1, 1]);
    assert.deepEqual(report.ageing.map((item) => item.count), [3, 0, 0, 2]);
    assert.equal(report.trend[0]?.count, 1);
    assert.equal(report.trend.at(-1)?.count, 2);
    assert.deepEqual(report.products, [
      { label: "Snapshot meter", count: 2 }, { label: "Snapshot sensor", count: 2 },
      { label: "Deleted product", count: 1 }, { label: "Legacy product", count: 1 },
    ]);
    assert.deepEqual(report.customerTypes.map((item) => item.count), [3, 2, 0, 0, 0, 2]);
    for (const interval of ["weekly", "monthly"] as const) {
      const grouped = await getEnquiryAnalytics({ days: 30, interval }, now);
      assert.equal(grouped.trend.reduce((sum, point) => sum + point.count, 0), 7);
    }
    for (const days of [60, 90]) assert.equal((await getEnquiryAnalytics({ days, interval: "daily" }, now)).total, 8);

    await tx.execute(sql`truncate pg_temp.enquiry_items, pg_temp.enquiries, pg_temp.products`);
    for (let index = 0; index < 12; index++) {
      await tx.execute(sql`insert into pg_temp.enquiries values (${`e${index}`}, 'dealer', ${`p${index}`}, 'new', '2026-12-10T00:00:00Z')`);
      await tx.execute(sql`insert into pg_temp.products values (${`p${index}`}, ${`Product ${String(index).padStart(2, "0")}`})`);
    }
    const ranked = await getEnquiryAnalytics({ days: 30, interval: "daily" }, now);
    assert.equal(ranked.products.length, 10);
    assert.equal(ranked.products[0]?.label, "Product 00");
    assert.equal(ranked.products[9]?.label, "Product 09");
    await tx.execute(sql`truncate pg_temp.enquiries`);
    const empty = await getEnquiryAnalytics({ days: 30, interval: "daily" }, now);
    assert.equal(empty.total, 0);
    assert.deepEqual(empty.products, []);
    assert.equal(empty.trend.length, 30);
    console.log("PASS: PostgreSQL totals, IST boundaries, multi-product deduplication, quantities, snapshots, legacy products, unknown users, top 10, all intervals and empty data");
    throw rollback;
  });
} catch (error) {
  if (error === rollback) console.log("PASS: all temporary tables and fixtures rolled back; application data unchanged");
  else {
    console.error("Analytics integration failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  }
} finally {
  db.execute = originalExecute;
  await closeDb();
}
