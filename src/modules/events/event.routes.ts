import { Router } from "express";

import { authenticate } from "../../middleware/auth.middleware";
import { optionalAuthenticate } from "../../middleware/optional-auth.middleware";
import { authorize } from "../../middleware/authorization.middleware";
import { Permission } from "../auth/auth.types";

import {
  createEventController,
  deleteEventController,
  getEventController,
  getEventsController,
  publishEventController,
  updateEventController,
} from "./event.controller";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize(Permission.EVENT_CREATE),
  createEventController,
);
router.get("/", optionalAuthenticate, getEventsController);
router.get("/:eventId", optionalAuthenticate, getEventController);
router.patch(
  "/:eventId",
  authenticate,
  authorize(Permission.EVENT_UPDATE),
  updateEventController,
);
router.put(
  "/:eventId",
  authenticate,
  authorize(Permission.EVENT_UPDATE),
  updateEventController,
);
router.patch(
  "/:eventId/publish",
  authenticate,
  authorize(Permission.EVENT_PUBLISH),
  publishEventController,
);
router.delete(
  "/:eventId",
  authenticate,
  authorize(Permission.EVENT_DELETE),
  deleteEventController,
);

export default router;
