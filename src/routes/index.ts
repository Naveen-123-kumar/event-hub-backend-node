import { Router } from "express";
import authRoutes from "../modules/auth/auth.routes";
import organizationRoutes from "../modules/organizations/organization.routes";
import userRoutes from "../modules/users/user.routes";
import eventRoutes from "../modules/events/event.routes";
import ticketRoutes from "../tickets/ticket.routes";
import bookingRoutes from "../bookings/booking.routes";
import paymentRoutes from "../payments/payment.routes";
import reportRoutes from "../reports/report.routes";
import supportRoutes from "../support/support.routes";
import auditRoutes from "../audit/audit.routes";
import platformRoutes from "../modules/platform/platform.routes";
import roleRoutes from "../modules/auth/role.routes";
import notificationRoutes from "../notifications/notification.routes";
import customerRoutes from "../customer/customer.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is healthy",
  });
});

router.use("/auth", authRoutes);
router.use("/organizations", organizationRoutes);
router.use("/users", userRoutes);
router.use("/events", eventRoutes);
router.use("/tickets", ticketRoutes);
router.use("/bookings", bookingRoutes);
router.use("/payments", paymentRoutes);
router.use("/reports", reportRoutes);
router.use("/support", supportRoutes);
router.use("/audit", auditRoutes);
router.use("/settings", platformRoutes);
router.use("/roles", roleRoutes);
router.use("/notifications", notificationRoutes);
router.use("/customer", customerRoutes);

export default router;
