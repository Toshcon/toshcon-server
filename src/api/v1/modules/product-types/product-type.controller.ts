import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { productIdSchema, productTypeCreateSchema, productTypeOrderSchema } from "../../../../validations/index.js";
import { createProductType, getProductType, listProductTypes, reorderProductTypes, updateProductType } from "./product-type.service.js";

export async function indexProductTypes(request: Request, response: Response) {
  const categoryId = request.query.categoryId;
  if (categoryId !== undefined && !productIdSchema.safeParse(categoryId).success) throw new HttpError(400, "Invalid category ID.");
  response.setHeader("Cache-Control", "no-store");
  response.json(await listProductTypes(categoryId as string | undefined));
}

export async function storeProductType(request: Request, response: Response) {
  const input = productTypeCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product type details.");
  response.status(201).json(await createProductType(input.data));
}

export async function showProductType(request: Request, response: Response) {
  const id = productIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid product type ID.");
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProductType(id.data));
}

export async function editProductType(request: Request, response: Response) {
  const id = productIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid product type ID.");
  const input = productTypeCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product type details.");
  response.json(await updateProductType(id.data, input.data));
}

export async function updateProductTypeOrder(request: Request, response: Response) {
  const input = productTypeOrderSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the product type order.");
  response.setHeader("Cache-Control", "no-store");
  response.json(await reorderProductTypes(input.data));
}
