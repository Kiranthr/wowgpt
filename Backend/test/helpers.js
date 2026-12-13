// Test setup: a temporary MongoDB and fake AI services, so no API keys are needed.
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";

Object.assign(process.env, {
  JWT_SECRET: "test-secret-that-is-long-enough", VECTOR_STORE: "local", MAX_UPLOAD_MB: "1",
  MAX_PDF_PAGES: "20", MAX_DOCUMENTS_PER_USER: "5", RETRIEVAL_MIN_SCORE: "0.6", RETRIEVAL_TOP_K: "4",
  RATE_LIMIT_AUTH: "1000", RATE_LIMIT_CHAT: "1000", RATE_LIMIT_UPLOAD: "1000", RATE_LIMIT_SEARCH: "1000",
  GROQ_API_KEY: "test", GEMINI_API_KEY: "test", CORS_ORIGIN: "",
});

const { default: mongoose } = await import("mongoose");
const { createApp } = await import("../app.js");
const { HttpError } = await import("../utils/errors.js");

// Words become positions in a vector, so texts that share words score higher.
export function fakeVector(text) {
  const v = new Array(768).fill(0);
  const words = text.replace(/^(title: .*? \| text:|task: .*? \| query:)/, "").toLowerCase().match(/[a-z]{3,}/g) || [];
  for (const w of words) {
    let h = 0;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 768;
    v[h] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export async function startTestApp(options = {}) {
  const db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri("wowgpt-test"));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // build indexes

  const ai = { calls: [], reply: "Fake answer [1]", fail: false, failEmbedding: false };
  const llm = async (messages, { onToken } = {}) => {
    ai.calls.push(messages);
    if (ai.fail) throw new HttpError(502, "The AI service is unavailable. Please try again.");
    const reply = ai.reply;
    onToken && reply.match(/\S+\s*/g)?.forEach(onToken);
    if (ai.failAfterTokens) throw new HttpError(502, "The AI answer was cut off. Please try again.");
    return reply;
  };
  const embed = (text) => {
    if (ai.failEmbedding) throw new HttpError(502, "The embedding service is unavailable. Try again later.");
    return fakeVector(text);
  };
  const embedder = {
    model: "fake-embedder",
    embedDocuments: async (texts) => texts.map(embed),
    embedQuery: async (text) => embed(text),
  };

  const app = createApp({ llm, embedder, ...options });
  const api = request(app);

  let users = 0;
  async function newUser() {
    const email = `user${++users}-${Date.now()}@test.com`;
    await api.post("/api/auth/signup").send({ name: "Test", email, password: "test123" }).expect(200);
    const res = await api.post("/api/auth/login").send({ email, password: "test123" }).expect(200);
    return { token: res.body.token, id: res.body.user.id, email };
  }

  const stop = async () => {
    await app.locals.ingestor.idle();
    await app.locals.summarizer.idle();
    await mongoose.disconnect();
    await db.stop();
  };
  return {
    app, api, ai, newUser, stop,
    idle: () => app.locals.ingestor.idle(),
    summaries: () => app.locals.summarizer.idle(),
  };
}

// Builds a tiny real PDF with one line of plain text per page.
export function makePdf(pageTexts) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids = [];
  for (const text of pageTexts) {
    const lines = text.match(/.{1,80}(\s|$)|\S+/g) || [];
    const body = lines.map((l, i) => `BT /F1 10 Tf 40 ${750 - i * 14} Td (${l.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n");
    const content = objects.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    kids.push(objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
