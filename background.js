// TabFlow Background Service Worker
import {
  DEFAULT_SETTINGS,
  THUMB_KEY_PREFIX,
  THUMB_META_KEY,
  LEGACY_THUMBS_KEY,
  MAX_THUMBNAILS,
  extractHostname
} from "./modules/shared.js";

const ALARM_NAME = "tabflow-auto-discard";
const NON_DISCARDABLE_PREFIXES = [
  "chrome://",
  "chrome-extension://",
  "devtools://",
  "edge://",
  "about:",
  "view-source:"
];
const captureTimers = new Map();
let thumbQueue = Promise.resolve();

function enqueueThumbTask(task) {
  thumbQueue = thumbQueue.then(task, task);
  return thumbQueue;
}

function isCapturableUrl(urlStr) {
  if (!urlStr) return false;
  return /^https?:\/\//i.test(urlStr);
}

function isDiscardableUrl(urlStr) {
  if (!urlStr) return false;
  const lower = urlStr.toLowerCase();
  return !NON_DISCARDABLE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function dataUrlToBlob(dataUrl) {
  const [header, b64] = dataUrl.split(",");
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function compressThumbnail(rawDataUrl, targetWidth = 420) {
  const blob = dataUrlToBlob(rawDataUrl);
  const bitmap = await createImageBitmap(blob);
  const ratio = bitmap.height / bitmap.width;
  const width = Math.min(targetWidth, bitmap.width);
  const height = Math.max(1, Math.round(width * ratio));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const outBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.66 });
  const buf = await outBlob.arrayBuffer();
  return `data:image/jpeg;base64,${arrayBufferToBase64(buf)}`;
}

async function hasHostPermission() {
  try {
    return await chrome.permissions.contains({ origins: ["<all_urls>"] });
  } catch {
    return false;
  }
}

async function migrateLegacyThumbnails() {
  return enqueueThumbTask(async () => {
    try {
      const data = await chrome.storage.local.get({
        [LEGACY_THUMBS_KEY]: null,
        [THUMB_META_KEY]: {}
      });
      const legacy = data[LEGACY_THUMBS_KEY];
      if (!legacy || typeof legacy !== "object") return;

      const meta = { ...(data[THUMB_META_KEY] || {}) };
      const entries = Object.entries(legacy)
        .filter(([, v]) => v && v.dataUrl)
        .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
        .slice(0, MAX_THUMBNAILS);

      const toSet = {};
      for (const [tabId, entry] of entries) {
        toSet[`${THUMB_KEY_PREFIX}${tabId}`] = entry;
        meta[tabId] = entry.ts || Date.now();
      }
      toSet[THUMB_META_KEY] = meta;

      await chrome.storage.local.set(toSet);
      await chrome.storage.local.remove(LEGACY_THUMBS_KEY);
    } catch {
      // ignore migration errors
    }
  });
}

async function cleanupOrphanedThumbnails() {
  return enqueueThumbTask(async () => {
    try {
      const [tabs, metaData] = await Promise.all([
        chrome.tabs.query({}),
        chrome.storage.local.get({ [THUMB_META_KEY]: {} })
      ]);
      const activeTabKeys = new Set(tabs.map((t) => String(t.id)));
      const meta = { ...(metaData[THUMB_META_KEY] || {}) };

      const allKeys =
        typeof chrome.storage.local.getKeys === "function"
          ? await chrome.storage.local.getKeys()
          : Object.keys(await chrome.storage.local.get(null));

      const removeKeys = [];
      for (const key of allKeys) {
        if (!key.startsWith(THUMB_KEY_PREFIX)) continue;
        const tabKey = key.slice(THUMB_KEY_PREFIX.length);
        if (!activeTabKeys.has(tabKey)) {
          removeKeys.push(key);
        }
      }

      let metaChanged = false;
      for (const tabKey of Object.keys(meta)) {
        if (!activeTabKeys.has(tabKey)) {
          delete meta[tabKey];
          metaChanged = true;
        }
      }

      if (metaChanged) {
        await chrome.storage.local.set({ [THUMB_META_KEY]: meta });
      }
      if (removeKeys.length > 0) {
        await chrome.storage.local.remove(removeKeys);
      }
    } catch {
      // ignore cleanup errors
    }
  });
}

