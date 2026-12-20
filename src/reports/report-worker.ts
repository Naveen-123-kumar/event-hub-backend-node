import { Readable } from "node:stream";
import { parentPort } from "node:worker_threads";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { parse } from "csv-parse";
import mongoose, { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { BookingStatus, OPEN_HOLD_STATUSES, PaymentStatus } from "../bookings/booking.types";
import { UserRole } from "../modules/auth/auth.types";
import { Ticket } from "../tickets/ticket.model";
import { ReportJob, type IReportJob } from "./report-job.model";
import { reportStorageClient, type ReportStorageConfig } from "./report-storage";
import { ReportOutput } from "./report-output";
import { paymentTotals } from "./report.service";
import "../config/mysql";

export type ReportTask = {
  jobId: string;
  leaseToken: string;
  outputKey: string;
  storage: ReportStorageConfig;
  mongoUri: string;
};
export type ReportResult = { processed: number; successful: number; failed: number; outputKey?: string };

const headings = ["bookingNumber", "eventId", "organizationId", "status", "paymentStatus", "totalAmount", "createdAt"];
const ticketHeadings = [
  "recordType", "eventId", "ticketId", "ticketName", "quantity", "available",
  "reserved", "sold", "cancelled", "bookings", "grossRevenue", "refundAmount", "netRevenue",
];

async function validateCsv(task: ReportTask, inputKey: string): Promise<ReportResult> {
  const client = reportStorageClient(task.storage);
  let source: Readable | undefined;
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: task.storage.bucket, Key: inputKey }));
    if (!(object.Body instanceof Readable)) throw new Error("CSV input is unavailable");
    source = object.Body;
    const parser = parse({ bom: true, skip_empty_lines: true, relax_column_count: true, max_record_size: 16_384 });
    source.on("error", (error) => parser.destroy(error));
    source.pipe(parser);
    let header = false;
    let processed = 0;
    let successful = 0;
    let failed = 0;
    for await (const row of parser as AsyncIterable<string[]>) {
      if (!header) {
        if (row.length !== headings.length || row.some((value, index) => value !== headings[index])) {
          throw new Error("CSV header does not match the booking report format");
        }
        header = true;
        continue;
      }
      const [bookingNumber, eventId, organizationId, status, paymentStatus, amount, createdAt] = row;
      const valid = row.length === headings.length && Boolean(bookingNumber?.trim()) &&
        Types.ObjectId.isValid(eventId ?? "") && Types.ObjectId.isValid(organizationId ?? "") &&
        Object.values(BookingStatus).some((value) => value === status) &&
        Object.values(PaymentStatus).some((value) => value === paymentStatus) &&
        Boolean(amount?.trim()) && Number.isFinite(Number(amount)) && Number(amount) >= 0 &&
        Boolean(createdAt?.trim()) && !Number.isNaN(Date.parse(createdAt));
      processed += 1;
      if (valid) successful += 1;
      else failed += 1;
      if (processed % 250 === 0) {
        const progress = await ReportJob.updateOne(
          { _id: task.jobId, status: "PROCESSING", leaseToken: task.leaseToken },
          { $set: { processed, successful, failed } },
        );
        if (!progress.matchedCount) throw new Error("Report lease was lost");
      }
    }
    if (!header) throw new Error("CSV header is missing");
    return { processed, successful, failed };
  } finally {
    source?.destroy();
    client.destroy();
  }
}

async function ticketReport(task: ReportTask, job: IReportJob, bookingFilter: Record<string, unknown>): Promise<ReportResult> {
  const ticketFilter: Record<string, unknown> = {};
  if (job.organizationId) ticketFilter.organizationId = job.organizationId;
  if (job.eventId) ticketFilter.eventId = job.eventId;
  const includeFinancials = job.requesterRole !== UserRole.EVENT_MANAGER;
  const [ticketCount, bookingCount] = await Promise.all([
    Ticket.countDocuments(ticketFilter),
    Booking.countDocuments(bookingFilter),
  ]);
  const initial = await ReportJob.updateOne(
    { _id: task.jobId, status: "PROCESSING", leaseToken: task.leaseToken },
    { $set: { total: ticketCount + (includeFinancials ? bookingCount : 0), processed: 0, successful: 0, failed: 0 } },
  );
  if (!initial.matchedCount) throw new Error("Report lease was lost");
  const output = new ReportOutput(task.storage, task.outputKey, job.format, "Ticket report");
  const tickets = Ticket.find(ticketFilter).sort({ _id: 1 }).lean().cursor({ batchSize: 500 });
  const cancellations = includeFinancials
    ? Booking.aggregate<{ _id: Types.ObjectId; cancelled: number }>([
        { $match: { ...bookingFilter, status: BookingStatus.CANCELLED } },
        { $unwind: "$items" },
        { $group: { _id: "$items.ticketId", cancelled: { $sum: "$items.quantity" } } },
        { $sort: { _id: 1 } },
      ]).allowDiskUse(true).cursor({ batchSize: 500 })
    : undefined;
  let processed = 0;
  const progress = async () => {
    const updated = await ReportJob.updateOne(
      { _id: task.jobId, status: "PROCESSING", leaseToken: task.leaseToken },
      { $set: { processed, successful: processed } },
    );
    if (!updated.matchedCount) throw new Error("Report lease was lost");
  };
  try {
    await output.row(ticketHeadings);
    let cancelled = cancellations ? await cancellations.next() : null;
    for await (const ticket of tickets) {
      const id = ticket._id.toString();
      while (cancelled && cancelled._id.toString() < id) cancelled = await cancellations!.next();
      const cancelledCount = cancelled?._id.toString() === id ? String(cancelled.cancelled) : "0";
      await output.row([
        "ticket", String(ticket.eventId), id, ticket.name, String(ticket.quantity), String(ticket.availableQuantity),
        String(ticket.heldQuantity ?? 0), String(ticket.soldQuantity ?? 0), includeFinancials ? cancelledCount : "",
        "", "", "", "",
      ]);
      processed += 1;
      if (processed % 250 === 0) await progress();
    }

    let grossPaise = 0;
    let refundedPaise = 0;
    if (includeFinancials) {
      const bookingCursor = Booking.find(bookingFilter).select("_id").lean().cursor({ batchSize: 500 });
      let ids: string[] = [];
      const collect = async () => {
        if (!ids.length) return;
        const totals = await paymentTotals(ids);
        grossPaise += Math.round(totals.grossRevenue * 100);
        refundedPaise += Math.round(totals.refundAmount * 100);
        ids = [];
        await progress();
      };
      try {
        for await (const booking of bookingCursor) {
          ids.push(booking._id.toString());
          processed += 1;
          if (ids.length >= 500) await collect();
        }
        await collect();
      } finally {
        await bookingCursor.close();
      }
    }
    await output.row([
      "summary", "", "", "", "", "", "", "", "", String(bookingCount),
      includeFinancials ? (grossPaise / 100).toFixed(2) : "",
      includeFinancials ? (refundedPaise / 100).toFixed(2) : "",
      includeFinancials ? (Math.max(0, grossPaise - refundedPaise) / 100).toFixed(2) : "",
    ]);
    await output.finish();
    return { processed, successful: processed, failed: 0, outputKey: task.outputKey };
  } catch (error) {
    await output.abort(error);
    throw error;
  } finally {
    await tickets.close();
    await cancellations?.close();
    output.close();
  }
}

