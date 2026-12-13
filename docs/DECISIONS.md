# Design decisions, in simple English

## How a PDF becomes searchable
1. The server checks size and file signature. 2. It reads text page by page in a separate thread.
3. It cuts each page into pieces of about 1,600 characters with a small overlap.
4. Gemini turns each piece into 768 numbers that describe its meaning. 5. Both are saved in MongoDB.

## How a question is answered
The question becomes numbers too. The closest pieces from **your** documents are sent to Groq,
which must cite them. File names and page numbers come from the database, not from the model.

## Finding the right passages
Two searches run: one by meaning and one by exact words. Their rankings are merged. A passage is used
if it is close in meaning, or contains a code you asked about, such as `XR-200`.

## Long chats and streaming
Older messages are folded into a short summary after a reply is sent (this uses a little of the Groq
limit). Normal replies stream as they are written. Document answers do not, because their citations
are checked first.

## Why these choices
| Decision | Reason | Cost of the choice |
| --- | --- | --- |
| Custom pipeline, no LangChain | Small, readable, easy to explain | You add loaders yourself |
| MongoDB for vectors | One database to run, secure and delete from | Free Atlas storage is small |
| `local` and `atlas` search | Works today on your own MongoDB; scales up later | `local` reads every chunk for each question |
| Chunks never cross pages | Each citation has one exact page | A sentence split over two pages is cut |
| Ownership checked from the database | A client cannot ask for someone else's data | One extra query |
| Filter by user inside the search | Other users' text is never a candidate | Index must list the filter fields |
| PDF file is not kept | Less private data, no disk needed | A failed upload must be sent again |
| Save messages only after success | No error text saved as an answer | A failed question is not in history |
| Uncited answers are replaced | Avoids presenting unsupported claims | A correct answer without a number is hidden |
| Past-chat memory uses keywords | Free and private to each user | Misses different wording |
| In-process queue | No Redis to run | Restarting loses unfinished files |

## Security
- Message text is never inserted as raw HTML. Model output is cleaned; images are blocked.
- A Content Security Policy allows only the app's own scripts.
- The server will not start without a real `JWT_SECRET`.
- Login and signup accept text only, which blocks query injection.
- PDF text is marked as untrusted data in the prompt. This lowers, but cannot remove, the risk of
  prompt injection. The model has no tools, so the damage is limited to a wrong answer.

## Not built yet
Reranking (add it only if `npm run eval` shows the right page often missing) and OCR for scanned PDFs
(it needs much more memory than a free server has).
