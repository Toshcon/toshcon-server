import assert from "node:assert/strict";
import { HttpError } from "../src/utils/http-error.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, closeDb } from "../src/db/index.js";
import { productCategories, productTypes, products, productMedia } from "../src/db/schema/index.js";
import { createProduct, getProduct, getProductImages, getProductDocuments, getProductOptions, listProducts, saveDetails, saveImages, saveDocuments } from "../src/api/v1/modules/products/product.service.js";
import { productDetailsSchema } from "../src/validations/index.js";

const originalTransaction = db.transaction.bind(db);
const rollback = new Error("Rollback integration fixtures");
try {
  assert.ok(Array.isArray(await listProducts()));
  const options = await getProductOptions();
  assert.ok(Array.isArray(options.categories) && Array.isArray(options.types));
  await originalTransaction(async (tx) => {
    const categoryId = randomUUID();
    const typeId = randomUUID();
    const id = randomUUID();
    await tx.insert(productCategories).values({ id: categoryId, name: "Test category", slug: `test-${categoryId}` });
    await tx.insert(productTypes).values({ id: typeId, productCategoryId: categoryId, name: "Test type", slug: `test-${typeId}` });
    await tx.insert(products).values({ id, zId: `test-${id}`, unitPrice: "100.00", productCategoryId: categoryId, productTypeId: typeId, name: "Original", slug: `test-${id}` });
    await tx.insert(productMedia).values({ productId: id, type: "video", link: "existing-video", name: "Video" });
    db.transaction = tx.transaction.bind(tx) as typeof db.transaction;
    try {
      const input = productDetailsSchema.parse({
        name: "Updated product", slug: `updated-${id}`, sku: `test-${id}`, description: "Saved description",
        stockQuantity: 12, productCategoryId: categoryId, productTypeId: typeId,
        bannerImage: `products/images/${randomUUID()}.png`, isActive: false,
        unitPrice: "123.45", dealerPrice: "110.00", gstRate: "18.00", productGroup: "Test group", productCode: "Test code", hsnCode: "1234",
      });
      const creation = { ...input, zId: `created-${id}`, slug: `created-${id}`, sku: `created-${id}` };
      const created = await createProduct(creation);
      assert.equal(created.zId, creation.zId);
      assert.equal(created.name, creation.name);
      assert.equal(created.unitPrice, "123.45");
      assert.equal(created.categoryName, "Test category");
      assert.equal((await getProductImages(created.id, tx)).length, 0);
      assert.equal((await getProductDocuments(created.id, tx)).length, 0);
      assert.equal((await getProduct(created.id, tx)).slug, creation.slug);
      await assert.rejects(createProduct({ ...creation, slug: `duplicate-${id}`, sku: null }));
      await assert.rejects(createProduct({ ...creation, zId: `invalid-${id}`, productCategoryId: randomUUID() }), (error: unknown) => error instanceof HttpError && error.status === 400);
      const saved = await saveDetails(id, input);
      assert.equal(saved.name, input.name);
      assert.equal(saved.stockQuantity, 12);
      assert.equal(saved.isActive, false);
      assert.equal(saved.unitPrice, "123.45");
      assert.equal(saved.dealerPrice, "110.00");
      assert.equal(saved.gstRate, "18.00");
      assert.equal(saved.categoryName, "Test category");
      await assert.rejects(saveDetails(id, { ...input, productCategoryId: randomUUID() }), (error: unknown) => error instanceof HttpError && error.status === 400);
      const images = ["First", "Second"].map((name) => ({ key: `products/images/${randomUUID()}.png`, name: `${name}.png`, displayName: name, mimeType: "image/png" }));
      await saveImages(id, images);
      const docs = [{ key: `products/documents/${randomUUID()}.pdf`, name: "manual.pdf", displayName: "Installation guide", mimeType: "application/pdf" }];
      await saveDocuments(id, docs);
      const reordered = await saveImages(id, [...images].reverse());
      assert.deepEqual(reordered.images.map((file) => file.key), images.map((file) => file.key).reverse());
      assert.equal((await getProductDocuments(id, tx))[0]?.displayName, "Installation guide");
      assert.equal((await getProductDocuments(id, tx))[0]?.key, docs[0]?.key);
      assert.equal((await getProduct(id, tx)).name, input.name);
      const reloaded = await getProduct(id, tx);
      assert.equal(reloaded.unitPrice, "123.45");
      assert.equal((await getProductDocuments(id, tx)).length, 1);
      const cleared = await saveImages(id, []);
      assert.equal(cleared.images.length, 0);
      assert.equal((await getProductDocuments(id, tx)).length, 1);
      const allMedia = await tx.select().from(productMedia).where(eq(productMedia.productId, id));
      assert.ok(allMedia.some((file) => file.type === "video"));
      console.log("PASS: creation, duplicate protection, category validation, details, prices, independent saves, storage keys, ordering, removal, reload, and video preservation");
    } finally {
      db.transaction = originalTransaction;
    }
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) {
    console.error("Product integration failed:", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  } else console.log("PASS: all integration fixtures rolled back");
} finally {
  db.transaction = originalTransaction;
  await closeDb();
}
