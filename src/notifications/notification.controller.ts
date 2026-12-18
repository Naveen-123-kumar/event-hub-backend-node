import { Request, Response } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit/audit.service";
import { getPlatformSettings } from "../modules/platform/platform.service";
import {
  broadcastNotification,
  countUnreadNotifications,
  deleteNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notification.service";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
});
const broadcastSchema = z.object({
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(2000),
  type: z.enum(["booking", "payment", "system", "event"]).default("system"),
}).strict();

export async function listNotificationsController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const query = querySchema.parse(req.query);
    return res.status(200).json({
      success: true,
      ...(await listNotifications(req.user.id, query.page, query.limit, query.q)),
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load notifications",
    });
  }
}

export async function markNotificationReadController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await markNotificationRead(String(req.params.notificationId), req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update notification",
    });
  }
}

export async function unreadCountController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const count = await countUnreadNotifications(req.user.id);
    return res.status(200).json({ success: true, data: { count } });
  } catch (error) {
    console.error("Could not count unread notifications", error);
    return res.status(500).json({ success: false, message: "Could not count unread notifications" });
  }
}

export async function markAllReadController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const updated = await markAllNotificationsRead(req.user.id);
    return res.status(200).json({ success: true, data: { updated } });
  } catch (error) {
    console.error("Could not mark notifications as read", error);
    return res.status(500).json({ success: false, message: "Could not mark notifications as read" });
  }
}

export async function deleteNotificationController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    await deleteNotification(String(req.params.notificationId), req.user.id);
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not delete notification",
    });
  }
}

export async function broadcastNotificationController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const input = broadcastSchema.parse(req.body);
    const settings = await getPlatformSettings();
    if (!settings?.notificationsEnabled) {
      return res.status(409).json({ success: false, message: "Platform notifications are disabled" });
    }
    const result = await broadcastNotification(input);
    await recordAuditEvent({
      actor: req.user,
      action: "notification.broadcast",
      targetType: "notification",
      metadata: { ...input, recipients: result.recipients },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not broadcast notification",
    });
  }
}