// Creates the Atlas Vector Search index. Run once: npm run create-index
import mongoose from "mongoose";
import { config } from "../config.js";
import Chunk from "../models/chunk.js";
import { vectorIndexDefinition } from "../services/vectorStore.js";

await mongoose.connect(config.mongoUri);
try {
  await Chunk.createCollection().catch(() => {}); // it may already exist
  await Chunk.collection.createSearchIndex({
    name: config.vectorIndexName,
    type: "vectorSearch",
    definition: vectorIndexDefinition,
  });
  console.log("Index requested. Atlas needs a minute or two to build it.");
} catch (err) {
  console.error("Could not create the index:", err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
