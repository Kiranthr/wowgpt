// Finds exact words, such as product codes, that meaning-based search can miss.
// Uses a normal MongoDB text index, so it works locally and on Atlas.
import Chunk from "../models/chunk.js";

export function keywordSearch({ userId, documentIds, query, limit }) {
  return Chunk.find(
    { userId, documentId: { $in: documentIds }, $text: { $search: query.replace(/["-]/g, " ") } },
    { userId: 1, documentId: 1, chunkIndex: 1, page: 1, text: 1, embedding: 1, score: { $meta: "textScore" } },
  ).sort({ score: { $meta: "textScore" } }).limit(limit).lean();
}

// Words that mix letters and digits, such as E42 or XR-200.
export const codesIn = (text) =>
  (text.match(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g) || [])
    .filter((w) => w.length >= 3 && /[A-Za-z]/.test(w) && /\d/.test(w));

export const containsCode = (text, codes) =>
  codes.some((code) => new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`, "i").test(text));

// Reciprocal rank fusion: a result ranked high in either list ends up high.
export function fuse(lists, key) {
  const merged = new Map();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const id = key(item);
      const entry = merged.get(id) || { item, points: 0 };
      entry.points += 1 / (60 + rank);
      merged.set(id, entry);
    });
  }
  return [...merged.values()].sort((a, b) => b.points - a.points).map((e) => e.item);
}