async function run(task: ReportTask): Promise<ReportResult> {
  if (mongoose.connection.readyState === 0) await mongoose.connect(task.mongoUri);
  const job = await ReportJob.findOne({ _id: task.jobId, status: "PROCESSING", leaseToken: task.leaseToken }).lean();
  if (!job) throw new Error("Report job is unavailable");
  if (![UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN, UserRole.EVENT_MANAGER].includes(job.requesterRole)) {
    throw new Error("Invalid report access scope");
  }
  if ((job.requesterRole === UserRole.ORGANIZATION_ADMIN && !job.organizationId) ||
      (job.requesterRole === UserRole.EVENT_MANAGER && (!job.organizationId || !job.eventId))) {
    throw new Error("Invalid report access scope");
  }
  if (job.kind === "csv-validation") {
    if (!job.inputKey) throw new Error("CSV input is unavailable");
    return validateCsv(task, job.inputKey);
  }

  const filter: Record<string, unknown> = {};
  if (job.organizationId) filter.organizationId = job.organizationId;
  if (job.eventId) filter.eventId = job.eventId;
  if (job.requesterRole === UserRole.EVENT_MANAGER) {
    filter.status = { $in: [...OPEN_HOLD_STATUSES, BookingStatus.CONFIRMED] };
  }
  if (job.startDate || job.endDate) {
    filter.createdAt = {
      ...(job.startDate ? { $gte: job.startDate } : {}),
      ...(job.endDate ? { $lte: job.endDate } : {}),
    };
  }
  if (job.kind === "tickets") return ticketReport(task, job, filter);
  const total = await Booking.countDocuments(filter);
  const initial = await ReportJob.updateOne(
    { _id: job._id, status: "PROCESSING", leaseToken: task.leaseToken },
    { $set: { total, processed: 0, successful: 0, failed: 0 } },
  );
  if (!initial.matchedCount) throw new Error("Report lease was lost");

  const output = new ReportOutput(task.storage, task.outputKey, job.format, "Booking report");
  const cursor = Booking.find(filter)
    .select("bookingNumber eventId organizationId status paymentStatus totalAmount createdAt")
    .lean().cursor({ batchSize: 500 });
  let processed = 0;
  try {
    await output.row(headings);

    for await (const booking of cursor) {
      const values = [
        booking.bookingNumber, String(booking.eventId), String(booking.organizationId),
        booking.status, booking.paymentStatus, String(booking.totalAmount), booking.createdAt.toISOString(),
      ];
      await output.row(values);
      processed += 1;
      if (processed % 250 === 0) {
        const progress = await ReportJob.updateOne(
          { _id: new Types.ObjectId(task.jobId), status: "PROCESSING", leaseToken: task.leaseToken },
          { $set: { processed, successful: processed } },
        );
        if (!progress.matchedCount) throw new Error("Report lease was lost");
      }
    }
    await output.finish();
    return { processed, successful: processed, failed: 0, outputKey: task.outputKey };
  } catch (error) {
    await output.abort(error);
    throw error;
  } finally {
    await cursor.close();
    output.close();
  }
}

if (!parentPort) throw new Error("Report worker must run in a worker thread");
const port = parentPort;
port.on("message", async ({ id, input }: { id: number; input: ReportTask }) => {
  try {
    port.postMessage({ id, result: await run(input) });
  } catch (error) {
    port.postMessage({ id, error: error instanceof Error ? error.message : "Report processing failed" });
  }
});
