import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEnquiryAnalytics, enquiryDateRange, type EnquiryAnalyticsGroup } from "../src/api/v1/modules/enquiries/enquiry-analytics.js";
import { enquiryAnalyticsQuerySchema } from "../src/validations/index.js";

test("report validation accepts only supported ranges and intervals", () => {
  assert.deepEqual(enquiryAnalyticsQuerySchema.parse({}), { days: 30, interval: "daily" });
  for (const days of ["30", "60", "90"]) for (const interval of ["daily", "weekly", "monthly"]) {
    assert.equal(enquiryAnalyticsQuerySchema.parse({ days, interval }).days, Number(days));
  }
  for (const input of [{ days: "0" }, { days: "31" }, { days: "30.0" }, { days: ["30", "90"] }, { interval: "yearly" }, { asOf: "2020-01-01" }]) {
    assert.equal(enquiryAnalyticsQuerySchema.safeParse(input).success, false);
  }
});

test("ranges include exactly 30/60/90 India calendar days across midnight, year and leap day", () => {
  const before = enquiryDateRange(30, new Date("2026-12-09T18:29:59.999Z"));
  const after = enquiryDateRange(30, new Date("2026-12-09T18:30:00Z"));
  assert.equal(before.endDate, "2026-12-09");
  assert.equal(after.endDate, "2026-12-10");
  assert.equal(after.startDate, "2026-11-11");
  assert.equal(after.start.toISOString(), "2026-11-10T18:30:00.000Z");
  assert.equal(after.endExclusive.toISOString(), "2026-12-10T18:30:00.000Z");
  for (const days of [30, 60, 90]) {
    const range = enquiryDateRange(days, new Date("2028-03-01T00:00:00Z"));
    assert.equal((range.endExclusive.getTime() - range.start.getTime()) / 86_400_000, days);
    assert.equal(buildEnquiryAnalytics([], [], range, "daily").trend.length, days);
  }
});

test("real statuses, all ageing boundaries and unknown customer totals reconcile", () => {
  const range = enquiryDateRange(30, new Date("2026-12-10T06:00:00Z"));
  const groups: EnquiryAnalyticsGroup[] = [0, 2, 3, 7, 8, 14, 15, 29].map((age, index) => ({
    date: new Date(Date.parse("2026-12-10") - age * 86_400_000).toISOString().slice(0, 10),
    status: index % 2 ? "in_progress" : "new", customerType: "dealer", count: 1,
  }));
  groups.push({ date: "2026-11-11", status: "resolved", customerType: "normal", count: 3 },
    { date: "2026-11-12", status: "closed", customerType: "unknown", count: 2 });
  const report = buildEnquiryAnalytics(groups, [{ label: "Meter", count: 4 }], range, "daily");
  assert.equal(report.total, 13);
  assert.equal(report.open, 8);
  assert.equal(report.closed, 5);
  assert.equal(report.overdue, 2);
  assert.deepEqual(report.ageing.map((item) => item.count), [2, 2, 2, 2]);
  for (const breakdown of [report.trend, report.statuses, report.customerTypes]) {
    assert.equal(breakdown.reduce((sum, item) => sum + item.count, 0), report.total);
  }
  assert.deepEqual(report.statuses.map((item) => item.label), ["New", "In progress", "Resolved", "Closed"]);
  assert.deepEqual(report.customerTypes.at(-1), { label: "Unknown", count: 2 });
});

test("empty buckets stay zero and weekly/monthly totals include partial edge buckets", () => {
  const range = enquiryDateRange(30, new Date("2027-01-10T00:00:00Z"));
  const groups: EnquiryAnalyticsGroup[] = [range.startDate, range.endDate].map((date) => ({ date, status: "new", customerType: "epc", count: 1 }));
  const weekly = buildEnquiryAnalytics(groups, [], range, "weekly");
  const monthly = buildEnquiryAnalytics(groups, [], range, "monthly");
  assert.equal(weekly.trend[0]?.date, "2026-12-07");
  assert.equal(weekly.trend.at(-1)?.date, "2027-01-04");
  assert.ok(weekly.trend.some((item) => item.count === 0));
  assert.equal(weekly.trend.reduce((sum, item) => sum + item.count, 0), 2);
  assert.deepEqual(monthly.trend, [{ date: "2026-12-01", count: 1 }, { date: "2027-01-01", count: 1 }]);
  const empty = buildEnquiryAnalytics([], [], range, "daily");
  assert.equal(empty.total, 0);
  assert.equal(empty.customerTypes.length, 5);
  assert.deepEqual(empty.products, []);
  assert.ok(empty.trend.every((item) => item.count === 0));
});
