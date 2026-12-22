import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { threadId } from "node:worker_threads";
import { WorkerPool } from "../../workers/worker-pool";

type Input = { action?: string; value?: number; delay?: number; duration?: number };
type Output = { value: number; threadId: number };
const script = join(process.cwd(), "src", "tests", "fixtures", "worker-pool-fixture.cjs");

describe("bounded worker pool", () => {
  it("reuses workers and enforces a queue limit", async () => {
    const pool = new WorkerPool<Input, Output>(script, { maxWorkers: 1, maxPending: 1 });
    try {
      const first = pool.run({ value: 2, delay: 50 });
      const second = pool.run({ value: 3 });
      await assert.rejects(pool.run({ value: 4 }), /queue is full/);
      const [a, b] = await Promise.all([first, second]);
      assert.equal(a.value, 4);
      assert.equal(b.value, 6);
      assert.equal(a.threadId, b.threadId);
    } finally {
      await pool.close();
    }
  });

  it("recovers from a crash and a timed-out task", async () => {
    const pool = new WorkerPool<Input, Output>(script, { maxWorkers: 1, timeoutMs: 2_000 });
    try {
      await assert.rejects(pool.run({ action: "crash" }), /exited unexpectedly/);
      assert.equal((await pool.run({ value: 5 })).value, 10);
      await assert.rejects(pool.run({ action: "hang" }), /timed out/);
      assert.equal((await pool.run({ value: 6 })).value, 12);
    } finally {
      await pool.close();
    }
  });

  it("keeps the main event loop responsive during CPU-bound worker work", async () => {
    const pool = new WorkerPool<Input, Output>(script, { maxWorkers: 1, timeoutMs: 5_000 });
    const startedAt = performance.now();
    try {
      const task = pool.run({ action: "cpu", duration: 2_000 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      const timerDelayMs = performance.now() - startedAt;
      assert.ok(timerDelayMs < 1_500, `Main event loop timer delayed ${timerDelayMs.toFixed(0)}ms`);
      const result = await task;
      assert.notEqual(result.threadId, threadId);
    } finally {
      await pool.close();
    }
  });

  it("rejects running and queued tasks when closed", async () => {
    const pool = new WorkerPool<Input, Output>(script, { maxWorkers: 1 });
    const running = assert.rejects(pool.run({ action: "hang" }), /pool is closed/);
    const queued = assert.rejects(pool.run({ value: 1 }), /pool is closed/);
    await pool.close();
    await Promise.all([running, queued]);
    await assert.rejects(pool.run({ value: 2 }), /pool is closed/);
  });
});
