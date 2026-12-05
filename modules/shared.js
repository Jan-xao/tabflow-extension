// 前后台共享的纯常量与无 DOM 依赖工具函数

export const THUMB_KEY_PREFIX = "tabflowThumb_";
export const THUMB_META_KEY = "tabflowThumbMeta";
export const LEGACY_THUMBS_KEY = "tabflowThumbnails";
export const MAX_THUMBNAILS = 36;

export const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "spm",
  "ref",
  "from"
]);

export const TWO_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.cn",
  "net.cn",
  "org.cn",
  "gov.cn",
  "co.jp",
  "ne.jp",
  "or.jp",
  "com.hk",
  "com.tw",
  "com.au"
]);

export const DEFAULT_SETTINGS = {
  autoDiscardMinutes: 0,
  discardWhitelist: [],
  stripTrackingParams: true,
  mergeSubdomains: false,
  layoutMode: "card",
  groupBy: "none",
  enableAnimations: true,
  enableTabPreview: true,
  showCardThumbnails: true,
  themeMode: "auto",
  themePalette: "mono"
};

export function extractHostname(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function extractDomain(urlStr, mergeSubdomains = false) {
  try {
    const u = new URL(urlStr);
    if (u.protocol === "chrome:" || u.protocol === "chrome-extension:") {
      return u.protocol.replace(":", "") + "://" + (u.hostname || "系统页面");
    }
    const host = u.hostname.replace(/^www\./, "") || "其他页面";
    if (!mergeSubdomains) return host;
    const parts = host.split(".");
    if (parts.length <= 2) return host;
    const lastTwo = parts.slice(-2).join(".");
    if (TWO_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  } catch {
    return "其他页面";
  }
}

export function formatDisplayUrl(urlStr) {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    if (u.protocol === "chrome:" || u.protocol === "chrome-extension:") {
      return urlStr;
    }
    const host = u.hostname.replace(/^www\./, "");
    const path = (u.pathname === "/" ? "" : u.pathname) + u.search;
    return host + path;
  } catch {
    return urlStr;
  }
}

export function normalizeUrlForDedupe(urlStr, stripTrackingParams = true) {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    u.hash = "";
    if (stripTrackingParams) {
      for (const key of [...u.searchParams.keys()]) {
        if (TRACKING_PARAMS.has(key.toLowerCase())) {
          u.searchParams.delete(key);
        }
      }
      u.searchParams.sort();
    }
    return u.toString();
  } catch {
    return urlStr.split("#")[0];
  }
}

export function getDuplicateGroupsFromTabs(
  tabs,
  { stripTrackingParams = true, mergeSubdomains = false } = {}
) {
  const buckets = new Map();
  for (const t of tabs) {
    const key = normalizeUrlForDedupe(t.url, stripTrackingParams);
    if (!key) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }

  const groups = [];
  const keepIds = new Set();
  const dupeIds = new Set();

  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });
    const keepTab = sorted[0];
    const dupeTabs = sorted.slice(1).filter((t) => !t.pinned);
    if (dupeTabs.length === 0) continue;

    keepIds.add(keepTab.id);
    for (const d of dupeTabs) dupeIds.add(d.id);

    groups.push({
      key,
      title: keepTab.title || formatDisplayUrl(keepTab.url),
      url: keepTab.url,
      domain: extractDomain(keepTab.url, mergeSubdomains),
      favIconUrl: sorted.find((t) => t.favIconUrl && t.favIconUrl.startsWith("http"))?.favIconUrl || null,
      keepTab,
      dupeTabs,
      allTabs: [keepTab, ...dupeTabs]
    });
  }

  return { groups, keepIds, dupeIds };
}

export function getDateBucket(ts, nowMs = Date.now()) {
  if (!ts) return { key: "older", label: "更早" };
  const now = new Date(nowMs);
  const diff = now.getTime() - ts;
  if (diff < 3600 * 1000) return { key: "recent1h", label: "1 小时内" };
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return { key: "today", label: "今天" };
  const startOfYesterday = startOfToday - 24 * 3600 * 1000;
  if (ts >= startOfYesterday) return { key: "yesterday", label: "昨天" };
  if (diff < 7 * 24 * 3600 * 1000) return { key: "week", label: "近 7 天" };
  return { key: "older", label: "更早" };
}

export function getStatusBucket(tab) {
  if (tab.audible) return { key: "audible", label: "播放中" };
  if (tab.pinned) return { key: "pinned", label: "已固定" };
  if (tab.discarded) return { key: "discarded", label: "已休眠" };
  return { key: "active", label: "活跃" };
}

export function normalizeSnapshotTabOrder(snap) {
  const pinned = snap.tabs.filter((t) => t.pinned);
  const normal = snap.tabs.filter((t) => !t.pinned);
  snap.tabs = [...pinned, ...normal];
}

export function isSafeSnapshotUrl(urlStr) {
  if (typeof urlStr !== "string") return false;
  try {
    const parsed = new URL(urlStr.trim());
    return ["http:", "https:", "file:", "chrome-extension:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function validateAndNormalizeImportedSnapshot(item) {
  if (!item || typeof item !== "object") return null;
  const rawName = typeof item.name === "string" ? item.name.trim().slice(0, 15) : "";
  if (!rawName || !Array.isArray(item.tabs)) return null;

  const validTabs = [];
  for (const t of item.tabs) {
    if (!t || !isSafeSnapshotUrl(t.url)) continue;
    validTabs.push({
      title: typeof t.title === "string" && t.title.trim() ? t.title : t.url,
      url: t.url.trim(),
      pinned: Boolean(t.pinned),
      groupKey: typeof t.groupKey === "string" && t.groupKey ? t.groupKey : null
    });
  }
  if (validTabs.length === 0) return null;

  const validGroups = {};
  if (item.groups && typeof item.groups === "object" && !Array.isArray(item.groups)) {
    for (const [key, g] of Object.entries(item.groups)) {
      if (!g || typeof g !== "object") continue;
      validGroups[key] = {
        title: typeof g.title === "string" ? g.title.slice(0, 20) : "",
        color: typeof g.color === "string" ? g.color : "blue",
        collapsed: Boolean(g.collapsed)
      };
    }
  }

  return {
    id: typeof item.id === "string" && item.id ? item.id : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: rawName,
    createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    groups: validGroups,
    tabs: validTabs
  };
}
