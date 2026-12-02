import { Request, Response } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { createPresignedPut } from "../../integrations/s3/presign";
import { getEventRegistrations } from "../../bookings/booking.service";
import { UserRole } from "../auth/auth.types";
import { actorOrganizationId, httpStatus } from "./event-access";
import {
  createEvent,
  deleteEvent,
  getEventById,
  getEvents,
  publishEvent,
  setEventStatus,
  unpublishEvent,
  updateEvent,
} from "./event.service";
import { EventStatus } from "./event.types";

import {
  createEventSchema,
  eventIdSchema,
  updateEventSchema,
} from "./event.schema";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export const createEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }
    const data = createEventSchema.parse(req.body);
    const organizationId = await actorOrganizationId(req.user, {
      organizationId: typeof req.body?.organizationId === "string" ? req.body.organizationId : undefined,
    });
    const event = await createEvent(data, organizationId, req.user.id);
    return res.status(201).json({
      success: true,
      message: "Event created successfully",
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to create event",
    });
  }
};

export const getEventsController = async (req: Request, res: Response) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 9;
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const city = typeof req.query.city === "string" ? req.query.city : undefined;
    const sort = typeof req.query.sort === "string" ? req.query.sort : undefined;
    const order = typeof req.query.order === "string" ? req.query.order : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const isSuperAdmin = req.user?.role === UserRole.SUPER_ADMIN;
    const isOrgStaff = Boolean(req.user?.organizationId);

    const result = await getEvents({
      page,
      limit,
      q,
      city,
      sort,
      order,
      status: isOrgStaff || isSuperAdmin ? status : undefined,
      publishedOnly: !isOrgStaff && !isSuperAdmin,
      organizationId: isSuperAdmin
        ? typeof req.query.organizationId === "string"
          ? req.query.organizationId
          : undefined
        : isOrgStaff
          ? req.user?.organizationId
          : undefined,
    });

    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to fetch events",
    });
  }
};

export const getEventController = async (req: Request, res: Response) => {
  try {
    const { eventId } = eventIdSchema.parse(req.params);
    const staffOrg = req.user?.organizationId;
    const event = await getEventById(eventId, staffOrg);
    const isCatalogueViewer =
      !req.user || req.user.role === "customer" || req.user.role === "support_agent";
    if (isCatalogueViewer && event.status !== "PUBLISHED") {
      return res.status(404).json({
        success: false,
        message: "Event not found",
      });
    }
    return res.status(200).json({
      success: true,
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch event",
    });
  }
};

export const updateEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const data = updateEventSchema.parse(req.body);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    const event = await updateEvent(eventId, data, organizationId);
    return res.status(200).json({
      success: true,
      message: "Event updated successfully",
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update event",
    });
  }
};

export const deleteEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    await deleteEvent(eventId, organizationId);
    return res.status(200).json({
      success: true,
      message: "Event deleted successfully",
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to delete event",
    });
  }
};

export const publishEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    const event = await publishEvent(eventId, organizationId);
    return res.status(200).json({
      success: true,
      message: "Event published successfully",
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to publish event",
    });
  }
};

export const unpublishEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    const event = await unpublishEvent(eventId, organizationId);
    return res.status(200).json({
      success: true,
      message: "Event unpublished successfully",
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to unpublish event",
    });
  }
};

export const setEventStatusController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const status = z
      .enum([
        EventStatus.DRAFT,
        EventStatus.PUBLISHED,
        EventStatus.CANCELLED,
        EventStatus.COMPLETED,
      ])
      .parse(req.body?.status);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    const event = await setEventStatus(eventId, organizationId, status);
    return res.status(200).json({
      success: true,
      message: "Event status updated",
      data: event,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update event status",
    });
  }
};

export const eventRegistrationsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const scoped =
      req.user.role === UserRole.SUPER_ADMIN || req.user.role === UserRole.SUPPORT_AGENT
        ? undefined
        : req.user.organizationId;
    const data = await getEventRegistrations(eventId, scoped);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch registrations",
    });
  }
};

export const createEventUploadController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    if (!env.awsS3Bucket || !env.awsRegion || !env.awsAccessKeyId || !env.awsSecretAccessKey) {
      return res.status(503).json({
        success: false,
        message: "Image storage is not configured",
      });
    }
    const body = z
      .object({
        fileName: z.string().trim().min(1).max(180),
        contentType: z.string().trim(),
      })
      .parse(req.body);
    if (!imageTypes.has(body.contentType)) {
      return res.status(400).json({ success: false, message: "Unsupported image type" });
    }
    const organizationId = await actorOrganizationId(req.user, {
      organizationId: typeof req.body?.organizationId === "string" ? req.body.organizationId : undefined,
    });
    const safeName = body.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const key = `events/${organizationId}/${Date.now()}-${safeName}`;
    const upload = createPresignedPut({
      bucket: env.awsS3Bucket,
      region: env.awsRegion,
      accessKeyId: env.awsAccessKeyId,
      secretAccessKey: env.awsSecretAccessKey,
      key,
      contentType: body.contentType,
    });
    return res.status(201).json({ success: true, data: upload });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to prepare image upload",
    });
  }
};
