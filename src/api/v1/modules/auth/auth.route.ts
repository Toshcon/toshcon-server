import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireCognitoAuth } from "../../../../middlewares/cognito-auth.js";
import { requireAdmin } from "../../../../middlewares/admin-auth.js";
import { register, confirm, resend, me, onboarding, login, refresh, logout, forgot, reset } from "./auth.controller.js";

export const authRouter = Router();
const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." } });
const sessionLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." } });
authRouter.post("/login", publicLimiter, login);
authRouter.post("/refresh", sessionLimiter, refresh);
authRouter.post("/logout", sessionLimiter, logout);
authRouter.post("/forgot-password", publicLimiter, forgot);
authRouter.post("/reset-password", publicLimiter, reset);
authRouter.post("/signup", publicLimiter, register);
authRouter.post("/confirm", publicLimiter, confirm);
authRouter.post("/resend", publicLimiter, resend);
authRouter.get("/me", requireCognitoAuth, me);
authRouter.get("/admin-session", requireCognitoAuth, requireAdmin, (_request, response) => {
  response.set("Cache-Control", "no-store").json({ email: response.locals.identity.email });
});
authRouter.post("/onboarding", requireCognitoAuth, onboarding);
