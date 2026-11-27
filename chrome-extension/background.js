const API_BASE = "http://127.0.0.1:8000";
const STORAGE_KEY = "dtlState";

const MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/tiff": ".tiff",
};

function getBadgeColor(score) {
  if (score >= 71) return "#10b981";
  if (score >= 36) return "#f59e0b";
  return "#ef4444";
}

async function setStateAndBadge(state, badgeText, badgeColor) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  if (badgeText !== undefined) {
    await chrome.action.setBadgeText({ text: badgeText });
  }
  if (badgeColor) {
    await chrome.action.setBadgeBackgroundColor({ color: badgeColor });
  }
}

function tryOpenPopup() {
  if (typeof chrome.action?.openPopup === "function") {
    try {
      const maybePromise = chrome.action.openPopup();
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch(() => {});
      }
    } catch {
      // Older Chrome versions ignore programmatic openPopup; badge still updates
    }
  }
}

function resolveImageFilename(srcUrl, mimeType) {
  const mappedExt = MIME_TO_EXT[(mimeType || "").toLowerCase()];
  try {
    const pathname = new URL(srcUrl).pathname;
    const match = pathname.match(/\/([^/]+\.(?:jpg|jpeg|png|webp|bmp|tiff|tif))$/i);
    if (match && match[1]) return match[1];
  } catch {
    // Ignore non-standard URLs such as data: URIs
  }
  return `web_image${mappedExt || ".jpg"}`;
}

async function parseErrorDetail(res) {
  try {
    const body = await res.json();
    if (body && typeof body.detail === "string") return body.detail;
  } catch {
    // Fallback to HTTP status
  }
  return `Verification failed (HTTP ${res.status}).`;
}

async function verifyTextSelection(text) {
  await setStateAndBadge(
    {
      status: "loading",
      mode: "text",
      preview: text.slice(0, 120),
      updatedAt: Date.now(),
    },
    "...",
    "#0ea5e9"
  );
  tryOpenPopup();

  try {
    const res = await fetch(`${API_BASE}/api/verify/text`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res));
    }
    const result = await res.json();
    await setStateAndBadge(
      {
        status: "success",
        mode: "text",
        result,
        updatedAt: Date.now(),
      },
      `${result.trust_score}%`,
      getBadgeColor(result.trust_score)
    );
  } catch (err) {
    const message =
      err instanceof TypeError
        ? `Cannot reach Digital Truth Layer API at ${API_BASE}. Ensure FastAPI is running.`
        : err?.message || "Unexpected error verifying text.";
    await setStateAndBadge(
      {
        status: "error",
        mode: "text",
        error: message,
        updatedAt: Date.now(),
      },
      "ERR",
      "#ef4444"
    );
  }
}

async function verifyImageFromUrl(srcUrl) {
  await setStateAndBadge(
    {
      status: "loading",
      mode: "image",
      preview: srcUrl.slice(0, 120),
      updatedAt: Date.now(),
    },
    "...",
    "#0ea5e9"
  );
  tryOpenPopup();

  try {
    const imgResponse = await fetch(srcUrl);
    if (!imgResponse.ok) {
      throw new Error(`Could not fetch target image (HTTP ${imgResponse.status}).`);
    }
    const blob = await imgResponse.blob();
    if (!blob || blob.size === 0) {
      throw new Error("Fetched image file was empty.");
    }

    const filename = resolveImageFilename(srcUrl, blob.type);
    const formData = new FormData();
    formData.append("file", blob, filename);

    const res = await fetch(`${API_BASE}/api/verify/image`, {
      method: "POST",
      body: formData,
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res));
    }
    const result = await res.json();
    await setStateAndBadge(
      {
        status: "success",
        mode: "image",
        result,
        updatedAt: Date.now(),
      },
      `${result.trust_score}%`,
      getBadgeColor(result.trust_score)
    );
  } catch (err) {
    const message =
      err instanceof TypeError
        ? `Network/CORS error reaching ${API_BASE} or fetching image.`
        : err?.message || "Unexpected error verifying image.";
    await setStateAndBadge(
      {
        status: "error",
        mode: "image",
        error: message,
        updatedAt: Date.now(),
      },
      "ERR",
      "#ef4444"
    );
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "dtl-verify-text",
      title: "Verify Text with Digital Truth Layer",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "dtl-verify-image",
      title: "Verify Image with Digital Truth Layer",
      contexts: ["image"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "dtl-verify-text" && info.selectionText?.trim()) {
    verifyTextSelection(info.selectionText.trim());
  } else if (info.menuItemId === "dtl-verify-image" && info.srcUrl) {
    verifyImageFromUrl(info.srcUrl);
  }
});
