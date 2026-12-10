import { Request, Response } from "express";

import {
  createOrganizationSchema,
  organizationIdSchema,
  updateOrganizationStatusSchema,
  updateOrganizationSchema,
} from "./organization.validation";

import {
  createOrganization,
  deleteOrganization,
  getOrganizationById,
  getOrganizations,
  updateOrganization,
  updateOrganizationStatus,
} from "./organization.service";
import { recordAuditEvent } from "../../audit/audit.service";

export const createOrganizationController = async (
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

    const data = createOrganizationSchema.parse(req.body);

    const organization = await createOrganization(data, req.user.id);
    await recordAuditEvent({
      actor: req.user,
      action: "organization.created",
      targetType: "organization",
      targetId: organization._id.toString(),
      organizationId: organization._id.toString(),
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Organization created successfully",
      data: organization,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to create organization",
    });
  }
};

export const getOrganizationsController = async (req: Request, res: Response) => {
  try {
    if (req.user && req.user.role !== "super_admin") {
      if (!req.user.organizationId) {
        return res.status(200).json({ success: true, data: [] });
      }
      const organization = await getOrganizationById(req.user.organizationId);
      return res.status(200).json({ success: true, data: [organization] });
    }
    const organizations = await getOrganizations();

    return res.status(200).json({
      success: true,
      data: organizations,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch organizations",
    });
  }
};

export const getOrganizationController = async (
  req: Request,
  res: Response,
) => {
  try {
    const { organizationId } = organizationIdSchema.parse(req.params);

    const organization = await getOrganizationById(organizationId);

    return res.status(200).json({
      success: true,
      data: organization,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to fetch organization",
    });
  }
};

export const updateOrganizationController = async (
  req: Request,
  res: Response,
) => {
  try {
    const { organizationId } = organizationIdSchema.parse(req.params);

    const data = updateOrganizationSchema.parse(req.body);

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const organization = await updateOrganization(
      organizationId,
      data,
      req.user.id,
    );
    await recordAuditEvent({
      actor: req.user,
      action: "organization.updated",
      targetType: "organization",
      targetId: organizationId,
      organizationId,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Organization updated successfully",
      data: organization,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to update organization",
    });
  }
};

export const updateOrganizationStatusController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const { organizationId } = organizationIdSchema.parse(req.params);
    const { status, reason } = updateOrganizationStatusSchema.parse(req.body);
    const organization = await updateOrganizationStatus(
      organizationId,
      status,
      reason,
      req.user.id,
    );
    await recordAuditEvent({
      actor: req.user,
      action: `organization.${status}`,
      targetType: "organization",
      targetId: organizationId,
      organizationId,
      reason,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: organization });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update organization status",
    });
  }
};

export const deleteOrganizationController = async (
  req: Request,
  res: Response,
) => {
  try {
    const { organizationId } = organizationIdSchema.parse(req.params);

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    await deleteOrganization(organizationId, req.user.id);
    await recordAuditEvent({
      actor: req.user,
      action: "organization.deactivated",
      targetType: "organization",
      targetId: organizationId,
      organizationId,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Organization deleted successfully",
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to delete organization",
    });
  }
};
