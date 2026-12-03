import { asc, eq, getTableColumns } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { productCategories, productTypes } from "../../../../db/schema/index.js";
import type { ProductTypeCreateInput } from "../../../../validations/index.js";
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
