import UserDocument from "../models/userDocument.js";
import { requireObjectId } from "../utils/validate.js";
import { HttpError } from "../utils/errors.js";
import { config } from "../config.js";
import { keywordSearch, codesIn, containsCode, fuse } from "./keywordSearch.js";

const MAX_IDS = 20;

export function createRetriever({ embedder, vectorStore }) {
  // Which documents may this user search? Decided from the database, never from the request alone.
  async function allowedDocuments(userId, documentIds) {
    const filter = { userId };
    if (documentIds !== undefined) {
      if (!Array.isArray(documentIds) || documentIds.length > MAX_IDS) {
        throw new HttpError(400, `documentIds must be a list of up to ${MAX_IDS} ids`);
      }
      const wanted = [...new Set(documentIds)];
      if (wanted.length) {
        filter._id = { $in: wanted.map((id) => requireObjectId(id, "document id")) };
        const owned = await UserDocument.countDocuments(filter);
        if (owned !== wanted.length) throw new HttpError(404, "Document not found");
      }
    }
    return UserDocument.find({ ...filter, status: "ready", embeddingModel: embedder.model })
      .select("_id filename").lean();
  }

  return async function retrieve({ userId, query, documentIds, limit = config.retrievalTopK }) {
    const owner = requireObjectId(userId, "user id"); // aggregate() needs a real ObjectId
    const docs = await allowedDocuments(owner, documentIds);
    if (!docs.length) return { hasDocuments: false, matches: [] };

    const vector = await embedder.embedQuery(query);
    const scope = { userId: owner, documentIds: docs.map((d) => d._id), limit: limit * 2 };
    let byMeaning;
    try {
      byMeaning = await vectorStore.search({ ...scope, vector });
    } catch (err) {
      console.error("VECTOR SEARCH ERROR:", err.message);
      throw new HttpError(502, "Document search is unavailable. Try again later.");
    }
    // Keyword search only adds to the results, so its failure is not fatal.
    const byWords = await keywordSearch({ ...scope, query }).catch((err) => {
      console.error("KEYWORD SEARCH ERROR:", err.message);
      return [];
    });
    // Give keyword hits the same kind of score as the others (vectors are length 1).
    const scored = byWords.map(({ embedding, ...chunk }) => ({
      ...chunk, score: (1 + embedding.reduce((sum, x, i) => sum + x * vector[i], 0)) / 2,
    }));
    const results = fuse([byMeaning, scored], (r) => r._id.toString());
    const codes = codesIn(query);

    const names = new Map(docs.map((d) => [d._id.toString(), d.filename]));
    const matches = results
      // A second ownership check, in case a search index is ever set up wrongly.
      .filter((r) => r.userId.toString() === owner.toString() && names.has(r.documentId.toString()))
      .map((r) => ({
        documentId: r.documentId,
        filename: names.get(r.documentId.toString()),
        page: r.page,
        text: r.text,
        score: r.score,
        // Good enough to answer from: close in meaning, or contains the exact code asked about.
        relevant: r.score >= config.retrievalMinScore || containsCode(r.text, codes),
      }))
      .sort((a, b) => b.relevant - a.relevant) // stable: keeps the fused order otherwise
      .slice(0, limit);
    return { hasDocuments: true, matches };
  };
}
