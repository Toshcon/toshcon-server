import { Router, type RequestHandler } from "express";
import { getUsers, updateUserApproval, getGstCertificates, saveGstCertificate, readGstCertificate } from "./user.controller.js";
import { requireCognitoAuth } from "../../../../middlewares/cognito-auth.js";
import { requireAdmin } from "../../../../middlewares/admin-auth.js";

export function createUserRouter(auth: RequestHandler = requireCognitoAuth, admin: RequestHandler = requireAdmin) {
  const router = Router();
  router.use(auth);
  router.get("/me/gst-certificates", getGstCertificates);
  router.post("/me/gst-certificates", saveGstCertificate);
  router.get("/me/gst-certificates/:id/file", readGstCertificate);
  router.get("/", admin, getUsers);
  router.patch("/:id/approval", admin, updateUserApproval);
  return router;
}
export const userRouter = createUserRouter();
