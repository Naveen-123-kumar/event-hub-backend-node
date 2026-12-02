import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import { organizationReportController, platformReportController } from "./report.controller";

const router = Router();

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
