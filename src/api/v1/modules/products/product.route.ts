import { Router } from "express";
import { indexProducts, productOptions, showProduct, storeProduct, updateDetails, updateFiles, productErrorHandler } from "./product.controller.js";

export const productRouter = Router();
productRouter.get("/", indexProducts);
productRouter.post("/", storeProduct);
productRouter.get("/options", productOptions);
productRouter.get("/:id", showProduct);
productRouter.put("/:id/details", updateDetails);
productRouter.put("/:id/:kind", updateFiles);
productRouter.use(productErrorHandler);
