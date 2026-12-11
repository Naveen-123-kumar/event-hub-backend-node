import { Types } from "mongoose";
import { AuditLog } from "./audit.model";
import { UserRole } from "../modules/auth/auth.types";
import { searchRegex } from "../utils/search";

export interface AuditActor {
  id: string;
  email: string;
  role: UserRole;
  organizationId?: string;
}

export async function recordAuditEvent(input: {
  actor: AuditActor;
  action: string;
  targetType: string;
  targetId?: string;
  organizationId?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  ipAddress?: string;
}) {
  if (!Types.ObjectId.isValid(input.actor.id)) {
    throw new Error("Cannot write audit event for invalid actor");
  }
  return AuditLog.create({
    actorId: new Types.ObjectId(input.actor.id),
    actorEmail: input.actor.email,
    actorRole: input.actor.role,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    organizationId: input.organizationId,
    reason: input.reason,
    metadata: input.metadata,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
  });
}

export async function listAuditEvents(query: {
  page: number;
  limit: number;
  action?: string;
  targetType?: string;
  targetId?: string;
  q?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = query.action;
  if (query.targetType) filter.targetType = query.targetType;
  if (query.targetId) filter.targetId = query.targetId;
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    filter.$or = [
      { actorEmail: term },
      { actorRole: term },
      { action: term },
      { targetType: term },
      { targetId: term },
      { reason: term },
      { requestId: term },
    ];
  }
  const [data, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  return {
    data,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  };
}