async function captureActiveTabThumbnail(windowId) {
  try {
    const allowed = await hasHostPermission();
    if (!allowed) return;

    const data = await chrome.storage.local.get({ tabflowSettings: DEFAULT_SETTINGS });
    const settings = { ...DEFAULT_SETTINGS, ...(data.tabflowSettings || {}) };
    if (settings.enableTabPreview === false) return;

    const query = windowId !== undefined ? { active: true, windowId } : { active: true, lastFocusedWindow: true };
    const [activeTab] = await chrome.tabs.query(query);
    if (!activeTab || !isCapturableUrl(activeTab.url) || activeTab.incognito) return;

    const win = await chrome.windows.get(activeTab.windowId);
    if (!win || win.state === "minimized") return;

    const rawUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId, {
      format: "jpeg",
      quality: 68
    });
    if (!rawUrl) return;

    const compressed = await compressThumbnail(rawUrl, 420);
    const tabKey = String(activeTab.id);
    const now = Date.now();

    await enqueueThumbTask(async () => {
      const metaData = await chrome.storage.local.get({ [THUMB_META_KEY]: {} });
      const meta = { ...(metaData[THUMB_META_KEY] || {}) };
      meta[tabKey] = now;

      const removeKeys = [];
      const entries = Object.entries(meta);
      if (entries.length > MAX_THUMBNAILS) {
        entries.sort((a, b) => (b[1] || 0) - (a[1] || 0));
        const kept = {};
        for (const [k, ts] of entries.slice(0, MAX_THUMBNAILS)) {
          kept[k] = ts;
        }
        for (const [k] of entries.slice(MAX_THUMBNAILS)) {
          removeKeys.push(`${THUMB_KEY_PREFIX}${k}`);
        }
        await chrome.storage.local.set({
          [`${THUMB_KEY_PREFIX}${tabKey}`]: {
            dataUrl: compressed,
            url: activeTab.url,
            ts: now
          },
          [THUMB_META_KEY]: kept
        });
        if (removeKeys.length > 0) {
          await chrome.storage.local.remove(removeKeys);
        }
      } else {
        await chrome.storage.local.set({
          [`${THUMB_KEY_PREFIX}${tabKey}`]: {
            dataUrl: compressed,
            url: activeTab.url,
            ts: now
          },
          [THUMB_META_KEY]: meta
        });
      }
    });
  } catch (err) {
    console.warn("TabFlow thumbnail capture skipped:", err?.message || err);
  }
}

function scheduleThumbnailCapture(windowId, delay = 400) {
  const timerKey = windowId !== undefined ? windowId : "focused";
  const prevTimer = captureTimers.get(timerKey);
  if (prevTimer) clearTimeout(prevTimer);
  const nextTimer = setTimeout(() => {
    captureTimers.delete(timerKey);
    captureActiveTabThumbnail(windowId);
  }, delay);
  captureTimers.set(timerKey, nextTimer);
}

async function removeTabThumbnail(tabId) {
  const tabKey = String(tabId);
  return enqueueThumbTask(async () => {
    try {
      const metaData = await chrome.storage.local.get({ [THUMB_META_KEY]: {} });
      const meta = { ...(metaData[THUMB_META_KEY] || {}) };
      if (tabKey in meta) {
        delete meta[tabKey];
        await chrome.storage.local.set({ [THUMB_META_KEY]: meta });
      }
      await chrome.storage.local.remove(`${THUMB_KEY_PREFIX}${tabKey}`);
    } catch {
      // ignore
    }
  });
}

async function updateBadge() {
  try {
    const tabs = await chrome.tabs.query({});
    const count = tabs.length;
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
    await chrome.action.setBadgeBackgroundColor({
      color: count >= 40 ? "#D97706" : "#228B5E"
    });
  } catch (err) {
    console.error("TabFlow badge update failed:", err);
  }
}

