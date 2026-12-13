// Sends only recent messages to the model, to stay inside free token limits.
import Chat from "../models/chatModel.js";

export const estimateTokens = (text) => Math.ceil(text.length / 4);

// Older versions saved this text as if it were an answer. Do not send it back.
const OLD_ERROR_REPLY = "Error getting response from AI";

export async function recentHistory(userId, threadId, budget) {
  const rows = await Chat.find({ userId, threadId })
    .sort({ createdAt: -1 }).limit(40).select("role message").lean();
  const history = [];
  let used = 0;
  for (const row of rows) {
    if (row.message === OLD_ERROR_REPLY) continue;
    used += estimateTokens(row.message);
    if (used > budget) break;
    history.unshift({ role: row.role === "bot" ? "assistant" : "user", content: row.message });
  }
  return history;
}
