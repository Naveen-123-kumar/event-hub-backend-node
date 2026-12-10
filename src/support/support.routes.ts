import { Router } from "express";
import { listBookingsController } from "../bookings/booking.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import {
  createSupportTicketController,
  listSupportTicketsController,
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
router.patch(
  "/tickets/:ticketId",
  authenticate,
  authorize(Permission.SUPPORT_MANAGE),
  updateSupportTicketController,
);

router.get(
  "/bookings",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  listBookingsController,
);

export default router;
