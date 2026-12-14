import { Router } from "express";
import {
  createPayment,
  handlePaymentWebhook,
  verifyPayment,
  listPlatformPaymentsController,
  listPaymentRefundsController,
  refundPaymentController,
  listMyPaymentsController,
} from "./payment.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";

const router = Router();

router.get(
  "/me",
  authenticate,
  authorize(Permission.PAYMENT_VIEW_OWN),
  listMyPaymentsController,
);

router.get(
  "/",
  authenticate,
  authorize(Permission.PAYMENT_VIEW),
  listPlatformPaymentsController,
);
router.get(
  "/:paymentId/refunds",
  authenticate,
  authorize(Permission.PAYMENT_VIEW),
  listPaymentRefundsController,
);
router.post(
  "/:paymentId/refunds",
  authenticate,
  authorize(Permission.PAYMENT_MANAGE),
  refundPaymentController,
);

router.post(
  "/create",
  authenticate,
  authorize(Permission.PAYMENT_CREATE),
  createPayment,
);
router.post(
  "/verify",
  authenticate,
  authorize(Permission.PAYMENT_CREATE),
  verifyPayment,
);
router.post("/webhook", handlePaymentWebhook);

export default router;
