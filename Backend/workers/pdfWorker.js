// Runs in a separate thread so a slow or hostile PDF cannot freeze the server.
import { parentPort, workerData } from "worker_threads";
import { extractText, getDocumentProxy } from "unpdf";

try {
  const pdf = await getDocumentProxy(new Uint8Array(workerData.bytes), { maxImageSize: 16_777_216 });
  if (pdf.numPages > workerData.maxPages) {
    parentPort.postMessage({ error: `PDF has ${pdf.numPages} pages (maximum ${workerData.maxPages})` });
  } else {
    const { text } = await extractText(pdf, { mergePages: false });
    parentPort.postMessage({ pages: text });
  }
} catch (err) {
  const error = err?.name === "PasswordException"
    ? "PDF is password protected"
    : "Could not read this PDF. It may be damaged.";
  parentPort.postMessage({ error });
}
