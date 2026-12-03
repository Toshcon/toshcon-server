import assert from "node:assert/strict";
import { test } from "node:test";
import { createMailer, createRawMail } from "../src/utils/email.js";
import { organisationDecisionMail, organisationInvitationMail } from "../src/utils/email-templates.js";

const message = { to: "recipient@example.com", ...organisationInvitationMail("Example organisation", "Owner", new Date("2027-01-01T00:00:00Z")) };

test("transactional emails embed the Toshcon logo and provide HTML and plain-text alternatives", async () => {
  const raw = (await createRawMail(message, "toshcon@avtechnosys.com")).toString();
  assert.match(raw, /From: Toshcon <toshcon@avtechnosys.com>/);
  assert.match(raw, /To: recipient@example.com/);
  assert.match(raw, /multipart\/related/);
  assert.match(raw, /multipart\/alternative/);
  assert.match(raw, /Content-Type: image\/png/);
  assert.match(raw, /Content-ID: <toshcon-logo>/);
  for (const type of ["text/html", "text/plain"]) {
    const section = raw.split(`Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n`)[1]!.split("\r\n--")[0]!;
    const decoded = Buffer.from(section, "base64").toString();
    assert.match(decoded, /Example organisation/);
    assert.match(decoded, /invitations/);
    if (type === "text/html") assert.match(decoded, /cid:toshcon-logo/);
  }
});

test("mail templates escape untrusted names and rejection reasons", () => {
  const rejection = organisationDecisionMail('<img src=x onerror="bad()">', "rejected", '<script>alert("x")</script>\nUpload a clearer document.');
  assert.doesNotMatch(rejection.html, /<script>|<img src=x/);
  assert.match(rejection.html, /&lt;script&gt;/);
  assert.match(rejection.text, /Upload a clearer document/);
  const approval = organisationDecisionMail("Example organisation", "approved");
  assert.match(approval.html, /approved/);
  assert.doesNotMatch(approval.html, /Reason:/);
});

test("long Unicode subjects are folded safely without creating additional mail headers", async () => {
  const subject = "Organisation " + "😀".repeat(150) + "\r\nBcc: ignored text";
  const raw = (await createRawMail({ ...message, subject })).toString();
  const header = raw.split("Subject: ")[1]!.split("\r\nMIME-Version")[0]!;
  assert.ok(header.split("\r\n").every((line) => line.length < 78));
  const decoded = [...header.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((match) => Buffer.from(match[1]!, "base64").toString()).join("");
  assert.equal(decoded, subject);
  assert.doesNotMatch(raw, /\r\nBcc:/);
});

test("SES utility sends a raw branded message with the selected sender", async () => {
  let count = 0;
  const send = createMailer({ enabled: true, from: "toshcon@avtechnosys.com" }, async (input) => {
    count++;
    assert.equal(input.FromEmailAddress, "toshcon@avtechnosys.com");
    assert.deepEqual(input.Destination?.ToAddresses, [message.to]);
    assert.match(Buffer.from(input.Content!.Raw!.Data!).toString(), /Content-ID: <toshcon-logo>/);
    return {};
  });
  assert.deepEqual(await send(message), { status: "sent" });
  assert.equal(count, 1);
});

test("missing SES configuration and provider failure never report a sent message", async () => {
  let calls = 0;
  const disabled = createMailer({ enabled: false }, async () => { calls++; });
  assert.deepEqual(await disabled(message), { status: "not_configured" });
  assert.equal(calls, 0);
  const failing = createMailer({ enabled: true }, async () => { throw new Error("private provider details"); });
  assert.deepEqual(await failing(message), { status: "failed" });
  assert.deepEqual(await failing({ ...message, to: "recipient@example.com\r\nBcc: attacker@example.com" }), { status: "failed" });
});
