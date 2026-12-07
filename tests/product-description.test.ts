import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeProductDescription } from "../src/utils/product-description.js";
import { productDetailsSchema } from "../src/validations/index.js";

const key = "products/images/00000000-0000-4000-8000-000000000001.png";

test("rich descriptions preserve headings, lists, marks, links and alignment", () => {
  const html = '<h2 style="text-align:right">Details</h2><p><strong>Bold</strong> <em>Italic</em> <s>Strike</s> <u>Underline</u> <mark>Highlight</mark></p><ul><li><p>Bullet</p></li></ul><ol><li><p>Numbered</p></li></ol><p><a href="https://example.com">Specification</a></p>';
  const result = sanitizeProductDescription(html)!;
  for (const expected of ['<h2 style="text-align:right">', "<strong>", "<em>", "<s>", "<u>", "<mark>", "<ul>", "<ol>", 'href="https://example.com"', 'rel="noopener noreferrer nofollow"']) assert.ok(result.includes(expected), expected);
  assert.equal(sanitizeProductDescription(result), result);
});

test("description image keys are preserved and resolved through the authenticated file route", () => {
  const result = sanitizeProductDescription(`<p>Diagram</p><img src="https://expired.example/image?signature=old" data-storage-key="${key}" alt="Meter diagram" onerror="alert(1)">`)!;
  assert.ok(result.includes(`data-storage-key="${key}"`));
  assert.ok(result.includes(`/api/admin/uploads/file?key=${encodeURIComponent(key)}`));
  assert.doesNotMatch(result, /expired|signature|onerror/);
  assert.equal(sanitizeProductDescription(result), result);
});

test("rich descriptions discard active content, unsafe links, external images and arbitrary styles", () => {
  const html = '<script>alert(1)</script><style>body{display:none}</style><svg onload="alert(1)"></svg><p onclick="alert(1)" style="text-align:left;position:fixed;background:url(javascript:alert(1))">Safe</p><a href="javascript:alert(1)">Link</a><img src="data:image/png;base64,abc"><img src="https://external.example/image.png"><iframe src="https://external.example"></iframe>';
  const result = sanitizeProductDescription(html)!;
  assert.doesNotMatch(result, /script|alert|onload|onclick|position|background|svg|iframe|<img/);
  assert.ok(result.includes('<p style="text-align:left">Safe</p>'));
  assert.ok(result.includes("Link"));
});

test("legacy plain descriptions remain intact and the existing size limit still applies", () => {
  const text = "Pressure < 5 & > 1\nSecond line";
  assert.equal(sanitizeProductDescription(text), text);
  assert.equal(sanitizeProductDescription(null), null);
  const input = {
    name: "Meter", slug: "meter", sku: null, description: '<p onclick="bad()"><b>Rich</b></p>', stockQuantity: 0,
    productCategoryId: key.split("/")[2]!.slice(0, -4), productTypeId: key.split("/")[2]!.slice(0, -4),
    bannerImage: null, isActive: true, productGroup: null, productCode: null, hsnCode: null, gstRate: null, unitPrice: "100.00", dealerPrice: null,
  };
  assert.equal(productDetailsSchema.parse(input).description, "<p><strong>Rich</strong></p>");
  assert.equal(productDetailsSchema.safeParse({ ...input, description: "x".repeat(50001) }).success, false);
});
