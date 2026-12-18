import { Request, Response } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit/audit.service";
import { SupportTicketCategory, SupportTicketPriority, SupportTicketStatus } from "./support.model";
import {
  addSupportMessage,
  createSupportTicket,
  getSupportDashboard,
  getSupportTicket,
  listSupportTickets,
  updateSupportTicket,
} from "./support.service";

const createSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10).max(5000),
  bookingId: z.string().optional(),
  category: z.nativeEnum(SupportTicketCategory).optional(),
}).strict();

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(SupportTicketStatus).optional(),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
  queue: z.enum(["all", "mine", "unassigned"]).optional(),
  q: z.string().trim().max(120).optional(),
});

const updateSchema = z.object({
  status: z.nativeEnum(SupportTicketStatus).optional(),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
  resolution: z.string().trim().max(3000).optional(),
  assignedTo: z.string().regex(/^[0-9a-fA-F]{24}$/).nullable().optional(),
  category: z.nativeEnum(SupportTicketCategory).optional(),
  escalate: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one update is required",
});

export async function createSupportTicketController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const ticket = await createSupportTicket(createSchema.parse(req.body), req.user);
    await recordAuditEvent({
      actor: req.user,
      action: "support_ticket.created",
      targetType: "support_ticket",
      targetId: ticket._id.toString(),
      organizationId: ticket.organizationId?.toString(),
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({ success: true, data: ticket });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not create support ticket",
    });
  }
}

export async function listSupportTicketsController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const result = await listSupportTickets(req.user, listSchema.parse(req.query));
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load support tickets",
    });
  }
}

export async function updateSupportTicketController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const ticket = await updateSupportTicket(
      String(req.params.ticketId),
      updateSchema.parse(req.body),
      req.user,
    );
    await recordAuditEvent({
      actor: req.user,
      action: "support_ticket.updated",
      targetType: "support_ticket",
      targetId: ticket._id.toString(),
      organizationId: ticket.organizationId?.toString(),
      reason: ticket.resolution,
      metadata: { status: ticket.status, priority: ticket.priority },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data: ticket });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update support ticket",
    });
  }
}

export async function getSupportTicketController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await getSupportTicket(String(req.params.ticketId), req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load support ticket",
    });
  }
}

export async function addSupportMessageController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const input = z.object({
      message: z.string().trim().min(1).max(5000),
      visibility: z.enum(["customer", "internal"]).default("customer"),
    }).strict().parse(req.body);
    const data = await addSupportMessage(String(req.params.ticketId), req.user, input);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not add support response",
    });
  }
}

export async function getSupportDashboardController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await getSupportDashboard(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load support dashboard",
    });
  }
}
