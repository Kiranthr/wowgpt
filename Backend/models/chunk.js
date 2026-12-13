import mongoose from "mongoose";

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: "UserDocument", required: true },
  chunkIndex: { type: Number, required: true },
  page: { type: Number, required: true },
  text: { type: String, required: true },
  embedding: { type: [Number], required: true },
});

schema.index({ userId: 1, documentId: 1, chunkIndex: 1 }, { unique: true });

// For keyword search. userId comes first, so a search must name one user.
schema.index({ userId: 1, text: "text" });

export default mongoose.model("Chunk", schema);
