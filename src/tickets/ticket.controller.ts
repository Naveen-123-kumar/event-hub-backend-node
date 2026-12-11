import { Request, Response } from "express";
import {
  createTicket,
  deleteTicket,
  getEventTickets,
  getTicketById,
  updateTicket,
} from "./ticket.service";

import { actorOrganizationId, httpStatus } from "../modules/events/event-access";
import { UserRole } from "../modules/auth/auth.types";
import {
  createTicketSchema,
  eventIdSchema,
  ticketIdSchema,
  updateTicketSchema,
} from "./ticket.schema";
import { z } from "zod";

export const createTicketController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const { eventId } = eventIdSchema.parse(req.params);
    const data = createTicketSchema.parse(req.body);
    const organizationId = await actorOrganizationId(req.user, { eventId });
    const ticket = await createTicket(eventId, organizationId, data);

    return res.status(201).json({
      success: true,
      message: "Ticket created successfully",
      data: ticket,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to create ticket",
    });
  }
};
export const getEventTicketsController = async (
  req: Request,
  res: Response,
) => {
  try {
    const { eventId } = eventIdSchema.parse(req.params);
    const query = z.object({
      q: z.string().trim().max(120).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }).parse(req.query);
    const organizationId = req.user && [
      UserRole.SUPER_ADMIN,
      UserRole.ORGANIZATION_ADMIN,
      UserRole.EVENT_MANAGER,
    ].includes(req.user.role as UserRole)
      ? await actorOrganizationId(req.user, { eventId })
      : req.user?.organizationId;
    const tickets = await getEventTickets(eventId, organizationId, {
      q: query.q,
      page: query.page,
      limit: query.limit,
      sort: typeof req.query.sort === "string" ? req.query.sort : undefined,
      order: typeof req.query.order === "string" ? req.query.order : undefined,
    });
    return res.status(200).json({
      success: true,
      data: tickets.data,
      pagination: tickets.pagination,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to fetch tickets",
    });
  }
};
export const getTicketController = async (req: Request, res: Response) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);
    const organizationId = req.user && [
      UserRole.SUPER_ADMIN,
      UserRole.ORGANIZATION_ADMIN,
      UserRole.EVENT_MANAGER,
    ].includes(req.user.role as UserRole)
      ? await actorOrganizationId(req.user, { ticketId })
      : req.user?.organizationId;
    const ticket = await getTicketById(ticketId, organizationId);
    return res.status(200).json({
      success: true,
      data: ticket,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to fetch ticket",
    });
  }
};
export const updateTicketController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const { ticketId } = ticketIdSchema.parse(req.params);
    const data = updateTicketSchema.parse(req.body);
    const organizationId = await actorOrganizationId(req.user, { ticketId });
    const ticket = await updateTicket(ticketId, organizationId, data);
    return res.status(200).json({
      success: true,
      message: "Ticket updated successfully",
      data: ticket,
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update ticket",
    });
  }
};
export const deleteTicketController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const { ticketId } = ticketIdSchema.parse(req.params);
    const organizationId = await actorOrganizationId(req.user, { ticketId });
    await deleteTicket(ticketId, organizationId);
    return res.status(200).json({
      success: true,
      message: "Ticket deleted successfully",
    });
  } catch (error) {
    return res.status(httpStatus(error)).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to delete ticket",
    });
  }
};
