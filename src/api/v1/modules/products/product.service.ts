import { and, asc, desc, eq, getTableColumns } from "drizzle-orm";
import { HttpError } from "../../../../utils/http-error.js";
import { db } from "../../../../db/index.js";
import { products, productCategories, productTypes, productMedia, productDocuments } from "../../../../db/schema/index.js";
import { getUploadType, type ProductCreateInput, type ProductDetailsInput, type ProductFilesInput, type ProductSeoInput } from "../../../../validations/index.js";

type Reader = Pick<typeof db, "select">;
function productQuery(reader: Reader = db) {
  return reader.select({ ...getTableColumns(products), categoryName: productCategories.name, productTypeName: productTypes.name })
    .from(products)
    .innerJoin(productCategories, eq(products.productCategoryId, productCategories.id))
    .innerJoin(productTypes, eq(products.productTypeId, productTypes.id));
}

export async function listProducts() {
  const rows = await productQuery().orderBy(desc(products.createdAt), asc(products.id));
  return rows;
}

export async function getProduct(id: string, reader: Reader = db) {
  const [row] = await productQuery(reader).where(eq(products.id, id));
  if (!row) throw new HttpError(404, "Product not found.");
  return row;
}

export async function getProductBySlug(slug: string) {
  const [row] = await productQuery().where(eq(products.slug, slug));
  if (!row) throw new HttpError(404, "Product not found.");
  return row;
}

export async function getProductImages(id: string, reader: Reader = db) {
  await getProduct(id, reader);
  const images = await reader.select().from(productMedia)
    .where(and(eq(productMedia.productId, id), eq(productMedia.type, "image")))
    .orderBy(asc(productMedia.sortOrder), asc(productMedia.id));
  return images.map((file) => ({ id: file.id, key: file.link, name: file.name || file.link.split("/").pop()!, displayName: file.altText || file.name || "Product image", mimeType: getUploadType("images", file.link, "")?.contentType || "image/jpeg", size: 0 }));
}

export async function getProductDocuments(id: string, reader: Reader = db) {
  await getProduct(id, reader);
  const documents = await reader.select().from(productDocuments).where(eq(productDocuments.productId, id))
    .orderBy(asc(productDocuments.sortOrder), asc(productDocuments.id));
  return documents.map((file) => ({ id: file.id, key: file.link, name: `${file.name}.${file.link.split(".").pop()}`, displayName: file.name, mimeType: file.mimeType, size: 0 }));
}

export async function getProductOptions() {
  const [categories, types] = await Promise.all([
    db.select({ id: productCategories.id, name: productCategories.name }).from(productCategories).orderBy(asc(productCategories.sortOrder), asc(productCategories.name)),
    db.select({ id: productTypes.id, name: productTypes.name, productCategoryId: productTypes.productCategoryId }).from(productTypes).orderBy(asc(productTypes.sortOrder), asc(productTypes.name)),
  ]);
  return { categories, types };
}

export async function saveDetails(id: string, input: ProductDetailsInput) {
  return db.transaction(async (tx) => {
    const [type] = await tx.select({ id: productTypes.id }).from(productTypes).where(and(eq(productTypes.id, input.productTypeId), eq(productTypes.productCategoryId, input.productCategoryId)));
    if (!type) throw new HttpError(400, "The product type must belong to the selected category.");
    const [updated] = await tx.update(products).set(input).where(eq(products.id, id)).returning({ id: products.id });
    if (!updated) throw new HttpError(404, "Product not found.");
    return getProduct(id, tx);
  });
}

export async function saveSeo(id: string, input: ProductSeoInput) {
  const [updated] = await db.update(products).set(input).where(eq(products.id, id))
    .returning({ updatedAt: products.updatedAt });
  if (!updated) throw new HttpError(404, "Product not found.");
  return updated;
}

export async function createProduct(input: ProductCreateInput) {
  return db.transaction(async (tx) => {
    const [type] = await tx.select({ id: productTypes.id }).from(productTypes).where(and(eq(productTypes.id, input.productTypeId), eq(productTypes.productCategoryId, input.productCategoryId)));
    if (!type) throw new HttpError(400, "The product type must belong to the selected category.");
    const [product] = await tx.insert(products).values(input).returning({ id: products.id });
    return getProduct(product!.id, tx);
  });
}

export async function saveImages(id: string, files: ProductFilesInput) {
  return db.transaction(async (tx) => {
    const [product] = await tx.select({ id: products.id }).from(products).where(eq(products.id, id)).for("update");
    if (!product) throw new HttpError(404, "Product not found.");
    await tx.delete(productMedia).where(and(eq(productMedia.productId, id), eq(productMedia.type, "image")));
    if (files.length) await tx.insert(productMedia).values(files.map((file, sortOrder) => ({ productId: id, type: "image" as const, link: file.key, name: file.name, altText: file.displayName, sortOrder })));
    const [updated] = await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, id)).returning({ updatedAt: products.updatedAt });
    return { images: await getProductImages(id, tx), updatedAt: updated!.updatedAt };
  });
}

export async function saveDocuments(id: string, files: ProductFilesInput) {
  return db.transaction(async (tx) => {
    const [product] = await tx.select({ id: products.id }).from(products).where(eq(products.id, id)).for("update");
    if (!product) throw new HttpError(404, "Product not found.");
    await tx.delete(productDocuments).where(eq(productDocuments.productId, id));
    if (files.length) await tx.insert(productDocuments).values(files.map((file, sortOrder) => ({ productId: id, link: file.key, name: file.displayName, mimeType: file.mimeType, sortOrder })));
    const [updated] = await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, id)).returning({ updatedAt: products.updatedAt });
    return { documents: await getProductDocuments(id, tx), updatedAt: updated!.updatedAt };
  });
}
