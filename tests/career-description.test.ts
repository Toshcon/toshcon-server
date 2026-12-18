import assert from "node:assert/strict";
import { test } from "node:test";
import { careerInputSchema } from "../src/validations/index.js";

const input = {
  jobId: "ENG-001", title: "Engineer", slug: "engineer", department: null,
  location: "Delhi", employmentType: "full_time", experience: null, requirements: null,
  linkedinUrl: null, closesAt: null, isActive: true,
};

test("job descriptions retain formatting and remove unsafe content", () => {
  const description = '<h2>Role</h2><p onclick="bad()" style="text-align:center;position:fixed"><strong>Engineer</strong></p><ul><li>Design</li></ul><a href="javascript:bad()">Link</a><script>bad()</script><img src="https://example.com/test.png">';
  const parsed = careerInputSchema.parse({ ...input, description });
  assert.ok(parsed.description.includes("<h2>Role</h2>"));
  assert.ok(parsed.description.includes('<p style="text-align:center"><strong>Engineer</strong></p>'));
  assert.ok(parsed.description.includes("<ul><li>Design</li></ul>"));
  assert.doesNotMatch(parsed.description, /onclick|position|javascript|<script|<img/);
  assert.equal(careerInputSchema.parse({ ...input, description: parsed.description }).description, parsed.description);
});

test("job descriptions require visible text and retain legacy plain text", () => {
  for (const description of ["", " ", "<p></p>", "<p><br></p>", "<p>&nbsp;</p>", "<script>bad()</script>", "x".repeat(50001)]) {
    assert.equal(careerInputSchema.safeParse({ ...input, description }).success, false);
  }
  const plain = "Pressure < 5 & > 1\nSecond line";
  assert.equal(careerInputSchema.parse({ ...input, description: plain }).description, plain);
});
