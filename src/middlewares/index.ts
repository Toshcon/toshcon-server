import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../utils/http-error.js";

export const errorHandler: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({ message: error.message });
    return;
  }
  if (error instanceof ZodError) {
    response.status(400).json({ message: error.issues[0]?.message ?? "Invalid request." });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    response.status(400).json({ message: "Invalid JSON body." });
    return;
  }
  if (error?.type === "entity.too.large") {
    response.status(413).json({ message: "Request body is too large." });
    return;
  }

  const resource = request.originalUrl.split("?")[0]?.split("/")[3];
  const code = error?.cause?.code || error?.code;
  if (resource === "careers" || resource === "applications") {
    if (resource === "careers" && code === "23505") {
      const constraint = error?.cause?.constraint || error?.constraint;
      const field = constraint === "careers_slug_idx" ? "slug" : "Job ID";
      response.status(409).json({ message: `This ${field} is already in use.` });
      return;
    }
    response.status(500).json({ message: resource === "careers"
      ? "Could not complete the job posting request. Please try again."
      : "Could not complete the application request. Please try again." });
    return;
  }
  if (resource === "products") {
    if (code === "23505") {
      response.status(409).json({ message: "A product already uses this Zoho ID, SKU, or slug." });
      return;
    }
    if (code === "23503") {
      response.status(400).json({ message: "The selected category or product type no longer exists. Reload and try again." });
      return;
    }
    response.status(500).json({ message: "Could not complete the product request. Please try again." });
    return;
  }
  if (resource === "product-categories" || resource === "product-types") {
    const subject = resource === "product-categories" ? "category" : "product type";
    if (code === "23505") {
      response.status(409).json({ message: subject === "category"
        ? "A category already uses this slug."
        : "A product type in this category already uses this slug." });
      return;
    }
    if (code === "23503") {
      if ((error?.cause?.constraint || error?.constraint) === "products_type_category_fk") {
        response.status(409).json({ message: "This product type is used by products and cannot be moved to another category." });
        return;
      }
      response.status(400).json({ message: "The selected category no longer exists. Reload and try again." });
      return;
    }
    response.status(500).json({ message: `Could not complete the ${subject} request. Please try again.` });
    return;
  }
  if (resource === "events") {
    if (code === "23505") {
      response.status(409).json({ message: "An event already uses this slug." });
      return;
    }
    response.status(500).json({ message: "Could not complete the event request. Please try again." });
    return;
  }
  response.status(500).json({ message: "Unable to load records. Please try again." });
};
