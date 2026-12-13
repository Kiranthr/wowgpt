// Both stores search only inside one user's chosen documents.
import Chunk from "../models/chunk.js";
import { config } from "../config.js";

const toScore = (cosine) => (1 + cosine) / 2; // same scale as Atlas

// Compares the question with every chunk. Simple, works on any MongoDB,
// and fast enough for one user's documents.
export const localVectorStore = {
  async search({ userId, documentIds, vector, limit }) {
    const best = [];
    const cursor = Chunk.find({ userId, documentId: { $in: documentIds } }).lean().cursor();
    for await (const chunk of cursor) {
      let dot = 0;
      for (let i = 0; i < vector.length; i++) dot += vector[i] * chunk.embedding[i];
      const { embedding, ...rest } = chunk;
      best.push({ ...rest, score: toScore(dot) }); // vectors are already length 1
      best.sort((a, b) => b.score - a.score);
      if (best.length > limit) best.pop();
    }
    return best;
  },
};

export const atlasPipeline = ({ userId, documentIds, vector, limit }) => [
  {
    $vectorSearch: {
      index: config.vectorIndexName,
      path: "embedding",
      queryVector: vector,
      numCandidates: Math.max(100, limit * 20),
      limit,
      // The filter runs inside the search, so other users' chunks are never candidates.
      filter: { $and: [{ userId: { $eq: userId } }, { documentId: { $in: documentIds } }] },
    },
  },
  { $project: { userId: 1, documentId: 1, chunkIndex: 1, page: 1, text: 1, score: { $meta: "vectorSearchScore" } } },
];

export const atlasVectorStore = {
  search: (query) => Chunk.aggregate(atlasPipeline(query)),
};

export const vectorIndexDefinition = {
  fields: [
    { type: "vector", path: "embedding", numDimensions: config.embeddingDimensions, similarity: "cosine" },
    { type: "filter", path: "userId" },
    { type: "filter", path: "documentId" },
  ],
};

export const createVectorStore = () => (config.vectorStore === "atlas" ? atlasVectorStore : localVectorStore);
