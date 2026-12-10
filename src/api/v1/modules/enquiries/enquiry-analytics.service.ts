import { sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import type { EnquiryAnalyticsQuery } from "../../../../validations/index.js";
import { buildEnquiryAnalytics, enquiryDateRange, type EnquiryAnalyticsGroup, type EnquiryProductCount } from "./enquiry-analytics.js";

export async function getEnquiryAnalytics(query: EnquiryAnalyticsQuery, now = new Date()) {
  const range = enquiryDateRange(query.days, now);
  // Aggregate in PostgreSQL, without returning messages or customer contact data.
  // Both aggregates use the same statement snapshot; item joins never inflate totals.
  const result = await db.execute<{ groups: EnquiryAnalyticsGroup[]; products: EnquiryProductCount[] }>(sql`
    with filtered as (
      select id, user_id, product_id, status, created_at
      from enquiries
      where created_at >= ${range.start.toISOString()}::timestamptz
        and created_at < ${range.endExclusive.toISOString()}::timestamptz
    ), grouped as (
      select to_char(e.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as date,
        e.status, coalesce(u.user_type::text, 'unknown') as "customerType", count(*)::int as count
      from filtered e left join users u on u.id = e.user_id
      group by 1, 2, 3
    ), product_mentions as (
      select e.id as enquiry_id,
        coalesce(i.product_id::text, 'deleted:' || i.name || ':' || coalesce(i.sku, '')) as product_key,
        i.name, e.created_at
      from filtered e join enquiry_items i on i.enquiry_id = e.id
      union all
      select e.id, p.id::text, p.name, e.created_at
      from filtered e join products p on p.id = e.product_id
      where not exists (select 1 from enquiry_items i where i.enquiry_id = e.id)
    ), top_products as (
      select (array_agg(name order by created_at desc, name))[1] as label,
        count(distinct enquiry_id)::int as count
      from product_mentions group by product_key
      order by count desc, label, product_key limit 10
    )
    select coalesce((select json_agg(grouped) from grouped), '[]'::json) as groups,
      coalesce((select json_agg(top_products) from top_products), '[]'::json) as products
  `);
  const data = result.rows[0]!;
  return buildEnquiryAnalytics(data.groups, data.products, range, query.interval);
}
