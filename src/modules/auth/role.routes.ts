import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/authorization.middleware";
import { Permission } from "./auth.types";
import { getRolePermissionsController } from "./role.controller";

const router = Router();
router.get("/", authenticate, authorize(Permission.ROLE_VIEW), getRolePermissionsController);
export default router;
