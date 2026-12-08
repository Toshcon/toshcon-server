import { mock } from "node:test";
import { getTableColumns, type Table } from "drizzle-orm";
import { pool } from "../../src/db/index.js";
import { Organisation, OrganisationInvite, userDocuments, users } from "../../src/db/schema/index.js";

export const ids = { organisation: "00000000-0000-4000-8000-000000000001", manager: "00000000-0000-4000-8000-000000000002", recipient: "00000000-0000-4000-8000-000000000003", invitation: "00000000-0000-4000-8000-000000000004", document: "00000000-0000-4000-8000-000000000005", other: "00000000-0000-4000-8000-000000000006" };
export const managerIdentity = { sub: "owner-sub", email: "owner@example.com", name: "Owner", emailVerified: true };
export const recipientIdentity = { sub: "recipient-sub", email: "recipient@example.com", name: "Recipient", emailVerified: true };
const timestamp = new Date("2026-01-01T00:00:00Z");
const person = { id: ids.manager, userType: "dealer" as "dealer" | "oem" | "epc", otherUserType: null, name: "Owner", email: managerIdentity.email, mobileNumber: null,
  isEmailVerified: true, isMobileNumberVerified: false, isAccountVerified: true, totalLoyaltyPoints: 0, isActive: true,
  organisationId: ids.organisation as string | null, organisationRole: "admin" as "admin" | "member" | null, authClientId: managerIdentity.sub, createdAt: timestamp, updatedAt: timestamp };
const org = { id: ids.organisation, name: "Example organisation", gstNumber: "GST", email: "office@example.com", phone: null, address: null, city: null, state: null, pincode: null, country: null,
  isVerified: true, approvalStatus: "approved" as "approved" | "pending" | "rejected", rejectionReason: null as string | null, reviewedAt: timestamp as Date | null, reviewedBy: null as string | null,
  notificationSentAt: null as Date | null, isActive: true, createdAt: timestamp, updatedAt: timestamp };
const invite = { id: ids.invitation, organisationId: ids.organisation, email: recipientIdentity.email, invitedBy: ids.manager,
  expiresAt: new Date(Date.now() + 86400_000), acceptedAt: null as Date | null, acceptedBy: null as string | null, revokedAt: null as Date | null, lastSentAt: null as Date | null, createdAt: timestamp, updatedAt: timestamp };

const row = (table: Table, record: Record<string, unknown>) => Object.keys(getTableColumns(table)).map((key) => record[key] instanceof Date ? (record[key] as Date).toISOString() : record[key]);
function assignments(table: Table, text: string, values: unknown[]) {
  const columns = getTableColumns(table);
  const result: Record<string, unknown> = {};
  const prefix = text.split(" where ")[0]!;
  for (const match of prefix.matchAll(/"([^"]+)" = \$(\d+)/g)) {
    const name = Object.entries(columns).find(([, column]) => column.name === match[1])?.[0];
    if (name) result[name] = values[Number(match[2]) - 1];
  }
  return result;
}

export function workflowDatabase(options: { invitation?: boolean; recipient?: boolean } = {}) {
  const state = {
    organisation: structuredClone(org), manager: structuredClone(person),
    recipient: options.recipient ? { ...structuredClone(person), id: ids.recipient, authClientId: recipientIdentity.sub, email: recipientIdentity.email, name: "Recipient", organisationId: null, organisationRole: null, userType: "normal" } as Record<string, unknown> : null as Record<string, unknown> | null,
    invitation: options.invitation ? structuredClone(invite) as Record<string, unknown> : null as Record<string, unknown> | null,
    documents: [{ id: ids.document, userId: ids.manager, name: "GST.pdf", documentType: "gst_certificate", link: `organisations/${ids.organisation}/gst/${ids.manager}/${ids.document}.pdf`, isVerified: false, verifiedAt: null, createdAt: timestamp, updatedAt: timestamp }],
  };
  const queries: { text: string; values: unknown[] }[] = [];
  const query = async (input: string | { text: string }, values: unknown[] = []) => {
    const text = typeof input === "string" ? input : input.text;
    queries.push({ text, values });
    if (text.includes('left join "organisation"')) {
      const user = values.includes(recipientIdentity.sub) ? state.recipient : state.manager;
      return { rows: user ? [[...row(users, user).filter((_value, index) => Object.keys(getTableColumns(users))[index] !== "authClientId"), ...row(Organisation, state.organisation)]] : [] };
    }
    if (text.includes('from "organisation_invite" inner join')) return { rows: state.invitation ? [[ids.invitation, state.organisation.name, new Date(state.invitation.expiresAt as string).toISOString()]] : [] };
    if (text.includes('from "organisation_invite"')) {
      const matches = state.invitation && (!values.some((value) => typeof value === "string" && value.includes("@")) || values.includes(state.invitation.email));
      return { rows: matches ? [row(OrganisationInvite, state.invitation!)] : [] };
    }
    if (text.includes('from "organisation"')) return { rows: [row(Organisation, state.organisation)] };
    if (text.includes('from "user_documents" inner join')) return { rows: state.documents.map((doc) => [doc.id, doc.name, doc.link, doc.userId, state.manager.name, doc.isVerified, doc.createdAt.toISOString(), doc.verifiedAt]) };
    if (text.includes('from "user_documents"')) return { rows: [] };
    if (text.includes('from "users"')) {
      if (text.startsWith('select "organisation_id"')) return { rows: state.recipient ? [[state.recipient.organisationId]] : [] };
      if (text.startsWith('select "id" from')) return { rows: state.manager.userType === "dealer" ? [[ids.manager]] : [] };
      if (text.startsWith('select "email"')) return { rows: [[state.manager.email]] };
      const user = text.includes('"auth0_client_id" =') || values.includes(ids.recipient) ? state.recipient : state.manager;
      return { rows: user ? [row(users, user)] : [] };
    }
    if (text.startsWith('update "organisation"')) Object.assign(state.organisation, assignments(Organisation, text, values));
    if (text.startsWith('update "organisation_invite"')) {
      Object.assign(state.invitation!, assignments(OrganisationInvite, text, values));
      return { rows: [row(OrganisationInvite, state.invitation!)] };
    }
    if (text.startsWith('update "users"')) Object.assign(state.recipient!, assignments(users, text, values));
    if (text.startsWith('insert into "organisation_invite"')) {
      state.invitation = { ...structuredClone(invite), email: values.find((value) => typeof value === "string" && value.includes("@"))!, expiresAt: values.find((value) => typeof value === "string" && value.includes("T"))! };
      return { rows: [row(OrganisationInvite, state.invitation)] };
    }
    if (text.startsWith('insert into "users"')) {
      state.recipient = { ...structuredClone(person), id: ids.recipient, email: recipientIdentity.email, name: recipientIdentity.name, authClientId: recipientIdentity.sub, organisationRole: "member", isAccountVerified: false };
      return { rows: [[ids.recipient]] };
    }
    if (text.startsWith('insert into "user_documents"')) return { rows: [row(userDocuments, state.documents[0]!)] };
    return { rows: [] };
  };
  mock.method(pool, "query", query);
  mock.method(pool, "connect", async () => ({ query, release() {} }));
  return { state, queries };
}
