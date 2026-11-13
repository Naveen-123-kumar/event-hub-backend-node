import { Request, Response } from "express";
import {
  createEvent,
  deleteEvent,
  getEventById,
  getEvents,
  publishEvent,
  updateEvent,
} from "./event.service";

import {
  createEventSchema,
  eventIdSchema,
  updateEventSchema,
} from "./event.schema";

export const createEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }
    if (!req.user.organizationId) {
      return res.status(403).json({
        success: false,
        message: "Organization access required",
      });
    }

    const data = createEventSchema.parse(req.body);
    const event = await createEvent(data, req.user.organizationId, req.user.id);
    return res.status(201).json({
      success: true,
      message: "Event created successfully",
      data: event,
    });
  } catch (error) {
    return res.status(400).json({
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
    const isSuperAdmin = req.user?.role === "super_admin";
    const isOrgStaff = Boolean(req.user?.organizationId);

    const result = await getEvents({
      page,
      limit,
      q,
      city,
      sort,
      publishedOnly: !isOrgStaff && !isSuperAdmin,
      organizationId: isOrgStaff ? req.user?.organizationId : undefined,
    });

    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return res.status(400).json({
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
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch event",
    });
  }
};

export const updateEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(403).json({
        success: false,
        message: "Organization access required",
      });
    }
    const { eventId } = eventIdSchema.parse(req.params);
    const data = updateEventSchema.parse(req.body);
    const event = await updateEvent(eventId, data, req.user.organizationId);
    return res.status(200).json({
      success: true,
      message: "Event updated successfully",
      data: event,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update event",
    });
  }
};

export const deleteEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(403).json({
        success: false,
        message: "Organization access required",
      });
    }

    const { eventId } = eventIdSchema.parse(req.params);
    await deleteEvent(eventId, req.user.organizationId);
    return res.status(200).json({
      success: true,
      message: "Event deleted successfully",
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to delete event",
    });
  }
};

export const publishEventController = async (req: Request, res: Response) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(403).json({
        success: false,
        message: "Organization access required",
      });
    }

    const { eventId } = eventIdSchema.parse(req.params);
    const event = await publishEvent(eventId, req.user.organizationId);
    return res.status(200).json({
      success: true,
      message: "Event published successfully",
      data: event,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to publish event",
    });
  }
};
