let threads = [];
let currentThread = null; // holds the conversation _id from DB
let typingInterval = null;
let isSending = false; // prevent double submission
let view = 0; // changes whenever another chat is opened
let finishTyping = null; // runs when the typing effect ends or is stopped
let liveStream = false; // true while a streamed reply is being shown

/* =============================
   AUTH CHECK
   ============================= */

if (!localStorage.getItem("token")) {
  window.location.href = "login.html";
}

/* =============================
   SAFE RENDERING
   All message text goes through here. Never put it into innerHTML directly.
   ============================= */

// Model output is Markdown. Clean the HTML; images are blocked so nothing can be sent outside.
function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text), {
    FORBID_TAGS: ["img", "style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name"],
  });
}

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

function highlight(element) {
  element.querySelectorAll("pre code").forEach((block) => hljs.highlightElement(block));
}

// The user's own words are shown as plain text.
function addMessage(role, text) {
  const row = document.createElement("div");
  row.className = `chat-row ${role}-row`;
  const box = document.createElement("div");
  box.className = `message ${role}`;
  const label = document.createElement("b");
  label.textContent = role === "user" ? "You: " : "AI: ";
  const body = document.createElement("div");
  body.className = role === "user" ? "body plain" : "body";
  if (role === "user") body.textContent = text;
  else body.innerHTML = renderMarkdown(text);
  box.append(label, body);
  row.appendChild(box);
  document.getElementById("chat").appendChild(row);
  highlight(body);
  return { row, box, body };
}

function addSources(box, sources) {
  if (!sources || !sources.length) return;
  const wrap = document.createElement("div");
  wrap.className = "sources";
  sources.forEach((source) => {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = `[${source.n}] ${source.filename}, page ${source.page}`;
    const quote = document.createElement("blockquote");
    quote.textContent = source.snippet;
    details.append(summary, quote);
    wrap.appendChild(details);
  });
  box.appendChild(wrap);
}

// Reads the reply, and returns to the login page when the session has ended.
async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { ...options.headers, Authorization: localStorage.getItem("token") },
  });
  if (res.status === 401) logout();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || "Request failed");
  return data;
}

window.addEventListener("DOMContentLoaded", () => {
  const user = JSON.parse(localStorage.getItem("user"));

  if (user) {
    document.getElementById("username").innerText = "👤 " + user.name;
  }

  loadThreads();
});

/* =============================
   LOGOUT
   ============================= */

function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  window.location.href = "login.html";
}

/* =============================
   CREATE NEW CHAT
   ============================= */

function newChat() {
  stopGeneration();
  view++;
  currentThread = null;
  renderThreads();
  document.getElementById("chat").innerHTML = "";
}

/* =============================
   RENDER THREADS
   ============================= */

function renderThreads() {
  const list = document.getElementById("threads");
  list.innerHTML = "";

  threads.forEach((thread) => {
    const li = document.createElement("li");
    li.className = "thread-item";
    if (thread.id === currentThread) {
      li.classList.add("active");
    }

    const title = document.createElement("span");
    title.innerText = thread.title;
    title.onclick = () => loadThread(thread.id);
    // double click to rename
    title.ondblclick = (e) => {
      e.stopPropagation();
      renameThread(thread.id);
    };

    const deleteIcon = document.createElement("span");
    deleteIcon.innerText = "🗑";
    deleteIcon.className = "delete-icon";
    deleteIcon.onclick = (e) => {
      e.stopPropagation();
      deleteThread(thread.id);
    };

    li.appendChild(title);
    li.appendChild(deleteIcon);
    list.appendChild(li);
  });
}

/* =============================
   DELETE THREAD
   ============================= */

async function deleteThread(id) {
  try {
    await api(`/api/chat/${id}`, { method: "DELETE" });
    if (currentThread === id) newChat();
    await loadThreads();
  } catch (err) {
    alert(err.message);
  }
}

/* =============================
   RENAME THREAD
   ============================= */

