"use strict";

// ---------- DOM references ----------
const form = document.getElementById("brochure-form");
const companyInput = document.getElementById("company-name");
const urlInput = document.getElementById("website-url");
const modelSelect = document.getElementById("model-select");
const generateBtn = document.getElementById("generate-btn");
const sendIcon = document.getElementById("send-icon");
const spinner = document.getElementById("spinner");
const loadingHint = document.getElementById("loading-hint");
const errorBox = document.getElementById("error-box");
const hero = document.getElementById("hero");
const features = document.getElementById("features");
const resultCard = document.getElementById("result-card");
const resultTitle = document.getElementById("result-title");
const output = document.getElementById("brochure-output");
const progressList = document.getElementById("progress-list");
const elapsedEl = document.getElementById("elapsed");
const activeModelEl = document.getElementById("active-model");
const contentEl = document.getElementById("content");
const toast = document.getElementById("toast");
const themeToggle = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebar-backdrop");
const historyGroups = document.getElementById("history-groups");
const historyEmpty = document.getElementById("history-empty");
const historySearch = document.getElementById("history-search");

// ---------- State ----------
let rawMarkdown = "";
let isGenerating = false;
let elapsedTimer = null;
let toastTimer = null;

const STORAGE_KEYS = {
  url: "brochure:lastUrl",
  company: "brochure:lastCompany",
  theme: "brochure:theme",
  history: "brochure:history",
};

// Heroicons Solid references (symbols defined in index.html).
const ICONS = {
  check: `<svg class="w-3 h-3" fill="currentColor"><use href="#icon-check"/></svg>`,
  dot: `<span class="w-1.5 h-1.5 rounded-full bg-current inline-block"></span>`,
  xMark: `<svg class="w-3.5 h-3.5" fill="currentColor"><use href="#icon-x-mark"/></svg>`,
  moon: `<svg class="w-5 h-5" fill="currentColor"><use href="#icon-moon"/></svg>`,
  sun: `<svg class="w-5 h-5" fill="currentColor"><use href="#icon-sun"/></svg>`,
};

// ---------- Markdown rendering ----------
marked.setOptions({ breaks: true });

/** Render markdown into the output area with syntax highlighting. */
function renderMarkdown(markdown) {
  output.innerHTML = marked.parse(markdown);
  if (window.hljs) {
    output.querySelectorAll("pre code").forEach((block) => hljs.highlightElement(block));
  }
}

// ---------- UI helpers ----------
/** Toggle the loading state of the form and send button. */
function setLoading(loading, label = "Analyzing website...") {
  isGenerating = loading;
  generateBtn.disabled = loading;
  spinner.classList.toggle("hidden", !loading);
  sendIcon.classList.toggle("hidden", loading);
  loadingHint.classList.toggle("hidden", !loading);
  loadingHint.textContent = label;
}

/** Show (or hide, with null) a friendly error message. */
function setError(message) {
  errorBox.classList.toggle("hidden", !message);
  errorBox.textContent = message || "";
}

/** Show a transient toast notification. */
function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.remove("hidden");
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 2500);
}

/** Add a progress chip, marking the previous active chip as done. */
function addProgressStep(step) {
  progressList.querySelectorAll("li[data-active]").forEach((li) => {
    li.removeAttribute("data-active");
    li.querySelector(".chip-marker").innerHTML = ICONS.check;
  });
  const li = document.createElement("li");
  li.dataset.active = "true";
  li.className = "progress-chip";
  li.innerHTML = `<span class="chip-marker inline-flex items-center">${ICONS.dot}</span><span class="chip-label"></span>`;
  li.querySelector(".chip-label").textContent = step;
  progressList.appendChild(li);
}

/** Mark every progress chip as complete. */
function completeAllProgress() {
  progressList.querySelectorAll("li").forEach((li) => {
    li.removeAttribute("data-active");
    li.querySelector(".chip-marker").innerHTML = ICONS.check;
  });
}

function startElapsedTimer() {
  const startedAt = performance.now();
  elapsedTimer = setInterval(() => {
    elapsedEl.textContent = `${((performance.now() - startedAt) / 1000).toFixed(1)}s`;
  }, 100);
}

function stopElapsedTimer() {
  clearInterval(elapsedTimer);
  elapsedTimer = null;
}

/** Prepare the layout for a fresh generation run. */
function resetOutput(companyName) {
  rawMarkdown = "";
  output.innerHTML = "";
  progressList.innerHTML = "";
  elapsedEl.textContent = "0.0s";
  resultTitle.textContent = companyName ? `${companyName} — Brochure` : "Generated Brochure";
  hero.classList.add("hidden");
  features.classList.add("hidden");
  resultCard.classList.remove("hidden");
  output.classList.add("streaming-cursor");
}

/** Return to the welcome screen. */
function showHome() {
  resultCard.classList.add("hidden");
  hero.classList.remove("hidden");
  features.classList.remove("hidden");
  setError(null);
  contentEl.scrollTo({ top: 0 });
}

