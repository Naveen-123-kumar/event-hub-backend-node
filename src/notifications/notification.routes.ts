import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import {
  broadcastNotificationController,
  deleteNotificationController,
  listNotificationsController,
  markAllReadController,
  markNotificationReadController,
  unreadCountController,
} from "./notification.controller";

const router = Router();
router.get("/", authenticate, listNotificationsController);
router.get("/unread-count", authenticate, unreadCountController);
router.patch("/read-all", authenticate, markAllReadController);
router.patch("/:notificationId/read", authenticate, markNotificationReadController);
router.delete("/:notificationId", authenticate, deleteNotificationController);
router.post(
  "/broadcast",
  authenticate,
  authorize(Permission.NOTIFICATION_MANAGE),
  broadcastNotificationController,
);
export default router;
