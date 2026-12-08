import { desc, eq, getTableColumns } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, users } from "../../../../db/schema/index.js";
import { HttpError } from "../../../../utils/http-error.js";

// Authentication provider identifiers stay on the server.
const { authClientId: _authClientId, ...userColumns } = getTableColumns(users);

export function listUsers() {
  return db.select({ ...userColumns, organisation: Organisation })
    .from(users)
    .leftJoin(Organisation, eq(users.organisationId, Organisation.id))
    .orderBy(desc(users.createdAt), users.id);
}

export async function approveUser(id: string, approved: boolean) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, id)).for("update");
    if (!user) throw new HttpError(404, "User not found.");
    if (user.userType !== "dealer") throw new HttpError(409, "Only dealer accounts require manual approval.");
    if (approved && (!user.isActive || !user.isEmailVerified)) throw new HttpError(409, "Only active users with a verified email can be approved.");
    await tx.update(users).set({ isAccountVerified: approved, updatedAt: new Date() }).where(eq(users.id, id));
  });
}
