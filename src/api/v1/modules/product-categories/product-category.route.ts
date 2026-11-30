import { Router } from "express";
import { catalogErrorHandler } from "../../../../middlewares/catalog-error.js";
import { editProductCategory, indexProductCategories, showProductCategory, storeProductCategory } from "./product-category.controller.js";

export const productCategoryRouter = Router();
productCategoryRouter.get("/", indexProductCategories);
productCategoryRouter.post("/", storeProductCategory);
productCategoryRouter.get("/:id", showProductCategory);
productCategoryRouter.put("/:id", editProductCategory);
productCategoryRouter.use(catalogErrorHandler("category"));
