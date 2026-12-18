import { Router } from "express";
import { listBookingsController } from "../bookings/booking.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import {
  createSupportTicketController,
  getSupportDashboardController,
  getSupportTicketController,
  listSupportTicketsController,
  addSupportMessageController,
  updateSupportTicketController,
} from "./support.controller";

const router = Router();

router.post(
  "/tickets",
  authenticate,
  authorize(Permission.SUPPORT_CREATE),
  createSupportTicketController,
);
router.get(
  "/tickets",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  listSupportTicketsController,
);
router.get(
  "/dashboard",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  getSupportDashboardController,
);
router.get(
  "/tickets/:ticketId",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  getSupportTicketController,
);
router.patch(
  "/tickets/:ticketId",
  authenticate,
  authorize(Permission.SUPPORT_MANAGE),
  updateSupportTicketController,
);
router.post(
  "/tickets/:ticketId/messages",
  authenticate,
  authorize(Permission.SUPPORT_CREATE),
  addSupportMessageController,
);

router.get(
  "/bookings",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  listBookingsController,
);

export default router;
