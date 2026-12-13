import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, makePdf } from "./helpers.js";

const { default: Chunk } = await import("../models/chunk.js");

let t;
before(async () => { t = await startTestApp(); });
after(() => t.stop());

const upload = (user, buffer, name = "notes.pdf") =>
  t.api.post("/api/documents").set("Authorization", user.token).attach("file", buffer, name);
const get = (user, path) => t.api.get(path).set("Authorization", user.token);

const PDF = makePdf([
  "The warranty period for the blender is two years from the purchase date.",
  "To clean the blender, fill it with warm soapy water and run it for thirty seconds.",
]);

test("successful upload: text, pages, chunks and vectors are stored", async () => {
  const user = await t.newUser();
  const res = await upload(user, PDF, "Blender guide ü.pdf").expect(202);
  assert.equal(res.body.status, "processing");
  await t.idle();

  const doc = (await get(user, `/api/documents/${res.body.id}`).expect(200)).body;
  assert.equal(doc.status, "ready");
  assert.equal(doc.pageCount, 2);
  assert.equal(doc.chunkCount, 2);
  assert.equal(doc.filename, "Blender guide ü.pdf");

  const chunks = await Chunk.find({ documentId: doc.id }).sort({ chunkIndex: 1 }).lean();
  assert.deepEqual(chunks.map((c) => c.page), [1, 2]);
  assert.match(chunks[1].text, /warm soapy water/);
  assert.equal(chunks[0].embedding.length, 768);
});

test("invalid uploads are refused and nothing is saved", async () => {
  const user = await t.newUser();
  await upload(user, Buffer.from("just text"), "fake.pdf").expect(415);
  await upload(user, PDF, "notes.txt").expect(415);
  await upload(user, Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(1024 * 1024)]), "big.pdf").expect(413);
  await t.api.post("/api/documents").set("Authorization", user.token).expect(400);
  await t.api.post("/api/documents").expect(401);
  assert.equal((await get(user, "/api/documents")).body.length, 0);
});

test("damaged, empty and too long PDFs are marked failed", async () => {
  const user = await t.newUser();
  await upload(user, Buffer.from("%PDF-1.4 broken"), "broken.pdf").expect(202);
  await upload(user, makePdf([""]), "scan.pdf").expect(202);
  await upload(user, makePdf(Array(21).fill("page")), "long.pdf").expect(202);
  await t.idle();
  const docs = (await get(user, "/api/documents")).body;
  assert.ok(docs.every((d) => d.status === "failed"), JSON.stringify(docs));
  const error = (name) => docs.find((d) => d.filename === name).error;
  assert.match(error("scan.pdf"), /No extractable text/);
  assert.match(error("long.pdf"), /maximum 20/);
});

test("the same file is processed once; a failed one can be retried", async () => {
  const user = await t.newUser();
  t.ai.failEmbedding = true;
  const first = await upload(user, PDF).expect(202);
  await t.idle();
  t.ai.failEmbedding = false;
  assert.equal((await get(user, `/api/documents/${first.body.id}`)).body.status, "failed");
  assert.equal(await Chunk.countDocuments({ userId: user.id }), 0);

  await upload(user, PDF).expect(202);
  await t.idle();
  await upload(user, PDF, "other-name.pdf").expect(409);
  assert.equal((await get(user, "/api/documents")).body.length, 1);
});

test("document limit per user", async () => {
  const user = await t.newUser();
  for (let i = 0; i < 5; i++) await upload(user, makePdf([`file number ${i}`]), `${i}.pdf`).expect(202);
  await upload(user, makePdf(["one more"])).expect(403);
  await t.idle();
});

test("delete removes the document and its chunks", async () => {
  const user = await t.newUser();
  const { body } = await upload(user, PDF).expect(202);
  await t.idle();
  await t.api.delete(`/api/documents/${body.id}`).set("Authorization", user.token).expect(200);
  assert.equal(await Chunk.countDocuments({ documentId: body.id }), 0);
  await get(user, `/api/documents/${body.id}`).expect(404);
});

test("deleting during processing leaves no chunks behind", async () => {
  const user = await t.newUser();
  const { body } = await upload(user, PDF).expect(202);
  await t.api.delete(`/api/documents/${body.id}`).set("Authorization", user.token).expect(200);
  await t.idle();
  assert.equal(await Chunk.countDocuments({ documentId: body.id }), 0);
});
