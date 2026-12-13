// The model only writes numbers. File names and pages come from the database.
import { NOT_FOUND_TOKEN, NOT_FOUND_REPLY, UNCITED_REPLY } from "../utils/prompts.js";

const toSource = (match, n) => ({
  n,
  documentId: match.documentId,
  filename: match.filename,
  page: match.page,
  snippet: match.text.slice(0, 300),
});

export function applyCitations(answer, matches) {
  if (answer.includes(NOT_FOUND_TOKEN)) return { reply: NOT_FOUND_REPLY, sources: [], grounded: false };

  const cited = new Set();
  const reply = answer
    // Some models write 【1】 or 【1†L2-L4】 instead of [1].
    .replace(/【\s*(\d+)[^】]*】/g, "[$1]")
    // Handle [1] and [1, 2]. Numbers that point to no excerpt are removed.
    // Code blocks are left alone so that code such as list[0] is not changed.
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => i % 2 ? part : part.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (_, list) =>
      list.split(",").map(Number)
        .filter((n) => n >= 1 && n <= matches.length)
        .map((n) => { cited.add(n); return `[${n}]`; })
        .join("")))
    .join("")
    .trim();

  if (!cited.size) {
    return { reply: UNCITED_REPLY, sources: matches.map((m, i) => toSource(m, i + 1)), grounded: false };
  }
  const sources = [...cited].sort((a, b) => a - b).map((n) => toSource(matches[n - 1], n));
  return { reply, sources, grounded: true };
}
