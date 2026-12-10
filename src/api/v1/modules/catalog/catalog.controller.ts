import type { Request, Response } from "express";
import { catalogSlugSchema, productIdSchema, storageKeySchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { getCatalogFileUrl, getCatalogProduct, listCatalogProducts } from "./catalog.service.js";

export async function indexCatalog(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listCatalogProducts());
}

export async function showCatalogProduct(request: Request, response: Response) {
  const slug = catalogSlugSchema.safeParse(request.params.slug);
  if (!slug.success) throw new HttpError(400, "Invalid product slug.");
  response.setHeader("Cache-Control", "no-store");
  response.json(await getCatalogProduct(slug.data));
}

export async function showCatalogFile(request: Request, response: Response) {
  const id = productIdSchema.safeParse(request.params.id);
  const key = storageKeySchema.safeParse(request.query.key);
  if (!id.success || !key.success) throw new HttpError(400, "Invalid product file.");
  response.setHeader("Cache-Control", "no-store");
  response.json({ url: await getCatalogFileUrl(id.data, key.data) });
}
