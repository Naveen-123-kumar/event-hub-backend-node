import crypto from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { Request, Response } from "express";
import { z } from "zod";
import { httpStatus } from "../modules/events/event-access";
import { UserRole } from "../modules/auth/auth.types";
import { createBookingReport, getAuthorizedReport, listAuthorizedReports, reportJobResponse, resolveReportScope, retryReport } from "./report-job.service";
import { reportStorageClient, reportStorageConfig } from "./report-storage";
import { ReportJob } from "./report-job.model";

const inputSchema = z.object({
  eventId: z.string().optional(),
  organizationId: z.string().optional(),
  format: z.enum(["csv", "pdf"]),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
}).strict().refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, {
  message: "Start date must not be after end date",
});

export async function createBookingReportController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    if (![UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN, UserRole.EVENT_MANAGER].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Report access denied" });
    }
    if (!process.env.REPORT_S3_BUCKET || !process.env.AWS_REGION) {
      return res.status(503).json({ success: false, message: "Report storage is not configured" });
    }
    const key = req.header("Idempotency-Key");
    if (key !== undefined && (!key.trim() || key.length > 120)) {
      return res.status(400).json({ success: false, message: "Invalid idempotency key" });
    }
    const kind = req.path.endsWith("/tickets") ? "tickets" : "bookings";
    const job = await createBookingReport(req.user, inputSchema.parse(req.body), key, kind);
    return res.status(202).json({ success: true, message: "Report generation started", data: reportJobResponse(job) });
  } catch (error) {
    if (!(error instanceof z.ZodError)) console.error("Could not create report job", error);
    return res.status(httpStatus(error)).json({
      success: false, message: error instanceof Error ? error.message : "Could not create report job",
    });
  }
}

export async function validateCsvController(req: Request, res: Response) {
  let client: S3Client | undefined;
  let uploadedKey: string | undefined;
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const storage = reportStorageConfig();
    if (!storage) return res.status(503).json({ success: false, message: "Report storage is not configured" });
    if (!req.is("text/csv")) return res.status(415).json({ success: false, message: "Upload must be text/csv" });
    const query = z.object({ eventId: z.string().optional(), organizationId: z.string().optional() }).strict().parse(req.query);
    const scope = await resolveReportScope(req.user, { ...query, format: "csv" });
    const limitBytes = 512 * 1024 * 1024;
    const declaredLength = Number(req.header("Content-Length"));
    if (Number.isFinite(declaredLength) && declaredLength > limitBytes) {
      return res.status(413).json({ success: false, message: "CSV exceeds the 512 MB limit" });
    }
    let size = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > limitBytes) callback(new Error("CSV exceeds the 512 MB limit"));
        else callback(null, chunk);
      },
    });
    client = reportStorageClient(storage);
    const key = `reports/input/${crypto.randomUUID()}.csv`;
    const upload = new Upload({
      client,
      params: { Bucket: storage.bucket, Key: key, Body: limiter, ContentType: "text/csv", ServerSideEncryption: "AES256" },
      queueSize: 2,
      leavePartsOnError: false,
    });
    try {
      await Promise.all([pipeline(req, limiter), upload.done()]);
      uploadedKey = key;
    } catch (error) {
      await upload.abort();
      throw error;
    }
    const job = await ReportJob.create({
      requestedBy: req.user.id, requesterRole: req.user.role, ...scope, kind: "csv-validation", format: "csv", inputKey: key,
    });
    uploadedKey = undefined;
    return res.status(202).json({ success: true, message: "CSV validation started", data: reportJobResponse(job) });
  } catch (error) {
    console.error("Could not start CSV validation", error);
    const storage = reportStorageConfig();
    if (uploadedKey && client && storage) {
      await client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: uploadedKey }))
        .catch((cleanupError: unknown) => console.error("Could not remove uploaded CSV", cleanupError));
    }
    if (!res.headersSent) return res.status(httpStatus(error, 500)).json({ success: false, message: "Could not start CSV validation" });
    res.destroy();
  } finally {
    client?.destroy();
  }
}

export async function getReportJobController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const job = await getAuthorizedReport(req.user, String(req.params.jobId));
    return res.status(200).json({ success: true, data: reportJobResponse(job) });
  } catch (error) {
    return res.status(httpStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Could not load report job" });
  }
}

export async function listReportJobsController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const query = z.object({ eventId: z.string().optional() }).strict().parse(req.query);
    const jobs = await listAuthorizedReports(req.user, query.eventId);
    return res.status(200).json({ success: true, data: jobs.map(reportJobResponse) });
  } catch (error) {
    return res.status(httpStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Could not load report jobs" });
  }
}

export async function retryReportJobController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const job = await retryReport(req.user, String(req.params.jobId));
    return res.status(202).json({ success: true, data: reportJobResponse(job) });
  } catch (error) {
    return res.status(httpStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Could not retry report" });
  }
}

export async function downloadReportController(req: Request, res: Response) {
  let client: S3Client | undefined;
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const job = await getAuthorizedReport(req.user, String(req.params.jobId));
    if (job.status !== "COMPLETED" || !job.outputKey) {
      return res.status(409).json({ success: false, message: "Report is not available" });
    }
    const storage = reportStorageConfig();
    if (!storage) return res.status(503).json({ success: false, message: "Report storage is not configured" });
    client = reportStorageClient(storage);
    const object = await client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: job.outputKey }));
    if (!(object.Body instanceof Readable)) throw new Error("Report file is unavailable");
    res.setHeader("Content-Type", job.format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="eventhub-report-${job._id}.${job.format}"`);
    res.setHeader("Cache-Control", "private, no-store");
    if (object.ContentLength !== undefined) res.setHeader("Content-Length", object.ContentLength);
    await pipeline(object.Body, res);
  } catch (error) {
    console.error("Report download failed", error);
    if (!res.headersSent) return res.status(httpStatus(error, 502)).json({ success: false, message: "Could not download report" });
    res.destroy();
  } finally {
    client?.destroy();
  }
}
