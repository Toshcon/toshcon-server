import { closeDb, db } from "../index.js";
import { seoMetadata } from "../schema/seo-metadata.js";

try {
  await db
    .insert(seoMetadata)
    .values([
      {
        path: "/about",
        metaTitle: "About us | Toshcon",
        metaDescription: "Learn about the Toshcon product and enquiry portal.",
      },
      {
        path: "/contact",
        metaTitle: "Contact us | Toshcon",
        metaDescription: "Contact Toshcon about products through the enquiry portal.",
      },
    ])
    .onConflictDoNothing({ target: seoMetadata.path });
} finally {
  await closeDb();
}
