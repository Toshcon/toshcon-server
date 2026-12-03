import { Router, type RequestHandler } from "express";
import { getOrganisations, getOrganisationReview, updateOrganisationApproval, rejectOrganisationRequest, retryOrganisationNotification, readOrganisationCertificate } from "./organisation.controller.js";
import { requireCognitoAuth } from "../../../../middlewares/cognito-auth.js";
import { requireAdmin } from "../../../../middlewares/admin-auth.js";

export function createOrganisationRouter(auth: RequestHandler = requireCognitoAuth, admin: RequestHandler = requireAdmin) {
  const router = Router();
  router.use(auth, admin);
  router.get("/", getOrganisations);
  router.get("/:id/review", getOrganisationReview);
  router.patch("/:id/approval", updateOrganisationApproval);
  router.patch("/:id/rejection", rejectOrganisationRequest);
  router.post("/:id/notification", retryOrganisationNotification);
  router.get("/:id/certificates/:documentId/file", readOrganisationCertificate);
  return router;
}
export const organisationRouter = createOrganisationRouter();
