// Optional "past chats" memory: keyword search over the user's other conversations.
// Free (no AI calls). It matches words, not meaning.
import mongoose from "mongoose";
import Chat from "../models/chatModel.js";

export async function relatedMessages(userId, currentThreadId, query, { limit = 3, maxChars = 500 } = {}) {
  const filter = {
    userId: new mongoose.Types.ObjectId(userId),
    role: "user", // only what the user said, never old AI answers or document text
    $text: { $search: query.slice(0, 500) },
  };
  if (currentThreadId) filter.threadId = { $ne: new mongoose.Types.ObjectId(currentThreadId) };

  const rows = await Chat.find(filter, { message: 1, score: { $meta: "textScore" } })
    .sort({ score: { $meta: "textScore" } }).limit(limit).lean();
  return rows.map((r) => r.message.slice(0, maxChars));
}
