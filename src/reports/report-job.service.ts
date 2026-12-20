import crypto from "node:crypto";
import { Types } from "mongoose";
import { UserRole } from "../modules/auth/auth.types";
import { User } from "../modules/auth/auth.model";
import { assertEventAccess } from "../modules/events/event-access";
import { ReportJob, type IReportJob } from "./report-job.model";

type Actor = Express.AuthUser;
export type ReportInput = {
  eventId?: string;
  organizationId?: string;
  format: "csv" | "pdf";
  startDate?: Date;
  endDate?: Date;
};

function denied(message: string, statusCode = 403): Error {
  return Object.assign(new Error(message), { statusCode });
}

export async function resolveReportScope(actor: Actor, input: ReportInput) {
  if (![UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN, UserRole.EVENT_MANAGER].includes(actor.role)) {
    throw denied("Report access denied");
  }
  if (input.organizationId && !Types.ObjectId.isValid(input.organizationId)) {
    throw denied("Invalid organization ID", 400);
  }
  if (actor.role === UserRole.EVENT_MANAGER && !input.eventId) {
    throw denied("An assigned event is required");
  }
  if (input.eventId) {
    const organizationId = await assertEventAccess(actor, input.eventId);
    if (input.organizationId && input.organizationId !== organizationId) {
      throw denied("Event does not belong to the requested organization");
    }
    return { organizationId, eventId: input.eventId };
  }
  if (actor.role === UserRole.ORGANIZATION_ADMIN) {
    if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) {
      throw denied("Organization access required");
    }
    if (input.organizationId && input.organizationId !== actor.organizationId) {
      throw denied("Access denied for this organization");
    }
    return { organizationId: actor.organizationId };
  }
  return { organizationId: input.organizationId };
}

export async function createBookingReport(
  actor: Actor, input: ReportInput, idempotencyKey?: string, kind: "bookings" | "tickets" = "bookings",
) {
  const scope = await resolveReportScope(actor, input);
  const requestHash = crypto.createHash("sha256").update(JSON.stringify({
    kind, requesterRole: actor.role, ...scope, format: input.format,
    startDate: input.startDate?.toISOString(), endDate: input.endDate?.toISOString(),
  })).digest("hex");
  const query = { requestedBy: new Types.ObjectId(actor.id), idempotencyKey };
  if (idempotencyKey) {
    const existing = await ReportJob.findOne(query);
    if (existing) {
      if (existing.requestHash !== requestHash) throw denied("Idempotency key already used for a different report", 409);
      return existing;
    }
  }
  try {
    return await ReportJob.create({
      requestedBy: actor.id, requesterRole: actor.role, ...scope, kind, format: input.format,
      startDate: input.startDate, endDate: input.endDate, idempotencyKey, requestHash,
    });
  } catch (error) {
    if (idempotencyKey && error && typeof error === "object" && "code" in error && error.code === 11000) {
      const existing = await ReportJob.findOne(query);
      if (!existing || existing.requestHash !== requestHash) {
        throw denied("Idempotency key already used for a different report", 409);
      }
      return existing;
    }
    throw error;
  }
}

export async function getAuthorizedReport(actor: Actor, jobId: string) {
  if (!Types.ObjectId.isValid(jobId)) throw denied("Invalid report job ID", 400);
  const job = await ReportJob.findOne({ _id: jobId, requestedBy: actor.id });
  if (!job) throw denied("Report job not found", 404);
  if (job.requesterRole !== actor.role) throw denied("Report access denied");
  await resolveReportScope(actor, {
    format: job.format,
    eventId: job.eventId?.toString(),
    organizationId: job.organizationId?.toString(),
  });
  return job;
}

export async function listAuthorizedReports(actor: Actor, eventId?: string) {
  if (![UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN, UserRole.EVENT_MANAGER].includes(actor.role)) {
    throw denied("Report access denied");
  }
  const filter: Record<string, unknown> = { requestedBy: new Types.ObjectId(actor.id), requesterRole: actor.role };
  if (actor.role !== UserRole.SUPER_ADMIN) {
    if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) {
      throw denied("Organization access required");
    }
    filter.organizationId = new Types.ObjectId(actor.organizationId);
  }
  if (actor.role === UserRole.EVENT_MANAGER) {
    const manager = await User.findById(actor.id).select("assignedEventIds").lean();
    filter.eventId = { $in: manager?.assignedEventIds ?? [] };
  }
  if (eventId) {
    await resolveReportScope(actor, { format: "csv", eventId });
    filter.eventId = new Types.ObjectId(eventId);
  }
  return ReportJob.find(filter).sort({ createdAt: -1 }).limit(25);
}

export async function retryReport(actor: Actor, jobId: string) {
  const job = await getAuthorizedReport(actor, jobId);
  const retried = await ReportJob.findOneAndUpdate(
    { _id: job._id, requestedBy: actor.id, status: "FAILED" },
    {
      $set: { status: "PENDING", attempts: 0, processed: 0, successful: 0, failed: 0, total: 0 },
      $unset: { error: 1, startedAt: 1, completedAt: 1, leaseToken: 1, leaseUntil: 1 },
    },
    { new: true },
  );
  if (!retried) throw denied("Only failed reports can be retried", 409);
  return retried;
}

export function reportJobResponse(job: IReportJob & { _id: unknown }) {
  const validationError = job.kind === "csv-validation" && (
    job.error === "CSV header does not match the booking report format" || job.error === "CSV header is missing"
  ) ? job.error : undefined;
  return {
    jobId: String(job._id), status: job.status, kind: job.kind, format: job.format,
    eventId: job.eventId?.toString(),
    progress: job.status === "COMPLETED" ? 100 : job.total ? Math.min(99, Math.floor(job.processed * 100 / job.total)) : 0,
    total: job.total, processed: job.processed, successful: job.successful, failed: job.failed,
    attempts: job.attempts, error: job.status === "FAILED" ? validationError ?? "Report processing failed" : undefined,
    createdAt: job.createdAt, startedAt: job.startedAt, completedAt: job.completedAt,
  };
}
