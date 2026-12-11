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
import { z } from "zod";
import { searchOrganizations } from "./organization.service";

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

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
    const wantsPagination = ["page", "limit", "search"].some((key) => req.query[key] !== undefined);
    const query = wantsPagination ? listQuerySchema.parse(req.query) : undefined;
    if (req.user && req.user.role !== "super_admin") {
      if (!req.user.organizationId) {
        return res.status(200).json({
          success: true,
          data: [],
          ...(query
            ? { pagination: { page: query.page, limit: query.limit, total: 0, pages: 1 } }
            : {}),
        });
      }
      const organization = await getOrganizationById(req.user.organizationId);
      const matches = !query?.search || searchRegexForOrganization(query.search, organization);
      const data = matches ? [organization] : [];
      return res.status(200).json({
        success: true,
        data: query ? data.slice((query.page - 1) * query.limit, query.page * query.limit) : data,
        ...(query
          ? {
              pagination: {
                page: query.page,
                limit: query.limit,
                total: data.length,
                pages: Math.max(1, Math.ceil(data.length / query.limit)),
              },
            }
          : {}),
      });
    }
    const organizations = query
      ? await searchOrganizations(query)
      : await getOrganizations();

    return res.status(200).json({
      success: true,
      ...(Array.isArray(organizations) ? { data: organizations } : organizations),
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

function searchRegexForOrganization(search: string, organization: { name: string; slug: string; email?: string; phone?: string; description?: string }) {
  const term = search.toLocaleLowerCase();
  return [organization.name, organization.slug, organization.email, organization.phone, organization.description]
    .some((value) => value?.toLocaleLowerCase().includes(term));
}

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
