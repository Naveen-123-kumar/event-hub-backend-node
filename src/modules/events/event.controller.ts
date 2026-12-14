import { Request, Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { env } from "../../config/env";
import { createPresignedPut } from "../../integrations/s3/presign";
import { getEventRegistrations } from "../../bookings/booking.service";
import { UserRole } from "../auth/auth.types";
import { User } from "../auth/auth.model";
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
import { Event } from "./event.model";
import { EventReport, EventReportStatus } from "./event-report.model";
import { recordAuditEvent } from "../../audit/audit.service";
import { searchRegex } from "../../utils/search";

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
    const event = await createEvent(
      data,
      organizationId,
      req.user.id,
      req.user.role === UserRole.EVENT_MANAGER,
    );
    await recordAuditEvent({
      actor: req.user,
      action: "event.created",
      targetType: "event",
      targetId: event._id.toString(),
      organizationId: event.organizationId?.toString(),
      metadata: { status: event.status },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    if (q && q.length > 120) {
      return res.status(400).json({ success: false, message: "Search term cannot exceed 120 characters" });
    }
    const city = typeof req.query.city === "string" ? req.query.city : undefined;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const sort = typeof req.query.sort === "string" ? req.query.sort : undefined;
    const order = typeof req.query.order === "string" ? req.query.order : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const startFrom = typeof req.query.startFrom === "string" ? req.query.startFrom : undefined;
    const startTo = typeof req.query.startTo === "string" ? req.query.startTo : undefined;
    const minPrice = req.query.minPrice !== undefined ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined;
    const isSuperAdmin = req.user?.role === UserRole.SUPER_ADMIN;
    const isOrgStaff = Boolean(req.user?.organizationId);
    let assignedEventIds: string[] | undefined;
    if (req.user?.role === UserRole.EVENT_MANAGER) {
      if (!req.user.organizationId || !Types.ObjectId.isValid(req.user.organizationId)) {
        return res.status(403).json({ success: false, message: "Event Manager organization access required" });
      }
      const manager = await User.findOne({
        _id: new Types.ObjectId(req.user.id),
        role: UserRole.EVENT_MANAGER,
        organizationId: new Types.ObjectId(req.user.organizationId),
      }).select("assignedEventIds");
      if (!manager) {
        return res.status(403).json({ success: false, message: "Event Manager organization access required" });
      }
      assignedEventIds = (manager.assignedEventIds ?? []).map((id) => id.toString());
    }

    const result = await getEvents({
      page,
      limit,
      q,
      city,
      category,
      sort,
      order,
      startFrom,
      startTo,
      minPrice: Number.isFinite(minPrice) ? minPrice : undefined,
      maxPrice: Number.isFinite(maxPrice) ? maxPrice : undefined,
      status: isOrgStaff || isSuperAdmin ? status : undefined,
      publishedOnly: !isOrgStaff && !isSuperAdmin,
      organizationId: isSuperAdmin
        ? typeof req.query.organizationId === "string"
          ? req.query.organizationId
          : undefined
        : isOrgStaff
          ? req.user?.organizationId
          : undefined,
      assignedEventIds,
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
    if (req.user?.role === UserRole.EVENT_MANAGER) {
      await actorOrganizationId(req.user, { eventId });
    }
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
    await recordAuditEvent({
      actor: req.user,
      action: "event.updated",
      targetType: "event",
      targetId: eventId,
      organizationId: event.organizationId?.toString(),
      metadata: { fields: Object.keys(data) },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    await recordAuditEvent({
      actor: req.user,
      action: "event.deleted",
      targetType: "event",
      targetId: eventId,
      organizationId,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    await recordAuditEvent({
      actor: req.user,
      action: "event.published",
      targetType: "event",
      targetId: eventId,
      organizationId: event.organizationId?.toString(),
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    await recordAuditEvent({
      actor: req.user,
      action: "event.unpublished",
      targetType: "event",
      targetId: eventId,
      organizationId: event.organizationId?.toString(),
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    await recordAuditEvent({
      actor: req.user,
      action: "event.status_updated",
      targetType: "event",
      targetId: eventId,
      organizationId: event.organizationId?.toString(),
      metadata: { status: event.status },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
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
    const query = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      q: z.string().trim().max(120).optional(),
    }).parse(req.query);
    const scoped = req.user.role === UserRole.SUPER_ADMIN ? undefined : req.user.organizationId;
    if (req.user.role !== UserRole.SUPER_ADMIN && !scoped) {
      return res.status(403).json({ success: false, message: "Organization access required" });
    }
    const eventOrganizationId = await actorOrganizationId(req.user, { eventId });
    const data = await getEventRegistrations(
      eventId,
      req.user.role === UserRole.SUPER_ADMIN ? undefined : eventOrganizationId || scoped,
      query,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch registrations",
    });
  }
};

export const reportEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const { eventId } = eventIdSchema.parse(req.params);
    const input = z.object({ reason: z.string().trim().min(10).max(2000) }).strict().parse(req.body);
    const event = await getEventById(eventId, req.user.organizationId);
    if (event.status !== EventStatus.PUBLISHED) {
      return res.status(404).json({ success: false, message: "Event not found" });
    }
    const report = await EventReport.create({
      eventId: new Types.ObjectId(eventId),
      reporterId: new Types.ObjectId(req.user.id),
      reason: input.reason,
    });
    return res.status(201).json({ success: true, data: report });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not report event",
    });
  }
};

export const listEventReportsController = async (req: Request, res: Response) => {
  try {
    const query = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      q: z.string().trim().max(120).optional(),
    }).parse(req.query);
    const filter: Record<string, unknown> = {
      status: { $in: [EventReportStatus.OPEN, EventReportStatus.UNDER_REVIEW] },
    };
    if (query.q?.trim()) {
      const term = searchRegex(query.q);
      const [events, reporters] = await Promise.all([
        Event.find({ title: term }).distinct("_id"),
        User.find({ $or: [{ email: term }, { name: term }] }).distinct("_id"),
      ]);
      const alternatives: Record<string, unknown>[] = [
        { reason: term },
        { reviewNote: term },
      ];
      if (Types.ObjectId.isValid(query.q)) alternatives.push({ _id: new Types.ObjectId(query.q) });
      if (events.length) alternatives.push({ eventId: { $in: events } });
      if (reporters.length) alternatives.push({ reporterId: { $in: reporters } });
      filter.$or = alternatives;
    }
    const [reports, total] = await Promise.all([
      EventReport.find(filter)
        .populate("eventId", "title organizationId status")
        .populate("reporterId", "email")
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      EventReport.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: reports,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        pages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load event reports",
    });
  }
};

export const reviewEventReportController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const reportId = String(req.params.reportId);
    if (!Types.ObjectId.isValid(reportId)) {
      return res.status(400).json({ success: false, message: "Invalid report ID" });
    }
    const input = z.object({
      status: z.enum([
        EventReportStatus.UNDER_REVIEW,
        EventReportStatus.DISMISSED,
        EventReportStatus.ACTIONED,
      ]),
      reviewNote: z.string().trim().min(5).max(2000).optional(),
      eventAction: z.enum(["unpublish", "cancel"]).optional(),
    }).strict().superRefine((value, ctx) => {
      if (value.status === EventReportStatus.ACTIONED && !value.eventAction) {
        ctx.addIssue({ code: "custom", path: ["eventAction"], message: "Choose an event action" });
      }
      if (value.status !== EventReportStatus.UNDER_REVIEW && !value.reviewNote) {
        ctx.addIssue({ code: "custom", path: ["reviewNote"], message: "A review note is required" });
      }
    }).parse(req.body);

    const report = await EventReport.findById(reportId);
    if (!report) return res.status(404).json({ success: false, message: "Event report not found" });
    if (input.eventAction) {
      const event = await Event.findByIdAndUpdate(
        report.eventId,
        { $set: { status: input.eventAction === "cancel" ? EventStatus.CANCELLED : EventStatus.DRAFT } },
        { new: true },
      );
      if (!event) return res.status(404).json({ success: false, message: "Reported event not found" });
    }
    report.status = input.status;
    report.reviewedBy = new Types.ObjectId(req.user.id);
    report.reviewNote = input.reviewNote;
    await report.save();
    await recordAuditEvent({
      actor: req.user,
      action: `event_report.${input.status}`,
      targetType: "event_report",
      targetId: reportId,
      reason: input.reviewNote,
      metadata: { eventAction: input.eventAction, eventId: report.eventId.toString() },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: report });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not review event report",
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
