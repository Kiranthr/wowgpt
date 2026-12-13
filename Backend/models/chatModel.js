import mongoose from "mongoose";

const chatSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  threadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Conversation",
    required: true,
  },
  role: {
    type: String,
    required: true,
    enum: ["user", "bot"]
  },
  message: {
    type: String,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  // Only set on answers that used the user's documents.
  grounded: { type: Boolean },
  sources: {
    type: [{
      _id: false,
      n: Number,
      documentId: mongoose.Schema.Types.ObjectId,
      filename: String,
      page: Number,
      snippet: String,
    }],
    default: undefined,
  },
});

// Index for efficient retrieval of a user's messages in a thread, sorted by creation time
chatSchema.index({ userId: 1, threadId: 1, createdAt: 1 });

// Used by "past chats" memory. userId comes first, so a search must name one user.
chatSchema.index({ userId: 1, message: "text" });

export default mongoose.model("Chat", chatSchema);