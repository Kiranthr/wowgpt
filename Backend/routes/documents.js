import express from "express";
import { createHash } from "crypto";
import path from "path";
import UserDocument from "../models/userDocument.js";
import Chunk from "../models/chunk.js";
import Chat from "../models/chatModel.js";
import auth from "../middleware/authen.js";
import uploadPdf from "../middleware/upload.js";
import { HttpError } from "../utils/errors.js";
import { requireObjectId, requireText } from "../utils/validate.js";
import { config } from "../config.js";

const view = (d) => ({
  id: d._id.toString(), filename: d.filename, status: d.status, error: d.error,
  sizeBytes: d.sizeBytes, pageCount: d.pageCount, chunkCount: d.chunkCount, createdAt: d.createdAt,
});

const safeName = (name) =>
  path.basename(name).replace(/[\u0000-\u001f\u007f]/g, "").slice(-120) || "document.pdf";

export default function documentRoutes({ ingestor, retrieve, embedder, limiters }) {
  const router = express.Router();
  router.use(auth); // every route below needs a logged-in user

  const findOwned = async (req) => {
    const _id = requireObjectId(req.params.id, "document id");
    const doc = await UserDocument.findOne({ _id, userId: req.userId });
    if (!doc) throw new HttpError(404, "Document not found"); // same answer for "not yours"
    return doc;
  };

  router.post("/", limiters.upload, uploadPdf, async (req, res) => {
    if (ingestor.isFull()) throw new HttpError(503, "The server is busy. Try again in a few minutes.");

    const userId = req.userId;
    const sha256 = createHash("sha256").update(req.file.buffer).digest("hex");

    const existing = await UserDocument.findOne({ userId, sha256 });
    if (existing && existing.status !== "failed" && existing.embeddingModel === embedder.model) {
      throw new HttpError(409, `You already uploaded this file as "${existing.filename}"`);
    }
    if (existing) { // a failed or outdated copy: replace it
      await Chunk.deleteMany({ userId, documentId: existing._id });
      await existing.deleteOne();
    }
    if (await UserDocument.countDocuments({ userId }) >= config.maxDocumentsPerUser) {
      throw new HttpError(403, `Document limit reached (${config.maxDocumentsPerUser}). Delete one first.`);
    }

    let doc;
    try {
      doc = await UserDocument.create({
        userId, sha256, filename: safeName(req.file.originalname),
        sizeBytes: req.file.size, embeddingModel: embedder.model,
      });
    } catch (err) {
      if (err.code === 11000) throw new HttpError(409, "This file is already being processed");
      throw err;
    }
    ingestor.enqueue(doc._id, req.file.buffer);
    res.status(202).json(view(doc));
  });

  router.get("/", async (req, res) => {
    const docs = await UserDocument.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(docs.map(view));
  });

  // Semantic search: ranked passages, no AI answer.
  router.post("/search", limiters.search, async (req, res) => {
    const query = requireText(req.body?.query, "Query", 1000);
    const { matches } = await retrieve({
      userId: req.userId, query, documentIds: req.body.documentIds, limit: 8,
    });
    res.json({
      results: matches.map((m) => ({
        documentId: m.documentId, filename: m.filename, page: m.page,
        score: Number(m.score.toFixed(4)), snippet: m.text.slice(0, 300),
      })),
    });
  });

  router.get("/:id", async (req, res) => res.json(view(await findOwned(req))));

  router.delete("/:id", async (req, res) => {
    const doc = await findOwned(req);
    // Chunks first: if this fails, the document is still listed and can be deleted again.
    await Chunk.deleteMany({ userId: req.userId, documentId: doc._id });
    // Remove quoted passages from saved chats too.
    await Chat.updateMany(
      { userId: req.userId, "sources.documentId": doc._id },
      { $pull: { sources: { documentId: doc._id } } },
    );
    await doc.deleteOne();
    // Again, in case processing saved chunks between the two deletes.
    await Chunk.deleteMany({ userId: req.userId, documentId: doc._id });
    res.json({ message: "Document deleted" });
  });

  return router;
}
