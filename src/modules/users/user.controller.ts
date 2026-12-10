import { Request, Response } from "express";
import {
  createOrganizationAdminSchema,
  getUsersQuerySchema,
  updateUserRoleSchema,
  updateUserSchema,
  updateUserStatusSchema,
  userIdSchema,
} from "./user.validation";

import {
  createOrganizationAdmin,
  deleteUser,
  getUserById,
  getUsers,
  updateUser,
  updateUserRole,
  updateUserStatus,
} from "./user.service";
import { recordAuditEvent } from "../../audit/audit.service";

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
