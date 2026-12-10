import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { enquiries, enquiryItems, Organisation, productCategories, products, productTypes, users } from "../../../../db/schema/index.js";
import type { CognitoIdentity } from "../../../../utils/cognito.js";
import { HttpError } from "../../../../utils/http-error.js";
import type { EnquiryCreateInput } from "../../../../validations/index.js";

export async function createEnquiry(identity: CognitoIdentity, input: EnquiryCreateInput) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive, companyName: Organisation.name })
      .from(users).leftJoin(Organisation, eq(users.organisationId, Organisation.id))
      .where(eq(users.authClientId, identity.sub)).limit(1);
    if (!user) throw new HttpError(403, "Complete your account before submitting an enquiry.");
    if (!user.isActive) throw new HttpError(403, "Your account is inactive. Contact support.");

    // A retry of the same checkout must return the original enquiry.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.requestId}, 0))`);
    const [existing] = await tx.select({ id: enquiries.id, userId: enquiries.userId }).from(enquiries).where(eq(enquiries.id, input.requestId));
    if (existing) {
      if (existing.userId !== user.id) throw new HttpError(409, "Please submit the enquiry again.");
      return { id: existing.id };
    }

    const selected = await tx.select({ id: products.id, name: products.name, sku: products.sku, isActive: products.isActive,
      categoryName: productCategories.name, productTypeName: productTypes.name })
      .from(products).innerJoin(productCategories, eq(products.productCategoryId, productCategories.id))
      .innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
      .where(inArray(products.id, input.items.map((item) => item.productId)));
    if (selected.length !== input.items.length || selected.some((product) => !product.isActive)) {
      throw new HttpError(409, "Some selected products are no longer available. Remove them from your enquiry and try again.");
    }
    const byId = new Map(selected.map((product) => [product.id, product]));
    await tx.insert(enquiries).values({ id: input.requestId, userId: user.id, name: user.name, email: user.email,
      companyName: user.companyName, phone: input.phone || null, subject: input.subject, message: input.message });
    await tx.insert(enquiryItems).values(input.items.map((item) => {
      const product = byId.get(item.productId)!;
      return { enquiryId: input.requestId, productId: product.id, name: product.name, sku: product.sku,
        categoryName: product.categoryName, productTypeName: product.productTypeName, quantity: item.quantity };
    }));
    return { id: input.requestId };
  });
}

export async function listEnquiries() {
  const rows = await db.select().from(enquiries).orderBy(desc(enquiries.createdAt), enquiries.id);
  if (!rows.length) return [];
  const items = await db.select().from(enquiryItems).where(inArray(enquiryItems.enquiryId, rows.map((row) => row.id))).orderBy(enquiryItems.id);
  const grouped = new Map<string, { id: string; name: string; sku: string | null; categoryName: string; productTypeName: string; quantity: number }[]>();
  for (const item of items) {
    const group = grouped.get(item.enquiryId) ?? [];
    group.push({ id: item.productId ?? item.id, name: item.name, sku: item.sku, categoryName: item.categoryName, productTypeName: item.productTypeName, quantity: item.quantity });
    grouped.set(item.enquiryId, group);
  }
  // Preserve enquiries created using the original single-product schema.
  const legacyIds = rows.filter((row) => row.productId && !grouped.has(row.id)).map((row) => row.productId!);
  const legacy = legacyIds.length ? await db.select({ id: products.id, name: products.name, sku: products.sku,
    categoryName: productCategories.name, productTypeName: productTypes.name }).from(products)
    .innerJoin(productCategories, eq(products.productCategoryId, productCategories.id))
    .innerJoin(productTypes, eq(products.productTypeId, productTypes.id)).where(inArray(products.id, legacyIds)) : [];
  const legacyById = new Map(legacy.map((product) => [product.id, product]));
  return rows.map(({ productId, ...row }) => {
    const oldProduct = productId ? legacyById.get(productId) : undefined;
    return { ...row, products: grouped.get(row.id) ?? (oldProduct ? [{ ...oldProduct, quantity: 1 }] : []) };
  });
}
