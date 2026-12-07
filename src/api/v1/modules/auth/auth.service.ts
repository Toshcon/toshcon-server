import { eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { users, Organisation } from "../../../../db/schema/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import type { CognitoIdentity } from "../../../../utils/cognito.js";
import type { OnboardingInput } from "../../../../validations/index.js";

const { authClientId: _authClientId, ...columns } = getTableColumns(users);

export async function getProfile(identity: CognitoIdentity) {
  const [user] = await db.select({ ...columns, organisation: Organisation })
    .from(users).leftJoin(Organisation, eq(users.organisationId, Organisation.id))
    .where(eq(users.authClientId, identity.sub)).limit(1);
  if (user && !user.isActive) throw new HttpError(403, "Your account is inactive. Contact support.");
  return user ?? null;
}

export async function completeOnboarding(identity: CognitoIdentity, input: OnboardingInput) {
  try {
    await db.transaction(async (tx) => {
      // The legacy auth0_client_id column stores the Cognito subject. Serialize
      // onboarding by that immutable subject without requiring a schema migration.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identity.sub}, 0))`);
      const [existing] = await tx.select({ id: users.id, isActive: users.isActive })
        .from(users).where(eq(users.authClientId, identity.sub)).limit(1);
      if (existing) {
        if (!existing.isActive) throw new HttpError(403, "Your account is inactive. Contact support.");
        return;
      }
      let organisationId: string | null = null;
      if ("organisation" in input) {
        const [organisation] = await tx.insert(Organisation).values({
          ...input.organisation, gstNumber: input.organisation.gstNumber || null,
          isVerified: input.userType !== "dealer",
          approvalStatus: input.userType === "dealer" ? "pending" : "approved",
        }).returning({ id: Organisation.id });
        if (!organisation) throw new Error("Organisation was not created");
        organisationId = organisation.id;
      }
      await tx.insert(users).values({
        authClientId: identity.sub, name: identity.name, email: identity.email,
        isEmailVerified: identity.emailVerified, userType: input.userType,
        otherUserType: input.userType === "other" ? input.otherUserType : null,
        organisationId, organisationRole: organisationId ? "admin" : null,
        isAccountVerified: input.userType !== "dealer",
      });
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string }; code?: string });
    if (cause.cause?.code === "23505" || cause.code === "23505") {
      throw new HttpError(409, "An account or organisation with these details already exists. Contact support if you need to join an organisation.");
    }
    throw error;
  }
  return getProfile(identity);
}
