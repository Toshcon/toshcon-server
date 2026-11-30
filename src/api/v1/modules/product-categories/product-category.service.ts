import { asc, eq } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { productCategories, productTypes } from "../../../../db/schema/index.js";
import type { ProductCategoryCreateInput, ProductCategoryWithTypesInput } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";

export function listProductCategories() {
  return db.select().from(productCategories).orderBy(asc(productCategories.sortOrder), asc(productCategories.name), asc(productCategories.id));
}

export async function createProductCategory(input: ProductCategoryWithTypesInput) {
  const { types, ...details } = input;
  return db.transaction(async (tx) => {
    const [category] = await tx.insert(productCategories).values(details).returning();
    if (types.length) await tx.insert(productTypes).values(types.map((type) => ({ ...type, productCategoryId: category!.id })));
    return category!;
  });
}

export async function getProductCategory(id: string) {
  const [category] = await db.select().from(productCategories).where(eq(productCategories.id, id));
  if (!category) throw new HttpError(404, "Category not found.");
  return category;
}

export async function updateProductCategory(id: string, input: ProductCategoryCreateInput) {
  const [category] = await db.update(productCategories).set(input).where(eq(productCategories.id, id)).returning();
  if (!category) throw new HttpError(404, "Category not found.");
  return category;
}
