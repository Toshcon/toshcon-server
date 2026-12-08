import assert from "node:assert/strict";
import { after, afterEach, beforeEach, mock, test } from "node:test";
import { once } from "node:events";
import { closeDb } from "../src/db/index.js";
import { createApp } from "../src/app.js";
import { createCognitoAuth } from "../src/middlewares/cognito-auth.js";
import { createAdminAuth } from "../src/middlewares/admin-auth.js";
import { mailer, type MailResult } from "../src/utils/email.js";
import { HttpError } from "../src/utils/http-error.js";
import { organisationInvitationSchema, organisationRejectionSchema } from "../src/validations/index.js";
import { inviteOrganisationMember, acceptOrganisationInvitation, resendOrganisationInvitation, revokeOrganisationInvitation, listReceivedInvitations } from "../src/api/v1/modules/organisations/invitation.service.js";
import { approveOrganisation, rejectOrganisation, resendOrganisationNotification } from "../src/api/v1/modules/organisations/organisation.service.js";
import { attachGstCertificate } from "../src/api/v1/modules/users/gst.service.js";
import { s3 } from "../src/utils/s3.js";
import { ids, managerIdentity, recipientIdentity, workflowDatabase } from "./helpers/workflow-database.js";

let deliveryStatus: MailResult["status"];
let deliveries: Parameters<typeof mailer.send>[0][];
beforeEach(() => {
  deliveryStatus = "not_configured"; deliveries = [];
  mock.method(mailer, "isConfigured", () => deliveryStatus !== "not_configured");
  mock.method(mailer, "send", async (input) => { deliveries.push(input); return { status: deliveryStatus }; });
});
afterEach(() => mock.restoreAll());
after(() => closeDb());
const status = (code: number) => (error: unknown) => error instanceof HttpError && error.status === code;

test("organisation rejection requires a reason and invitation input cannot assign membership privileges", () => {
  assert.equal(organisationRejectionSchema.safeParse({ reason: "bad", certificateIds: [] }).success, false);
  assert.equal(organisationRejectionSchema.safeParse({ reason: "Please upload the complete GST certificate.", certificateIds: [] }).success, true);
  assert.equal(organisationInvitationSchema.parse({ email: "  Recipient@Example.com " }).email, recipientIdentity.email);
  for (const patch of [{ role: "admin" }, { organisationId: ids.other }, { isAccountVerified: true }]) assert.equal(organisationInvitationSchema.safeParse({ email: recipientIdentity.email, ...patch }).success, false);
});

test("rejection persists its reason and reviewer before sending mail and can be approved later", async () => {
  const { state, queries } = workflowDatabase();
  deliveryStatus = "sent";
  const rejected = await rejectOrganisation(ids.organisation, "Please submit a clearer certificate.", [ids.document], "platform-admin-sub");
  assert.equal(state.organisation.approvalStatus, "rejected");
  assert.equal(state.organisation.isVerified, false);
  assert.equal(state.organisation.rejectionReason, "Please submit a clearer certificate.");
  assert.equal(state.organisation.reviewedBy, "platform-admin-sub");
  assert.equal(rejected.notification.status, "sent");
  assert.equal(deliveries[0]?.to, "office@example.com");
  assert.match(deliveries[0]!.text, /clearer certificate/);
  assert.ok(queries.findIndex((query) => query.text === "commit") < queries.findLastIndex((query) => query.text.startsWith('update "organisation"')));
  assert.equal((await approveOrganisation(ids.organisation, true, [ids.document], "platform-admin-sub")).notification.status, "sent");
  assert.equal(state.organisation.approvalStatus, "approved");
  assert.equal(state.organisation.rejectionReason, null);
  assert.equal(deliveries.length, 2);
});

test("stale rejection cannot overwrite a new submission and email failure does not undo a decision", async () => {
  const { state, queries } = workflowDatabase();
  await assert.rejects(rejectOrganisation(ids.organisation, "Please correct the GST details.", [], "admin"), status(409));
  assert.ok(!queries.some((query) => query.text.startsWith("update")));
  deliveryStatus = "failed";
  const result = await rejectOrganisation(ids.organisation, "Please correct the GST details.", [ids.document], "admin");
  assert.equal(result.notification.status, "failed");
  assert.equal(state.organisation.approvalStatus, "rejected");
  assert.equal(state.organisation.notificationSentAt, null);
  deliveryStatus = "sent";
  assert.equal((await resendOrganisationNotification(ids.organisation)).notification.status, "sent");
  assert.equal((await resendOrganisationNotification(ids.organisation)).notification.status, "already_sent");
  assert.equal(deliveries.length, 2);
});

