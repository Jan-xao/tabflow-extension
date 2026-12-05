import {
  FALLBACK_ICON,
  GROUP_COLORS,
  state,
  contentList,
  appActions
} from "./state.js";
import {
  formatRelativeTime,
  getDomain,
  getDuplicateIds,
  switchToTab,
  closeTabsByIds,
  setStatus
} from "./utils.js";
import {
  getAutoGroupCandidates,
  moveGroupAfterExistingGroups
} from "./groups-view.js";

const expandedOverviewDomains = new Set();
const expandedAgeBuckets = new Set();
let expandedHealthKey = null;
let oldCleanupExpanded = false;

async function discardTabsInline(tabIds) {
  let ok = 0;
  for (const id of tabIds) {
    try {
      await chrome.tabs.discard(id);
      ok++;
    } catch (_) {
      // ignore tabs that cannot be discarded
    }
  }
  if (ok > 0) {
    setStatus(`已休眠 ${ok} 个后台标签页，释放内存`);
  } else {
    setStatus("当前没有可休眠的标签页");
  }
  await appActions.loadTabs();
}

/** 创建分组行悬停时的批量关闭按钮（多标签时需二次确认） */
function createBatchCloseButton(tabs, label, expandedSet, expandedKey) {
  const count = tabs.length;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "bar-action-icon is-danger";
  btn.title = `关闭全部 ${count} 个「${label}」标签`;
  btn.textContent = "关闭";
  let confirmClose = false;
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (count > 1 && !confirmClose) {
      confirmClose = true;
      btn.textContent = "确认?";
      btn.classList.add("is-confirming");
      return;
    }
    expandedSet.delete(expandedKey);
    await closeTabsByIds(tabs, `已关闭 ${count} 个「${label}」标签页`);
  });
  return btn;
}

function buildInlineTabPreviewRow(tab) {
  const item = document.createElement("div");
  item.className = "viz-preview-row";

  const fav = document.createElement("img");
  fav.className = "tab-favicon";
  fav.src = tab.favIconUrl && tab.favIconUrl.startsWith("http") ? tab.favIconUrl : FALLBACK_ICON;
  fav.addEventListener("error", () => {
    fav.src = FALLBACK_ICON;
  });

  const title = document.createElement("span");
  title.className = "viz-preview-title";
  title.textContent = tab.title || tab.url || "无标题标签页";
  title.title = `${tab.title || ""}\n${tab.url || ""}`;

  item.addEventListener("click", (e) => {
    e.stopPropagation();
    switchToTab(tab);
  });

  item.append(fav, title);

  if (tab.discarded) {
    const badge = document.createElement("span");
    badge.className = "viz-preview-badge";
    badge.textContent = "休眠";
    item.appendChild(badge);
  } else if (tab.lastAccessed) {
    const timeBadge = document.createElement("span");
    timeBadge.className = "viz-preview-badge";
    timeBadge.textContent = formatRelativeTime(tab.lastAccessed);
    item.appendChild(timeBadge);
  }

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "viz-preview-close";
  closeBtn.textContent = "×";
  closeBtn.title = "关闭此标签页";
  closeBtn.setAttribute("aria-label", "关闭此标签页");
  closeBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await closeTabsByIds([tab], `已关闭「${(tab.title || "标签页").slice(0, 14)}」`);
  });
  item.appendChild(closeBtn);

  return item;
}

