# WowGPT

A multi-user AI chat app that can also answer questions about your own PDFs, with page citations.

## Features

- Sign up and log in (JWT, bcrypt)
- Saved conversations: create, rename, delete
- Markdown answers with code highlighting
- Upload PDFs to a personal library; view and delete them
- Answers from your documents with file name, page and supporting passage
- Semantic search across your documents (`POST /api/documents/search`)
- Optional memory from your past chats (keyword match)
- Replies stream as they are written (normal chat)
- Long chats are summarized to stay inside free limits
- Search by meaning and by exact words together

## Tech stack

Node.js, Express 5, MongoDB (Mongoose), vanilla JavaScript, Groq (`openai/gpt-oss-20b`),
Google Gemini embeddings, optional MongoDB Atlas Vector Search.

## Run it on your computer

You need Node.js 22 or newer and MongoDB.

```bash
cd Backend
npm install
cp .env.example .env     # then fill in JWT_SECRET, GROQ_API_KEY, GEMINI_API_KEY
npm start
```

Open http://localhost:5000. The server also serves the frontend, so there is nothing else to start.

## Tests

```bash
cd Backend
npm test
```

No API keys are needed: the AI services are faked. The first run downloads a temporary MongoDB.
`npm run test:live` runs the older scripts against a running server with real keys.

## Deploy free (Render + MongoDB Atlas)

1. Create a free Atlas cluster and a database user. Copy the connection string and add `/wowgpt`
   before the `?`.
2. In Atlas network access, allow your computer and your Render service's outbound addresses.
3. On your computer, put that string in `Backend/.env`, set `VECTOR_STORE=atlas`, and run
   `npm run create-index`.
4. Push to GitHub. In Render choose **New > Blueprint** and select the repository.
5. Enter `MONGO_URI`, `GROQ_API_KEY` and `GEMINI_API_KEY`.

Free services sleep when idle, so the first visit is slow.

## Limits

- Text PDFs only. Scanned pages are not read. Tables and columns may extract badly.
- Free AI tiers allow only a few questions per minute, shared by all users.
- **Do not upload private files.** Text goes to Google and Groq, and Google's free tier may use it
  to improve its products.
- Citations show which passage the answer points to. Check it: the model can still be wrong.
- Run one server instance. The processing queue lives in memory.

See [docs/DECISIONS.md](docs/DECISIONS.md) for why it is built this way.

## Author

**Kiran Thenipalli** (https://github.com/Kiranthr)
