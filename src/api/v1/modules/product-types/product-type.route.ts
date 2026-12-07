import { Router } from "express";
import { editProductType, indexProductTypes, showProductType, storeProductType, updateProductTypeOrder } from "./product-type.controller.js";

export const productTypeRouter = Router();
productTypeRouter.get("/", indexProductTypes);
productTypeRouter.post("/", storeProductType);
productTypeRouter.put("/order", updateProductTypeOrder);
productTypeRouter.get("/:id", showProductType);
productTypeRouter.put("/:id", editProductType);
