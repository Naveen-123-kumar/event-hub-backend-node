import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import {
  broadcastNotificationController,
  deleteNotificationController,
  listNotificationsController,
  markNotificationReadController,
} from "./notification.controller";

const router = Router();
router.get("/", authenticate, listNotificationsController);
router.patch("/:notificationId/read", authenticate, markNotificationReadController);
router.delete("/:notificationId", authenticate, deleteNotificationController);
router.post(
  "/broadcast",
  authenticate,
  authorize(Permission.NOTIFICATION_MANAGE),
  broadcastNotificationController,
);
export default router;
