import { desc } from "drizzle-orm";
import { db } from "../../../../db/index.js";
import { Organisation } from "../../../../db/schema/index.js";

export function listOrganisations() {
  return db.select().from(Organisation).orderBy(desc(Organisation.createdAt), Organisation.id);
}
