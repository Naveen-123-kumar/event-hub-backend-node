import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { authorize, authorizeAny } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import { organizationReportController, platformReportController } from "./report.controller";
import {
  createBookingReportController, downloadReportController, getReportJobController,
  listReportJobsController, retryReportJobController, validateCsvController,
} from "./report-job.controller";

const router = Router();
const reportAccess = authorizeAny(Permission.REPORT_PLATFORM_VIEW, Permission.REPORT_ORGANIZATION_VIEW, Permission.REGISTRATION_VIEW);

router.post("/bookings", authenticate, reportAccess, createBookingReportController);
router.post("/tickets", authenticate, reportAccess, createBookingReportController);
router.post("/validate-csv", authenticate, reportAccess, validateCsvController);
router.get("/jobs", authenticate, reportAccess, listReportJobsController);
router.get("/jobs/:jobId", authenticate, reportAccess, getReportJobController);
router.get("/jobs/:jobId/download", authenticate, reportAccess, downloadReportController);
router.post("/jobs/:jobId/retry", authenticate, reportAccess, retryReportJobController);

router.get(
  "/platform",
  authenticate,
  authorize(Permission.REPORT_PLATFORM_VIEW),
  platformReportController,
);

router.get(
  "/organization",
  authenticate,
  authorize(Permission.REPORT_ORGANIZATION_VIEW),
  organizationReportController,
);

export default router;
