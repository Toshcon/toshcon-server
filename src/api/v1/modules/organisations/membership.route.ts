import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { requireCognitoAuth } from "../../../../middlewares/cognito-auth.js";
import { approvalIdSchema, organisationInvitationSchema } from "../../../../validations/index.js";
import { HttpError } from "../../../../utils/http-error.js";
import { acceptOrganisationInvitation, getOrganisationTeam, inviteOrganisationMember, listReceivedInvitations, resendOrganisationInvitation, revokeOrganisationInvitation } from "./invitation.service.js";

export function createMembershipRouter(auth: RequestHandler = requireCognitoAuth) {
  const router = Router();
  router.use(auth);
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, keyGenerator: (_request, response) => response.locals.identity.sub,
    standardHeaders: "draft-8", legacyHeaders: false, message: { message: "Too many invitation requests. Try again later." } });
  router.get("/team", async (_request, response) => response.json({ data: await getOrganisationTeam(response.locals.identity) }));
  router.get("/invitations", async (_request, response) => response.json({ data: await listReceivedInvitations(response.locals.identity) }));
  router.post("/invitations", limiter, async (request, response) => {
    const input = organisationInvitationSchema.safeParse(request.body);
    if (!input.success) throw new HttpError(400, "Enter a valid email address.");
    response.status(201).json(await inviteOrganisationMember(response.locals.identity, input.data.email));
  });
  router.post("/invitations/:id/resend", limiter, async (request, response) => {
    const id = approvalIdSchema.parse(request.params.id);
    response.json(await resendOrganisationInvitation(response.locals.identity, id));
  });
  router.delete("/invitations/:id", async (request, response) => {
    await revokeOrganisationInvitation(response.locals.identity, approvalIdSchema.parse(request.params.id));
    response.json({ message: "Invitation revoked." });
  });
  router.post("/invitations/:id/accept", limiter, async (request, response) => {
    await acceptOrganisationInvitation(response.locals.identity, approvalIdSchema.parse(request.params.id));
    response.json({ message: "You have joined the organisation." });
  });
  return router;
}
