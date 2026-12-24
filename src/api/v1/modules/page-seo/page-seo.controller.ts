import { and, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { db } from "../../../../db/index.js";
import { seoMetadata } from "../../../../db/schema/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { pageSeoPathSchema } from "../../../../validations/index.js";

export async function showPageSeo(request: Request, response: Response) {
  const path = pageSeoPathSchema.safeParse(request.query.path);
  if (!path.success) throw new HttpError(400, "Invalid page path.");

  const [record] = await db
    .select({
      metaTitle: seoMetadata.metaTitle,
      metaDescription: seoMetadata.metaDescription,
      canonicalUrl: seoMetadata.canonicalUrl,
      ogTitle: seoMetadata.ogTitle,
      ogDescription: seoMetadata.ogDescription,
      ogImage: seoMetadata.ogImage,
      robotsIndex: seoMetadata.robotsIndex,
      robotsFollow: seoMetadata.robotsFollow,
      extraMeta: seoMetadata.extraMeta,
      schemaJson: seoMetadata.schemaJson,
    })
    .from(seoMetadata)
    .where(and(eq(seoMetadata.path, path.data), eq(seoMetadata.isActive, true)))
    .limit(1);

  response.setHeader("Cache-Control", "no-store");
  response.json(record ?? null);
}
