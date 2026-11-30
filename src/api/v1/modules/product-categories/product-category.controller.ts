import type { Request, Response } from "express";
import { HttpError } from "../../../../utils/http-error.js";
import { productCategoryCreateSchema, productCategoryWithTypesSchema, productIdSchema } from "../../../../validations/index.js";
import { createProductCategory, getProductCategory, listProductCategories, updateProductCategory } from "./product-category.service.js";

export async function indexProductCategories(_request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  response.json(await listProductCategories());
}

export async function storeProductCategory(request: Request, response: Response) {
  const input = productCategoryWithTypesSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the category details.");
  response.status(201).json(await createProductCategory(input.data));
}

export async function showProductCategory(request: Request, response: Response) {
  const id = productIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid category ID.");
  response.setHeader("Cache-Control", "no-store");
  response.json(await getProductCategory(id.data));
}

export async function editProductCategory(request: Request, response: Response) {
  const id = productIdSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(400, "Invalid category ID.");
  const input = productCategoryCreateSchema.safeParse(request.body);
  if (!input.success) throw new HttpError(400, input.error.issues[0]?.message || "Check the category details.");
  response.json(await updateProductCategory(id.data, input.data));
}
