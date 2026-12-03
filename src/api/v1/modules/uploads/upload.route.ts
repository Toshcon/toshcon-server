import { Router, type RequestHandler } from "express";
import { createUpload, readUpload } from "./upload.controller.js";
import { requireCognitoAuth } from "../../../../middlewares/cognito-auth.js";
import { requireAdmin } from "../../../../middlewares/admin-auth.js";

export function createUploadRouter(auth: RequestHandler = requireCognitoAuth, admin: RequestHandler = requireAdmin) {
  const router = Router();
  router.use(auth);
  router.get("/file", admin, readUpload);
  router.post("/", (request, response, next) => {
    if (request.body?.kind === "gst") return next();
    return admin(request, response, next);
  }, createUpload);
  return router;
}

export const uploadRouter = createUploadRouter();
