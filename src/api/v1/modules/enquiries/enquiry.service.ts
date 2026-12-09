import { and, asc, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { enquiries, enquiryStatusEnum, productCategories, products } from "../../../../db/schema/index.js";
import type { EnquiryAnalyticsQuery } from "../../../../validations/index.js";

const timezone = "Asia/Kolkata";
type Interval = EnquiryAnalyticsQuery["interval"];

function periodStart(date: Date, interval: Interval) {
  const start = new Date(date);
  if (interval === "week") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (interval === "month") start.setUTCDate(1);
  return start.toISOString().slice(0, 10);
}

function fillTrend(from: string, to: string, interval: Interval, rows: { date: string; count: number }[]) {
  const counts = new Map(rows.map((row) => [row.date, row.count]));
  const cursor = new Date(periodStart(new Date(from), interval));
  const last = new Date(periodStart(new Date(to), interval)).getTime();
  const trend: { date: string; count: number }[] = [];
  while (cursor.getTime() <= last) {
    const date = cursor.toISOString().slice(0, 10);
    trend.push({ date, count: counts.get(date) ?? 0 });
    if (interval === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + (interval === "week" ? 7 : 1));
  }
  return trend;
}

export async function getEnquiryAnalyticsData(input: EnquiryAnalyticsQuery) {
  const { from, to, interval, productId, productCategoryId, limit } = input;
  const start = sql`(${from}::date::timestamp at time zone ${timezone})`;
  const end = sql`((${to}::date + 1)::timestamp at time zone ${timezone})`;
  const filters = and(
    gte(enquiries.createdAt, start),
    lt(enquiries.createdAt, end),
    productId ? eq(enquiries.productId, productId) : undefined,
    productCategoryId ? eq(products.productCategoryId, productCategoryId) : undefined,
  );

  // One read-only snapshot keeps counts and charts consistent during new submissions.
  return db.transaction(async (tx) => {
    const statusRows = await tx.select({
      status: enquiries.status,
      count: count(),
      productLinked: sql<number>`count(*) filter (where ${enquiries.productId} is not null)`.mapWith(Number),
    }).from(enquiries)
      .leftJoin(products, eq(enquiries.productId, products.id))
      .where(filters).groupBy(enquiries.status);

    const bucket = sql<string>`to_char(date_trunc(${interval}::text, ${enquiries.createdAt} at time zone ${timezone}), 'YYYY-MM-DD')`;
    const trendRows = await tx.select({ date: bucket.as("date"), count: count() })
      .from(enquiries).leftJoin(products, eq(enquiries.productId, products.id))
      .where(filters).groupBy(({ date }) => date).orderBy(({ date }) => asc(date));

    const topProducts = await tx.select({ productId: products.id, name: products.name, count: count() })
      .from(enquiries).innerJoin(products, eq(enquiries.productId, products.id))
      .where(filters).groupBy(products.id, products.name)
      .orderBy(desc(count()), asc(products.name), asc(products.id)).limit(limit);

    const byCategory = await tx.select({ categoryId: productCategories.id, name: productCategories.name, count: count() })
      .from(enquiries).innerJoin(products, eq(enquiries.productId, products.id))
      .innerJoin(productCategories, eq(products.productCategoryId, productCategories.id))
      .where(filters)
      .groupBy(productCategories.id, productCategories.name)
      .orderBy(desc(count()), asc(productCategories.name), asc(productCategories.id));

    const counts = new Map(statusRows.map((row) => [row.status, row.count]));
    const total = statusRows.reduce((sum, row) => sum + row.count, 0);
    const productLinked = statusRows.reduce((sum, row) => sum + row.productLinked, 0);
    return {
      filters: { from, to, interval, timezone, productId: productId ?? null, productCategoryId: productCategoryId ?? null, limit },
      summary: { total, productLinked, withoutProductLink: total - productLinked },
      byStatus: enquiryStatusEnum.enumValues.map((status) => ({ status, count: counts.get(status) ?? 0 })),
      trend: fillTrend(from, to, interval, trendRows),
      topProducts,
      byCategory,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
