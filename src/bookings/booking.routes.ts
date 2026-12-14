import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import { authorize, authorizeAny } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";

import {
  createBookingController,
  getBookingByIdController,
  getMyBookingsController,
  listBookingsController,
  cancelBookingController,
  requestBookingRefundController,
} from "./booking.controller";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize(Permission.BOOKING_CREATE),
  createBookingController,
);

router.get(
  "/me",
  authenticate,
  authorize(Permission.BOOKING_VIEW_OWN),
  getMyBookingsController,
);

router.get(
  "/",
  authenticate,
  authorize(Permission.BOOKING_VIEW),
  listBookingsController,
);

router.get(
  "/:bookingId",
  authenticate,
  authorizeAny(Permission.BOOKING_VIEW_OWN, Permission.BOOKING_VIEW),
  getBookingByIdController,
);

router.patch(
  "/:bookingId/cancel",
  authenticate,
  authorize(Permission.BOOKING_CANCEL_OWN),
  cancelBookingController,
);

router.post(
  "/:bookingId/cancel",
  authenticate,
  authorize(Permission.BOOKING_CANCEL_OWN),
  cancelBookingController,
);

router.post(
  "/:bookingId/refund-request",
  authenticate,
  authorize(Permission.BOOKING_VIEW_OWN),
  requestBookingRefundController,
);

export default router;
