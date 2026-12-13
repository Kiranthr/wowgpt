// Measures retrieval quality and helps you choose RETRIEVAL_MIN_SCORE.
// 1. Start the server, sign up, upload your test PDFs.
// 2. Copy questions.example.json to questions.json and write 20-30 questions.
// 3. EVAL_EMAIL=... EVAL_PASSWORD=... npm run eval
import { readFile } from "fs/promises";
import axios from "axios";

const base = process.env.EVAL_URL || "http://localhost:5000";
const questions = JSON.parse(await readFile(new URL("./questions.json", import.meta.url), "utf8"));
const { data: login } = await axios.post(`${base}/api/auth/login`, {
  email: process.env.EVAL_EMAIL, password: process.env.EVAL_PASSWORD,
});

const answerable = [];
const unanswerable = [];
let hits = 0;

for (const q of questions) {
  const { data } = await axios.post(`${base}/api/documents/search`, { query: q.question },
    { headers: { Authorization: login.token } });
  const top = data.results.slice(0, 4);
  const best = top[0]?.score ?? 0;
  if (q.answerable === false) {
    unanswerable.push(best);
  } else {
    const hit = top.some((r) => r.filename === q.file && r.page === q.page);
    if (hit) hits++;
    else console.log(`MISS: ${q.question}`);
    answerable.push(best);
  }
  await new Promise((resolve) => setTimeout(resolve, 3000)); // stay inside free limits
}

if (answerable.length) {
  console.log(`Hit rate (right page in top 4): ${hits}/${answerable.length}`);
  console.log(`Lowest best score for answerable questions: ${Math.min(...answerable)}`);
}
if (unanswerable.length) console.log(`Highest best score for unanswerable questions: ${Math.max(...unanswerable)}`);
console.log("Set RETRIEVAL_MIN_SCORE between those two numbers, if there is a gap.");