test("a fresh certificate clears rejection and reopens review", async () => {
  const { state } = workflowDatabase();
  state.organisation.isVerified = false; state.organisation.approvalStatus = "rejected"; state.organisation.rejectionReason = "Unreadable certificate";
  mock.method(s3, "send", async () => ({ ContentLength: 3, ContentType: "application/pdf" }));
  await attachGstCertificate(managerIdentity, { key: state.documents[0]!.link, name: "New GST.pdf" });
  assert.equal(state.organisation.approvalStatus, "pending");
  assert.equal(state.organisation.rejectionReason, null);
  assert.equal(state.organisation.reviewedAt, null);
});

test("organisation admins persist invitations before mail and cannot create duplicates", async () => {
  const { state, queries } = workflowDatabase();
  deliveryStatus = "sent";
  const result = await inviteOrganisationMember(managerIdentity, recipientIdentity.email);
  assert.equal(result.notification.status, "sent");
  assert.equal(state.invitation?.email, recipientIdentity.email);
  assert.equal(state.invitation?.invitedBy, ids.manager);
  assert.equal(deliveries[0]?.to, recipientIdentity.email);
  assert.match(deliveries[0]!.html, /cid:toshcon-logo/);
  assert.ok(queries.some((query) => query.text === "commit"));
  await assert.rejects(inviteOrganisationMember(managerIdentity, recipientIdentity.email), status(409));
  assert.equal(deliveries.length, 1);
});

test("members and unapproved organisation admins cannot invite users", async () => {
  const { state } = workflowDatabase();
  state.manager.organisationRole = "member";
  await assert.rejects(inviteOrganisationMember(managerIdentity, recipientIdentity.email), status(403));
  state.manager.organisationRole = "admin"; state.organisation.isVerified = false;
  await assert.rejects(inviteOrganisationMember(managerIdentity, recipientIdentity.email), status(403));
  assert.equal(deliveries.length, 0);
});

test("new recipients can accept before onboarding and receive member access without automatic user approval", async () => {
  const { state, queries } = workflowDatabase({ invitation: true });
  await acceptOrganisationInvitation(recipientIdentity, ids.invitation);
  assert.equal(state.recipient?.organisationRole, "member");
  assert.equal(state.recipient?.organisationId, ids.organisation);
  assert.equal(state.recipient?.isAccountVerified, false);
  assert.ok(state.invitation?.acceptedAt);
  assert.equal(state.invitation?.acceptedBy, ids.recipient);
  assert.ok(queries.some((query) => query.text.includes("pg_advisory_xact_lock")));
  await acceptOrganisationInvitation(recipientIdentity, ids.invitation);
  assert.equal(queries.filter((query) => query.text.startsWith('insert into "users"')).length, 1);
});

test("accepting as an existing unlinked user preserves identity and loyalty points while changing the business type", async () => {
  const { state } = workflowDatabase({ invitation: true, recipient: true });
  state.recipient!.totalLoyaltyPoints = 123;
  await acceptOrganisationInvitation(recipientIdentity, ids.invitation);
  assert.equal(state.recipient?.organisationRole, "member");
  assert.equal(state.recipient?.userType, "dealer");
  assert.equal(state.recipient?.isAccountVerified, false);
  assert.equal(state.recipient?.totalLoyaltyPoints, 123);
});

