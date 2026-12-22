const { parentPort, threadId } = require("node:worker_threads");

parentPort.on("message", ({ id, input }) => {
  if (input.action === "crash") process.exit(1);
  if (input.action === "hang") return;
  if (input.action === "cpu") {
    const deadline = Date.now() + input.duration;
    let value = 0;
    while (Date.now() < deadline) value = (value + 1) >>> 0;
    parentPort.postMessage({ id, result: { value, threadId } });
    return;
  }
  setTimeout(() => {
    parentPort.postMessage({ id, result: { value: input.value * 2, threadId } });
  }, input.delay || 0);
});
