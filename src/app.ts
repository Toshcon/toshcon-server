import cors from "cors";
import express, { type RequestHandler } from "express";
import { healthRouter } from "./api/v1/modules/health/health.route.js";
import { createUserRouter } from "./api/v1/modules/users/user.route.js";
import { createOrganisationRouter } from "./api/v1/modules/organisations/organisation.route.js";
import { env } from "./env.js";
import { createUploadRouter } from "./api/v1/modules/uploads/upload.route.js";
import { productRouter } from "./api/v1/modules/products/product.route.js";
import { catalogRouter } from "./api/v1/modules/catalog/catalog.route.js";
import { productCategoryRouter } from "./api/v1/modules/product-categories/product-category.route.js";
import { productTypeRouter } from "./api/v1/modules/product-types/product-type.route.js";
import { authRouter } from "./api/v1/modules/auth/auth.route.js";
import { errorHandler } from "./middlewares/index.js";
import { requireCognitoAuth } from "./middlewares/cognito-auth.js";
import { requireAdmin } from "./middlewares/admin-auth.js";
import { createMembershipRouter } from "./api/v1/modules/organisations/membership.route.js";
import { createEnquiryRouter } from "./api/v1/modules/enquiries/enquiry.route.js";
import { applicationRouter, careerRouter } from "./api/v1/modules/careers/career.route.js";
import { eventRouter } from "./api/v1/modules/events/event.route.js";
import { pageSeoRouter } from "./api/v1/modules/page-seo/page-seo.route.js";

export function createApp({ authenticate = requireCognitoAuth, authorizeAdmin = requireAdmin }: {
  authenticate?: RequestHandler;
  authorizeAdmin?: RequestHandler;
} = {}) {
  const app = express();

  app.use(cors({ origin: [env.ADMIN_ORIGIN, env.CLIENT_ORIGIN] }));
  app.use(express.json());
  app.use("/health", healthRouter);
  app.use("/api/v1/page-seo", pageSeoRouter);
  app.use("/api/v1/admin/health", authenticate, authorizeAdmin, healthRouter);
  app.use("/api/v1/uploads", createUploadRouter(authenticate, authorizeAdmin));
  app.use("/api/v1/products", authenticate, authorizeAdmin, productRouter);
  app.use("/api/v1/catalog", authenticate, catalogRouter);
  app.use("/api/v1/enquiries", authenticate, createEnquiryRouter(authorizeAdmin));
  app.use("/api/v1/product-categories", authenticate, authorizeAdmin, productCategoryRouter);
  app.use("/api/v1/product-types", authenticate, authorizeAdmin, productTypeRouter);
  app.use("/api/v1/careers", authenticate, authorizeAdmin, careerRouter);
  app.use("/api/v1/applications", authenticate, authorizeAdmin, applicationRouter);
  app.use("/api/v1/events", authenticate, authorizeAdmin, eventRouter);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/membership", createMembershipRouter(authenticate));
  app.use("/api/v1/users", createUserRouter(authenticate, authorizeAdmin));
  app.use("/api/v1/organisations", createOrganisationRouter(authenticate, authorizeAdmin));

  app.use(errorHandler);
  return app;
}

export const app = createApp();
