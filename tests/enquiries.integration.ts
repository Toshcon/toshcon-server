import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { db, closeDb } from "../src/db/index.js";
import { enquiryItems, productCategories, productTypes, products, users } from "../src/db/schema/index.js";
import { createEnquiry, listEnquiries } from "../src/api/v1/modules/enquiries/enquiry.service.js";

const originalTransaction = db.transaction.bind(db);
const originalSelect = db.select.bind(db);
const rollback = new Error("Rollback enquiry integration fixtures");
try {
  await originalTransaction(async (tx) => {
    // Verify the generated migration transactionally if it is not yet applied.
    const result = await tx.execute(sql`select to_regclass('public.enquiry_items') as name`);
    if (!result.rows[0]?.name) {
      const migration = await readFile(new URL("../src/db/migrations/0005_enquiry_items.sql", import.meta.url), "utf8");
      for (const statement of migration.split("--> statement-breakpoint")) {
        if (statement.trim()) await tx.execute(sql.raw(statement));
      }
    }
    const categoryId = randomUUID();
    const typeId = randomUUID();
    const userId = randomUUID();
    const firstId = randomUUID();
    const secondId = randomUUID();
    const requestId = randomUUID();
    const sub = `enquiry-test-${userId}`;
    const email = `${userId}@example.com`;
    await tx.insert(users).values({ id: userId, authClientId: sub, name: "Enquiry test customer", email, isEmailVerified: true });
    await tx.insert(productCategories).values({ id: categoryId, name: "Enquiry test category", slug: `test-${categoryId}` });
    await tx.insert(productTypes).values({ id: typeId, productCategoryId: categoryId, name: "Enquiry test type", slug: `test-${typeId}` });
    await tx.insert(products).values([firstId, secondId].map((id, index) => ({ id, zId: `test-${id}`, name: `Enquiry product ${index + 1}`, slug: `test-${id}`, productCategoryId: categoryId, productTypeId: typeId, unitPrice: "100.00", sku: `test-${id}` })));
    db.transaction = tx.transaction.bind(tx) as typeof db.transaction;
    db.select = tx.select.bind(tx) as typeof db.select;
    try {
      const identity = { sub, name: "Ignored token name", email, emailVerified: true };
      const input = { requestId, subject: "Integration enquiry", message: "Integration test requirements", phone: "", items: [{ productId: firstId, quantity: 2 }, { productId: secondId, quantity: 7 }] };
      assert.deepEqual(await createEnquiry(identity, input), { id: requestId });
      assert.deepEqual(await createEnquiry(identity, input), { id: requestId });
      assert.equal((await tx.select().from(enquiryItems).where(eq(enquiryItems.enquiryId, requestId))).length, 2);
      const saved = (await listEnquiries()).find((enquiry) => enquiry.id === requestId);
      assert.ok(saved);
      assert.equal(saved.name, "Enquiry test customer");
      assert.equal(saved.status, "new");
      assert.deepEqual(saved.products.map((product) => product.quantity).sort((a, b) => a - b), [2, 7]);
      await tx.update(products).set({ name: "Changed catalog name" }).where(eq(products.id, firstId));
      await tx.delete(products).where(eq(products.id, secondId));
      const reloaded = (await listEnquiries()).find((enquiry) => enquiry.id === requestId);
      assert.deepEqual(reloaded?.products.map((product) => product.name).sort(), ["Enquiry product 1", "Enquiry product 2"]);
      assert.equal(reloaded?.products.length, 2);
      console.log("PASS: migration, two-product save/read, trusted customer, retry deduplication, quantities and snapshots after catalog edit/deletion");
    } finally {
      db.transaction = originalTransaction;
      db.select = originalSelect;
    }
    throw rollback;
  });
} catch (error) {
  if (error === rollback) console.log("PASS: all test records and any test schema changes rolled back");
  else {
    console.error("Enquiry integration failed:", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  }
} finally {
  db.transaction = originalTransaction;
  db.select = originalSelect;
  await closeDb();
}
