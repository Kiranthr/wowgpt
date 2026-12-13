// Background processing: extract -> chunk -> embed -> save.
// One file at a time keeps memory and free API limits under control.
import UserDocument from "../models/userDocument.js";
import Chunk from "../models/chunk.js";
import { extractPages } from "./pdf.js";
import { chunkPages } from "./chunker.js";
import { config } from "../config.js";
import { HttpError } from "../utils/errors.js";

const MAX_WAITING = 10;

export function createIngestor({ embedder }) {
  let tail = Promise.resolve();
  let waiting = 0;

  async function process(documentId, buffer) {
    const doc = await UserDocument.findById(documentId);
    if (!doc) return; // deleted while waiting
    try {
      const pages = await extractPages(buffer);
      const chunks = chunkPages(pages);
      if (!chunks.length) throw new HttpError(422, "No extractable text. Scanned PDFs are not supported.");
      if (chunks.length > config.maxChunks) throw new HttpError(422, "This document has too much text");

      const vectors = await embedder.embedDocuments(chunks.map((c) => c.text), doc.filename);
      const owner = { userId: doc.userId, documentId: doc._id };

      await Chunk.deleteMany(owner); // safe to run again
      await Chunk.insertMany(chunks.map((c, i) => ({ ...c, ...owner, embedding: vectors[i] })));

      const updated = await UserDocument.updateOne(
        { _id: doc._id },
        { status: "ready", pageCount: pages.length, chunkCount: chunks.length, error: "" },
      );
      if (!updated.matchedCount) await Chunk.deleteMany(owner); // deleted while processing
    } catch (err) {
      console.error("INGEST ERROR:", documentId.toString(), err.message);
      await Chunk.deleteMany({ userId: doc.userId, documentId: doc._id });
      await UserDocument.updateOne(
        { _id: doc._id },
        { status: "failed", error: err instanceof HttpError ? err.message : "Processing failed" },
      );
    }
  }

  return {
    isFull: () => waiting >= MAX_WAITING,
    enqueue(documentId, buffer) {
      waiting++;
      tail = tail
        .then(() => process(documentId, buffer))
        .catch((err) => console.error("INGEST ERROR:", err.message))
        .finally(() => waiting--);
    },
    idle: () => tail, // used by tests
  };
}

// The queue lives in memory, so a restart loses unfinished work.
export async function failInterruptedDocuments() {
  await UserDocument.updateMany(
    { status: "processing" },
    { status: "failed", error: "The server restarted during processing. Delete it and upload again." },
  );
}
