// The only file that knows which embedding provider is used.
// To change provider, keep the same two methods: embedDocuments and embedQuery.
import axios from "axios";
import { config } from "../config.js";
import { HttpError } from "../utils/errors.js";

const BATCH_SIZE = 20;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const normalize = (vector) => {
  const length = Math.hypot(...vector) || 1;
  return vector.map((x) => x / length);
};

export function createGeminiEmbedder({ http = axios, wait = sleep } = {}) {
  const model = config.embeddingModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`;

  async function request(texts, attempts) {
    if (!config.geminiApiKey) {
      throw new HttpError(503, "Document features are not set up: GEMINI_API_KEY is missing");
    }
    const body = {
      requests: texts.map((text) => ({
        model: `models/${model}`,
        content: { parts: [{ text }] },
        outputDimensionality: config.embeddingDimensions,
      })),
    };
    for (let attempt = 1; ; attempt++) {
      try {
        const { data } = await http.post(url, body, {
          headers: { "x-goog-api-key": config.geminiApiKey },
          timeout: 30_000,
        });
        const vectors = data.embeddings?.map((e) => e.values);
        const valid = vectors?.length === texts.length &&
          vectors.every((v) => v?.length === config.embeddingDimensions);
        if (!valid) throw new HttpError(502, "The embedding service returned an unexpected result");
        return vectors.map(normalize);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        const retryable = !status || status === 429 || status >= 500;
        if (!retryable || attempt >= attempts) {
          console.error("EMBEDDING ERROR:", status || "", err.response?.data?.error?.message || err.message);
          throw new HttpError(status === 429 ? 429 : 502,
            status === 429 ? "The embedding service limit was reached. Try again later."
              : "The embedding service is unavailable. Try again later.");
        }
        // Free limits are per minute, so wait longer after "too many requests".
        await wait(status === 429 ? 20_000 * attempt : 1000 * 2 ** attempt);
      }
    }
  }

  return {
    model,
    // Background work: patient retries.
    async embedDocuments(chunks, title) {
      const texts = chunks.map((c) => `title: ${title} | text: ${c}`);
      const vectors = [];
      for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        vectors.push(...await request(texts.slice(i, i + BATCH_SIZE), 5));
      }
      return vectors;
    },
    // A user is waiting: fail quickly.
    async embedQuery(text) {
      const [vector] = await request([`task: search result | query: ${text}`], 2);
      return vector;
    },
  };
}
