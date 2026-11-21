// TabFlow Background Service Worker
const ALARM_NAME = "tabflow-auto-discard";
const DEFAULT_SETTINGS = {
  autoDiscardMinutes: 0, // 0 = disabled
  discardWhitelist: [],
  stripTrackingParams: true,
  mergeSubdomains: false
};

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

function getHostname(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function isWhitelisted(urlStr, whitelist) {
  if (!whitelist || whitelist.length === 0) return false;
  const host = getHostname(urlStr);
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

    for (const tab of tabs) {
      if (!tab.url || tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://")) {
        continue;
      }
      if (tab.lastAccessed && tab.lastAccessed < cutoff && !isWhitelisted(tab.url, settings.discardWhitelist)) {
        try {
          await chrome.tabs.discard(tab.id);
        } catch {
          // Ignore tabs that cannot be discarded
        }
      }
    }
  } catch (err) {
    console.error("TabFlow auto-discard failed:", err);
  }
}

async function ensureAlarm() {
  try {
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing) {
      chrome.alarms.create(ALARM_NAME, { periodInMinutes: 5 });
    }
  } catch (err) {
    console.error("TabFlow alarm setup failed:", err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  updateBadge();
  ensureAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
  ensureAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runAutoDiscard();
  }
});

chrome.tabs.onCreated.addListener(updateBadge);
chrome.tabs.onRemoved.addListener(updateBadge);
chrome.tabs.onAttached.addListener(updateBadge);
chrome.tabs.onDetached.addListener(updateBadge);
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    updateBadge();
  }
});
