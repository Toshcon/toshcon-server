import { asc, eq } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { productCategories } from "../../../../db/schema/index.js";
import type { ProductCategoryCreateInput } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";

export function listProductCategories() {
  return db.select().from(productCategories).orderBy(asc(productCategories.sortOrder), asc(productCategories.name), asc(productCategories.id));
}

export async function createProductCategory(input: ProductCategoryCreateInput) {
  const [category] = await db.insert(productCategories).values(input).returning();
  return category!;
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
