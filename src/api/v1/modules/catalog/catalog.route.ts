import { Router } from "express";
import { indexCatalog, showCatalogFile, showCatalogProduct } from "./catalog.controller.js";

export const catalogRouter = Router();
catalogRouter.get("/products", indexCatalog);
catalogRouter.get("/products/:id/file", showCatalogFile);
catalogRouter.get("/products/:slug", showCatalogProduct);
