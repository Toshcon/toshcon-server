import { Router } from "express";
import { indexProducts, productOptions, showProduct, storeProduct, updateDetails, updateImages, updateDocuments, showProductImages, showProductDocuments, productErrorHandler } from "./product.controller.js";

export const productRouter = Router();
productRouter.get("/", indexProducts);
productRouter.post("/", storeProduct);
productRouter.get("/options", productOptions);
productRouter.get("/:id", showProduct);
productRouter.put("/:id/details", updateDetails);
productRouter.get("/:id/images", showProductImages);
productRouter.get("/:id/documents", showProductDocuments);
productRouter.put("/:id/images", updateImages);
productRouter.put("/:id/documents", updateDocuments);
productRouter.use(productErrorHandler);
