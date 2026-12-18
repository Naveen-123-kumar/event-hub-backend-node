import { Request, Response } from "express";
import {
  createEventManagerSchema,
  createOrganizationAdminSchema,
  createSupportAgentSchema,
  getUsersQuerySchema,
  updateEventManagerAssignmentsSchema,
  updateEventManagerSchema,
  updateEventManagerStatusSchema,
  updateUserRoleSchema,
  updateUserSchema,
  updateUserStatusSchema,
  userIdSchema,
} from "./user.validation";

import {
  createOrganizationAdmin,
  createSupportAgent,
  createEventManager,
  deleteUser,
  getEventManagerAssignments,
  getEventManagers,
  getUserById,
  getUsers,
  updateEventManager,
  updateEventManagerAssignments,
  updateUser,
  updateUserRole,
  updateUserStatus,
} from "./user.service";
import { recordAuditEvent } from "../../audit/audit.service";
import { httpStatus } from "../events/event-access";

function auditOrganizationId(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "object" && "_id" in value) {
    const id = value._id;
    return id === null || id === undefined ? undefined : String(id);
  }
  return String(value);
}

export const createOrganizationAdminController = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }
    if (req.user.role !== "super_admin") {
      return res.status(403).json({
        success: false,
        message: "Only a Super Admin can create Organization Admin accounts",
      });
    }

    const data = createOrganizationAdminSchema.parse(req.body);
    const user = await createOrganizationAdmin(data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.organization_admin_created",
      targetType: "user",
      targetId: String(user.id),
      organizationId: data.organizationId,
      metadata: { role: user.role },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({
      success: true,
      message: "Organization Admin created successfully",
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to create Organization Admin",
    });
  }
};

export const createSupportAgentController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = createSupportAgentSchema.parse(req.body);
    const user = await createSupportAgent(data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.support_agent_created",
      targetType: "user",
      targetId: String(user.id),
      organizationId: data.organizationId,
      metadata: { role: user.role },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({
      success: true,
      message: "Support Agent created successfully",
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create Support Agent",
    });
  }
};

export const getEventManagersController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const query = getUsersQuerySchema.parse(req.query);
    const result = await getEventManagers(
      {
        page: query.page,
        limit: query.limit,
        search: query.search,
        organizationId: query.organizationId,
      },
      { userId: req.user.id, role: req.user.role, organizationId: req.user.organizationId },
    );
    return res.status(200).json({
      success: true,
      data: result.users,
      pagination: result.pagination,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch Event Managers",
    });
  }
};

export const createEventManagerController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const data = createEventManagerSchema.parse(req.body);
    const user = await createEventManager(data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.event_manager_created",
      targetType: "user",
      targetId: String(user.id),
      organizationId: auditOrganizationId(user.organizationId),
      metadata: { role: user.role },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({
      success: true,
      message: "Event Manager created successfully",
      data: user,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create Event Manager",
    });
  }
};

export const updateEventManagerController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { userId } = userIdSchema.parse(req.params);
    const data = updateEventManagerSchema.parse(req.body);
    const user = await updateEventManager(userId, data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.event_manager_updated",
      targetType: "user",
      targetId: userId,
      organizationId: auditOrganizationId(user.organizationId),
      metadata: { fields: Object.keys(data) },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update Event Manager",
    });
  }
};

export const updateEventManagerStatusController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { userId } = userIdSchema.parse(req.params);
    const data = updateEventManagerStatusSchema.parse(req.body);
    const user = await updateUserStatus(userId, data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: data.accountStatus === "blocked" ? "user.event_manager_deactivated" : "user.event_manager_activated",
      targetType: "user",
      targetId: userId,
      organizationId: auditOrganizationId(user.organizationId),
      reason: data.reason,
      metadata: { accountStatus: user.accountStatus },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update Event Manager status",
    });
  }
};

export const getEventManagerAssignmentsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { userId } = userIdSchema.parse(req.params);
    const eventIds = await getEventManagerAssignments(userId, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    return res.status(200).json({ success: true, data: { eventIds } });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch Event Manager assignments",
    });
  }
};

export const updateEventManagerAssignmentsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { userId } = userIdSchema.parse(req.params);
    const { eventIds } = updateEventManagerAssignmentsSchema.parse(req.body);
    const assignedEventIds = await updateEventManagerAssignments(userId, eventIds, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.event_manager_events_assigned",
      targetType: "user",
      targetId: userId,
      organizationId: req.user.organizationId,
      metadata: { eventIds: assignedEventIds },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: { eventIds: assignedEventIds } });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to assign events",
    });
  }
};

export const getUsersController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const query = getUsersQuerySchema.parse(req.query);

    // const result = await getUsers(query, req.user);
    const result = await getUsers(query, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });

    return res.status(200).json({
      success: true,
      data: result.users,
      pagination: result.pagination,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch users",
    });
  }
};

export const getUserController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { userId } = userIdSchema.parse(req.params);

    // const user = await getUserById(userId, req.user);
    const user = await getUserById(userId, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });

    return res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch user",
    });
  }
};

export const updateUserController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { userId } = userIdSchema.parse(req.params);

    const data = updateUserSchema.parse(req.body);

    const user = await updateUser(userId, data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.updated",
      targetType: "user",
      targetId: userId,
      organizationId: auditOrganizationId(user.organizationId),
      metadata: { fields: Object.keys(data) },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update user",
    });
  }
};

export const updateUserRoleController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { userId } = userIdSchema.parse(req.params);

    const data = updateUserRoleSchema.parse(req.body);

    const user = await updateUserRole(userId, data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.role_updated",
      targetType: "user",
      targetId: userId,
      organizationId: auditOrganizationId(user.organizationId),
      metadata: { role: user.role },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "User role updated successfully",
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update user role",
    });
  }
};

export const updateUserStatusController = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { userId } = userIdSchema.parse(req.params);

    const data = updateUserStatusSchema.parse(req.body);

    const user = await updateUserStatus(userId, data, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: data.accountStatus === "blocked" ? "user.blocked" : "user.status_updated",
      targetType: "user",
      targetId: userId,
      organizationId: auditOrganizationId(user.organizationId),
      reason: data.reason,
      metadata: {
        accountStatus: user.accountStatus,
        isEmailVerified: user.isEmailVerified,
      },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "User status updated successfully",
      data: user,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update user status",
    });
  }
};

export const deleteOwnAccountController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    await deleteUser(req.user.id);
    await recordAuditEvent({
      actor: req.user,
      action: "user.self_deleted",
      targetType: "user",
      targetId: req.user.id,
      organizationId: req.user.organizationId,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Account deleted successfully",
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to delete account",
    });
  }
};

export const deleteUserController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { userId } = userIdSchema.parse(req.params);

    await deleteUser(userId, {
      userId: req.user.id,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
    await recordAuditEvent({
      actor: req.user,
      action: "user.deleted",
      targetType: "user",
      targetId: userId,
      organizationId: req.user.organizationId,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to delete user",
    });
  }
};
