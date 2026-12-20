import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { after, before, beforeEach, describe, it } from "node:test";
import { parse } from "csv-parse/sync";
import mongoose from "mongoose";
import request from "supertest";
import app from "../../app";
import { Booking } from "../../bookings/booking.model";
import { BookingStatus, PaymentStatus } from "../../bookings/booking.types";
import { RefreshToken, User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { Event } from "../../modules/events/event.model";
import { ReportJob } from "../../reports/report-job.model";
import { createBookingReport, getAuthorizedReport, reportJobResponse } from "../../reports/report-job.service";
import { startReportRunner } from "../../reports/report-runner";
import { generateAccessToken } from "../../utils/jwt";
import { seedSellableTicket } from "../helpers/catalog";
import { clearTestMongo, connectTestMongo, disconnectTestMongo } from "../helpers/mongo";

describe("report jobs", () => {
  before(async () => {
    await connectTestMongo();
    await ReportJob.createIndexes();
  });
  beforeEach(clearTestMongo);
  after(disconnectTestMongo);

  it("enforces event assignment, ownership and idempotency", async () => {
    const seeded = await seedSellableTicket("report-scope");
    const event = await Event.findById(seeded.eventId);
    assert.ok(event);
    const manager = await User.create({
      email: "report-manager@example.com", password: "password1", role: UserRole.EVENT_MANAGER,
      organizationId: event.organizationId, assignedEventIds: [event._id],
    });
    const actor = {
      id: manager._id.toString(), email: manager.email, role: UserRole.EVENT_MANAGER,
      organizationId: event.organizationId.toString(),
    };
    const input = { eventId: seeded.eventId, format: "csv" as const };
    const [first, second] = await Promise.all([
      createBookingReport(actor, input, "same-report"),
      createBookingReport(actor, input, "same-report"),
    ]);
    assert.equal(first._id.toString(), second._id.toString());
    await assert.rejects(() => createBookingReport(actor, { ...input, format: "pdf" }, "same-report"), /different report/);
    await assert.rejects(() => getAuthorizedReport({ ...actor, id: seeded.userId }, first._id.toString()), /not found/);
    await assert.rejects(() => getAuthorizedReport({ ...actor, role: UserRole.ORGANIZATION_ADMIN }, first._id.toString()), /access denied/);
    await User.updateOne({ _id: manager._id }, { $set: { assignedEventIds: [] } });
    await assert.rejects(() => getAuthorizedReport(actor, first._id.toString()), /not assigned/);
    await assert.rejects(() => createBookingReport({ ...actor, role: UserRole.CUSTOMER }, input), /access denied/);
  });

  it("protects report APIs and streams downloads only to their authorized owner", async () => {
    const seeded = await seedSellableTicket("report-api");
    const event = await Event.findById(seeded.eventId);
    assert.ok(event);
    const manager = await User.create({
      email: "report-api-manager@example.com", password: "password1", role: UserRole.EVENT_MANAGER,
      organizationId: event.organizationId, assignedEventIds: [event._id],
    });
    await RefreshToken.create({
      userId: manager._id, token: "report-api-token", familyId: "report-api-family", sessionId: "report-api-session",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: manager._id.toString(), role: UserRole.EVENT_MANAGER,
      organizationId: event.organizationId.toString(), sessionId: "report-api-session",
    });
    const auth = `Bearer ${token}`;
    const server = createServer((req, res) => {
      if (req.method === "PUT") {
        req.resume();
        req.on("end", () => {
          res.writeHead(200, { ETag: '"test-etag"' });
          res.end();
        });
      } else {
        res.writeHead(200, { "Content-Type": "text/csv", "Content-Length": "12" });
        res.end("report-data\n");
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test S3 service unavailable");
    const keys = ["REPORT_S3_BUCKET", "AWS_REGION", "REPORT_S3_ENDPOINT", "REPORT_S3_FORCE_PATH_STYLE",
      "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"] as const;
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    Object.assign(process.env, {
      REPORT_S3_BUCKET: "test-reports", AWS_REGION: "us-east-1",
      REPORT_S3_ENDPOINT: `http://127.0.0.1:${address.port}`, REPORT_S3_FORCE_PATH_STYLE: "true",
      AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test",
    });
    try {
      assert.equal((await request(app).post("/api/reports/bookings").send({ format: "csv" })).status, 401);
      assert.equal((await request(app).post("/api/reports/bookings").set("Authorization", auth).send({ format: "csv" })).status, 403);
      const created = await request(app).post("/api/reports/bookings").set("Authorization", auth)
        .set("Idempotency-Key", "api-report").send({ format: "csv", eventId: seeded.eventId });
      assert.equal(created.status, 202);
      const id = created.body.data.jobId as string;
      const ticketReport = await request(app).post("/api/reports/tickets").set("Authorization", auth)
        .send({ format: "csv", eventId: seeded.eventId });
      assert.equal(ticketReport.status, 202);
      assert.equal(ticketReport.body.data.kind, "tickets");
      const listed = await request(app).get(`/api/reports/jobs?eventId=${seeded.eventId}`).set("Authorization", auth);
      assert.equal(listed.status, 200);
      assert.ok(listed.body.data.some((job: { jobId: string }) => job.jobId === id));
      assert.equal((await request(app).get("/api/reports/jobs?eventId=invalid").set("Authorization", auth)).status, 400);
      const upload = await request(app).post(`/api/reports/validate-csv?eventId=${seeded.eventId}`)
        .set("Authorization", auth).set("Content-Type", "text/csv").send("bookingNumber,eventId");
      assert.equal(upload.status, 202);
      assert.equal(upload.body.data.kind, "csv-validation");
      assert.equal((await request(app).get(`/api/reports/jobs/${id}/download`).set("Authorization", auth)).status, 409);
      await ReportJob.updateOne({ _id: id }, { $set: { status: "COMPLETED", outputKey: "reports/private.csv" } });
      const download = await request(app).get(`/api/reports/jobs/${id}/download`).set("Authorization", auth);
      assert.equal(download.status, 200);
      assert.equal(download.text, "report-data\n");
      assert.match(download.headers["content-disposition"], /attachment/);
      await User.updateOne({ _id: manager._id }, { $set: { assignedEventIds: [] } });
      assert.equal((await request(app).get(`/api/reports/jobs/${id}/download`).set("Authorization", auth)).status, 403);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      for (const key of keys) {
        const value = previous[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("streams a booking report through a worker into S3-compatible storage", { timeout: 45_000 }, async () => {
    const seeded = await seedSellableTicket("report-worker");
    const other = await seedSellableTicket("report-other-org");
    const event = await Event.findById(seeded.eventId);
    const otherEvent = await Event.findById(other.eventId);
    assert.ok(event);
    assert.ok(otherEvent);
    await Booking.create({
      bookingNumber: "BK-TEST-WORKER",
      userId: seeded.userId,
      organizationId: event.organizationId,
      eventId: event._id,
      items: [{ ticketId: seeded.ticketId, ticketName: "General", quantity: 1, unitPrice: 100, totalPrice: 100 }],
      totalAmount: 100,
      status: BookingStatus.CONFIRMED,
      paymentStatus: PaymentStatus.SUCCESS,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await Booking.create({
      bookingNumber: "BK-CANCELLED-PRIVATE",
      userId: seeded.userId,
      organizationId: event.organizationId,
      eventId: event._id,
      items: [{ ticketId: seeded.ticketId, ticketName: "General", quantity: 1, unitPrice: 100, totalPrice: 100 }],
      totalAmount: 100,
      status: BookingStatus.CANCELLED,
      paymentStatus: PaymentStatus.FAILED,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const uploaded: string[] = [];
    let deleted = 0;
    const csv = [
      "bookingNumber,eventId,organizationId,status,paymentStatus,totalAmount,createdAt",
      `BK-VALID,${event._id},${event.organizationId},CONFIRMED,SUCCESS,100,2026-01-01T00:00:00.000Z`,
      `BK-INVALID,${event._id},${event.organizationId},INVALID,SUCCESS,100,2026-01-01T00:00:00.000Z`,
    ].join("\r\n");
    const server = createServer((req, res) => {
      if (req.method === "GET") {
        if (req.url?.includes("invalid-header")) {
          res.writeHead(200, { "Content-Type": "text/csv" });
          res.end("wrong,header\n");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/csv", "Content-Length": Buffer.byteLength(csv) });
        res.end(csv);
        return;
      }
      if (req.method === "DELETE") {
        deleted += 1;
        res.writeHead(204);
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        uploaded.push(Buffer.concat(chunks).toString("utf8"));
        res.writeHead(200, { ETag: '"test-etag"' });
        res.end();
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string" || !mongoose.connection.db) throw new Error("Test services unavailable");
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    const keys = ["REPORT_S3_BUCKET", "AWS_REGION", "REPORT_S3_ENDPOINT", "REPORT_S3_FORCE_PATH_STYLE",
      "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "MONGO_URI"] as const;
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    Object.assign(process.env, {
      REPORT_S3_BUCKET: "test-reports", AWS_REGION: "us-east-1",
      REPORT_S3_ENDPOINT: `http://127.0.0.1:${address.port}`, REPORT_S3_FORCE_PATH_STYLE: "true",
      AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test",
      MONGO_URI: `mongodb://127.0.0.1:${mongoose.connection.port}/eventhub_test?replicaSet=${hello.setName}`,
    });
    let stop: (() => Promise<void>) | undefined;
    try {
      const job = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "bookings", format: "csv",
      });
      const pdfJob = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "bookings", format: "pdf",
      });
      const validationJob = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "csv-validation", format: "csv", inputKey: "reports/input/test.csv",
      });
      const ticketJob = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "tickets", format: "csv",
      });
      const ticketPdfJob = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "tickets", format: "pdf",
      });
      const adminTicketJob = await ReportJob.create({
        requestedBy: other.userId, requesterRole: UserRole.ORGANIZATION_ADMIN, organizationId: otherEvent.organizationId,
        eventId: otherEvent._id, kind: "tickets", format: "csv", status: "PROCESSING",
        attempts: 1, leaseToken: "expired-lease", leaseUntil: new Date(Date.now() - 60_000),
      });
      const invalidJob = await ReportJob.create({
        requestedBy: seeded.userId, requesterRole: UserRole.EVENT_MANAGER, organizationId: event.organizationId, eventId: event._id,
        kind: "csv-validation", format: "csv", inputKey: "reports/input/invalid-header.csv",
      });
      stop = await startReportRunner();
      const jobIds = [job._id, pdfJob._id, validationJob._id, ticketJob._id, ticketPdfJob._id, adminTicketJob._id, invalidJob._id];
      let completed = await ReportJob.find({ _id: { $in: jobIds } });
      for (let attempt = 0; completed.some((item) => item.status !== "COMPLETED" && item.status !== "FAILED") && attempt < 160; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        completed = await ReportJob.find({ _id: { $in: jobIds } });
      }
      for (const item of completed) {
        if (!item._id.equals(invalidJob._id)) assert.equal(item.status, "COMPLETED", item.error ?? "Report did not complete");
      }
      const failedJob = completed.find((item) => item._id.equals(invalidJob._id));
      assert.equal(failedJob?.status, "FAILED");
      assert.equal(failedJob?.attempts, 3);
      assert.match(failedJob?.error ?? "", /header/);
      assert.ok(failedJob);
      assert.equal(reportJobResponse(failedJob).error, "CSV header does not match the booking report format");
      assert.equal(completed.find((item) => item._id.equals(adminTicketJob._id))?.attempts, 2);
      const csvResult = completed.find((item) => item._id.equals(job._id));
      const validationResult = completed.find((item) => item._id.equals(validationJob._id));
      assert.equal(csvResult?.processed, 1);
      assert.equal(validationResult?.successful, 1);
      assert.equal(validationResult?.failed, 1);
      assert.ok(uploaded.some((body) => body.includes("BK-TEST-WORKER")));
      assert.ok(uploaded.every((body) => !body.includes("BK-CANCELLED-PRIVATE")));
      assert.ok(uploaded.some((body) => body.includes("%PDF")));
      const ticketCsv = uploaded.find((body) => body.startsWith('"recordType"') && body.includes(seeded.ticketId));
      assert.ok(ticketCsv);
      const rows = parse(ticketCsv, { columns: true }) as Array<Record<string, string>>;
      assert.equal(rows.length, 2);
      assert.equal(rows[0].ticketId, seeded.ticketId);
      assert.equal(rows[0].quantity, "5");
      assert.equal(rows[0].cancelled, "");
      assert.equal(rows[1].recordType, "summary");
      assert.equal(rows[1].bookings, "1");
      assert.equal(rows[1].grossRevenue, "");
      assert.equal(rows[1].refundAmount, "");
      assert.equal(rows[1].netRevenue, "");
      assert.ok(!ticketCsv.includes(other.ticketId));
      const adminCsv = uploaded.find((body) => body.startsWith('"recordType"') && body.includes(other.ticketId));
      assert.ok(adminCsv);
      const adminRows = parse(adminCsv, { columns: true }) as Array<Record<string, string>>;
      assert.equal(adminRows[0].cancelled, "0");
      assert.equal(adminRows[1].grossRevenue, "0.00");
      assert.equal(adminRows[1].netRevenue, "0.00");
      for (let attempt = 0; deleted === 0 && attempt < 30; attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(deleted, 1);
    } finally {
      await stop?.();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      for (const key of keys) {
        const value = previous[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
