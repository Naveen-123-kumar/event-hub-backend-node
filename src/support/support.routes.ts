import { Router } from "express";
import { listBookingsController } from "../bookings/booking.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";

const router = Router();

router.get(
  "/bookings",
  authenticate,
  authorize(Permission.SUPPORT_VIEW),
  listBookingsController,
);

export default router;
