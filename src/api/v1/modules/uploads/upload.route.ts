import { Router } from "express";
import { createUpload, readUpload } from "./upload.controller.js";

export const uploadRouter = Router();

uploadRouter.get("/file", readUpload);
uploadRouter.post("/:kind", createUpload);
