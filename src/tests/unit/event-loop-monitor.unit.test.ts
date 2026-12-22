import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { startEventLoopMonitor } from "../../observability/event-loop-monitor";

describe("event loop monitor", () => {
  it("reports utilization and event-loop delay and can be stopped", async () => {
    let stop: () => void = () => {};
    const sample = await new Promise<{
      utilization: number;
      delayP50Ms: number;
      delayP95Ms: number;
      delayMaxMs: number;
    }>((resolve, reject) => {
      const timeout = setTimeout(() => {
        stop();
        reject(new Error("Event loop metrics were not sampled"));
      }, 1_000);
      stop = startEventLoopMonitor((metrics) => {
        clearTimeout(timeout);
        stop();
        resolve(metrics);
      }, { intervalMs: 25, resolutionMs: 10 });
    });

    assert.ok(sample.utilization >= 0 && sample.utilization <= 1);
    for (const delay of [sample.delayP50Ms, sample.delayP95Ms, sample.delayMaxMs]) {
      assert.ok(Number.isFinite(delay) && delay >= 0);
    }
  });
});
