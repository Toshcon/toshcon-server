import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eventInputSchema, uuidSchema } from "../src/validations/index.js";

const validInput = {
  title: "Toshcon Industrial Expo 2026",
  slug: "toshcon-industrial-expo-2026",
  eventDate: "2026-12-21T00:00:00.000Z",
  bannerImage: `products/images/${randomUUID()}.png`,
  content: "<p>Join us at Booth <strong>A12</strong>.</p>",
};

test("event validation accepts valid payloads, sanitizes rich content, and handles optional banners", () => {
  const parsed = eventInputSchema.parse(validInput);
  assert.equal(parsed.title, "Toshcon Industrial Expo 2026");
  assert.equal(parsed.slug, "toshcon-industrial-expo-2026");
  assert.ok(parsed.eventDate instanceof Date);
  assert.equal(parsed.bannerImage, validInput.bannerImage);
  assert.equal(parsed.content, "<p>Join us at Booth <strong>A12</strong>.</p>");

  const withoutBanner = eventInputSchema.parse({ ...validInput, bannerImage: null });
  assert.equal(withoutBanner.bannerImage, null);

  const sanitized = eventInputSchema.parse({
    ...validInput,
    content: '<p>Hello</p><script>alert(1)</script><a href="javascript:alert(1)">bad</a>',
  });
  assert.equal(sanitized.content.includes("<script"), false);
  assert.equal(sanitized.content.includes("javascript:"), false);

  const withSeo = eventInputSchema.parse({
    ...validInput,
    metaTitle: "Expo 2026",
    metaDescription: "",
    keywords: null,
    metaTags: "expo",
    metaSchema: '{"@type":"Event"}',
  });
  assert.equal(withSeo.metaTitle, "Expo 2026");
  assert.equal(withSeo.metaDescription, null);
  assert.equal(withSeo.keywords, null);
  assert.deepEqual(withSeo.metaSchema, { "@type": "Event" });
});

test("event validation rejects invalid slugs, dates, banners, empty content, and bad IDs", () => {
  assert.equal(uuidSchema.safeParse("not-a-uuid").success, false);
  assert.ok(uuidSchema.safeParse(randomUUID()).success);

  for (const invalid of [
    { ...validInput, title: "   " },
    { ...validInput, slug: "Invalid Slug" },
    { ...validInput, eventDate: "not-a-date" },
    { ...validInput, bannerImage: "https://example.com/banner.png" },
    { ...validInput, bannerImage: `products/documents/${randomUUID()}.pdf` },
    { ...validInput, content: "<p>   </p>" },
  ]) {
    assert.equal(eventInputSchema.safeParse(invalid).success, false);
  }
});
