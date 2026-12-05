import {
  DEFAULT_SETTINGS,
  THUMB_KEY_PREFIX,
  THUMB_META_KEY,
  LEGACY_THUMBS_KEY,
  state
} from "./state.js";
import { setStatus } from "./utils.js";

export async function loadSettings() {
  const data = await chrome.storage.local.get({ tabflowSettings: DEFAULT_SETTINGS });
  const saved = data.tabflowSettings || {};
  state.settings = { ...DEFAULT_SETTINGS, ...saved };
  if (!saved.groupBy && saved.groupByDomain) {
    state.settings.groupBy = "domain";
  }
}

export async function loadSnapshots() {
  const data = await chrome.storage.local.get({ tabflowSnapshots: [] });
  state.snapshots = data.tabflowSnapshots || [];
}

export async function hasTabPreviewPermission() {
  try {
    return await chrome.permissions.contains({ origins: ["<all_urls>"] });
  } catch {
    return false;
  }
}

export async function requestTabPreviewPermission() {
  try {
    const granted = await chrome.permissions.request({ origins: ["<all_urls>"] });
    state.hasTabPreviewPermission = Boolean(granted);
    if (granted) {
      chrome.runtime.sendMessage({ type: "tabflow:capture-now", windowId: state.currentWindowId }).catch(() => {});
    }
    return Boolean(granted);
  } catch {
    return false;
  }
}

export async function loadThumbnails() {
  const metaData = await chrome.storage.local.get({
    [THUMB_META_KEY]: {},
    [LEGACY_THUMBS_KEY]: null
  });
  const meta = metaData[THUMB_META_KEY] || {};
  const legacy = metaData[LEGACY_THUMBS_KEY];
  const nextThumbs = {};
  if (legacy && typeof legacy === "object") {
    Object.assign(nextThumbs, legacy);
  }
  const thumbKeys = Object.keys(meta).map((id) => `${THUMB_KEY_PREFIX}${id}`);
  if (thumbKeys.length > 0) {
    const items = await chrome.storage.local.get(thumbKeys);
    for (const [k, v] of Object.entries(items)) {
      if (k.startsWith(THUMB_KEY_PREFIX) && v && v.dataUrl) {
        nextThumbs[k.slice(THUMB_KEY_PREFIX.length)] = v;
      }
    }
  }
  state.thumbnails = nextThumbs;
}

export function handleThumbnailStorageChange(changes) {
  const changedIds = new Set();
  if (changes[LEGACY_THUMBS_KEY] && changes[LEGACY_THUMBS_KEY].newValue) {
    Object.assign(state.thumbnails, changes[LEGACY_THUMBS_KEY].newValue);
    for (const id of Object.keys(changes[LEGACY_THUMBS_KEY].newValue)) {
      changedIds.add(id);
    }
  }
  for (const [k, change] of Object.entries(changes)) {
    if (!k.startsWith(THUMB_KEY_PREFIX)) continue;
    const tabId = k.slice(THUMB_KEY_PREFIX.length);
    if (change.newValue && change.newValue.dataUrl) {
      state.thumbnails[tabId] = change.newValue;
    } else {
      delete state.thumbnails[tabId];
    }
    changedIds.add(tabId);
  }
  return [...changedIds];
}


export async function persistSettings(statusText) {
  await chrome.storage.local.set({ tabflowSettings: state.settings });
  if (statusText) setStatus(statusText);
}

