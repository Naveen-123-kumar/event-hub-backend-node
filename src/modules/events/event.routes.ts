import { Router } from "express";

import { authenticate } from "../../middleware/auth.middleware";
import { optionalAuthenticate } from "../../middleware/optional-auth.middleware";
import { authorize } from "../../middleware/authorization.middleware";
import { Permission } from "../auth/auth.types";

import {
  createEventController,
  createEventUploadController,
  deleteEventController,
  eventRegistrationsController,
  getEventController,
  getEventsController,
  publishEventController,
  setEventStatusController,
  unpublishEventController,
  updateEventController,
  reportEventController,
  listEventReportsController,
  reviewEventReportController,
} from "./event.controller";

const router = Router();

router.post(
  "/:eventId/reports",
  authenticate,
  authorize(Permission.EVENT_REPORT_CREATE),
  reportEventController,
);
router.get(
  "/reports",
  authenticate,
  authorize(Permission.EVENT_MODERATE),
  listEventReportsController,
);
router.patch(
  "/reports/:reportId",
  authenticate,
  authorize(Permission.EVENT_MODERATE),
  reviewEventReportController,
);

router.post(
  "/",
  authenticate,
  authorize(Permission.EVENT_CREATE),
  createEventController,
);
router.post(
  "/uploads",
  authenticate,
  authorize(Permission.EVENT_CREATE),
  createEventUploadController,
);
router.get("/", optionalAuthenticate, getEventsController);
router.get("/:eventId", optionalAuthenticate, getEventController);
router.get(
  "/:eventId/registrations",
  authenticate,
  authorize(Permission.REGISTRATION_VIEW),
  eventRegistrationsController,
);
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
router.patch(
  "/:eventId/unpublish",
  authenticate,
  authorize(Permission.EVENT_PUBLISH),
  unpublishEventController,
);
router.patch(
  "/:eventId/status",
  authenticate,
  authorize(Permission.EVENT_UPDATE),
  setEventStatusController,
);
router.delete(
  "/:eventId",
  authenticate,
  authorize(Permission.EVENT_DELETE),
  deleteEventController,
);

export default router;
