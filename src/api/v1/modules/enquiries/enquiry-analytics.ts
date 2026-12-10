import type { EnquiryAnalyticsQuery } from "../../../../validations/index.js";
import type { enquiries, UserType } from "../../../../db/schema/index.js";

const dayMs = 86_400_000;
const indiaOffset = 330 * 60_000;
const statusLabels = { new: "New", in_progress: "In progress", resolved: "Resolved", closed: "Closed" } as const;
const customerLabels = { normal: "Normal", dealer: "Dealer", oem: "OEM", epc: "EPC", other: "Other", unknown: "Unknown" } as const;

export interface EnquiryAnalyticsGroup {
  date: string;
  status: typeof enquiries.$inferSelect.status;
  customerType: UserType | "unknown";
  count: number;
}
export interface EnquiryProductCount { label: string; count: number }

export function enquiryDateRange(days: number, now = new Date()) {
  const endDate = new Date(now.getTime() + indiaOffset).toISOString().slice(0, 10);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const startDate = new Date(end - (days - 1) * dayMs).toISOString().slice(0, 10);
  return {
    startDate, endDate,
    start: new Date(end - (days - 1) * dayMs - indiaOffset),
    endExclusive: new Date(end + dayMs - indiaOffset),
  };
}

function trendDate(date: string, interval: EnquiryAnalyticsQuery["interval"]) {
  if (interval === "monthly") return `${date.slice(0, 7)}-01`;
  const day = new Date(`${date}T00:00:00Z`);
  if (interval === "weekly") day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

export function buildEnquiryAnalytics(
  groups: EnquiryAnalyticsGroup[],
  products: EnquiryProductCount[],
  range: ReturnType<typeof enquiryDateRange>,
  interval: EnquiryAnalyticsQuery["interval"],
) {
  const trend = new Map<string, number>();
  for (let day = Date.parse(range.startDate); day <= Date.parse(range.endDate); day += dayMs) {
    trend.set(trendDate(new Date(day).toISOString().slice(0, 10), interval), 0);
  }
  const statuses = Object.entries(statusLabels).map(([key, label]) => ({ key, label, count: 0 }));
  const customerTypes = Object.entries(customerLabels).map(([key, label]) => ({ key, label, count: 0 }));
  const ageing = ["0–2 days", "3–7 days", "8–14 days", "15+ days"].map((label) => ({ label, count: 0 }));
  let total = 0;
  let open = 0;
  for (const group of groups) {
    total += group.count;
    const key = trendDate(group.date, interval);
    trend.set(key, (trend.get(key) ?? 0) + group.count);
    statuses.find((item) => item.key === group.status)!.count += group.count;
    customerTypes.find((item) => item.key === group.customerType)!.count += group.count;
    if (group.status === "new" || group.status === "in_progress") {
      open += group.count;
      const age = Math.round((Date.parse(range.endDate) - Date.parse(group.date)) / dayMs);
      ageing[age <= 2 ? 0 : age <= 7 ? 1 : age <= 14 ? 2 : 3]!.count += group.count;
    }
  }
  return {
    startDate: range.startDate, endDate: range.endDate, timezone: "Asia/Kolkata" as const, interval,
    total, open, closed: total - open, overdue: ageing[3]!.count,
    trend: [...trend].map(([date, count]) => ({ date, count })),
    statuses: statuses.map(({ label, count }) => ({ label, count })),
    customerTypes: customerTypes.filter((item) => item.key !== "unknown" || item.count > 0).map(({ label, count }) => ({ label, count })),
    products, ageing,
  };
}
