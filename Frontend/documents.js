// The "My documents" panel. Uses api() from script.js.
let pollTimer = null;

const docStatus = (text) => (document.getElementById("uploadStatus").textContent = text);

async function loadDocuments() {
  clearTimeout(pollTimer);
  try {
    const docs = await api("/api/documents");
    const list = document.getElementById("docList");
    list.innerHTML = "";
    docs.forEach((doc) => {
      const li = document.createElement("li");
      li.className = `doc-item ${doc.status}`;

      const info = document.createElement("div");
      const name = document.createElement("div");
      name.className = "doc-name";
      name.textContent = doc.filename;
      name.title = doc.filename;
      const state = document.createElement("small");
      state.textContent =
        doc.status === "ready" ? `Ready, ${doc.pageCount} page(s)` :
        doc.status === "failed" ? `Failed: ${doc.error}` : "Processing...";
      info.append(name, state);

      const remove = document.createElement("button");
      remove.className = "icon-btn";
      remove.textContent = "🗑";
      remove.setAttribute("aria-label", `Delete ${doc.filename}`);
      remove.addEventListener("click", () => deleteDocument(doc));

      li.append(info, remove);
      list.appendChild(li);
    });
    // Check again while something is still being processed.
    if (docs.some((d) => d.status === "processing")) pollTimer = setTimeout(loadDocuments, 2000);
  } catch (err) {
    docStatus(err.message);
  }
}

async function uploadDocument(file) {
  const form = new FormData();
  form.append("file", file);
  docStatus("Uploading...");
  try {
    await api("/api/documents", { method: "POST", body: form });
    docStatus("");
    await loadDocuments();
  } catch (err) {
    docStatus(err.message);
  }
}

async function deleteDocument(doc) {
  if (!confirm(`Delete "${doc.filename}"?`)) return;
  try {
    await api(`/api/documents/${doc.id}`, { method: "DELETE" });
    docStatus("");
    await loadDocuments();
  } catch (err) {
    docStatus(err.message);
  }
}

const fileInput = document.getElementById("fileInput");
document.getElementById("uploadBtn").addEventListener("click", () => fileInput.click());
document.getElementById("plusBtn").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) uploadDocument(fileInput.files[0]);
  fileInput.value = "";
});

loadDocuments();
