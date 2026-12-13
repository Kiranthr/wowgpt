import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { startTestApp } from "./helpers.js";

let t, alice, bob;
before(async () => { t = await startTestApp(); alice = await t.newUser(); bob = await t.newUser(); });
after(() => t.stop());

const send = (user, body) => t.api.post("/api/chat").set("Authorization", user.token).send(body);

test("normal chat: create, continue, list, rename, delete", async () => {
  t.ai.reply = "Hello there";
  const first = await send(alice, { message: "Hi" }).expect(200);
  assert.equal(first.body.reply, "Hello there");
  const id = first.body.threadId;
  await send(alice, { message: "Again", threadId: id }).expect(200);

  const sent = t.ai.calls.at(-1).map((m) => m.content);
  assert.ok(sent.includes("Hi") && sent.includes("Hello there"), "history is sent");

  const auth = { Authorization: alice.token };
  const messages = await t.api.get(`/api/chat/${id}/messages`).set(auth).expect(200);
  assert.deepEqual(messages.body.map((m) => m.role), ["user", "bot", "user", "bot"]);
  assert.equal(messages.body[1].sources, undefined);

  await t.api.patch(`/api/chat/${id}`).set(auth).send({ title: "Renamed" }).expect(200);
  const list = await t.api.get("/api/chat/threads").set(auth).expect(200);
  assert.equal(list.body[0].title, "Renamed");

  await t.api.delete(`/api/chat/${id}`).set(auth).expect(200);
  await t.api.get(`/api/chat/${id}/messages`).set(auth).expect(404);
});

test("users cannot read, write, rename or delete each other's chats", async () => {
  t.ai.reply = "ok";
  const { body } = await send(alice, { message: "private" }).expect(200);
  const auth = { Authorization: bob.token };
  await t.api.get(`/api/chat/${body.threadId}/messages`).set(auth).expect(404);
  await t.api.patch(`/api/chat/${body.threadId}`).set(auth).send({ title: "x" }).expect(404);
  await t.api.delete(`/api/chat/${body.threadId}`).set(auth).expect(404);
  const mine = await send(bob, { message: "hello", threadId: body.threadId }).expect(200);
  assert.notEqual(mine.body.threadId, body.threadId, "a new chat, not Alice's");
});

test("a failed AI call returns an error and saves nothing", async () => {
  const user = await t.newUser();
  t.ai.fail = true;
  const res = await send(user, { message: "Hi" }).expect(502);
  t.ai.fail = false;
  assert.ok(res.body.error);
  const list = await t.api.get("/api/chat/threads").set("Authorization", user.token).expect(200);
  assert.equal(list.body.length, 0);
});

test("long history is trimmed before it is sent", async () => {
  const user = await t.newUser();
  t.ai.reply = "word ".repeat(1000);
  let threadId;
  for (let i = 0; i < 6; i++) threadId = (await send(user, { message: `q${i}`, threadId }).expect(200)).body.threadId;
  await t.summaries();
  const chat = t.ai.calls.filter((c) => c[0].content.startsWith("You are WowGPT"));
  const chars = chat.at(-1).reduce((n, m) => n + m.content.length, 0);
  assert.ok(chars < 13_000, `sent ${chars} characters`);
});

test("bad input gets 400, never 500", async () => {
  const auth = { Authorization: alice.token };
  await send(alice, { message: { a: 1 } }).expect(400);
  await send(alice, { message: "x".repeat(8001) }).expect(400);
  await send(alice, { message: "hi", threadId: "abc" }).expect(400);
  await send(alice, { message: "hi", useDocuments: "yes" }).expect(400);
  await t.api.post("/api/chat").set(auth).expect(400); // no body at all
  await t.api.get("/api/chat/abc/messages").set(auth).expect(400);
  await t.api.post("/api/chat").set(auth).set("Content-Type", "application/json").send("{bad").expect(400);
});

