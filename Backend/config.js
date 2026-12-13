// All settings live here, read from environment variables (see .env.example).
import dotenv from "dotenv";
import { fileURLToPath } from "url";

dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)), quiet: true });

const num = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return value;
};

export const config = {
  port: num("PORT", 5000),
  mongoUri: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/wowgpt",
  jwtSecret: process.env.JWT_SECRET,
  corsOrigin: process.env.CORS_ORIGIN || "",
  trustProxy: num("TRUST_PROXY", 0),
  isProduction: process.env.NODE_ENV === "production",

  groqApiKey: process.env.GROQ_API_KEY,
  groqModel: process.env.GROQ_MODEL || "openai/gpt-oss-20b",

  geminiApiKey: process.env.GEMINI_API_KEY,
  embeddingModel: process.env.EMBEDDING_MODEL || "gemini-embedding-2",
  embeddingDimensions: 768,

  // "local" works with any MongoDB. "atlas" uses Atlas Vector Search.
  vectorStore: process.env.VECTOR_STORE || "local",
  vectorIndexName: "chunk_vectors",

  maxUploadBytes: num("MAX_UPLOAD_MB", 10) * 1024 * 1024,
  maxPages: num("MAX_PDF_PAGES", 100),
  maxChunks: num("MAX_CHUNKS_PER_DOCUMENT", 400),
  maxDocumentsPerUser: num("MAX_DOCUMENTS_PER_USER", 20),

  retrievalTopK: num("RETRIEVAL_TOP_K", 4),
  // Score is (1 + cosine) / 2, the same scale Atlas uses. Tune with eval/run.js.
  retrievalMinScore: num("RETRIEVAL_MIN_SCORE", 0.6),

  rateLimits: {
    authPer15Min: num("RATE_LIMIT_AUTH", 50),
    chatPerMinute: num("RATE_LIMIT_CHAT", 20),
    uploadPerHour: num("RATE_LIMIT_UPLOAD", 20),
    searchPerMinute: num("RATE_LIMIT_SEARCH", 30),
  },
};

export function assertConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 16) {
    throw new Error("JWT_SECRET is missing or shorter than 16 characters. See Backend/.env.example.");
  }
  if (!["local", "atlas"].includes(config.vectorStore)) {
    throw new Error('VECTOR_STORE must be "local" or "atlas".');
  }
}
