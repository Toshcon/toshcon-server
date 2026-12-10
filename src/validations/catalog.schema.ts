import { z } from "zod";

export const catalogSlugSchema = z.string().min(1).max(250).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
