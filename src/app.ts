import cors from "cors";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { healthRouter } from "./api/v1/modules/health/health.route.js";
import { userRouter } from "./api/v1/modules/users/user.route.js";
import { organisationRouter } from "./api/v1/modules/organisations/organisation.route.js";
import { env } from "./env.js";
import { authRouter } from "./api/v1/modules/auth/auth.route.js";
import { HttpError } from "./utils/http-error.js";
import { ZodError } from "zod";

export const app = express();

app.use(cors({ origin: [env.ADMIN_ORIGIN, env.CLIENT_ORIGIN] }));
app.use(express.json());
app.use("/health", healthRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/organisations", organisationRouter);

const handleApiError: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof HttpError) {
    response.status(error.status).json({ message: error.message });
    return;
  }
  if (error instanceof ZodError) {
    response.status(400).json({ message: error.issues[0]?.message ?? "Invalid request." });
    return;
  }
  response.status(500).json({ message: "Unable to load records. Please try again." });
};
app.use(handleApiError);
