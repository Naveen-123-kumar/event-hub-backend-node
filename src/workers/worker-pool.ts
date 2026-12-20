import { availableParallelism } from "node:os";
import { Worker, type WorkerOptions } from "node:worker_threads";

type WorkerReply<T> =
  | { id: number; result: T; error?: never }
  | { id: number; error: string; result?: never };

type Task<TInput, TOutput> = {
  id: number;
  input: TInput;
  resolve: (value: TOutput) => void;
  reject: (error: Error) => void;
  timeout?: NodeJS.Timeout;
};

type Slot<TInput, TOutput> = {
  worker: Worker;
  task?: Task<TInput, TOutput>;
  retiring: boolean;
};

export class WorkerPool<TInput, TOutput> {
  private readonly slots = new Set<Slot<TInput, TOutput>>();
  private readonly queue: Task<TInput, TOutput>[] = [];
  private readonly maxWorkers: number;
  private readonly maxPending: number;
  private readonly timeoutMs: number;
  private nextId = 0;
  private closed = false;

  constructor(
    private readonly script: string,
    options: {
      maxWorkers?: number;
      maxPending?: number;
      timeoutMs?: number;
      workerOptions?: WorkerOptions;
    } = {},
  ) {
    const cpus = Math.max(1, availableParallelism());
    this.maxWorkers = Math.min(cpus, options.maxWorkers ?? Math.max(1, Math.min(4, cpus - 1)));
    this.maxPending = options.maxPending ?? 100;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.workerOptions = options.workerOptions;
    if (!Number.isInteger(this.maxWorkers) || this.maxWorkers < 1 ||
        !Number.isInteger(this.maxPending) || this.maxPending < 1 ||
        !Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new Error("Invalid worker pool configuration");
    }
  }

  private readonly workerOptions?: WorkerOptions;

  run(input: TInput): Promise<TOutput> {
    if (this.closed) return Promise.reject(new Error("Worker pool is closed"));
    if (this.queue.length >= this.maxPending) return Promise.reject(new Error("Worker pool queue is full"));
    return new Promise<TOutput>((resolve, reject) => {
      this.queue.push({ id: ++this.nextId, input, resolve, reject });
      this.dispatch();
    });
  }

  private createSlot(): Slot<TInput, TOutput> {
    const slot: Slot<TInput, TOutput> = {
      worker: new Worker(this.script, this.workerOptions),
      retiring: false,
    };
    this.slots.add(slot);
    slot.worker.on("message", (reply: WorkerReply<TOutput>) => {
      const task = slot.task;
      if (!task || !reply || reply.id !== task.id ||
          (typeof reply.error !== "string" && !Object.hasOwn(reply, "result"))) {
        this.retire(slot, new Error("Invalid worker response"));
        return;
      }
      if (task.timeout) clearTimeout(task.timeout);
      slot.task = undefined;
      if (typeof reply.error === "string") task.reject(new Error(reply.error));
      else task.resolve(reply.result);
      this.dispatch();
    });
    slot.worker.on("error", (error) =>
      this.retire(slot, error instanceof Error ? error : new Error(String(error))),
    );
    slot.worker.on("exit", (code) => {
      if (!slot.retiring && !this.closed) {
        this.retire(slot, new Error(`Worker exited unexpectedly with code ${code}`));
      }
      this.slots.delete(slot);
      this.dispatch();
    });
    return slot;
  }

  private retire(slot: Slot<TInput, TOutput>, error: Error) {
    if (slot.retiring) return;
    slot.retiring = true;
    if (slot.task) {
      if (slot.task.timeout) clearTimeout(slot.task.timeout);
      slot.task.reject(error);
      slot.task = undefined;
    }
    void slot.worker.terminate().catch((terminationError: unknown) => {
      console.error("Failed to terminate worker", terminationError);
    });
  }

  private dispatch() {
    if (this.closed) return;
    while (this.queue.length) {
      let slot = [...this.slots].find((item) => !item.task && !item.retiring);
      if (!slot && this.slots.size < this.maxWorkers) {
        try {
          slot = this.createSlot();
        } catch (error) {
          this.queue.shift()?.reject(error instanceof Error ? error : new Error(String(error)));
          continue;
        }
      }
      if (!slot) return;
      const task = this.queue.shift();
      if (!task) return;
      slot.task = task;
      const activeSlot = slot;
      task.timeout = setTimeout(() => {
        this.retire(activeSlot, new Error("Worker task timed out"));
      }, this.timeoutMs);
      try {
        slot.worker.postMessage({ id: task.id, input: task.input });
      } catch (error) {
        this.retire(slot, error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const task of this.queue.splice(0)) task.reject(new Error("Worker pool is closed"));
    const workers = [...this.slots];
    for (const slot of workers) {
      slot.retiring = true;
      if (slot.task) {
        if (slot.task.timeout) clearTimeout(slot.task.timeout);
        slot.task.reject(new Error("Worker pool is closed"));
        slot.task = undefined;
      }
    }
    await Promise.all(workers.map((slot) => slot.worker.terminate()));
    this.slots.clear();
  }
}
