import mongoose from "mongoose";

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  filename: { type: String, required: true },
  sha256: { type: String, required: true },
  sizeBytes: { type: Number, required: true },
  pageCount: { type: Number, default: 0 },
  chunkCount: { type: Number, default: 0 },
  status: { type: String, enum: ["processing", "ready", "failed"], default: "processing" },
  error: { type: String, default: "" },
  embeddingModel: { type: String, required: true },
}, { timestamps: true });

// The same user cannot have the same file twice.
schema.index({ userId: 1, sha256: 1 }, { unique: true });

export default mongoose.model("UserDocument", schema, "documents");