test("query operators cannot be used to log in", async () => {
  await t.api.post("/api/auth/login").send({ email: { $ne: null }, password: "test123" }).expect(400);
});

test("forged and missing tokens are rejected", async () => {
  await t.api.get("/api/chat/threads").expect(401);
  for (const secret of ["secretkey", "wrong"]) {
    const forged = jwt.sign({ userId: alice.id }, secret);
    await t.api.get("/api/chat/threads").set("Authorization", forged).expect(401);
  }
  await t.api.get("/api/chat/threads").set("Authorization", `Bearer ${alice.token}`).expect(200);
});

test("past-chat memory is opt-in and never crosses users", async () => {
  const carol = await t.newUser();
  const dave = await t.newUser();
  t.ai.reply = "noted";
  await send(carol, { message: "My favourite database is Postgres" }).expect(200);
  await send(dave, { message: "My favourite database is Redis" }).expect(200);

  await send(carol, { message: "Which database do I like?" }).expect(200);
  assert.doesNotMatch(JSON.stringify(t.ai.calls.at(-1)), /Postgres/);

  await send(carol, { message: "Which database do I like?", useMemory: true }).expect(200);
  const prompt = JSON.stringify(t.ai.calls.at(-1));
  assert.match(prompt, /Postgres/);
  assert.doesNotMatch(prompt, /Redis/);
});

test("security headers and local browser libraries are served", async () => {
  const page = await t.api.get("/index.html").expect(200);
  assert.match(page.headers["content-security-policy"], /script-src 'self'/);
  for (const file of ["marked.js", "purify.js", "highlight.js", "highlight.css"]) {
    await t.api.get(`/vendor/${file}`).expect(200);
  }
});

const events = (res) => res.text.trim().split("\n\n").map((e) => JSON.parse(e.slice(6)));

test("streaming sends pieces, then saves the whole reply", async () => {
  const user = await t.newUser();
  t.ai.reply = "one two three";
  const res = await send(user, { message: "count", stream: true }).expect(200);
  assert.match(res.headers["content-type"], /text\/event-stream/);
  const all = events(res);
  assert.equal(all.filter((e) => e.token).map((e) => e.token).join(""), "one two three");
  assert.equal(all.at(-1).done, true);
  const saved = await t.api.get(`/api/chat/${all.at(-1).threadId}/messages`).set("Authorization", user.token);
  assert.equal(saved.body[1].message, "one two three");
});

test("a stream that breaks reports an error and saves nothing", async () => {
  const user = await t.newUser();
  t.ai.reply = "half an answer";
  t.ai.failAfterTokens = true;
  const res = await send(user, { message: "go", stream: true }).expect(200);
  t.ai.failAfterTokens = false;
  assert.ok(events(res).at(-1).error);
  const list = await t.api.get("/api/chat/threads").set("Authorization", user.token);
  assert.equal(list.body.length, 0);
});

test("an error before the first piece keeps its status code", async () => {
  t.ai.fail = true;
  await send(alice, { message: "go", stream: true }).expect(502);
  t.ai.fail = false;
});

test("older messages are summarized and the summary is used later", async () => {
  const user = await t.newUser();
  const long = "detail ".repeat(700);
  t.ai.reply = long;
  let threadId;
  for (let i = 0; i < 3; i++) {
    threadId = (await send(user, { message: `part ${i}`, threadId }).expect(200)).body.threadId;
    await t.summaries();
  }
  assert.ok(t.ai.calls.some((c) => c[0].content.startsWith("Update the summary")));

  t.ai.reply = "ok";
  await send(user, { message: "and now?", threadId }).expect(200);
  assert.ok(t.ai.calls.at(-1).some((m) => m.content.startsWith("Summary of earlier messages")));

  const list = await t.api.get("/api/chat/threads").set("Authorization", user.token);
  assert.equal(list.body[0].summary, undefined, "not sent to the browser");
});
