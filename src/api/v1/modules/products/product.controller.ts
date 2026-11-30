import type { Request, Response, ErrorRequestHandler } from "express";
import { productCreateSchema, productDetailsSchema, productDocumentsSchema, productIdSchema, productImagesSchema } from "../../../../validations/index.js";
import { createProduct, getProduct, getProductOptions, listProducts, ProductError, saveDetails, saveFiles } from "./product.service.js";

function idFrom(request: Request) {
  const result = productIdSchema.safeParse(request.params.id);
  if (!result.success) throw new ProductError(400, "Invalid product ID.");
  return result.data;
}

export async function indexProducts(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listProducts());
}
export async function storeProduct(request: Request, response: Response) {
  const input = productCreateSchema.safeParse(request.body);
  if (!input.success) throw new ProductError(400, input.error.issues[0]?.message || "Check the product details.");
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
  if (!input.success) throw new ProductError(400, input.error.issues[0]?.message || "Check the product details.");
  response.json(await saveDetails(id, input.data));
}
export async function updateFiles(request: Request, response: Response) {
  const id = idFrom(request);
  const kind = request.params.kind;
  if (kind !== "images" && kind !== "documents") throw new ProductError(404, "Unknown product section.");
  const input = (kind === "images" ? productImagesSchema : productDocumentsSchema).safeParse(request.body);
  if (!input.success) throw new ProductError(400, input.error.issues[0]?.message || "Check the product files.");
  response.json(await saveFiles(id, kind, input.data));
}

export const productErrorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ProductError) {
    response.status(error.status).json({ message: error.message });
    return;
  }
  const code = error?.cause?.code || error?.code;
  if (code === "23505") {
    response.status(409).json({ message: "A product already uses this Zoho ID, SKU, or slug." });
    return;
  }
  if (code === "23503") {
    response.status(400).json({ message: "The selected category or product type no longer exists. Reload and try again." });
    return;
  }
  response.status(500).json({ message: "Could not complete the product request. Please try again." });
};