async function renameThread(id) {
  const newTitle = prompt("Enter new chat title:");
  if (!newTitle) return;
  try {
    await api(`/api/chat/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle }),
    });
    await loadThreads();
  } catch (err) {
    alert(err.message);
  }
}

/* =============================
   LOAD THREAD MESSAGES
   ============================= */

async function loadThread(id) {
  stopGeneration();
  currentThread = id;
  view++;
  const thisView = view;
  const chat = document.getElementById("chat");
  chat.innerHTML = "";
  renderThreads();
  try {
    const messages = await api(`/api/chat/${id}/messages`);
    if (thisView !== view) return; // the user has moved to another chat
    messages.forEach((m) => {
      const { box } = addMessage(m.role, m.message);
      addSources(box, m.sources);
    });
    scrollChat();
  } catch (err) {
    alert(err.message);
  }
}

/* =============================
   LOAD THREAD LIST FROM DB
   ============================= */

async function loadThreads() {
  try {
    const data = await api("/api/chat/threads");
    threads = data.map((t) => ({ id: t._id, title: t.title || "Chat" }));
    renderThreads();
  } catch (err) {
    console.error("Failed to load threads:", err);
  }
}

/* =============================
   STREAM TEXT
   ============================= */

function streamText(element, text, done) {
  let index = 0;
  document.getElementById("stopBtn").style.display = "block";
  finishTyping = done;
  typingInterval = setInterval(() => {
    index = Math.min(index + 3, text.length);
    element.innerHTML = renderMarkdown(text.slice(0, index));
    highlight(element);
    scrollChat();
    if (index >= text.length) {
      stopGeneration();
    }
  }, 30);
}

/* =============================
   LIVE STREAMING (normal chat)
   ============================= */

// Reads "data: {...}" events and hands each one to onEvent.
async function readEvents(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop();
    events.forEach((e) => onEvent(JSON.parse(e.slice(6))));
  }
}

// Shows the reply as it arrives. Returns the final event.
async function showStream(res, thisView) {
  let text = "";
  let bubble = null;
  let stopped = false;
  let timer = null;
  let final = null;

  const draw = () => {
    timer = null;
    if (stopped || thisView !== view) return;
    bubble.body.innerHTML = renderMarkdown(text);
    highlight(bubble.body);
    scrollChat();
  };

  try {
    await readEvents(res, (event) => {
      if (event.error) throw new Error(event.error);
      if (event.done) final = event;
      if (!event.token || thisView !== view) return;
      text += event.token;
      if (!bubble) {
        document.getElementById("loader")?.remove();
        bubble = addMessage("bot", "");
        document.getElementById("stopBtn").style.display = "block";
        // Stop only stops showing the text. The full reply is still saved, as before.
        finishTyping = () => (stopped = true);
        liveStream = true;
      }
      if (!timer && !stopped) timer = setTimeout(draw, 50);
    });
    if (!final) throw new Error("The connection was lost. Please try again.");
    clearTimeout(timer);
    if (thisView === view) {
      if (!bubble) bubble = addMessage("bot", "");
      if (!stopped) { text = final.reply; draw(); }
    }
    return final;
  } catch (err) {
    clearTimeout(timer);
    bubble?.row.remove(); // nothing was saved
    throw err;
  } finally {
    stopGeneration();
  }
}

/* =============================
   STOP GENERATION (stops the typing effect)
   ============================= */

function stopGeneration() {
  if (typingInterval || liveStream) {
    clearInterval(typingInterval);
    typingInterval = null;
    liveStream = false;
    document.getElementById("stopBtn").style.display = "none";
    finishTyping?.(); // sources are shown even when typing is stopped early
    finishTyping = null;
  }
}

/* =============================
   SEND MESSAGE
   ============================= */

async function sendMessage() {
  const input = document.getElementById("message");
  const chat = document.getElementById("chat");
  const message = input.value.trim();

  if (message === "" || isSending) return;

  isSending = true;
  stopGeneration();
  const thisView = view;
  const threadId = currentThread;

  const userRow = addMessage("user", message).row;
  input.value = "";

  // LOADER
  const loader = document.createElement("div");
  loader.className = "message bot";
  loader.id = "loader";
  loader.innerText = "AI is typing...";
  chat.appendChild(loader);
  scrollChat();

  try {
    const useDocuments = document.getElementById("useDocuments").checked;
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: localStorage.getItem("token") },
      body: JSON.stringify({
        message,
        threadId,
        useDocuments,
        useMemory: document.getElementById("useMemory").checked,
        stream: !useDocuments,
      }),
    });
    if (res.status === 401) logout();

    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const data = await showStream(res, thisView);
      if (thisView === view) currentThread = data.threadId;
    } else {
      // Document answers arrive all at once, after their citations are checked.
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "Failed to send message");
      // If the user opened another chat while waiting, do not show the answer there.
      if (thisView === view) {
        currentThread = data.threadId;
        const { box, body } = addMessage("bot", "");
        streamText(body, data.reply, () => {
          addSources(box, data.sources);
          scrollChat();
        });
      }
    }
    loader.remove();
    await loadThreads();
  } catch (err) {
    loader.remove();
    if (thisView === view) {
      userRow.remove(); // nothing was saved, so give the text back
      input.value = message;
    }
    alert("Error sending message: " + err.message);
  } finally {
    isSending = false;
  }
}

/* =============================
   AUTO SCROLL
   ============================= */

function scrollChat() {
  const chat = document.getElementById("chat");
  chat.scrollTop = chat.scrollHeight;
}

/* =============================
   AUTO GROW INPUT
   ============================= */

const textarea = document.getElementById("message");
textarea.addEventListener("input", () => {
  textarea.style.height = "auto";
  textarea.style.height = textarea.scrollHeight + "px";
});

/* =============================
   ENTER TO SEND
   ============================= */

textarea.addEventListener("keydown", function (e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

document.getElementById("sendBtn").addEventListener("click", sendMessage);
document.getElementById("stopBtn").addEventListener("click", stopGeneration);
document.getElementById("newChatBtn").addEventListener("click", newChat);
document.getElementById("logoutBtn").addEventListener("click", logout);
