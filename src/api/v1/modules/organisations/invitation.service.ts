import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, OrganisationInvite, users } from "../../../../db/schema/index.js";
import { getProfile } from "../auth/auth.service.js";
import type { CognitoIdentity } from "../../../../utils/cognito.js";
import { HttpError } from "../../../../utils/http-error.js";
import { mailer } from "../../../../utils/email.js";
import { organisationInvitationMail } from "../../../../utils/email-templates.js";

const expiresIn = 7 * 24 * 60 * 60 * 1000;
const pending = [isNull(OrganisationInvite.acceptedAt), isNull(OrganisationInvite.revokedAt)];

async function requireManager(identity: CognitoIdentity) {
  if (!identity.emailVerified) throw new HttpError(401, "Verify your email before continuing.");
  const user = await getProfile(identity);
  if (!user?.organisationId || user.organisationRole !== "admin" || !user.organisation?.isActive || !user.organisation.isVerified || user.organisation.approvalStatus !== "approved") {
    throw new HttpError(403, "Only an admin of an approved, active organisation can invite members.");
  }
  return user;
}

export async function getOrganisationTeam(identity: CognitoIdentity) {
  const user = await requireManager(identity);
  const [members, invitations] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, role: users.organisationRole, isActive: users.isActive })
      .from(users).where(eq(users.organisationId, user.organisationId!)).orderBy(users.name, users.id),
    db.select().from(OrganisationInvite).where(eq(OrganisationInvite.organisationId, user.organisationId!))
      .orderBy(desc(OrganisationInvite.createdAt), OrganisationInvite.id),
  ]);
  return { members, invitations };
}

export function listReceivedInvitations(identity: CognitoIdentity) {
  if (!identity.emailVerified) throw new HttpError(401, "Verify your email before continuing.");
  return db.select({ id: OrganisationInvite.id, organisationName: Organisation.name, expiresAt: OrganisationInvite.expiresAt })
    .from(OrganisationInvite).innerJoin(Organisation, eq(Organisation.id, OrganisationInvite.organisationId))
    .where(and(sql`lower(${OrganisationInvite.email}) = ${identity.email.toLowerCase()}`, ...pending,
      gt(OrganisationInvite.expiresAt, new Date()), eq(Organisation.isActive, true), eq(Organisation.isVerified, true), eq(Organisation.approvalStatus, "approved")))
    .orderBy(desc(OrganisationInvite.createdAt), OrganisationInvite.id);
}

async function deliverInvitation(invitation: typeof OrganisationInvite.$inferSelect, organisationName: string, invitedBy: string) {
  const notification = await mailer.send({ to: invitation.email, ...organisationInvitationMail(organisationName, invitedBy, invitation.expiresAt) });
  if (notification.status === "sent") {
    try { await db.update(OrganisationInvite).set({ lastSentAt: new Date() }).where(eq(OrganisationInvite.id, invitation.id)); }
    catch { /* The invitation is persisted and the email was sent; a later retry remains available. */ }
  }
  return { invitation, notification };
}

export async function inviteOrganisationMember(identity: CognitoIdentity, email: string) {
  const manager = await requireManager(identity);
  const invitation = await db.transaction(async (tx) => {
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, manager.organisationId!)).for("update");
    const [currentManager] = await tx.select().from(users).where(eq(users.id, manager.id)).for("update");
    if (!organisation?.isActive || !organisation.isVerified || organisation.approvalStatus !== "approved" || !currentManager?.isActive || currentManager.organisationId !== organisation.id || currentManager.organisationRole !== "admin") {
      throw new HttpError(403, "Your organisation access has changed. Refresh and try again.");
    }
    const [existingUser] = await tx.select({ organisationId: users.organisationId }).from(users).where(sql`lower(${users.email}) = ${email}`);
    if (existingUser?.organisationId) throw new HttpError(409, "This account already belongs to an organisation.");
    const [existingInvite] = await tx.select().from(OrganisationInvite).where(and(eq(OrganisationInvite.organisationId, organisation.id),
      sql`lower(${OrganisationInvite.email}) = ${email}`, ...pending));
    if (existingInvite) throw new HttpError(409, "An invitation already exists. Use Resend invitation instead.");
    const [created] = await tx.insert(OrganisationInvite).values({ organisationId: organisation.id, email, invitedBy: manager.id, expiresAt: new Date(Date.now() + expiresIn) }).returning();
    if (!created) throw new Error("Invitation was not created");
    return created;
  });
  return deliverInvitation(invitation, manager.organisation!.name, manager.name);
}

