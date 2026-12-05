import test from "node:test";
import assert from "node:assert/strict";
import {
  extractHostname,
  extractDomain,
  formatDisplayUrl,
  normalizeUrlForDedupe,
  getDuplicateGroupsFromTabs,
  getDateBucket,
  getStatusBucket,
  normalizeSnapshotTabOrder,
  isSafeSnapshotUrl,
  validateAndNormalizeImportedSnapshot
} from "../modules/shared.js";

test("extractHostname 与 extractDomain 正确提取并合并子域名", () => {
  assert.equal(extractHostname("https://www.GitHub.com/user/repo"), "github.com");
  assert.equal(extractHostname("not-a-url"), "");

  assert.equal(extractDomain("https://docs.github.com/en", false), "docs.github.com");
  assert.equal(extractDomain("https://docs.github.com/en", true), "github.com");
  assert.equal(extractDomain("https://news.bbc.co.uk/world", true), "bbc.co.uk");
  assert.equal(extractDomain("https://a.b.com.cn/path", true), "b.com.cn");
  assert.equal(extractDomain("chrome://extensions/"), "chrome://extensions");
  assert.equal(extractDomain("invalid"), "其他页面");
});

test("formatDisplayUrl 去掉协议与 www 前缀并保留路径参数", () => {
  assert.equal(formatDisplayUrl("https://www.example.com/"), "example.com");
  assert.equal(formatDisplayUrl("https://www.example.com/a/b?x=1"), "example.com/a/b?x=1");
  assert.equal(formatDisplayUrl("chrome://settings"), "chrome://settings");
});

test("normalizeUrlForDedupe 去除 hash 并按开关过滤排序追踪参数", () => {
  const raw = "https://example.com/page?b=2&utm_source=x&a=1&fbclid=123#top";
  assert.equal(normalizeUrlForDedupe(raw, true), "https://example.com/page?a=1&b=2");
  assert.equal(
    normalizeUrlForDedupe(raw, false),
    "https://example.com/page?b=2&utm_source=x&a=1&fbclid=123"
  );
});

test("getDuplicateGroupsFromTabs 优先保留固定/活跃/最近访问标签且绝不关闭固定标签", () => {
  const tabs = [
    { id: 1, url: "https://example.com/?utm_source=a", pinned: false, active: false, lastAccessed: 100 },
    { id: 2, url: "https://example.com/#sec", pinned: false, active: true, lastAccessed: 50 },
    { id: 3, url: "https://pinned.dev/", pinned: true, active: false, lastAccessed: 10 },
    { id: 4, url: "https://pinned.dev/", pinned: true, active: false, lastAccessed: 20 }
  ];
  const res = getDuplicateGroupsFromTabs(tabs, { stripTrackingParams: true });
  assert.equal(res.groups.length, 1);
  assert.equal(res.groups[0].keepTab.id, 2);
  assert.deepEqual([...res.dupeIds], [1]);
  assert.equal(res.dupeIds.has(3), false);
  assert.equal(res.dupeIds.has(4), false);
});

test("getDateBucket 与 getStatusBucket 正确分桶", () => {
  const now = new Date(2026, 5, 15, 14, 0, 0).getTime();
  assert.equal(getDateBucket(now - 10 * 60 * 1000, now).key, "recent1h");
  assert.equal(getDateBucket(now - 3 * 3600 * 1000, now).key, "today");
  assert.equal(getDateBucket(now - 24 * 3600 * 1000, now).key, "yesterday");
  assert.equal(getDateBucket(now - 4 * 24 * 3600 * 1000, now).key, "week");
  assert.equal(getDateBucket(now - 10 * 24 * 3600 * 1000, now).key, "older");

  assert.equal(getStatusBucket({ audible: true, pinned: true }).key, "audible");
  assert.equal(getStatusBucket({ audible: false, pinned: true, discarded: true }).key, "pinned");
  assert.equal(getStatusBucket({ audible: false, pinned: false, discarded: true }).key, "discarded");
  assert.equal(getStatusBucket({ audible: false, pinned: false, discarded: false }).key, "active");
});

test("normalizeSnapshotTabOrder 将固定标签前置并保持各自相对顺序", () => {
  const snap = {
    tabs: [
      { title: "N1", pinned: false },
      { title: "P1", pinned: true },
      { title: "N2", pinned: false },
      { title: "P2", pinned: true }
    ]
  };
  normalizeSnapshotTabOrder(snap);
  assert.deepEqual(
    snap.tabs.map((t) => t.title),
    ["P1", "P2", "N1", "N2"]
  );
});

test("isSafeSnapshotUrl 与 validateAndNormalizeImportedSnapshot 过滤危险协议并规范化结构", () => {
  assert.equal(isSafeSnapshotUrl("https://github.com"), true);
  assert.equal(isSafeSnapshotUrl("javascript:alert(1)"), false);
  assert.equal(isSafeSnapshotUrl("data:text/html,hi"), false);

  assert.equal(validateAndNormalizeImportedSnapshot(null), null);
  assert.equal(
    validateAndNormalizeImportedSnapshot({
      name: "bad",
      tabs: [{ url: "javascript:alert(1)" }]
    }),
    null
  );

  const normalized = validateAndNormalizeImportedSnapshot({
    name: "  这是一个超长的工作区名称超过十五个字  ",
    groups: {
      g1: { title: "12345678901234567890123", color: "purple", collapsed: 1 }
    },
    tabs: [
      { url: "javascript:void(0)", title: "xss" },
      { url: " https://github.com/ ", title: "", pinned: 1, groupKey: "g1" }
    ]
  });
  assert.ok(normalized);
  assert.equal(normalized.name.length, 15);
  assert.equal(normalized.tabs.length, 1);
  assert.equal(normalized.tabs[0].url, "https://github.com/");
  assert.equal(normalized.tabs[0].pinned, true);
  assert.equal(normalized.groups.g1.title.length, 20);
  assert.equal(normalized.groups.g1.collapsed, true);
});