function isWhitelisted(urlStr, whitelist) {
  if (!whitelist || whitelist.length === 0) return false;
  const host = extractHostname(urlStr);
  if (!host) return false;
  return whitelist.some((pattern) => {
    const p = pattern.trim().toLowerCase().replace(/^www\./, "");
    return p && (host === p || host.endsWith("." + p));
  });
}

async function runAutoDiscard() {
  try {
    const data = await chrome.storage.local.get({ tabflowSettings: DEFAULT_SETTINGS });
    const settings = { ...DEFAULT_SETTINGS, ...(data.tabflowSettings || {}) };
    const minutes = Number(settings.autoDiscardMinutes) || 0;
    if (minutes <= 0) return;

    const cutoff = Date.now() - minutes * 60 * 1000;
    const tabs = await chrome.tabs.query({
      active: false,
      pinned: false,
      audible: false,
      discarded: false
    });

    const targets = tabs.filter(
      (tab) =>
        tab.autoDiscardable !== false &&
        isDiscardableUrl(tab.url) &&
        tab.lastAccessed &&
        tab.lastAccessed < cutoff &&
        !isWhitelisted(tab.url, settings.discardWhitelist)
    );

    await Promise.allSettled(targets.map((tab) => chrome.tabs.discard(tab.id)));
  } catch (err) {
    console.error("TabFlow auto-discard failed:", err);
  }
}

async function syncAutoDiscardAlarm(minutesOverride) {
  try {
    let minutes = minutesOverride;
    if (minutes === undefined) {
      const data = await chrome.storage.local.get({ tabflowSettings: DEFAULT_SETTINGS });
      const settings = { ...DEFAULT_SETTINGS, ...(data.tabflowSettings || {}) };
      minutes = Number(settings.autoDiscardMinutes) || 0;
    } else {
      minutes = Number(minutes) || 0;
    }

    if (minutes <= 0) {
      await chrome.alarms.clear(ALARM_NAME);
      return;
    }

    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing) {
      chrome.alarms.create(ALARM_NAME, { periodInMinutes: 5 });
    }
  } catch (err) {
    console.error("TabFlow alarm setup failed:", err);
  }
}

async function initBackgroundTasks() {
  updateBadge();
  await syncAutoDiscardAlarm();
  await migrateLegacyThumbnails();
  await cleanupOrphanedThumbnails();
  scheduleThumbnailCapture(undefined, 300);
}

chrome.runtime.onInstalled.addListener(() => {
  initBackgroundTasks();
});

chrome.runtime.onStartup.addListener(() => {
  initBackgroundTasks();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.tabflowSettings) return;
  const oldMin = Number(changes.tabflowSettings.oldValue?.autoDiscardMinutes) || 0;
  const newMin = Number(changes.tabflowSettings.newValue?.autoDiscardMinutes) || 0;
  if (oldMin !== newMin) {
    syncAutoDiscardAlarm(newMin);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "tabflow:capture-now") {
    captureActiveTabThumbnail(msg.windowId).finally(() => sendResponse({ ok: true }));
    return true;
  }
});

if (chrome.permissions && chrome.permissions.onAdded) {
  chrome.permissions.onAdded.addListener(() => {
    scheduleThumbnailCapture(undefined, 200);
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runAutoDiscard();
  }
});

chrome.tabs.onCreated.addListener(updateBadge);
chrome.tabs.onRemoved.addListener((tabId) => {
  updateBadge();
  removeTabThumbnail(tabId);
});
chrome.tabs.onActivated.addListener((activeInfo) => {
  scheduleThumbnailCapture(activeInfo.windowId, 350);
});
chrome.tabs.onAttached.addListener(updateBadge);
chrome.tabs.onDetached.addListener(updateBadge);
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    updateBadge();
    if (tab && tab.active) {
      scheduleThumbnailCapture(tab.windowId, 450);
    }
  }
});
