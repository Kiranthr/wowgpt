import { test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

Object.assign(process.env, { GEMINI_API_KEY: "k", GROQ_API_KEY: "k", JWT_SECRET: "x".repeat(20) });
const { chunkPages } = await import("../services/chunker.js");
const { createGeminiEmbedder } = await import("../services/embeddings.js");
const { atlasPipeline } = await import("../services/vectorStore.js");
const { applyCitations } = await import("../services/citations.js");
const { askGroq } = await import("../utils/groq.js");
const { codesIn, containsCode, fuse } = await import("../services/keywordSearch.js");
const { Readable } = await import("stream");

test("chunks respect size, overlap and page numbers", () => {
  const long = Array.from({ length: 300 }, (_, i) => `Sentence number ${i}.`).join(" ");
  const chunks = chunkPages([long, "", "Short page."], { size: 500, overlap: 100 });
  assert.ok(chunks.every((c) => c.text.length <= 500));
  assert.deepEqual([...new Set(chunks.map((c) => c.page))], [1, 3]);
  assert.deepEqual(chunks.map((c) => c.chunkIndex), chunks.map((_, i) => i));
  assert.ok(chunks[0].text.includes(chunks[1].text.slice(0, 20)), "neighbours overlap");
  for (let i = 0; i < 300; i++) assert.ok(chunks.some((c) => c.text.includes(`number ${i}.`)), `lost ${i}`);
});

test("embedder batches, retries after a limit and normalizes", async () => {
  const sizes = [];
  let failures = 1;
  const http = {
    post: async (url, body) => {
      if (failures-- > 0) throw Object.assign(new Error("slow down"), { response: { status: 429 } });
      sizes.push(body.requests.length);
      assert.equal(body.requests[0].outputDimensionality, 768);
      return { data: { embeddings: body.requests.map(() => ({ values: new Array(768).fill(2) })) } };
    },
  };
  const embedder = createGeminiEmbedder({ http, wait: async () => {} });
  const vectors = await embedder.embedDocuments(Array(45).fill("text"), "a.pdf");
  assert.deepEqual(sizes, [20, 20, 5]);
  assert.ok(Math.abs(Math.hypot(...vectors[0]) - 1) < 1e-9);
});

test("embedder rejects a wrong vector size", async () => {
  const http = { post: async () => ({ data: { embeddings: [{ values: [1, 2] }] } }) };
  await assert.rejects(createGeminiEmbedder({ http }).embedQuery("q"), { status: 502 });
});

test("Atlas search filters by user inside the search stage", () => {
  const userId = new mongoose.Types.ObjectId();
  const [stage] = atlasPipeline({ userId, documentIds: [], vector: [1], limit: 4 });
  assert.equal(stage.$vectorSearch.filter.$and[0].userId.$eq, userId);
  assert.equal(stage.$vectorSearch.limit, 4);
});

test("citations leave code unchanged", () => {
  const matches = [{ documentId: "d", filename: "f.pdf", page: 2, text: "t" }];
  const { reply } = applyCitations("Use `list[0]` or:\n```js\na = [5]\n```\nSee the guide[1] from [2024].", matches);
  assert.match(reply, /list\[0\]/);
  assert.match(reply, /a = \[5\]/);
  assert.match(reply, /the guide\[1\] from \[2024\]\./);
});

test("Groq errors are thrown, never returned as text", async () => {
  const failing = (status) => ({ post: async () => { throw Object.assign(new Error("x"), { response: { status } }); } });
  await assert.rejects(askGroq([], {}, failing(429)), { status: 429 });
  await assert.rejects(askGroq([], {}, failing(500)), { status: 502 });
  await assert.rejects(askGroq([], {}, { post: async () => ({ data: { choices: [] } }) }), { status: 502 });
});

test("Groq stream is read even when lines arrive in pieces", async () => {
  const lines = 'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const http = { post: async () => ({ data: Readable.from([lines.slice(0, 20), lines.slice(20, 75), lines.slice(75)]) }) };
  const pieces = [];
  assert.equal(await askGroq([], { onToken: (p) => pieces.push(p) }, http), "Hello");
  assert.deepEqual(pieces, ["Hel", "lo"]);

  const cut = { post: async () => ({ data: Readable.from([lines.slice(0, 60)]) }) };
  await assert.rejects(askGroq([], { onToken: () => {} }, cut), { status: 502 });
});

test("codes are detected exactly and result lists are merged", () => {
  assert.deepEqual(codesIn("What does XR-200 or E42 mean in 2024?"), ["XR-200", "E42"]);
  assert.ok(containsCode("error e42.", ["E42"]));
  assert.ok(!containsCode("error E421", ["E42"]));
  assert.deepEqual(fuse([["a", "b"], ["b", "c"]], (x) => x), ["b", "a", "c"]);
});