/** Keep the content pane scrolled to the bottom while streaming. */
function autoScroll() {
  const nearBottom =
    contentEl.scrollTop + contentEl.clientHeight >= contentEl.scrollHeight - 200;
  if (nearBottom) contentEl.scrollTo({ top: contentEl.scrollHeight });
}

// ---------- Sidebar (mobile) ----------
function openSidebar() {
  sidebar.classList.remove("-translate-x-full");
  sidebarBackdrop.classList.remove("hidden");
}

function closeSidebar() {
  sidebar.classList.add("-translate-x-full");
  sidebarBackdrop.classList.add("hidden");
}

// ---------- History (IndexedDB) ----------
const DB_NAME = "brochure-generator";
const DB_VERSION = 1;
const HISTORY_STORE = "history";
const HISTORY_LIMIT = 100;

let dbPromise = null;

/** Open (and lazily create) the IndexedDB database. */
function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(HISTORY_STORE)) {
          const store = db.createObjectStore(HISTORY_STORE, { keyPath: "id" });
          store.createIndex("ts", "ts");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
}

/** Run one operation in a transaction and resolve when it completes. */
async function withStore(mode, operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HISTORY_STORE, mode);
    const result = operation(tx.objectStore(HISTORY_STORE));
    tx.oncomplete = () => resolve(result?.result ?? result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Return all history entries, newest first. */
async function getAllHistory() {
  const entries = await withStore("readonly", (store) => store.getAll());
  return (entries || []).sort((a, b) => b.ts - a.ts);
}

/** Persist a finished brochure and trim the store to HISTORY_LIMIT entries. */
async function addHistoryEntry(payload, markdown) {
  const entry = {
    id: Date.now().toString(36),
    company: payload.company_name,
    url: payload.url,
    model: payload.model,
    markdown,
    ts: Date.now(),
  };
  await withStore("readwrite", (store) => store.put(entry));

  const entries = await getAllHistory();
  if (entries.length > HISTORY_LIMIT) {
    const excess = entries.slice(HISTORY_LIMIT);
    await withStore("readwrite", (store) => {
      excess.forEach((old) => store.delete(old.id));
    });
  }
  await renderHistory();
}

async function deleteHistoryEntry(id) {
  await withStore("readwrite", (store) => store.delete(id));
  await renderHistory();
}

async function clearHistory() {
  await withStore("readwrite", (store) => store.clear());
  await renderHistory();
  showToast("History cleared");
}

/** One-time import of history saved by the old LocalStorage version. */
async function migrateLegacyHistory() {
  const legacy = localStorage.getItem(STORAGE_KEYS.history);
  if (!legacy) return;
  try {
    const entries = JSON.parse(legacy) || [];
    await withStore("readwrite", (store) => {
      entries.forEach((entry) => store.put(entry));
    });
  } catch {
    // Corrupt legacy data — nothing worth keeping.
  }
  localStorage.removeItem(STORAGE_KEYS.history);
}

/** Bucket a timestamp into a sidebar group label. */
function historyGroupLabel(ts) {
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";
  if (days <= 30) return "Previous 30 days";
  return "Older";
}

/** Re-render the sidebar history, filtered by the search box. */
async function renderHistory() {
  const query = historySearch.value.trim().toLowerCase();
  const entries = (await getAllHistory()).filter(
    (entry) =>
      !query ||
      entry.company.toLowerCase().includes(query) ||
      entry.url.toLowerCase().includes(query)
  );

  historyGroups.querySelectorAll("[data-group]").forEach((el) => el.remove());
  historyEmpty.classList.toggle("hidden", entries.length > 0);

  const groups = new Map();
  for (const entry of entries) {
    const label = historyGroupLabel(entry.ts);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(entry);
  }

  for (const [label, groupEntries] of groups) {
    const section = document.createElement("div");
    section.dataset.group = label;
    const heading = document.createElement("p");
    heading.className = "history-group-label";
    heading.textContent = label;
    section.appendChild(heading);

    for (const entry of groupEntries) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "history-item";
      item.innerHTML = `<span class="truncate flex-1"></span><span class="history-delete" title="Delete">${ICONS.xMark}</span>`;
      item.querySelector("span").textContent = entry.company;
      item.addEventListener("click", (event) => {
        if (event.target.closest(".history-delete")) {
          event.stopPropagation();
          deleteHistoryEntry(entry.id);
          return;
        }
        openHistoryEntry(entry);
      });
      section.appendChild(item);
    }
    historyGroups.appendChild(section);
  }
}

/** Show a stored brochure without regenerating it. */
function openHistoryEntry(entry) {
  if (isGenerating) return;
  companyInput.value = entry.company;
  urlInput.value = entry.url;
  rawMarkdown = entry.markdown;
  resetOutput(entry.company);
  output.classList.remove("streaming-cursor");
  activeModelEl.textContent = entry.model || "";
  renderMarkdown(rawMarkdown);
  closeSidebar();
  contentEl.scrollTo({ top: 0 });
}

// ---------- Validation ----------
/** Return a normalized payload, or null (with error shown) if invalid. */
function buildPayload() {
  const companyName = companyInput.value.trim();
  let url = urlInput.value.trim();

  if (!companyName) {
    setError("Please enter a company name.");
    return null;
  }
  if (!url) {
    setError("Please enter a website URL.");
    return null;
  }
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes(".")) throw new Error("invalid");
  } catch {
    setError("That URL doesn't look valid. Example: https://huggingface.co");
    return null;
  }

  setError(null);
  return { company_name: companyName, url, model: modelSelect.value };
}

