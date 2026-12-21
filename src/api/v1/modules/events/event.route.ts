import { Router } from "express";
import { destroyEvent, editEvent, indexEvents, storeEvent } from "./event.controller.js";

export const eventRouter = Router();
eventRouter.get("/", indexEvents);
eventRouter.post("/", storeEvent);
eventRouter.put("/:id", editEvent);
eventRouter.delete("/:id", destroyEvent);
