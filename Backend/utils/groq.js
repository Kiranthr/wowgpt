import axios from "axios";
import { config } from "../config.js";
import { HttpError } from "./errors.js";

// Returns the answer text, or throws. A failure is never returned as an answer.
// With onToken, the answer is also passed on piece by piece as it arrives.
export async function askGroq(messages, { maxTokens = 2000, temperature, onToken } = {}, http = axios) {
  if (!config.groqApiKey) throw new HttpError(503, "AI is not set up: GROQ_API_KEY is missing");

  const body = { model: config.groqModel, messages, max_completion_tokens: maxTokens };
  if (temperature !== undefined) body.temperature = temperature;
  // Reasoning tokens count against the free limit, so keep them low.
  if (config.groqModel.includes("gpt-oss")) body.reasoning_effort = "low";
  if (onToken) body.stream = true;

  let response;
  try {
    response = await http.post("https://api.groq.com/openai/v1/chat/completions", body, {
      headers: { Authorization: `Bearer ${config.groqApiKey}` },
      timeout: 60_000,
      ...(onToken && { responseType: "stream", signal: AbortSignal.timeout(90_000) }),
    });
  } catch (error) {
    const status = error.response?.status;
    console.error("GROQ ERROR:", status || "", error.response?.data?.error?.message || error.message);
    if (status === 429 || status === 413) {
      throw new HttpError(429, "The AI usage limit was reached. Wait a minute and try again.");
    }
    throw new HttpError(502, "The AI service is unavailable. Please try again.");
  }

  const content = onToken
    ? await readStream(response.data, onToken)
    : response.data?.choices?.[0]?.message?.content;
  if (!content) throw new HttpError(502, "The AI returned an empty answer. Please try again.");
  return content;
}

// Groq sends lines such as: data: {"choices":[{"delta":{"content":"Hi"}}]}
async function readStream(stream, onToken) {
  let buffer = "";
  let content = "";
  let finished = false;
  try {
    stream.setEncoding("utf8");
    for await (const chunk of stream) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop(); // the last line may be incomplete
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") { finished = true; continue; }
        const parsed = JSON.parse(data);
        if (parsed.error) throw new Error(parsed.error.message);
        const choice = parsed.choices?.[0];
        if (choice?.finish_reason) finished = true;
        const piece = choice?.delta?.content;
        if (piece) { content += piece; onToken(piece); }
      }
    }
  } catch (err) {
    console.error("GROQ STREAM ERROR:", err.message);
    finished = false;
  }
  if (!finished) throw new HttpError(502, "The AI answer was cut off. Please try again.");
  return content;
}
