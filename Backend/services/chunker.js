// Splits page text into overlapping pieces. A chunk never crosses a page,
// so every chunk has exactly one page number to cite.
const clean = (text) =>
  text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

// Pick a natural place to cut: paragraph, then sentence, then word.
function cutPoint(text, start, size) {
  const end = start + size;
  if (end >= text.length) return text.length;
  const window = text.slice(start, end);
  for (const mark of ["\n\n", ". ", "\n", " "]) {
    const at = window.lastIndexOf(mark);
    if (at > size * 0.5) return start + at + mark.length;
  }
  return end;
}

export function chunkPages(pages, { size = 1600, overlap = 200 } = {}) {
  const chunks = [];
  pages.forEach((raw, i) => {
    const text = clean(raw || "");
    let start = 0;
    while (start < text.length) {
      const end = cutPoint(text, start, size);
      const piece = text.slice(start, end).trim();
      if (piece) chunks.push({ chunkIndex: chunks.length, page: i + 1, text: piece });
      if (end >= text.length) break;
      let next = Math.max(end - overlap, start + 1);
      const space = text.indexOf(" ", next); // do not start in the middle of a word
      if (space !== -1 && space < end) next = space + 1;
      start = next;
    }
  });
  return chunks;
}
