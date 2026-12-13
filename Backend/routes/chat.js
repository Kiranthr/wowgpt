import express from "express";
import Chat from "../models/chatModel.js";
import Conversation from "../models/conversationModel.js";
import auth from "../middleware/authen.js";
import { HttpError } from "../utils/errors.js";
import { requireObjectId, requireText } from "../utils/validate.js";

// Express 5 passes errors from async handlers to the error handler in app.js.
export default function chatRoutes({ answer, limiter, summarizer }) {
  const router = express.Router();

  const findOwned = async (req) => {
    const _id = requireObjectId(req.params.threadId, "conversation id");
    const conversation = await Conversation.findOne({ _id, userId: req.userId });
    if (!conversation) throw new HttpError(404, "Conversation not found");
    return conversation;
  };

  // GET list of conversations (threads) for authenticated user
  router.get("/threads", auth, async (req, res) => {
    const conversations = await Conversation.find({ userId: req.userId })
      .sort({ updatedAt: -1 })
      .select("_id title updatedAt createdAt");
    res.json(conversations);
  });

  // GET messages for a specific thread
  router.get("/:threadId/messages", auth, async (req, res) => {
    const conversation = await findOwned(req);
    const messages = await Chat.find({ userId: req.userId, threadId: conversation._id })
      .sort({ createdAt: 1 })
      .select("role message createdAt sources grounded");
    res.json(messages);
  });

  // POST a new message (user + AI reply)
  router.post("/", auth, limiter, async (req, res) => {
    const { threadId, documentIds, useDocuments = false, useMemory = false, stream = false } = req.body || {};
    const message = requireText(req.body?.message, "Message", 8000);
    if ([useDocuments, useMemory, stream].some((v) => typeof v !== "boolean")) {
      throw new HttpError(400, "useDocuments, useMemory and stream must be true or false");
    }
    const userId = req.userId;

    let conversation = null;
    if (threadId) {
      conversation = await Conversation.findOne({ _id: requireObjectId(threadId, "conversation id"), userId });
    }

    // Document answers are not streamed: their citations must be checked before anyone sees them.
    const streaming = stream && !useDocuments;
    // Headers are sent with the first event, so earlier errors keep their normal status code.
    const sendEvent = (data) => {
      if (!res.headersSent) {
        res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
        res.flushHeaders();
      }
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
      // Ask first, save after: a failed request leaves nothing behind.
      const askedAt = new Date();
      const result = await answer({
        userId, threadId: conversation?._id.toString(), message, useDocuments, documentIds, useMemory,
        onToken: streaming ? (token) => sendEvent({ token }) : undefined,
      });

      if (conversation) {
        // It may have been deleted while the AI was answering.
        if (!await Conversation.exists({ _id: conversation._id, userId })) {
          throw new HttpError(404, "Conversation not found");
        }
        conversation.updatedAt = new Date();
      } else {
        conversation = new Conversation({ userId, title: message.substring(0, 30) });
      }
      await conversation.save();

      const base = { userId, threadId: conversation._id };
      await Chat.create({ ...base, role: "user", message, createdAt: askedAt });
      await Chat.create({
        ...base, role: "bot", message: result.reply, createdAt: new Date(Math.max(Date.now(), askedAt.getTime() + 1)),
        sources: result.sources, grounded: result.grounded,
      });

      const payload = { ...result, threadId: conversation._id.toString(), title: conversation.title };
      if (streaming) {
        sendEvent({ done: true, ...payload });
        res.end();
      } else {
        res.json(payload);
      }
      summarizer.schedule(userId, payload.threadId);
    } catch (err) {
      if (!res.headersSent) throw err; // the normal error handler
      console.error("STREAM ERROR:", err.message);
      sendEvent({ error: err instanceof HttpError ? err.message : "Something went wrong" });
      res.end();
    }
  });

  // PATCH rename conversation
  router.patch("/:threadId", auth, async (req, res) => {
    const title = requireText(req.body?.title, "Title", 100).trim();
    const conversation = await findOwned(req);
    conversation.title = title;
    await conversation.save();
    res.json({ message: "Conversation renamed", conversation });
  });

  // DELETE conversation and its messages
  router.delete("/:threadId", auth, async (req, res) => {
    const conversation = await findOwned(req);
    await Chat.deleteMany({ userId: req.userId, threadId: conversation._id });
    await conversation.deleteOne();
    res.json({ message: "Conversation deleted" });
  });

  return router;
}
