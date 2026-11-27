const API_BASE = "http://127.0.0.1:8000";
const STORAGE_KEY = "dtlState";

const apiStatusEl = document.getElementById("api-status");
const apiStatusTextEl = document.getElementById("api-status-text");
const quickTextEl = document.getElementById("quick-text");
const verifyBtnEl = document.getElementById("verify-btn");

const loadingPanelEl = document.getElementById("loading-panel");
const loadingDetailEl = document.getElementById("loading-detail");
const errorPanelEl = document.getElementById("error-panel");
const errorMessageEl = document.getElementById("error-message");
const resultPanelEl = document.getElementById("result-panel");
const emptyPanelEl = document.getElementById("empty-panel");

const scoreValueEl = document.getElementById("score-value");
const verdictBadgeEl = document.getElementById("verdict-badge");
const chainBadgeEl = document.getElementById("chain-badge");
const reasonsListEl = document.getElementById("reasons-list");
const sourcesSectionEl = document.getElementById("sources-section");
const sourcesListEl = document.getElementById("sources-list");
const hashValueEl = document.getElementById("hash-value");
const copyHashBtnEl = document.getElementById("copy-hash-btn");

let latestHash = "";

function hideAllPanels() {
  loadingPanelEl.classList.add("hidden");
  errorPanelEl.classList.add("hidden");
  resultPanelEl.classList.add("hidden");
  emptyPanelEl.classList.add("hidden");
}

function getTier(score) {
  if (score >= 71) return "high";
  if (score >= 36) return "mid";
  return "low";
}

function getBadgeColor(score) {
  if (score >= 71) return "#10b981";
  if (score >= 36) return "#f59e0b";
  return "#ef4444";
}

function truncateHash(hash) {
  if (!hash || hash.length <= 24) return hash || "";
  return `${hash.slice(0, 12)}...${hash.slice(-10)}`;
}

async function checkApiHealth() {
  try {
    const res = await fetch(`${API_BASE}/api/health`);
    if (!res.ok) throw new Error("API error");
    const data = await res.json();
    const ok = data.backend === "ok" && data.blockchain === "connected";
    apiStatusEl.className = `status-pill ${ok ? "status-online" : "status-offline"}`;
    apiStatusTextEl.textContent = ok ? "Online" : "Chain Off";
  } catch {
    apiStatusEl.className = "status-pill status-offline";
    apiStatusTextEl.textContent = "Offline";
  }
}

function renderState(state) {
  hideAllPanels();

  if (!state) {
    emptyPanelEl.classList.remove("hidden");
    return;
  }

  if (state.status === "loading") {
    loadingDetailEl.textContent =
      state.mode === "image"
        ? "Running EXIF/ELA + Gemini visual fact-check"
        : "Running SHA-256 lookup + Gemini fact-check";
    loadingPanelEl.classList.remove("hidden");
    return;
  }

  if (state.status === "error") {
    errorMessageEl.textContent = state.error || "Unknown verification error.";
    errorPanelEl.classList.remove("hidden");
    return;
  }

  if (state.status === "success" && state.result) {
    const r = state.result;
    const tier = getTier(r.trust_score);

    scoreValueEl.textContent = `${r.trust_score}%`;
    scoreValueEl.className = `score-value score-${tier}`;

    verdictBadgeEl.textContent = r.verdict;
    verdictBadgeEl.className = `verdict-badge verdict-${tier}`;

    if (r.similar_match) {
      chainBadgeEl.textContent = "Perceptual Hash Match";
      chainBadgeEl.className = "chain-badge chain-similar";
    } else if (r.already_verified) {
      chainBadgeEl.textContent = "On-Chain Cache Hit";
      chainBadgeEl.className = "chain-badge chain-cached";
    } else {
      chainBadgeEl.textContent = "Anchored on Blockchain";
      chainBadgeEl.className = "chain-badge chain-anchored";
    }

    reasonsListEl.innerHTML = "";
    (r.reasons || []).slice(0, 4).forEach((reason) => {
      const li = document.createElement("li");
      li.textContent = reason;
      reasonsListEl.appendChild(li);
    });

    const safeSources = (r.sources || []).filter((s) => /^https?:\/\//i.test(s.url));
    sourcesListEl.innerHTML = "";
    if (safeSources.length > 0) {
      safeSources.slice(0, 4).forEach((src) => {
        const a = document.createElement("a");
        a.href = src.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "source-chip";
        a.textContent = `${src.title || src.url} ↗`;
        a.title = src.url;
        sourcesListEl.appendChild(a);
      });
      sourcesSectionEl.classList.remove("hidden");
    } else {
      sourcesSectionEl.classList.add("hidden");
    }

    latestHash = r.content_hash || "";
    hashValueEl.textContent = truncateHash(latestHash);
    hashValueEl.title = latestHash;
    resultPanelEl.classList.remove("hidden");
    return;
  }

  emptyPanelEl.classList.remove("hidden");
}

async function verifyPopupText() {
  const text = quickTextEl.value.trim();
  if (!text) return;

  verifyBtnEl.disabled = true;
  const loadingState = {
    status: "loading",
    mode: "text",
    preview: text.slice(0, 120),
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: loadingState });
  await chrome.action.setBadgeText({ text: "..." });
  await chrome.action.setBadgeBackgroundColor({ color: "#0ea5e9" });
  renderState(loadingState);

  try {
    const res = await fetch(`${API_BASE}/api/verify/text`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(body?.detail || `Request failed (HTTP ${res.status}).`);
    }

    const successState = {
      status: "success",
      mode: "text",
      result: body,
      updatedAt: Date.now(),
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: successState });
    await chrome.action.setBadgeText({ text: `${body.trust_score}%` });
    await chrome.action.setBadgeBackgroundColor({ color: getBadgeColor(body.trust_score) });
    renderState(successState);
  } catch (err) {
    const msg =
      err instanceof TypeError
        ? `Cannot reach FastAPI server at ${API_BASE}.`
        : err?.message || "Verification failed.";
    const errorState = {
      status: "error",
      mode: "text",
      error: msg,
      updatedAt: Date.now(),
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: errorState });
    await chrome.action.setBadgeText({ text: "ERR" });
    await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    renderState(errorState);
  } finally {
    verifyBtnEl.disabled = false;
  }
}

verifyBtnEl.addEventListener("click", verifyPopupText);

copyHashBtnEl.addEventListener("click", async () => {
  if (!latestHash) return;
  try {
    await navigator.clipboard.writeText(latestHash);
    copyHashBtnEl.textContent = "Copied";
    setTimeout(() => {
      copyHashBtnEl.textContent = "Copy";
    }, 1500);
  } catch {
    // Ignore clipboard rejection
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]) {
    renderState(changes[STORAGE_KEY].newValue);
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  checkApiHealth();
  const data = await chrome.storage.local.get(STORAGE_KEY);
  renderState(data[STORAGE_KEY]);
});