// ---------- Generation ----------
/** Stream the brochure from the backend, updating the UI progressively. */
async function streamBrochure(payload) {
  const response = await fetch("/api/brochure/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(extractErrorDetail(body) || `Request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop(); // keep any incomplete trailing line
    for (const line of lines) {
      if (line.trim()) handleStreamEvent(JSON.parse(line));
    }
  }
}

/** Dispatch a single NDJSON event from the stream. */
function handleStreamEvent(event) {
  switch (event.type) {
    case "status":
      addProgressStep(event.data);
      setLoading(true, `${event.data}...`);
      break;
    case "chunk":
      rawMarkdown += event.data;
      renderMarkdown(rawMarkdown);
      autoScroll();
      break;
    case "done":
      completeAllProgress();
      break;
    case "error":
      throw new Error(event.data);
  }
}

/** Non-streaming fallback using POST /api/brochure. */
async function generateBrochure(payload) {
  const response = await fetch("/api/brochure", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(extractErrorDetail(body) || `Request failed (${response.status})`);
  }
  rawMarkdown = body.markdown;
  renderMarkdown(rawMarkdown);
}

/** Pull a human-readable message out of a FastAPI error body. */
function extractErrorDetail(body) {
  if (!body || !body.detail) return null;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) return body.detail.map((d) => d.msg).join(" ");
  return null;
}

/** Orchestrate one full generation run. */
async function runGeneration() {
  if (isGenerating) return;
  const payload = buildPayload();
  if (!payload) return;

  localStorage.setItem(STORAGE_KEYS.url, payload.url);
  localStorage.setItem(STORAGE_KEYS.company, payload.company_name);

  setLoading(true);
  resetOutput(payload.company_name);
  activeModelEl.textContent = payload.model;
  startElapsedTimer();
  closeSidebar();

  try {
    await streamBrochure(payload);
    if (!rawMarkdown) throw new Error("The model returned an empty brochure.");
    await addHistoryEntry(payload, rawMarkdown);
    showToast("Brochure generated ✓");
  } catch (err) {
    setError(err.message || "Something went wrong. Please try again.");
    if (!rawMarkdown) showHome();
  } finally {
    stopElapsedTimer();
    output.classList.remove("streaming-cursor");
    setLoading(false);
  }
}

// ---------- Export actions ----------
async function copyMarkdown() {
  await navigator.clipboard.writeText(rawMarkdown);
  showToast("Markdown copied to clipboard");
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function slugifiedName() {
  return (companyInput.value.trim() || "brochure").toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function downloadMarkdown() {
  downloadFile(`${slugifiedName()}-brochure.md`, rawMarkdown, "text/markdown");
  showToast("Markdown downloaded");
}

function downloadHTML() {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${companyInput.value.trim()} Brochure</title>
<style>body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#1f2937}</style>
</head>
<body>
${marked.parse(rawMarkdown)}
</body>
</html>`;
  downloadFile(`${slugifiedName()}-brochure.html`, html, "text/html");
  showToast("HTML downloaded");
}

// ---------- Theme ----------
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  themeIcon.innerHTML = dark ? ICONS.moon : ICONS.sun;
  localStorage.setItem(STORAGE_KEYS.theme, theme);
}

function toggleTheme() {
  applyTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
}

// ---------- Wiring ----------
form.addEventListener("submit", (event) => {
  event.preventDefault();
  runGeneration();
});

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.key === "Enter") {
    event.preventDefault();
    runGeneration();
  }
});

document.getElementById("copy-btn").addEventListener("click", copyMarkdown);
document.getElementById("download-md-btn").addEventListener("click", downloadMarkdown);
document.getElementById("download-html-btn").addEventListener("click", downloadHTML);
document.getElementById("again-btn").addEventListener("click", () => {
  contentEl.scrollTo({ top: 0, behavior: "smooth" });
  runGeneration();
});
document.getElementById("new-chat-btn").addEventListener("click", () => {
  if (isGenerating) return;
  companyInput.value = "";
  urlInput.value = "";
  showHome();
  closeSidebar();
  companyInput.focus();
});
document.getElementById("clear-history-btn").addEventListener("click", clearHistory);
document.getElementById("sidebar-open-btn").addEventListener("click", openSidebar);
document.getElementById("sidebar-close-btn").addEventListener("click", closeSidebar);
sidebarBackdrop.addEventListener("click", closeSidebar);
historySearch.addEventListener("input", renderHistory);
themeToggle.addEventListener("click", toggleTheme);

// ---------- Init ----------
(async function init() {
  applyTheme(localStorage.getItem(STORAGE_KEYS.theme) || "dark");
  urlInput.value = localStorage.getItem(STORAGE_KEYS.url) || "";
  companyInput.value = localStorage.getItem(STORAGE_KEYS.company) || "";
  await migrateLegacyHistory();
  await renderHistory();
})();