export async function resendOrganisationInvitation(identity: CognitoIdentity, id: string) {
  const manager = await requireManager(identity);
  const invitation = await db.transaction(async (tx) => {
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, manager.organisationId!)).for("update");
    const [currentManager] = await tx.select().from(users).where(eq(users.id, manager.id)).for("update");
    if (!organisation?.isActive || !organisation.isVerified || organisation.approvalStatus !== "approved" || !currentManager?.isActive || currentManager.organisationRole !== "admin" || currentManager.organisationId !== organisation.id) throw new HttpError(403, "Your organisation access has changed.");
    const [invitation] = await tx.select().from(OrganisationInvite).where(and(eq(OrganisationInvite.id, id), eq(OrganisationInvite.organisationId, organisation.id))).for("update");
    if (!invitation) throw new HttpError(404, "Invitation not found.");
    if (invitation.acceptedAt || invitation.revokedAt) throw new HttpError(409, "This invitation is no longer pending.");
    if (Date.now() - invitation.updatedAt.getTime() < 60_000) throw new HttpError(429, "Wait one minute before resending this invitation.");
    const [updated] = await tx.update(OrganisationInvite).set({ expiresAt: new Date(Date.now() + expiresIn), updatedAt: new Date() }).where(eq(OrganisationInvite.id, id)).returning();
    return updated!;
  });
  return deliverInvitation(invitation, manager.organisation!.name, manager.name);
}

export async function revokeOrganisationInvitation(identity: CognitoIdentity, id: string) {
  const manager = await requireManager(identity);
  return db.transaction(async (tx) => {
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, manager.organisationId!)).for("update");
    const [currentManager] = await tx.select().from(users).where(eq(users.id, manager.id)).for("update");
    if (!organisation?.isActive || !currentManager?.isActive || currentManager.organisationRole !== "admin" || currentManager.organisationId !== organisation.id) throw new HttpError(403, "Your organisation access has changed.");
    const [invitation] = await tx.select().from(OrganisationInvite).where(and(eq(OrganisationInvite.id, id), eq(OrganisationInvite.organisationId, organisation.id))).for("update");
    if (!invitation) throw new HttpError(404, "Invitation not found.");
    if (invitation.acceptedAt) throw new HttpError(409, "This invitation has already been accepted.");
    if (!invitation.revokedAt) await tx.update(OrganisationInvite).set({ revokedAt: new Date(), updatedAt: new Date() }).where(eq(OrganisationInvite.id, id));
  });
}

export async function acceptOrganisationInvitation(identity: CognitoIdentity, id: string) {
  if (!identity.emailVerified) throw new HttpError(401, "Verify your email before continuing.");
  const [initial] = await db.select().from(OrganisationInvite).where(and(eq(OrganisationInvite.id, id), sql`lower(${OrganisationInvite.email}) = ${identity.email.toLowerCase()}`));
  if (!initial?.organisationId) throw new HttpError(404, "Invitation not found for your email address.");
  await db.transaction(async (tx) => {
    const [organisation] = await tx.select().from(Organisation).where(eq(Organisation.id, initial.organisationId!)).for("update");
    const [invitation] = await tx.select().from(OrganisationInvite).where(eq(OrganisationInvite.id, id)).for("update");
    if (!invitation || invitation.email.toLowerCase() !== identity.email.toLowerCase() || invitation.organisationId !== organisation?.id) throw new HttpError(404, "Invitation not found.");
    if (!organisation.isActive || !organisation.isVerified || organisation.approvalStatus !== "approved") throw new HttpError(409, "This organisation is not currently approved and active.");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identity.sub}, 0))`);
    const [existing] = await tx.select().from(users).where(eq(users.authClientId, identity.sub)).for("update");
    if (existing && (!existing.isActive || existing.email.toLowerCase() !== identity.email.toLowerCase() || existing.organisationId && existing.organisationId !== organisation.id)) throw new HttpError(409, "Your account cannot join this organisation. Contact support if you need to change organisations.");
    if (invitation.acceptedAt && existing?.id === invitation.acceptedBy && existing.organisationId === organisation.id) return;
    if (invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= new Date()) throw new HttpError(409, "This invitation has expired or is no longer available. Ask your organisation admin for another invitation.");
    const [inviter] = invitation.invitedBy ? await tx.select().from(users).where(eq(users.id, invitation.invitedBy)) : [];
    if (!inviter?.isActive || inviter.organisationId !== organisation.id || inviter.organisationRole !== "admin" || !["dealer", "oem", "epc"].includes(inviter.userType)) throw new HttpError(409, "The inviter no longer has permission to add members.");
    let memberId = existing?.id;
    if (existing) {
      if (!existing.organisationId) await tx.update(users).set({ organisationId: organisation.id, organisationRole: "member", userType: inviter.userType,
        otherUserType: null, isAccountVerified: inviter.userType !== "dealer" || (existing.userType === inviter.userType && existing.isAccountVerified), updatedAt: new Date() }).where(eq(users.id, existing.id));
    } else {
      const [member] = await tx.insert(users).values({ authClientId: identity.sub, name: identity.name, email: identity.email.toLowerCase(), isEmailVerified: true,
        userType: inviter.userType, organisationId: organisation.id, organisationRole: "member", isAccountVerified: inviter.userType !== "dealer" }).returning({ id: users.id });
      memberId = member!.id;
    }
    await tx.update(OrganisationInvite).set({ acceptedAt: new Date(), acceptedBy: memberId!, updatedAt: new Date() }).where(eq(OrganisationInvite.id, id));
  });
}
