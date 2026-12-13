// Builds the prompt and produces the answer, for normal chat and for documents.
import { applyCitations } from "./citations.js";
import { recentHistory } from "./history.js";
import { relatedMessages } from "./memory.js";
import { getSummary } from "./summary.js";
import * as prompts from "../utils/prompts.js";

export function createAnswerer({ llm, retrieve }) {
  return async function answer({ userId, threadId, message, useDocuments, documentIds, useMemory, onToken }) {
    const history = threadId ? await recentHistory(userId, threadId, useDocuments ? 1200 : 3000) : [];
    const memories = useMemory && !useDocuments ? await relatedMessages(userId, threadId, message) : [];
    const summary = threadId && !useDocuments ? await getSummary(userId, threadId) : "";
    const notes = [
      ...(summary ? [{ role: "system", content: prompts.summaryNote(summary) }] : []),
      ...(memories.length ? [{ role: "system", content: prompts.memoryNote(memories) }] : []),
    ];

    if (!useDocuments) {
      const reply = await llm(
        [{ role: "system", content: prompts.CHAT_SYSTEM }, ...notes, ...history, { role: "user", content: message }],
        { maxTokens: 2000, onToken },
      );
      return { reply };
    }

    // A short follow-up ("and the second one?") needs the previous question to search well.
    const previous = [...history].reverse().find((m) => m.role === "user")?.content;
    const query = message.length < 60 && previous ? `${previous.slice(0, 300)}\n${message}` : message;

    const { hasDocuments, matches } = await retrieve({ userId, query, documentIds });
    if (!hasDocuments) return { reply: prompts.NO_DOCUMENTS_REPLY, sources: [], grounded: false };

    const relevant = matches.filter((m) => m.relevant);
    if (!relevant.length) return { reply: prompts.NOT_FOUND_REPLY, sources: [], grounded: false };

    // Past-chat memory is left out here: document answers must come from documents only.
    const raw = await llm(
      [
        { role: "system", content: prompts.RAG_SYSTEM },
        ...history,
        { role: "user", content: `${prompts.excerptBlock(relevant)}\n\nQuestion: ${message}` },
      ],
      { maxTokens: 1500, temperature: 0.2 },
    );
    return applyCitations(raw, relevant);
  };
}
