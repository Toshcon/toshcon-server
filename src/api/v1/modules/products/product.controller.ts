import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { productCreateSchema, productDetailsSchema, productDocumentsSchema, productIdSchema, productImagesSchema, productSeoSchema } from "../../../../validations/index.js";
import { createProduct, getProduct, getProductImages, getProductDocuments, getProductOptions, listProducts, saveDetails, saveImages, saveDocuments, saveSeo } from "./product.service.js";

function idFrom(request: Request) {
  const result = productIdSchema.safeParse(request.params.id);
  if (!result.success) throw new HttpError(400, "Invalid product ID.");
  return result.data;
}

export async function indexProducts(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listProducts());
}
export async function storeProduct(request: Request, response: Response) {
  const input = productCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product details.");
  response.status(201).json(await createProduct(input.data));
}
export async function showProduct(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProduct(idFrom(request)));
}
export async function productOptions(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProductOptions());
}
export async function updateDetails(request: Request, response: Response) {
  const id = idFrom(request);
  const input = productDetailsSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product details.");
  response.json(await saveDetails(id, input.data));
}

export async function updateSeo(request: Request, response: Response) {
  const id = idFrom(request);
  const input = productSeoSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product SEO fields.");
  response.json(await saveSeo(id, input.data));
}
export async function showProductImages(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProductImages(idFrom(request)));
}

export async function showProductDocuments(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProductDocuments(idFrom(request)));
}

export async function updateImages(request: Request, response: Response) {
  const id = idFrom(request);
  const input = productImagesSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product images.");
  response.json(await saveImages(id, input.data));
}

export async function updateDocuments(request: Request, response: Response) {
  const id = idFrom(request);
  const input = productDocumentsSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product documents.");
  response.json(await saveDocuments(id, input.data));
}
