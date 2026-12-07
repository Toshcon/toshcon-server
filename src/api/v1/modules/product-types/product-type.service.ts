import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { productCategories, productTypes } from "../../../../db/schema/index.js";
import type { ProductTypeCreateInput, ProductTypeOrderInput } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";

export function listProductTypes(categoryId?: string) {
  return db.select({ ...getTableColumns(productTypes), categoryName: productCategories.name })
    .from(productTypes)
    .innerJoin(productCategories, eq(productTypes.productCategoryId, productCategories.id))
    .where(categoryId ? eq(productTypes.productCategoryId, categoryId) : undefined)
    .orderBy(asc(productTypes.sortOrder), asc(productTypes.name), asc(productTypes.id));
}

export async function createProductType(input: ProductTypeCreateInput) {
  const [type] = await db.insert(productTypes).values(input).returning();
  return type!;
}

export async function getProductType(id: string) {
  const [type] = await db.select().from(productTypes).where(eq(productTypes.id, id));
  if (!type) throw new HttpError(404, "Product type not found.");
  return type;
}

export async function updateProductType(id: string, input: ProductTypeCreateInput) {
  const [type] = await db.update(productTypes).set(input).where(eq(productTypes.id, id)).returning();
  if (!type) throw new HttpError(404, "Product type not found.");
  return type;
}

export async function reorderProductTypes({ productCategoryId, orderedIds }: ProductTypeOrderInput) {
  return db.transaction(async (tx) => {
    const [category] = await tx.select({ id: productCategories.id }).from(productCategories)
      .where(eq(productCategories.id, productCategoryId)).for("update");
    if (!category) throw new HttpError(404, "Category not found.");
    const current = await tx.select({ id: productTypes.id }).from(productTypes)
      .where(eq(productTypes.productCategoryId, productCategoryId)).orderBy(asc(productTypes.id)).for("update");
    const ids = new Set(current.map((type) => type.id));
    if (current.length !== orderedIds.length || orderedIds.some((id) => !ids.has(id))) {
      throw new HttpError(409, "The product types have changed. Refresh the list and try again.");
    }
    const positions = orderedIds.map((id, index) => sql`when ${id}::uuid then ${index}::integer`);
    const updated = await tx.update(productTypes).set({
      sortOrder: sql<number>`case ${productTypes.id} ${sql.join(positions, sql` `)} end`,
    }).where(eq(productTypes.productCategoryId, productCategoryId)).returning();
    return updated.sort((a, b) => a.sortOrder - b.sortOrder);
  });
}
