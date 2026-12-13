// When a chat gets long, older messages are folded into a short summary,
// so the model keeps the thread without receiving the whole history.
import Chat from "../models/chatModel.js";
import Conversation from "../models/conversationModel.js";
import { estimateTokens } from "./history.js";
import { SUMMARY_SYSTEM } from "../utils/prompts.js";

const KEEP_RECENT = 2000; // tokens left as they are
const MIN_BATCH = 1000; // do not spend an AI call on less than this
const MAX_BATCH = 3000; // stay inside the free limit
const MAX_SUMMARY_CHARS = 1200;

export async function getSummary(userId, threadId) {
  const conversation = await Conversation.findOne({ _id: threadId, userId }).select("+summary").lean();
  return conversation?.summary || "";
}

export function createSummarizer({ llm }) {
  const running = new Map(); // one job per conversation

  async function summarize(userId, threadId) {
    const conversation = await Conversation.findOne({ _id: threadId, userId })
      .select("+summary +summarizedUpTo").lean();
    if (!conversation) return;

    const filter = { userId, threadId };
    if (conversation.summarizedUpTo) filter.createdAt = { $gt: conversation.summarizedUpTo };
    const rows = await Chat.find(filter).sort({ createdAt: 1 }).select("role message createdAt").lean();

    // Count back from the newest message to find what stays as it is.
    let split = rows.length;
    for (let kept = 0; split > 0; split--) {
      kept += estimateTokens(rows[split - 1].message);
      if (kept > KEEP_RECENT) break;
    }
    const older = rows.slice(0, split);
    if (older.reduce((n, r) => n + estimateTokens(r.message), 0) < MIN_BATCH) return;

    const batch = [];
    let used = 0;
    for (const row of older) {
      const text = row.message.slice(0, MAX_BATCH * 4);
      if (batch.length && used + estimateTokens(text) > MAX_BATCH) break;
      used += estimateTokens(text);
      batch.push({ ...row, message: text });
    }

    const transcript = batch.map((r) => `${r.role === "bot" ? "Assistant" : "User"}: ${r.message}`).join("\n");
    const summary = await llm(
      [
        { role: "system", content: SUMMARY_SYSTEM },
        { role: "user", content: `Summary so far:\n${conversation.summary || "(none)"}\n\nNew messages:\n${transcript}` },
      ],
      { maxTokens: 600, temperature: 0.2 },
    );
    await Conversation.updateOne(
      { _id: threadId, userId },
      { summary: summary.slice(0, MAX_SUMMARY_CHARS), summarizedUpTo: batch.at(-1).createdAt },
      { timestamps: false }, // do not move the chat to the top of the list
    );
  }

  return {
    // Runs after the reply is sent. If it fails, chat carries on without it.
    schedule(userId, threadId) {
      if (running.has(threadId)) return;
      const job = summarize(userId, threadId)
        .catch((err) => console.error("SUMMARY ERROR:", err.message))
        .finally(() => running.delete(threadId));
      running.set(threadId, job);
    },
    idle: () => Promise.all(running.values()), // used by tests
  };
}
