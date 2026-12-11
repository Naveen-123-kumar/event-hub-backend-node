import { Request, Response } from "express";
import { z } from "zod";
import { listAuditEvents } from "./audit.service";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().trim().min(1).max(120).optional(),
  targetType: z.string().trim().min(1).max(80).optional(),
  targetId: z.string().trim().min(1).max(120).optional(),
  q: z.string().trim().max(120).optional(),
});

export async function listAuditEventsController(req: Request, res: Response) {
  try {
    const query = querySchema.parse(req.query);
    const result = await listAuditEvents(query);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load audit events",
    });
  }
}