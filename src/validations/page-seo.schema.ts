import { z } from "zod";

export const pageSeoPathSchema = z.enum(["/about", "/contact"]);