test("OEM and EPC invitations auto-approve new members and existing normal accounts", async () => {
  for (const userType of ["oem", "epc"] as const) {
    for (const recipient of [false, true]) {
      mock.restoreAll();
      const { state, queries } = workflowDatabase({ invitation: true, recipient });
      state.manager.userType = userType;
      await acceptOrganisationInvitation(recipientIdentity, ids.invitation);
      const query = queries.find((item) => item.text.startsWith(recipient ? 'update "users"' : 'insert into "users"'))!;
      assert.ok(query);
      if (recipient) {
        assert.equal(state.recipient?.userType, userType);
        assert.equal(state.recipient?.isAccountVerified, true);
      } else {
        const columns = query.text.match(/insert into "users" \(([^)]+)\) values \(([^)]+)\)/)!;
        const index = columns[1]!.split(",").map((value) => value.trim().replaceAll('"', "")).indexOf("is_account_verified");
        const parameter = columns[2]!.split(",")[index]!.trim();
        assert.equal(query.values[Number(parameter.slice(1)) - 1], true);
      }
    }
  }
});

test("invitations cannot be accepted by another email, unverified identity, or a user in another organisation", async () => {
  const { state } = workflowDatabase({ invitation: true, recipient: true });
  await assert.rejects(acceptOrganisationInvitation({ ...recipientIdentity, email: "attacker@example.com" }, ids.invitation), status(404));
  await assert.rejects(acceptOrganisationInvitation({ ...recipientIdentity, emailVerified: false }, ids.invitation), status(401));
  state.recipient!.organisationId = ids.other;
  await assert.rejects(acceptOrganisationInvitation(recipientIdentity, ids.invitation), status(409));
  assert.equal(state.invitation?.acceptedAt, null);
});

test("expired, revoked and now-unapproved invitations are rejected without creating a member", async () => {
  const { state } = workflowDatabase({ invitation: true });
  state.invitation!.expiresAt = new Date(Date.now() - 1000);
  await assert.rejects(acceptOrganisationInvitation(recipientIdentity, ids.invitation), status(409));
  state.invitation!.expiresAt = new Date(Date.now() + 86400_000); state.invitation!.revokedAt = new Date();
  await assert.rejects(acceptOrganisationInvitation(recipientIdentity, ids.invitation), status(409));
  state.invitation!.revokedAt = null; state.organisation.approvalStatus = "rejected";
  await assert.rejects(acceptOrganisationInvitation(recipientIdentity, ids.invitation), status(409));
  assert.equal(state.recipient, null);
});

test("resend refreshes expiration, throttles repeated attempts, and revoke disables acceptance", async () => {
  const { state } = workflowDatabase({ invitation: true });
  deliveryStatus = "sent";
  assert.equal((await resendOrganisationInvitation(managerIdentity, ids.invitation)).notification.status, "sent");
  await assert.rejects(resendOrganisationInvitation(managerIdentity, ids.invitation), status(429));
  await revokeOrganisationInvitation(managerIdentity, ids.invitation);
  assert.ok(state.invitation?.revokedAt);
  await assert.rejects(acceptOrganisationInvitation(recipientIdentity, ids.invitation), status(409));
});

test("received invitations are filtered by verified email, expiry and organisation status", async () => {
  const { queries } = workflowDatabase({ invitation: true });
  await listReceivedInvitations(recipientIdentity);
  const query = queries.at(-1)!;
  assert.ok(query.values.includes(recipientIdentity.email));
  assert.match(query.text, /"accepted_at" is null/);
  assert.match(query.text, /"revoked_at" is null/);
  assert.match(query.text, /"expires_at" >/);
  assert.ok(query.values.includes("approved"));
});

test("new HTTP routes enforce platform admin versus organisation permissions", async () => {
  workflowDatabase({ invitation: true });
  const target = createApp({ authenticate: createCognitoAuth(async (token) => {
    if (token === "owner") return managerIdentity;
    if (token === "recipient") return recipientIdentity;
    if (token === "platform") return { ...managerIdentity, email: "platform@example.com" };
    throw new Error("Invalid token");
  }), authorizeAdmin: createAdminAuth(["platform@example.com"]) });
  const server = target.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  try {
    for (const path of ["membership/team", "membership/invitations"]) assert.equal((await fetch(`${base}/${path}`)).status, 401);
    const reject = (token: string, reason: string) => fetch(`${base}/organisations/${ids.organisation}/rejection`, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ reason, certificateIds: [ids.document] }) });
    assert.equal((await reject("owner", "Please submit a clear certificate.")).status, 403);
    assert.equal((await reject("platform", "bad")).status, 400);
    assert.equal((await reject("platform", "Please submit a clear certificate.")).status, 200);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});
