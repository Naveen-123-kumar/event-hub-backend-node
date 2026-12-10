import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";
import { listAuditEventsController } from "./audit.controller";

const router = Router();
router.get("/", authenticate, authorize(Permission.AUDIT_VIEW), listAuditEventsController);
export default router;
