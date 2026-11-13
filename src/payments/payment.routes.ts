import { Router } from "express";
import { createPayment, handlePaymentWebhook, verifyPayment } from "./payment.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";

const router = Router();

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
