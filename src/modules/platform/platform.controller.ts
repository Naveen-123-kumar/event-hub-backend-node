import { Request, Response } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../../audit/audit.service";
import { getPlatformSettings, updatePlatformSettings } from "./platform.service";

const updateSchema = z.object({
  bookingHoldMinutes: z.number().int().min(1).max(120).optional(),
  commissionRateBps: z.number().int().min(0).max(10000).optional(),
  notificationsEnabled: z.boolean().optional(),
  supportEmail: z.string().email().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one setting is required",
});

export async function getPlatformSettingsController(_req: Request, res: Response) {
  try {
    return res.status(200).json({ success: true, data: await getPlatformSettings() });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load platform settings",
    });
  }
}

export async function updatePlatformSettingsController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const changes = updateSchema.parse(req.body);
    const data = await updatePlatformSettings(changes, req.user.id);
    await recordAuditEvent({
      actor: req.user,
      action: "platform_settings.updated",
      targetType: "platform_settings",
      targetId: "platform",
      metadata: changes,
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update platform settings",
    });
  }
}
