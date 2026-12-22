import { monitorEventLoopDelay, performance } from "node:perf_hooks";

export type EventLoopSample = {
  utilization: number;
  delayP50Ms: number;
  delayP95Ms: number;
  delayMaxMs: number;
};

type MonitorOptions = {
  intervalMs?: number;
  resolutionMs?: number;
};

export function startEventLoopMonitor(
  onSample: (sample: EventLoopSample) => void = (sample) => {
    console.info("Event loop metrics", sample);
  },
  options: MonitorOptions = {},
) {
  const intervalMs = options.intervalMs ?? 30_000;
  const resolutionMs = options.resolutionMs ?? 20;
  if (!Number.isInteger(intervalMs) || intervalMs < 1 ||
      !Number.isInteger(resolutionMs) || resolutionMs < 10) {
    throw new Error("Invalid event loop monitor configuration");
  }

  const histogram = monitorEventLoopDelay({ resolution: resolutionMs });
  histogram.enable();
  let previous = performance.eventLoopUtilization();
  const timer = setInterval(() => {
    const utilization = performance.eventLoopUtilization(previous);
    previous = performance.eventLoopUtilization();
    const milliseconds = (nanoseconds: number) =>
      Number.isFinite(nanoseconds) ? nanoseconds / 1_000_000 : 0;
    onSample({
      utilization: utilization.utilization,
      delayP50Ms: milliseconds(histogram.percentile(50)),
      delayP95Ms: milliseconds(histogram.percentile(95)),
      delayMaxMs: milliseconds(histogram.max),
    });
    histogram.reset();
  }, intervalMs);
  timer.unref();

  return () => {
    clearInterval(timer);
    histogram.disable();
  };
}
