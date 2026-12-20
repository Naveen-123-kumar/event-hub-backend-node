const { parentPort, threadId } = require("node:worker_threads");

parentPort.on("message", ({ id, input }) => {
  if (input.action === "crash") process.exit(1);
  if (input.action === "hang") return;
  setTimeout(() => {
    parentPort.postMessage({ id, result: { value: input.value * 2, threadId } });
  }, input.delay || 0);
});
