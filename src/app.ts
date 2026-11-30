import cors from "cors";
import express from "express";
import { healthRouter } from "./api/v1/modules/health/health.route.js";
import { env } from "./env.js";
import { uploadRouter } from "./api/v1/modules/uploads/upload.route.js";
import { productRouter } from "./api/v1/modules/products/product.route.js";
import { productCategoryRouter } from "./api/v1/modules/product-categories/product-category.route.js";
import { productTypeRouter } from "./api/v1/modules/product-types/product-type.route.js";

export const app = express();

app.use(cors({ origin: env.ADMIN_ORIGIN }));
app.use(express.json());
app.use("/health", healthRouter);
app.use("/api/v1/uploads", uploadRouter);
app.use("/api/v1/products", productRouter);
app.use("/api/v1/product-categories", productCategoryRouter);
app.use("/api/v1/product-types", productTypeRouter);