export function renderOverviewView() {
  const tabs = state.tabs;
  if (tabs.length === 0) {
    contentList.innerHTML = '<div class="empty-state">当前没有打开的标签页</div>';
    return;
  }

  const total = tabs.length;
  const dupeIdSet = new Set(getDuplicateIds(tabs));
  const dupeTabs = tabs.filter((t) => dupeIdSet.has(t.id));
  const dupeCount = dupeTabs.length;
  const nowTs = Date.now();
  const sortByRecent = (a, b) => (b.lastAccessed || nowTs) - (a.lastAccessed || nowTs);
  const discardedTabs = tabs.filter((t) => t.discarded).sort(sortByRecent);
  const activeTabs = tabs.filter((t) => !t.discarded).sort(sortByRecent);
  const discardedCount = discardedTabs.length;
  const activeNonDiscarded = activeTabs.length;
  const pinnedCount = tabs.filter((t) => t.pinned).length;
  const audibleCount = tabs.filter((t) => t.audible).length;
  const discardableTabs = tabs.filter((t) => !t.active && !t.pinned && !t.audible && !t.discarded);
  const discardableCount = discardableTabs.length;
  const groupedCount = tabs.filter((t) => !t.pinned && t.groupId && t.groupId !== -1).length;
  const ungroupedCount = tabs.filter((t) => !t.pinned && (!t.groupId || t.groupId === -1)).length;

  const wrap = document.createElement("div");
  wrap.className = "overview-wrap";

  // Card 1: Status & Memory Donut Chart
  const healthCard = document.createElement("div");
  healthCard.className = "viz-card";

  const hHeader = document.createElement("div");
  hHeader.className = "viz-card-header";
  const hTitle = document.createElement("span");
  hTitle.className = "viz-card-title";
  hTitle.textContent = "状态与内存";
  const hSub = document.createElement("span");
  hSub.className = "viz-card-sub";
  const memSavedPct = Math.round((discardedCount / total) * 100);
  hSub.textContent = `已休眠省内存 ${memSavedPct}%`;
  hHeader.append(hTitle, hSub);

  const donutLayout = document.createElement("div");
  donutLayout.className = "donut-layout";

  const svgWrap = document.createElement("div");
  svgWrap.className = "donut-svg-wrap";

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("width", "92");
  svg.setAttribute("height", "92");

  const r = 38;
  const circ = 2 * Math.PI * r;
  const segments = [
    { val: activeNonDiscarded, color: "var(--accent)" },
    { val: discardedCount, color: "#64748b" }
  ];

  let offset = 0;
  for (const seg of segments) {
    if (seg.val <= 0) continue;
    const circle = document.createElementNS(svgNS, "circle");
    const len = (seg.val / total) * circ;
    circle.setAttribute("cx", "50");
    circle.setAttribute("cy", "50");
    circle.setAttribute("r", String(r));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", seg.color);
    circle.setAttribute("stroke-width", "12");
    circle.setAttribute("stroke-dasharray", `${len} ${circ - len}`);
    circle.setAttribute("stroke-dashoffset", String(-offset));
    circle.setAttribute("transform", "rotate(-90 50 50)");
    svg.appendChild(circle);
    offset += len;
  }

  const centerDiv = document.createElement("div");
  centerDiv.className = "donut-center";
  centerDiv.innerHTML = `<span class="donut-total">${total}</span><span class="donut-label">总标签</span>`;

  svgWrap.append(svg, centerDiv);

  const legend = document.createElement("div");
  legend.className = "donut-legend";
  const legendItems = [
    { key: "active", label: "活跃中", val: activeNonDiscarded, pct: Math.round((activeNonDiscarded / total) * 100), color: "var(--accent)", tabs: activeTabs },
    { key: "discarded", label: "已休眠", val: discardedCount, pct: memSavedPct, color: "#64748b", tabs: discardedTabs }
  ];
  if (expandedHealthKey && !legendItems.some((item) => item.key === expandedHealthKey && item.val > 0)) {
    expandedHealthKey = null;
  }

  for (const item of legendItems) {
    const isExpanded = item.val > 0 && expandedHealthKey === item.key;
    const row = document.createElement("button");
    row.type = "button";
    row.className = `legend-row${item.val > 0 ? " legend-row-btn" : ""}${isExpanded ? " is-expanded" : ""}`;
    row.disabled = item.val === 0;
    row.title = item.val === 0 ? `暂无${item.label}标签` : isExpanded ? `点击收起${item.label}标签` : `点击展开${item.label}标签 (${item.val} 个)`;
    const chevronHtml = item.val > 0 ? `<span class="legend-chevron">${isExpanded ? "▾" : "▸"}</span>` : "";
    row.innerHTML = `<span class="legend-left"><span class="legend-dot" style="background:${item.color}"></span>${item.label}</span><span class="legend-val">${item.val} <span class="legend-pct">(${item.pct}%)</span>${chevronHtml}</span>`;
    if (item.val > 0) {
      row.addEventListener("click", () => {
        expandedHealthKey = isExpanded ? null : item.key;
        renderOverviewView();
      });
    }
    legend.appendChild(row);
  }

  const nonZeroPills = [];
  if (pinnedCount > 0) {
    nonZeroPills.push({
      text: `已固定 ${pinnedCount}`,
      title: "点击查看已固定标签",
      onClick: () => {
        state.statusFilter = "pinned";
        appActions.updateStateLegendCounts();
        appActions.switchView("tabs");
        appActions.applyFilter();
      }
    });
  }
  if (audibleCount > 0) {
    nonZeroPills.push({
      text: `播放中 ${audibleCount}`,
      title: "点击查看播放中标签",
      onClick: () => {
        state.statusFilter = "audible";
        appActions.updateStateLegendCounts();
        appActions.switchView("tabs");
        appActions.applyFilter();
      }
    });
  }
  if (dupeCount > 0) {
    nonZeroPills.push({
      text: `可去重 ${dupeCount}`,
      title: "点击在当前页一键清理重复标签",
      isWarn: true,
      onClick: async () => {
        await closeTabsByIds(dupeTabs, `已清理 ${dupeCount} 个重复标签页`);
      }
    });
  }

  if (nonZeroPills.length > 0) {
    const metaPills = document.createElement("div");
    metaPills.className = "viz-meta-pills";
    for (const p of nonZeroPills) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = `viz-meta-pill${p.isWarn ? " is-warn" : ""}`;
      pill.textContent = p.text;
      pill.title = p.title;
      pill.addEventListener("click", p.onClick);
      metaPills.appendChild(pill);
    }
    legend.appendChild(metaPills);
  }

  donutLayout.append(svgWrap, legend);
  healthCard.append(hHeader, donutLayout);

  const expandedHealthItem = legendItems.find((item) => item.key === expandedHealthKey && item.val > 0);
  if (expandedHealthItem) {
    const subList = document.createElement("div");
    subList.className = "viz-inline-list";
    for (const ht of expandedHealthItem.tabs) {
      subList.appendChild(buildInlineTabPreviewRow(ht));
    }
    healthCard.appendChild(subList);
  }

  if (discardableCount > 0 || dupeCount > 0) {
    const vizActions = document.createElement("div");
    vizActions.className = "viz-actions";

    if (discardableCount > 0) {
      const sleepBtn = document.createElement("button");
      sleepBtn.type = "button";
      sleepBtn.className = "mini-action-btn primary-outline";
      sleepBtn.textContent = `一键休眠 (${discardableCount})`;
      sleepBtn.title = "直接休眠可省内存的后台标签页，无需离开当前页";
      sleepBtn.addEventListener("click", () => discardTabsInline(discardableTabs.map((t) => t.id)));
      vizActions.appendChild(sleepBtn);
    }

    if (dupeCount > 0) {
      const cleanDupeBtn = document.createElement("button");
      cleanDupeBtn.type = "button";
      cleanDupeBtn.className = "mini-action-btn";
      cleanDupeBtn.textContent = `一键去重 (${dupeCount})`;
      cleanDupeBtn.title = "直接关闭重复标签页";
      cleanDupeBtn.addEventListener("click", async () => {
        await closeTabsByIds(dupeTabs, `已清理 ${dupeCount} 个重复标签页`);
      });
      vizActions.appendChild(cleanDupeBtn);
    }

    if (discardableCount > 0) {
      const inspectSleepBtn = document.createElement("button");
      inspectSleepBtn.type = "button";
      inspectSleepBtn.className = "viz-text-link viz-text-link-right";
      inspectSleepBtn.textContent = "手动挑选 ›";
      inspectSleepBtn.title = "切换到标签页列表勾选要休眠的标签";
      inspectSleepBtn.addEventListener("click", () => document.getElementById("discardBtn").click());
      vizActions.appendChild(inspectSleepBtn);
    }

    healthCard.appendChild(vizActions);
  }

  wrap.appendChild(healthCard);

  // Card 2: Top 6 Domains Bar Chart (inline expand + hover quick actions)
  const domainMap = new Map();
  for (const t of tabs) {
    const d = getDomain(t.url);
    if (!domainMap.has(d)) domainMap.set(d, { count: 0, favIconUrl: null, tabs: [] });
    const entry = domainMap.get(d);
    entry.count++;
    entry.tabs.push(t);
    if (!entry.favIconUrl && t.favIconUrl && t.favIconUrl.startsWith("http")) {
      entry.favIconUrl = t.favIconUrl;
    }
  }
  const topDomains = [...domainMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6);
  const maxDomainCount = topDomains[0] ? topDomains[0][1].count : 1;

  const domainCard = document.createElement("div");
  domainCard.className = "viz-card";
  domainCard.innerHTML = `<div class="viz-card-header"><span class="viz-card-title">Top 域名占用</span><span class="viz-card-sub">点击展开 · 悬停快捷操作</span></div>`;

  const domainList = document.createElement("div");
  domainList.className = "bar-list";
  for (const [domain, info] of topDomains) {
    const isExpanded = expandedOverviewDomains.has(domain);
    const domainWrap = document.createElement("div");
    domainWrap.className = `viz-domain-block${isExpanded ? " is-expanded" : ""}`;

    const row = document.createElement("div");
    row.className = "bar-row bar-row-interactive";
    row.title = isExpanded ? `点击收起「${domain}」` : `点击展开「${domain}」(${info.count} 个标签)`;

    const labelWrap = document.createElement("div");
    labelWrap.className = "bar-label-wrap";

    const fav = document.createElement("img");
    fav.className = "bar-favicon";
    fav.src = info.favIconUrl || FALLBACK_ICON;
    fav.addEventListener("error", () => {
      fav.src = FALLBACK_ICON;
    });

    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = domain;

    labelWrap.append(fav, label);

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.width = `${(info.count / maxDomainCount) * 100}%`;
    track.appendChild(fill);

    const rightSlot = document.createElement("div");
    rightSlot.className = "bar-right-slot";

    const pct = Math.round((info.count / total) * 100);
    const cnt = document.createElement("span");
    cnt.className = "bar-count";
    cnt.textContent = `${info.count} · ${pct}%`;

    const quickActions = document.createElement("div");
    quickActions.className = "bar-hover-actions";

    const curWinUnpinnedIds = info.tabs
      .filter((t) => t.windowId === state.currentWindowId && !t.pinned)
      .map((t) => t.id);

    if (curWinUnpinnedIds.length > 0) {
      const groupBtn = document.createElement("button");
      groupBtn.type = "button";
      groupBtn.className = "bar-action-icon";
      groupBtn.title = `将当前窗口 ${curWinUnpinnedIds.length} 个「${domain}」标签建组`;
      groupBtn.textContent = "+组";
      groupBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await appActions.createNativeGroupWithTabs(
          curWinUnpinnedIds,
          domain.split(".")[0],
          appActions.getNextGroupColor()
        );
        setStatus(`已为 ${curWinUnpinnedIds.length} 个「${domain}」标签创建分组`);
      });
      quickActions.appendChild(groupBtn);
    }

    const closeAllBtn = createBatchCloseButton(info.tabs, domain, expandedOverviewDomains, domain);
    quickActions.appendChild(closeAllBtn);

    rightSlot.append(cnt, quickActions);
    row.append(labelWrap, track, rightSlot);
    row.addEventListener("click", () => {
      if (expandedOverviewDomains.has(domain)) {
        expandedOverviewDomains.delete(domain);
      } else {
        expandedOverviewDomains.add(domain);
      }
      renderOverviewView();
    });
    domainWrap.appendChild(row);

    if (isExpanded) {
      const subList = document.createElement("div");
      subList.className = "viz-inline-list";
      for (const dt of info.tabs) {
        subList.appendChild(buildInlineTabPreviewRow(dt));
      }
      domainWrap.appendChild(subList);
    }

    domainList.appendChild(domainWrap);
  }
  domainCard.appendChild(domainList);
  wrap.appendChild(domainCard);

  // Card 3: Activity Time Distribution (precise bucket focus + real inline cleanup)
  const nowDate = new Date();
  const now = nowDate.getTime();
  const hourMs = 3600 * 1000;
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const threeDaysAgo = now - 3 * 24 * hourMs;

  const within1hTabs = [];
  const todayRestTabs = [];
  const within3dTabs = [];
  const olderTabs = [];
  const oldCleanable = [];

  for (const t of tabs) {
    const ts = t.lastAccessed || now;
    if (now - ts < hourMs) {
      within1hTabs.push(t);
    } else if (ts >= startOfToday) {
      todayRestTabs.push(t);
    } else if (ts >= threeDaysAgo) {
      within3dTabs.push(t);
    } else {
      olderTabs.push(t);
      if (!t.active && !t.pinned && !t.audible) {
        oldCleanable.push(t);
      }
    }
  }
  const sortByLastAccessedDesc = (a, b) => (b.lastAccessed || now) - (a.lastAccessed || now);
  for (const list of [within1hTabs, todayRestTabs, within3dTabs, olderTabs]) {
    list.sort(sortByLastAccessedDesc);
  }

  const maxAge = Math.max(within1hTabs.length, todayRestTabs.length, within3dTabs.length, olderTabs.length, 1);

  const ageCard = document.createElement("div");
  ageCard.className = "viz-card";
  ageCard.innerHTML = `<div class="viz-card-header"><span class="viz-card-title">活跃时间分布</span><span class="viz-card-sub">点击展开 · 悬停关闭分组</span></div>`;

  const ageList = document.createElement("div");
  ageList.className = "bar-list";

  const ageBuckets = [
    { key: "1h", label: "1 小时内", tabs: within1hTabs, cls: "", hasCleanup: false },
    { key: "today", label: "今天更早", tabs: todayRestTabs, cls: "", hasCleanup: false },
    { key: "1to3d", label: "1 - 3 天", tabs: within3dTabs, cls: "age-mid", hasCleanup: false },
    {
      key: "older",
      label: "3 天以上",
      tabs: olderTabs,
      cls: "age-old",
      hasCleanup: oldCleanable.length > 0
    }
  ];

  for (const b of ageBuckets) {
    const count = b.tabs.length;
    const isExpanded = count > 0 && expandedAgeBuckets.has(b.key);
    const block = document.createElement("div");
    block.className = `viz-domain-block${isExpanded ? " is-expanded" : ""}`;

    const rowWrap = document.createElement("div");
    rowWrap.className = "age-row-wrap";

    const row = document.createElement("div");
    row.className = `bar-row${count === 0 ? " is-empty" : " bar-row-interactive"}`;
    row.title = count === 0 ? `「${b.label}」暂无标签` : isExpanded ? `点击收起「${b.label}」` : `点击展开「${b.label}」(${count} 个标签)`;

    const label = document.createElement("span");
    label.className = "bar-label bar-label-age";
    label.textContent = b.label;

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = `bar-fill ${b.cls}`;
    fill.style.width = `${(count / maxAge) * 100}%`;
    track.appendChild(fill);

    const rightSlot = document.createElement("div");
    rightSlot.className = "bar-right-slot";

    const cnt = document.createElement("span");
    cnt.className = "bar-count";
    cnt.textContent = String(count);
    rightSlot.appendChild(cnt);

    if (count > 0) {
      const quickActions = document.createElement("div");
      quickActions.className = "bar-hover-actions";

      const closeAllBtn = createBatchCloseButton(b.tabs, b.label, expandedAgeBuckets, b.key);
      quickActions.appendChild(closeAllBtn);
      rightSlot.appendChild(quickActions);

      row.addEventListener("click", () => {
        if (expandedAgeBuckets.has(b.key)) {
          expandedAgeBuckets.delete(b.key);
        } else {
          expandedAgeBuckets.add(b.key);
        }
        renderOverviewView();
      });
    }

    row.append(label, track, rightSlot);
    rowWrap.appendChild(row);

    if (b.hasCleanup) {
      const cleanBtn = document.createElement("button");
      cleanBtn.type = "button";
      cleanBtn.className = `mini-action-btn${oldCleanupExpanded ? "" : " danger"}`;
      cleanBtn.textContent = oldCleanupExpanded ? "收起" : `清理 (${oldCleanable.length})`;
      cleanBtn.title = "展开 3 天以上未访问的可清理标签";
      cleanBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        oldCleanupExpanded = !oldCleanupExpanded;
        if (oldCleanupExpanded) {
          expandedAgeBuckets.delete("older");
        }
        renderOverviewView();
      });
      rowWrap.appendChild(cleanBtn);
    }

    block.appendChild(rowWrap);

    if (isExpanded) {
      const subList = document.createElement("div");
      subList.className = "viz-inline-list";
      for (const bt of b.tabs) {
        subList.appendChild(buildInlineTabPreviewRow(bt));
      }
      block.appendChild(subList);
    }

    ageList.appendChild(block);
  }

  ageCard.appendChild(ageList);

  if (oldCleanupExpanded && oldCleanable.length > 0) {
    const cleanupPanel = document.createElement("div");
    cleanupPanel.className = "viz-cleanup-panel";

    const panelHead = document.createElement("div");
    panelHead.className = "viz-cleanup-head";
    const panelTitle = document.createElement("span");
    panelTitle.textContent = `3 天以上可清理 (${oldCleanable.length})`;

    const panelBtns = document.createElement("div");
    panelBtns.className = "viz-cleanup-btns";

    const sleepOldList = oldCleanable.filter((t) => !t.discarded);
    if (sleepOldList.length > 0) {
      const sleepAllBtn = document.createElement("button");
      sleepAllBtn.type = "button";
      sleepAllBtn.className = "mini-action-btn";
      sleepAllBtn.textContent = `休眠 (${sleepOldList.length})`;
      sleepAllBtn.addEventListener("click", () => discardTabsInline(sleepOldList.map((t) => t.id)));
      panelBtns.appendChild(sleepAllBtn);
    }

    const closeAllOldBtn = document.createElement("button");
    closeAllOldBtn.type = "button";
    closeAllOldBtn.className = "mini-action-btn danger";
    closeAllOldBtn.textContent = `关闭全部`;
    let confirmOldClose = false;
    closeAllOldBtn.addEventListener("click", async () => {
      if (oldCleanable.length > 1 && !confirmOldClose) {
        confirmOldClose = true;
        closeAllOldBtn.textContent = `确认关闭 ${oldCleanable.length} 个?`;
        return;
      }
      oldCleanupExpanded = false;
      await closeTabsByIds(oldCleanable, `已清理 ${oldCleanable.length} 个超过 3 天未访问的标签页`);
    });
    panelBtns.appendChild(closeAllOldBtn);

    panelHead.append(panelTitle, panelBtns);
    cleanupPanel.appendChild(panelHead);

    const listEl = document.createElement("div");
    listEl.className = "viz-inline-list";
    for (const ot of oldCleanable) {
      listEl.appendChild(buildInlineTabPreviewRow(ot));
    }
    cleanupPanel.appendChild(listEl);
    ageCard.appendChild(cleanupPanel);
  } else if (oldCleanable.length === 0) {
    oldCleanupExpanded = false;
  }

  wrap.appendChild(ageCard);

  // Card 4: Group Coverage Summary (with direct smart-grouping when candidates exist)
  const groupableTotal = groupedCount + ungroupedCount;
  if (groupableTotal > 0) {
    const groupedPct = Math.round((groupedCount / groupableTotal) * 100);
    const candidates = getAutoGroupCandidates();

    const groupCard = document.createElement("div");
    groupCard.className = "viz-card viz-card-compact";

    const gHead = document.createElement("div");
    gHead.className = "viz-card-header";
    gHead.style.marginBottom = "8px";
    gHead.innerHTML = `<span class="viz-card-title">分组整理情况</span><span class="viz-card-sub">${groupedPct}% 已分组</span>`;

    const gBody = document.createElement("div");
    gBody.className = "group-coverage-row";

    const gBarWrap = document.createElement("div");
    gBarWrap.className = "group-coverage-info";

    const gTrack = document.createElement("div");
    gTrack.className = "bar-track";
    const gFill = document.createElement("div");
    gFill.className = "bar-fill";
    gFill.style.width = `${groupedPct}%`;
    gTrack.appendChild(gFill);

    const gText = document.createElement("div");
    gText.className = "group-coverage-text";
    gText.textContent = `已分组 ${groupedCount} · 未分组 ${ungroupedCount}`;

    gBarWrap.append(gTrack, gText);

    const gActions = document.createElement("div");
    gActions.className = "viz-coverage-actions";

    if (candidates.length > 0) {
      const smartGroupBtn = document.createElement("button");
      smartGroupBtn.type = "button";
      smartGroupBtn.className = "mini-action-btn primary-outline";
      smartGroupBtn.textContent = `智能建组 (${candidates.length}组)`;
      smartGroupBtn.title = "一键将同网站达到 2 个以上的未分组标签创建原生分组";
      smartGroupBtn.addEventListener("click", async () => {
        let created = 0;
        for (let i = 0; i < candidates.length; i++) {
          const [domain, list] = candidates[i];
          const gid = await chrome.tabs.group({ tabIds: list.map((t) => t.id) });
          await chrome.tabGroups.update(gid, {
            title: domain.split(".")[0],
            color: GROUP_COLORS[i % GROUP_COLORS.length]
          });
          await moveGroupAfterExistingGroups(gid, state.currentWindowId);
          created++;
        }
        setStatus(`已按网站智能创建 ${created} 个原生标签组`);
        await appActions.loadTabs();
      });
      gActions.appendChild(smartGroupBtn);
    }

    const goGroupBtn = document.createElement("button");
    goGroupBtn.type = "button";
    goGroupBtn.className = candidates.length > 0 ? "viz-text-link" : "mini-action-btn primary-outline";
    goGroupBtn.textContent = ungroupedCount > 0 ? "去整理" : "查看分组";
    goGroupBtn.addEventListener("click", () => appActions.switchView("groups"));
    gActions.appendChild(goGroupBtn);

    gBody.append(gBarWrap, gActions);
    groupCard.append(gHead, gBody);
    wrap.appendChild(groupCard);
  }

  contentList.innerHTML = "";
  contentList.appendChild(wrap);
}
