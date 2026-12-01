import { desc, eq, getTableColumns } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation, users } from "../../../../db/schema/index.js";

// Authentication provider identifiers stay on the server.
const { authClientId: _authClientId, ...userColumns } = getTableColumns(users);

export function listUsers() {
  return db.select({ ...userColumns, organisation: Organisation })
    .from(users)
    .leftJoin(Organisation, eq(users.organisationId, Organisation.id))
    .orderBy(desc(users.createdAt), users.id);
}
