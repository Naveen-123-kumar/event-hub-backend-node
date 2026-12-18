import { Router } from "express";

import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/authorization.middleware";

import { Permission } from "../auth/auth.types";

import {
  createEventManagerController,
  createOrganizationAdminController,
  createSupportAgentController,
  deleteOwnAccountController,
  deleteUserController,
  getUserController,
  getEventManagerAssignmentsController,
  getEventManagersController,
  getUsersController,
  updateEventManagerAssignmentsController,
  updateEventManagerController,
  updateEventManagerStatusController,
  updateUserController,
  updateUserRoleController,
  updateUserStatusController,
} from "./user.controller";

const router = Router();

router.get(
  "/event-managers",
  authenticate,
  authorize(Permission.USER_VIEW),
  getEventManagersController,
);
router.post(
  "/event-managers",
  authenticate,
  authorize(Permission.USER_CREATE),
  createEventManagerController,
);
router.get(
  "/event-managers/:userId/events",
  authenticate,
  authorize(Permission.USER_VIEW),
  getEventManagerAssignmentsController,
);
router.put(
  "/event-managers/:userId/events",
  authenticate,
  authorize(Permission.USER_UPDATE),
  updateEventManagerAssignmentsController,
);
router.patch(
  "/event-managers/:userId/status",
  authenticate,
  authorize(Permission.EVENT_MANAGER_MANAGE),
  updateEventManagerStatusController,
);
router.patch(
  "/event-managers/:userId",
  authenticate,
  authorize(Permission.USER_UPDATE),
  updateEventManagerController,
);

router.post(
  "/organization-admin",
  authenticate,
  authorize(Permission.USER_CREATE),
  createOrganizationAdminController,
);

router.post(
  "/support-agents",
  authenticate,
  authorize(Permission.USER_CREATE),
  createSupportAgentController,
);

router.get(
  "/",
  authenticate,
  authorize(Permission.USER_VIEW),
  getUsersController,
);

router.get(
  "/:userId",
  authenticate,
  authorize(Permission.USER_VIEW),
  getUserController,
);

router.patch(
  "/:userId",
  authenticate,
  authorize(Permission.USER_UPDATE),
  updateUserController,
);

router.patch(
  "/:userId/role",
  authenticate,
  authorize(Permission.USER_ASSIGN_ROLE),
  updateUserRoleController,
);

router.patch(
  "/:userId/status",
  authenticate,
  authorize(Permission.USER_MANAGE_STATUS),
  updateUserStatusController,
);

router.delete("/me", authenticate, deleteOwnAccountController);

router.delete(
  "/:userId",
  authenticate,
  authorize(Permission.USER_DELETE),
  deleteUserController,
);

export default router;
