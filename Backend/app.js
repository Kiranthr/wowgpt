// Builds the Express app. server.js starts it; tests pass in fake AI services.
import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "path";
import { fileURLToPath } from "url";

import { config } from "./config.js";
import chatRoutes from "./routes/chat.js";
import documentRoutes from "./routes/documents.js";
import authRoutes from "./routes/authRoutes.js";
import testRoute from "./routes/test.js";
import { createLimiters } from "./middleware/limits.js";
import { askGroq } from "./utils/groq.js";
import { createGeminiEmbedder } from "./services/embeddings.js";
import { createVectorStore } from "./services/vectorStore.js";
import { createRetriever } from "./services/retrieval.js";
import { createIngestor } from "./services/ingest.js";
import { createAnswerer } from "./services/rag.js";
import { createSummarizer } from "./services/summary.js";
import { HttpError } from "./utils/errors.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.join(here, "../Frontend");
const modules = path.join(here, "node_modules");

// Browser libraries are served by this app, so no outside script host is needed.
const vendor = {
  "/vendor/marked.js": "marked/lib/marked.umd.js",
  "/vendor/purify.js": "dompurify/dist/purify.min.js",
  "/vendor/highlight.js": "@highlightjs/cdn-assets/highlight.min.js",
  "/vendor/highlight.css": "@highlightjs/cdn-assets/styles/github-dark.min.css",
};

export function createApp({ llm = askGroq, embedder = createGeminiEmbedder(), vectorStore = createVectorStore() } = {}) {
  const limiters = createLimiters();
  const retrieve = createRetriever({ embedder, vectorStore });
  const ingestor = createIngestor({ embedder });
  const answer = createAnswerer({ llm, retrieve });
  const summarizer = createSummarizer({ llm });

  const app = express();
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Only our own scripts and images: injected content cannot load or send anything outside.
        imgSrc: ["'self'", "data:"],
        upgradeInsecureRequests: config.isProduction ? [] : null,
      },
    },
  }));
  if (config.corsOrigin) app.use(cors({ origin: config.corsOrigin.split(",") }));
  app.use(express.json({ limit: "100kb" }));

  for (const [url, file] of Object.entries(vendor)) {
    app.get(url, (req, res) => res.sendFile(path.join(modules, file)));
  }
  app.use(express.static(frontend));

  app.use("/api/auth", authRoutes({ limiter: limiters.auth }));
  app.use("/api/chat", chatRoutes({ answer, limiter: limiters.chat, summarizer }));
  app.use("/api/documents", documentRoutes({ ingestor, retrieve, embedder, limiters }));
  app.use("/api/test", testRoute);
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

  // One place for errors. Internal details are logged, not sent to the browser.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = err instanceof HttpError ? err.status : 500;
    let message = err instanceof HttpError ? err.message : "Something went wrong";
    if (err.type === "entity.parse.failed") [status, message] = [400, "Invalid JSON"];
    if (err.type === "entity.too.large") [status, message] = [413, "Request is too large"];
    if (status === 500) console.error("SERVER ERROR:", err);
    res.status(status).json({ error: message, message });
  });

  app.locals.ingestor = ingestor;
  app.locals.summarizer = summarizer;
  return app;
}
