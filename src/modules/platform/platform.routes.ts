import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/authorization.middleware";
import { Permission } from "../auth/auth.types";
import {
  getPlatformSettingsController,
  updatePlatformSettingsController,
} from "./platform.controller";

const router = Router();
router.get("/", authenticate, authorize(Permission.SETTINGS_VIEW), getPlatformSettingsController);
router.patch("/", authenticate, authorize(Permission.SETTINGS_MANAGE), updatePlatformSettingsController);
export default router;
