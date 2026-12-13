import { Worker } from "worker_threads";
import { config } from "../config.js";
import { HttpError } from "../utils/errors.js";

// Returns one string per page.
export function extractPages(buffer, { timeoutMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/pdfWorker.js", import.meta.url), {
      workerData: { bytes: Uint8Array.from(buffer), maxPages: config.maxPages },
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      fn(value);
    };
    const fail = (message) => finish(reject, new HttpError(422, message));
    const timer = setTimeout(() => fail("Reading the PDF took too long"), timeoutMs);

    worker.on("message", (msg) => (msg.error ? fail(msg.error) : finish(resolve, msg.pages)));
    worker.on("error", () => fail("Could not read this PDF"));
    worker.on("exit", () => fail("Could not read this PDF"));
  });
}
