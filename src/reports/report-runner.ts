import crypto from "node:crypto";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { WorkerPool } from "../workers/worker-pool";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { ReportJob } from "./report-job.model";
import type { ReportResult, ReportTask } from "./report-worker";
import { reportStorageClient, reportStorageConfig } from "./report-storage";

const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 3;

export async function startReportRunner() {
  const storage = reportStorageConfig();
  const mongoUri = process.env.MONGO_URI;
  if (!storage || !mongoUri) {
    console.warn("Report jobs disabled: REPORT_S3_BUCKET, AWS_REGION and MONGO_URI are required");
    return async () => undefined;
  }
  const config = { storage, mongoUri };
  await ReportJob.createIndexes();
  const concurrency = Math.max(1, Math.min(2, availableParallelism() - 1));
  const compiled = join(__dirname, "report-worker.js");
  const script = existsSync(compiled) ? compiled : join(__dirname, "report-worker.ts");
  const pool = new WorkerPool<ReportTask, ReportResult>(script, {
    maxWorkers: concurrency,
    maxPending: concurrency,
    timeoutMs: 60 * 60 * 1000,
    workerOptions: script.endsWith(".ts") ? { execArgv: ["--import", "tsx"] } : undefined,
  });
  let stopping = false;
  let polling = false;
  let active = 0;
  let currentPoll: Promise<void> | undefined;
  const tasks = new Set<Promise<void>>();

  async function poll() {
    if (polling || stopping) return;
    polling = true;
    try {
      await ReportJob.updateMany(
        { status: "PROCESSING", leaseUntil: { $lte: new Date() }, attempts: { $gte: MAX_ATTEMPTS } },
        { $set: { status: "FAILED", error: "Worker lease expired", completedAt: new Date() }, $unset: { leaseToken: 1, leaseUntil: 1 } },
      );
      while (!stopping && active < concurrency) {
        const leaseToken = crypto.randomUUID();
        const now = new Date();
        const job = await ReportJob.findOneAndUpdate(
          {
            attempts: { $lt: MAX_ATTEMPTS },
            $or: [{ status: "PENDING" }, { status: "PROCESSING", leaseUntil: { $lte: now } }],
          },
          {
            $set: { status: "PROCESSING", leaseToken, leaseUntil: new Date(now.getTime() + LEASE_MS), startedAt: now },
            $unset: { error: 1, completedAt: 1 },
            $inc: { attempts: 1 },
          },
          { new: true, sort: { createdAt: 1 } },
        );
        if (!job) break;
        active += 1;
        const outputKey = `reports/${job._id}/${leaseToken}.${job.format}`;
        const heartbeat = setInterval(() => {
          ReportJob.updateOne(
            { _id: job._id, status: "PROCESSING", leaseToken },
            { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } },
          ).catch((error: unknown) => console.error("Report lease renewal failed", error));
        }, LEASE_MS / 3);
        const operation = pool.run({
          jobId: job._id.toString(), leaseToken, outputKey, ...config,
        }).then(async (result) => {
          const completed = await ReportJob.updateOne(
            { _id: job._id, status: "PROCESSING", leaseToken },
            {
              $set: { status: "COMPLETED", ...(result.outputKey ? { outputKey: result.outputKey } : {}),
                processed: result.processed, successful: result.successful, failed: result.failed,
                ...(job.kind === "csv-validation" ? { total: result.processed } : {}), completedAt: new Date() },
              $unset: { leaseToken: 1, leaseUntil: 1, error: 1 },
            },
          );
          if (completed.modifiedCount && job.kind === "csv-validation" && job.inputKey) {
            const client = reportStorageClient(config.storage);
            try {
              await client.send(new DeleteObjectCommand({ Bucket: config.storage.bucket, Key: job.inputKey }));
              await ReportJob.updateOne({ _id: job._id, status: "COMPLETED" }, { $unset: { inputKey: 1 } });
            } catch (error) {
              console.error("Could not remove processed CSV", job._id.toString(), error);
            } finally {
              client.destroy();
            }
          }
        }).catch(async (error: unknown) => {
          console.error("Report job failed", job._id.toString(), error);
          await ReportJob.updateOne(
            { _id: job._id, status: "PROCESSING", leaseToken },
            {
              $set: { status: job.attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
                error: error instanceof Error ? error.message.slice(0, 1000) : "Report processing failed",
                ...(job.attempts >= MAX_ATTEMPTS ? { completedAt: new Date() } : {}) },
              $unset: { leaseToken: 1, leaseUntil: 1 },
            },
          );
        }).catch((error: unknown) => {
          console.error("Could not update report job state", job._id.toString(), error);
        }).finally(() => {
          clearInterval(heartbeat);
          active -= 1;
        });
        tasks.add(operation);
        void operation.finally(() => tasks.delete(operation));
      }
    } catch (error) {
      console.error("Could not poll report jobs", error);
    } finally {
      polling = false;
    }
  }

  const schedule = () => {
    if (stopping || currentPoll) return;
    const operation = poll();
    currentPoll = operation;
    void operation.finally(() => {
      if (currentPoll === operation) currentPoll = undefined;
    });
  };
  const timer = setInterval(schedule, 5_000);
  schedule();
  return async () => {
    stopping = true;
    clearInterval(timer);
    if (currentPoll) await currentPoll;
    await pool.close();
    await Promise.all([...tasks]);
  };
}
