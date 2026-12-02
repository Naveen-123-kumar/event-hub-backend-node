import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import app from "../../app";

function listen(server: http.Server) {
  return new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Test server did not bind a port");
      }
      resolve(address.port);
    });
  });
}

describe("health load", () => {
  it("answers a burst of health checks inside the latency budget", async () => {
    const server = http.createServer(app);
    const port = await listen(server);
    const url = `http://127.0.0.1:${port}/api/health`;
    const total = 40;
    const concurrency = 8;
    const samples: number[] = [];
    let next = 0;

    async function worker() {
      while (next < total) {
        const index = next;
        next += 1;
        if (index >= total) return;
        const started = performance.now();
        const response = await fetch(url);
        samples.push(performance.now() - started);
        assert.equal(response.status, 200);
      }
    }

    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      samples.sort((a, b) => a - b);
      const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? 0;
      assert.equal(samples.length, total);
      assert.ok(p95 < 500, `p95 latency ${p95.toFixed(1)}ms exceeded 500ms`);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
