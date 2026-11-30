import type { ErrorRequestHandler } from "express";
import { HttpError } from "../utils/http-error.js";

export function catalogErrorHandler(subject: "category" | "product type"): ErrorRequestHandler {
  return (error, _request, response, _next) => {
    if (error instanceof HttpError) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    const code = error?.cause?.code || error?.code;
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
  };
}
