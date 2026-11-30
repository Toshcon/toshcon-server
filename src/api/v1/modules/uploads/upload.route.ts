import { Router, type ErrorRequestHandler } from "express";
import multer from "multer";
import { MAX_UPLOAD_SIZE } from "../../../../validations/index.js";
import { createUpload, readUpload } from "./upload.controller.js";

export const uploadRouter = Router();
const multipart = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE, files: 1, fields: 0, parts: 1 },
});

uploadRouter.get("/file", readUpload);
uploadRouter.post("/:kind", multipart.single("file"), createUpload);

const uploadError: ErrorRequestHandler = (error, _request, response, _next) => {
  response.status(400).json({
    message: error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
      ? "Files must be 10 MB or smaller."
      : "Choose one valid file per upload request.",
  });
};
uploadRouter.use(uploadError);
