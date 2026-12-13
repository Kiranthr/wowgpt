import mongoose from "mongoose";
import { config, assertConfig } from "./config.js";
import { createApp } from "./app.js";
import { failInterruptedDocuments } from "./services/ingest.js";
import Chunk from "./models/chunk.js";

try {
  assertConfig();
  await mongoose.connect(config.mongoUri);
  console.log("MongoDB connected");
  await failInterruptedDocuments();

  if (config.vectorStore === "atlas") {
    // Without the index, Atlas returns no results and no error, so warn loudly.
    const indexes = await Chunk.collection.listSearchIndexes().toArray().catch(() => []);
    if (!indexes.some((i) => i.name === config.vectorIndexName)) {
      console.warn("WARNING: vector index not found. Run: npm run create-index");
    }
  }
  if (!config.groqApiKey) console.warn("WARNING: GROQ_API_KEY is not set; chat will not work.");
  if (!config.geminiApiKey) console.warn("WARNING: GEMINI_API_KEY is not set; document features will not work.");

  createApp().listen(config.port, () => {
    console.log(`WowGPT running at http://localhost:${config.port}`);
  });
} catch (err) {
  console.error("Could not start:", err.message);
  process.exit(1);
}
