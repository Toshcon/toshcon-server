import { Router } from "express";
import { destroyEvent, editEvent, indexEvents, storeEvent, updateEventSeo } from "./event.controller.js";

export const eventRouter = Router();
eventRouter.get("/", indexEvents);
eventRouter.post("/", storeEvent);
eventRouter.put("/:id", editEvent);
eventRouter.put("/:id/seo", updateEventSeo);
eventRouter.delete("/:id", destroyEvent);
