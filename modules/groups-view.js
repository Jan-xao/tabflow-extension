import {
  FALLBACK_ICON,
  GROUP_COLORS,
  GROUP_COLOR_HEX,
  state,
  contentList,
  groupsDockWrap,
  groupSelectionBasket,
  uiMeta,
  appActions
} from "./state.js";
import {
  formatRelativeTime,
  getDomain,
  setStatus,
  switchToTab,
  closeTabsByIds,
  createStateSprite
} from "./utils.js";
import { openConfirmModal } from "./snapshots-view.js";
import { renderFlashSortView } from "./flash-sort.js";
import { loadSnapshots } from "./storage.js";

export function getAutoGroupCandidates() {
  const curTabs = state.tabs.filter(
    (t) => t.windowId === state.currentWindowId && !t.pinned && (!t.groupId || t.groupId === -1)
  );
  const byDomain = new Map();
  for (const t of curTabs) {
    const d = getDomain(t.url);
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d).push(t);
  }
  return [...byDomain.entries()]
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);
}

export async function saveGroupAsSnapshot(gid, gInfo, gTabs) {
  const validTabs = gTabs.filter((t) => t.url && !t.url.startsWith("chrome://"));
  if (validTabs.length === 0) {
    setStatus("该分组内没有可保存的网页标签");
    return;
  }
  await loadSnapshots();
  const groupKey = String(gid);
  const name = (gInfo.title || "未命名分组").slice(0, 15);
  const snapshot = {
    id: String(Date.now()),
    name,
    createdAt: Date.now(),
    groups: {
      [groupKey]: {
        title: gInfo.title || "",
        color: gInfo.colorName || "blue",
        collapsed: Boolean(gInfo.collapsed)
      }
    },
    tabs: validTabs.map((t) => ({
      title: t.title,
      url: t.url,
      pinned: false,
      groupKey
    }))
  };
  state.snapshots.unshift(snapshot);
  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
  setStatus(`已将分组「${name}」存为快照（${validTabs.length} 个标签）`);
}

export function getNextGroupColor(existingGroupsMap) {
  const used = new Set();
  for (const gid of existingGroupsMap.keys()) {
    const info = state.tabGroupColorMap.get(gid);
    if (info && info.colorName) used.add(info.colorName);
  }
  const unused = GROUP_COLORS.find((c) => !used.has(c));
  return unused || GROUP_COLORS[existingGroupsMap.size % GROUP_COLORS.length];
}

export async function moveGroupAfterExistingGroups(gid, windowId = state.currentWindowId) {
  try {
    const curTabs = await chrome.tabs.query({ windowId });
    const newGroupTabs = curTabs.filter((t) => t.groupId === gid);
    const otherGroupedTabs = curTabs.filter((t) => t.groupId && t.groupId !== -1 && t.groupId !== gid);
    if (newGroupTabs.length === 0 || otherGroupedTabs.length === 0) return;
    const newFirstIndex = newGroupTabs[0].index;
    const lastOtherIndex = otherGroupedTabs[otherGroupedTabs.length - 1].index;
    if (newFirstIndex < lastOtherIndex) {
      const targetIndex = Math.max(0, lastOtherIndex + 1 - newGroupTabs.length);
      await chrome.tabGroups.move(gid, { index: targetIndex });
    }
  } catch (err) {
    console.error("Failed to move new group after existing groups:", err);
  }
}

export async function createNativeGroupWithTabs(tabIds, title, color) {
  if (!tabIds || tabIds.length === 0) return null;
  const gid = await chrome.tabs.group({
    tabIds,
    createProperties: { windowId: state.currentWindowId }
  });
  await chrome.tabGroups.update(gid, {
    title: (title || "新分组").trim().slice(0, 20) || "新分组",
    color: color || "blue"
  });
  await moveGroupAfterExistingGroups(gid, state.currentWindowId);
  state.activeGroupId = null;
  state.dockCreatingGroup = false;
  state.dockCreatePendingTabIds = null;
  state.flashCreatingGroup = false;
  state.selectedUngroupedTabIds.clear();
  state.lastUngroupedCheckedId = null;
  state.basketPreviewOpen = false;
  await appActions.loadTabs();
  return gid;
}

function syncUngroupedSelectionUI(ungroupedTabs) {
  const isFeedActive = state.feedModeGroupId !== null;
  const rows = contentList.querySelectorAll(".ungrouped-tab-row[data-tab-id]");
  rows.forEach((row) => {
    const tabId = Number(row.dataset.tabId);
    const isSelected = !isFeedActive && state.selectedUngroupedTabIds.has(tabId);
    row.classList.toggle("is-selected", isSelected);
    const cb = row.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = isSelected;
  });
  renderGroupSelectionBasket(ungroupedTabs);
}

export function renderGroupSelectionBasket(ungroupedTabs) {
  if (!groupSelectionBasket) return;
  const shouldShow =
    state.view === "groups" &&
    !state.flashSortMode &&
    state.feedModeGroupId === null &&
    state.selectedUngroupedTabIds.size > 0;
  const ungroupedById = new Map((ungroupedTabs || []).map((tab) => [tab.id, tab]));
  const selectedTabs = [];
  for (const id of state.selectedUngroupedTabIds) {
    const tab = ungroupedById.get(id);
    if (tab) selectedTabs.push(tab);
  }

  if (!shouldShow || selectedTabs.length === 0) {
    groupSelectionBasket.classList.add("hidden");
    groupSelectionBasket.innerHTML = "";
    contentList.classList.remove("has-selection-basket");
    state.basketPreviewOpen = false;
    return;
  }

  const len = selectedTabs.length;
  const startWholeStackDrag = (e, dragEl) => {
    state.draggedGroupTab = {
      tabIds: selectedTabs.map((t) => t.id),
      tabId: selectedTabs[0].id,
      sourceGroupId: -1,
      fromBasket: true,
      title: selectedTabs[0].title,
      url: selectedTabs[0].url
    };
    if (dragEl) dragEl.classList.add("is-dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", selectedTabs.map((t) => t.id).join(","));
      if (len > 1) {
        const ghost = document.createElement("div");
        ghost.className = "ios-basket-drag-ghost";
        const favs = document.createElement("div");
        favs.className = "basket-favicons";
        for (const t of selectedTabs.slice(0, 3)) {
          const gImg = document.createElement("img");
          gImg.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
          favs.appendChild(gImg);
        }
        const gTxt = document.createElement("span");
        gTxt.textContent = `整叠 ${len} 个标签`;
        ghost.appendChild(favs);
        ghost.appendChild(gTxt);
        document.body.appendChild(ghost);
        e.dataTransfer.setDragImage(ghost, 20, 16);
        requestAnimationFrame(() => ghost.remove());
      }
    }
    if (state.basketPreviewOpen) {
      state.basketPreviewOpen = false;
      requestAnimationFrame(() => renderGroupSelectionBasket(ungroupedTabs));
    }
  };

  groupSelectionBasket.classList.remove("hidden");
  contentList.classList.add("has-selection-basket");
  const dockRect = groupsDockWrap ? groupsDockWrap.getBoundingClientRect() : { bottom: 130 };
  groupSelectionBasket.style.top = `${Math.max(0, dockRect.bottom + 6)}px`;
  const previousList = groupSelectionBasket.querySelector(".upward-stack-cards");
  const previousScroll = previousList?.scrollTop ?? 0;
  groupSelectionBasket.innerHTML = "";

  const isExpanded = state.basketPreviewOpen && len > 1;
  const stack = document.createElement("div");
  stack.className = `ios-basket-stack${isExpanded ? " is-expanded" : ""}`;
  let cardsList = null;

  const pill = document.createElement("div");
  pill.className = "ios-basket-summary";
  pill.draggable = true;
  pill.title = len > 1 ? "点击展开/收起已选；按住整叠拖入上方分组" : "按住可拖入上方分组或「+ 新建分组」";

  pill.addEventListener("dragstart", (e) => startWholeStackDrag(e, pill));
  pill.addEventListener("dragend", () => {
    state.draggedGroupTab = null;
    pill.classList.remove("is-dragging");
    document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
  });
  pill.addEventListener("click", (e) => {
    e.stopPropagation();
    if (len > 1) {
      state.basketPreviewOpen = !isExpanded;
      renderGroupSelectionBasket(ungroupedTabs);
    }
  });

  const dragHandle = document.createElement("span");
  dragHandle.className = "group-member-drag";
  dragHandle.textContent = "⋮⋮";
  dragHandle.title = "拖动全部已选标签到分组";

  const favsWrap = document.createElement("div");
  favsWrap.className = "basket-favicons";
  for (const t of selectedTabs.slice(0, 3)) {
    const img = document.createElement("img");
    img.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
    img.addEventListener("error", () => {
      img.src = FALLBACK_ICON;
    });
    favsWrap.appendChild(img);
  }

  const label = document.createElement("span");
  label.className = "basket-label";
  label.textContent = `已选 ${len} 项`;

  const hint = document.createElement("span");
  hint.className = "basket-hint";
  hint.textContent = "拖至分组";

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "basket-clear-btn";
  clearBtn.textContent = "×";
  clearBtn.title = "清空选择";
  clearBtn.setAttribute("aria-label", "清空选择");
  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.selectedUngroupedTabIds.clear();
    state.lastUngroupedCheckedId = null;
    state.basketPreviewOpen = false;
    syncUngroupedSelectionUI(ungroupedTabs);
  });

  pill.append(dragHandle, favsWrap, label, hint, clearBtn);
  stack.appendChild(pill);

  if (isExpanded) {
    cardsList = document.createElement("div");
    cardsList.id = "groupSelectionDrawer";
    cardsList.className = `upward-stack-cards${!previousList ? " is-opening" : ""}`;
    cardsList.addEventListener("click", (e) => e.stopPropagation());

    selectedTabs.forEach((t) => {
      const itemCard = document.createElement("div");
      itemCard.className = "upward-stack-item";
      itemCard.draggable = true;
      itemCard.title = `${t.title || ""}\n${t.url || ""}`;

      itemCard.addEventListener("dragstart", (e) => {
        e.stopPropagation();
        state.draggedGroupTab = {
          tabId: t.id,
          sourceGroupId: -1,
          fromBasketItem: true,
          title: t.title,
          url: t.url
        };
        itemCard.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(t.id));
        }
      });
      itemCard.addEventListener("dragend", () => {
        state.draggedGroupTab = null;
        itemCard.classList.remove("is-dragging");
        document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
      });

      const img = document.createElement("img");
      img.className = "tab-favicon";
      img.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
      img.addEventListener("error", () => {
        img.src = FALLBACK_ICON;
      });

      const title = document.createElement("span");
      title.className = "upward-stack-item-title";
      title.textContent = t.title || t.url || "无标题标签页";

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "basket-clear-btn";
      rmBtn.textContent = "×";
      rmBtn.title = "移出已选";
      rmBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.selectedUngroupedTabIds.delete(t.id);
        if (state.selectedUngroupedTabIds.size <= 1) {
          state.basketPreviewOpen = false;
        }
        if (state.selectedUngroupedTabIds.size === 0) {
          state.lastUngroupedCheckedId = null;
        }
        syncUngroupedSelectionUI(ungroupedTabs);
      });

      itemCard.append(img, title, rmBtn);
      cardsList.appendChild(itemCard);
    });

    stack.appendChild(cardsList);
  } else if (len > 1) {
    const peekCount = Math.min(2, len - 1);
    const peeksWrap = document.createElement("div");
    peeksWrap.className = "upward-stack-peeks";
    for (let p = 1; p <= peekCount; p++) {
      const peek = document.createElement("div");
      peek.className = `upward-stack-peek peek-${p}`;
      peeksWrap.appendChild(peek);
    }
    stack.appendChild(peeksWrap);
  }

  groupSelectionBasket.appendChild(stack);
  if (cardsList) cardsList.scrollTop = previousScroll;
}


export function closeGroupContextMenu() {
  const backdrop = document.getElementById("groupContextBackdrop");
  if (backdrop) backdrop.remove();
  const existing = document.getElementById("groupContextMenu");
  if (existing) existing.remove();
}

export function closeGroupPopover() {
  state.popoverSameDomainExpandedGroupId = null;
  state.popoverColorPickerGroupId = null;
  state.popoverRenamingGroupId = null;
  const backdrop = document.getElementById("groupPopoverBackdrop");
  if (backdrop) backdrop.remove();
  const existing = document.getElementById("groupTabsPopover");
  if (existing) existing.remove();
}

export function openGroupContextMenu(e, gid, gInfo, gTabs) {
  closeGroupContextMenu();
  appActions.closeTabContextMenu();
  uiMeta.groupContextMenuOpenedAt = performance.now();

  const backdrop = document.createElement("div");
  backdrop.id = "groupContextBackdrop";
  backdrop.className = "tab-context-backdrop";
  backdrop.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (performance.now() - uiMeta.groupContextMenuOpenedAt < 150) return;
    closeGroupContextMenu();
  });
  backdrop.addEventListener("auxclick", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.button === 2 || performance.now() - uiMeta.groupContextMenuOpenedAt < 150) return;
    closeGroupContextMenu();
  });
  backdrop.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    closeGroupContextMenu();
  });
  backdrop.addEventListener("wheel", (ev) => ev.preventDefault(), { passive: false });

  const menu = document.createElement("div");
  menu.id = "groupContextMenu";
  menu.className = "tab-context-menu";
  menu.addEventListener("click", (ev) => ev.stopPropagation());

  const chromeGroupColors = ["blue", "green", "purple", "cyan", "orange", "pink", "yellow", "grey"];
  const colorRow = document.createElement("div");
  colorRow.className = "group-ctx-colors";
  for (const cname of chromeGroupColors) {
    const cbtn = document.createElement("button");
    cbtn.type = "button";
    cbtn.className = `group-color-dot${gInfo.colorName === cname ? " active" : ""}`;
    cbtn.style.background = GROUP_COLOR_HEX[cname];
    cbtn.title = "更换分组颜色";
    cbtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closeGroupContextMenu();
      await chrome.tabGroups.update(gid, { color: cname });
      await appActions.loadTabs();
    });
    colorRow.appendChild(cbtn);
  }
  menu.appendChild(colorRow);

  const addSep = () => {
    const sep = document.createElement("div");
    sep.className = "tab-ctx-sep";
    menu.appendChild(sep);
  };

  const addItem = (svgInner, labelText, onClick, isDanger = false) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tab-ctx-item${isDanger ? " danger" : ""}`;
    btn.innerHTML = `<svg class="group-more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgInner}</svg><span></span>`;
    btn.querySelector("span").textContent = labelText;
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closeGroupContextMenu();
      await onClick();
    });
    menu.appendChild(btn);
    return btn;
  };

  addSep();

  addItem(
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    "重命名分组",
    () => {
      state.editingNativeGroupId = gid;
      if (state.view === "groups") {
        renderGroupsView();
      } else {
        appActions.render();
      }
    }
  );

  if (state.view === "groups") {
    const isFeeding = state.feedModeGroupId === gid;
    addItem(
      '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
      isFeeding ? "退出投喂模式" : "开启投喂模式",
      () => {
        state.feedModeGroupId = isFeeding ? null : gid;
        state.activeGroupId = null;
        renderGroupsView();
      }
    );
  }

  addItem(
    gInfo.collapsed
      ? '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>'
      : '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    gInfo.collapsed ? "在标签栏展开" : "在标签栏折叠",
    async () => {
      await chrome.tabGroups.update(gid, { collapsed: !gInfo.collapsed });
      await appActions.loadTabs();
    }
  );

  addItem(
    '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    "存为快照",
    async () => {
      await saveGroupAsSnapshot(gid, gInfo, gTabs);
      if (state.view === "groups") renderGroupsView();
    }
  );

  addSep();

  addItem(
    '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
    "解散此分组",
    () => {
      openConfirmModal({
        title: "确认解散分组",
        message: `确定要解散分组「${gInfo.title || "未命名分组"}」吗？组内 ${gTabs.length} 个标签页会保留，但分组名称与颜色将被移除。`,
        confirmLabel: "确认解散",
        onConfirm: async () => {
          await chrome.tabs.ungroup(gTabs.map((t) => t.id));
          if (state.activeGroupId === gid) state.activeGroupId = null;
          if (state.editingNativeGroupId === gid) state.editingNativeGroupId = null;
          if (state.feedModeGroupId === gid) state.feedModeGroupId = null;
          setStatus(`已解散分组「${gInfo.title || "未命名分组"}」`);
          await appActions.loadTabs();
        }
      });
    }
  );

  document.body.appendChild(backdrop);
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(e.clientX, window.innerWidth - rect.width - margin);
  const top = Math.min(e.clientY, window.innerHeight - rect.height - margin);
  menu.style.left = `${Math.max(margin, left)}px`;
  menu.style.top = `${Math.max(margin, top)}px`;
}


export function renderGroupsDock(existingGroupsMap, ungroupedTabs, curWinTabs) {
  if (!groupsDockWrap) return;
  const strip = document.createElement("div");
  strip.className = "groups-dock-strip";

  for (const [gid, gTabs] of existingGroupsMap.entries()) {
    const gInfo = state.tabGroupColorMap.get(gid) || {
      color: GROUP_COLOR_HEX.blue,
      colorName: "blue",
      title: "",
      collapsed: false
    };

    if (state.editingNativeGroupId === gid) {
      const editPill = document.createElement("div");
      editPill.className = "group-dock-pill active";
      editPill.style.setProperty("--pill-color", gInfo.color);
      editPill.addEventListener("click", (ev) => ev.stopPropagation());
      const dot = document.createElement("span");
      dot.className = "group-dock-dot";
      dot.style.background = gInfo.color;
      const input = document.createElement("input");
      input.type = "text";
      input.className = "group-dock-rename-input";
      input.maxLength = 20;
      input.value = gInfo.title || "";
      input.placeholder = "输入组名";
      let handled = false;
      const commitRename = async () => {
        if (handled) return;
        handled = true;
        const nextTitle = input.value.trim().slice(0, 20);
        state.editingNativeGroupId = null;
        if (nextTitle !== (gInfo.title || "")) {
          await chrome.tabGroups.update(gid, { title: nextTitle });
          setStatus(`分组已重命名为「${nextTitle || "未命名分组"}」`);
          await appActions.loadTabs();
        } else {
          renderGroupsView();
        }
      };
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === "Enter") {
          ev.preventDefault();
          commitRename();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          handled = true;
          state.editingNativeGroupId = null;
          renderGroupsView();
        }
      });
      input.addEventListener("blur", commitRename);
      editPill.append(dot, input);
      strip.appendChild(editPill);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
      continue;
    }

    const isActive = state.activeGroupId === gid;
    const isFeeding = state.feedModeGroupId === gid;
    const pill = document.createElement("div");
    pill.setAttribute("role", "button");
    pill.tabIndex = 0;
    pill.draggable = true;
    pill.dataset.groupId = String(gid);
    pill.className = `group-dock-pill${isActive ? " active" : ""}${isFeeding ? " is-feeding" : ""}`;
    pill.style.setProperty("--pill-color", gInfo.color);
    pill.title = `${gInfo.title || "未命名分组"}（${gTabs.length} 个标签）· 左键查看 · 右键菜单 · 拖动排序，拖到外面解散`;

    const dot = document.createElement("span");
    dot.className = "group-dock-dot";
    dot.style.background = gInfo.color;

    const label = document.createElement("span");
    label.className = "group-dock-label";
    label.textContent = gInfo.title || "未命名";

    const rightSlot = document.createElement("span");
    rightSlot.className = "group-dock-right";

    const cnt = document.createElement("span");
    cnt.className = "group-dock-count";
    cnt.textContent = String(gTabs.length);

    const closeGroupBtn = document.createElement("button");
    closeGroupBtn.type = "button";
    closeGroupBtn.draggable = false;
    closeGroupBtn.className = "group-dock-close";
    closeGroupBtn.textContent = "×";
    closeGroupBtn.title = `关闭分组「${gInfo.title || "未命名分组"}」的全部 ${gTabs.length} 个标签页`;
    closeGroupBtn.setAttribute("aria-label", `关闭分组「${gInfo.title || "未命名分组"}」的全部标签页`);
    closeGroupBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeGroupContextMenu();
      openConfirmModal({
        title: "确认关闭分组",
        message: `确定要关闭分组「${gInfo.title || "未命名分组"}」内的全部 ${gTabs.length} 个标签页吗？`,
        confirmLabel: "确认关闭",
        onConfirm: async () => {
          await closeTabsByIds(gTabs, `已关闭分组「${gInfo.title || "未命名分组"}」的 ${gTabs.length} 个标签`);
        }
      });
    });

    rightSlot.append(cnt, closeGroupBtn);
    pill.append(dot, label, rightSlot);

    const togglePillPopover = (e) => {
      e.stopPropagation();
      closeGroupContextMenu();
      const clickedLabel = e.target && e.target.closest && e.target.closest(".group-dock-label");
      if (clickedLabel) {
        const now = performance.now();
        if (uiMeta.lastPillLabelClick && uiMeta.lastPillLabelClick.gid === gid && now - uiMeta.lastPillLabelClick.time <= 320) {
          uiMeta.lastPillLabelClick = null;
          state.activeGroupId = null;
          state.dockCreatingGroup = false;
          state.dockCreatePendingTabIds = null;
          state.editingNativeGroupId = gid;
          renderGroupsView();
          return;
        }
        uiMeta.lastPillLabelClick = { gid, time: now };
      } else {
        uiMeta.lastPillLabelClick = null;
      }
      state.activeGroupId = isActive ? null : gid;
      state.dockCreatingGroup = false;
      renderGroupsView();
    };
    pill.addEventListener("click", togglePillPopover);
    pill.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        togglePillPopover(e);
      }
    });

    pill.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openGroupContextMenu(e, gid, gInfo, gTabs);
    });

    pill.addEventListener("dragstart", (e) => {
      if (e.target && e.target.closest && e.target.closest(".group-dock-close")) {
        e.preventDefault();
        return;
      }
      closeGroupContextMenu();
      closeGroupPopover();
      state.activeGroupId = null;
      state.draggedDockGroup = {
        groupId: gid,
        title: gInfo.title || "",
        tabIds: gTabs.map((t) => t.id),
        firstIndex: gTabs[0].index,
        tabCount: gTabs.length
      };
      pill.classList.add("is-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `group:${gid}`);
      }
    });

    pill.addEventListener("dragend", () => {
      state.draggedDockGroup = null;
      pill.classList.remove("is-dragging");
      clearGroupDissolveHint(true);
    });

    pill.addEventListener("dragover", (e) => {
      if (state.draggedDockGroup) {
        if (state.draggedDockGroup.groupId === gid) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        strip.querySelectorAll(".group-dock-pill").forEach((el) => {
          if (el !== pill) el.classList.remove("group-drag-before", "group-drag-after");
        });
        const rect = pill.getBoundingClientRect();
        const placeAfter = e.clientX >= rect.left + rect.width / 2;
        pill.classList.toggle("group-drag-before", !placeAfter);
        pill.classList.toggle("group-drag-after", placeAfter);
        clearGroupDissolveHint(false);
        return;
      }
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      pill.classList.add("group-drag-target");
    });

    pill.addEventListener("dragleave", (e) => {
      if (e.relatedTarget && pill.contains(e.relatedTarget)) return;
      pill.classList.remove("group-drag-target", "group-drag-before", "group-drag-after");
    });

    pill.addEventListener("drop", async (e) => {
      pill.classList.remove("group-drag-target", "group-drag-before", "group-drag-after");
      if (state.draggedDockGroup) {
        if (state.draggedDockGroup.groupId === gid) return;
        e.preventDefault();
        e.stopPropagation();
        const dragged = state.draggedDockGroup;
        state.draggedDockGroup = null;
        clearGroupDissolveHint(true);

        const rect = pill.getBoundingClientRect();
        const placeAfter = e.clientX >= rect.left + rect.width / 2;
        const targetFirstIndex = gTabs[0].index;
        const targetLastIndex = gTabs[gTabs.length - 1].index;
        let targetIndex = placeAfter ? targetLastIndex + 1 : targetFirstIndex;
        if (dragged.firstIndex < targetIndex) {
          targetIndex -= dragged.tabCount;
        }
        const pinnedCount = curWinTabs.filter((t) => t.pinned).length;
        targetIndex = Math.max(pinnedCount, targetIndex);

        if (targetIndex === dragged.firstIndex) return;

        const draggedEl = strip.querySelector(`.group-dock-pill[data-group-id="${dragged.groupId}"]`);
        if (draggedEl && draggedEl !== pill) {
          draggedEl.classList.remove("is-dragging");
          if (placeAfter) {
            pill.after(draggedEl);
          } else {
            pill.before(draggedEl);
          }
        }

        try {
          await chrome.tabGroups.move(dragged.groupId, { index: targetIndex });
          await appActions.loadTabs();
        } catch (err) {
          console.error("Failed to move tab group:", err);
          await appActions.loadTabs();
        }
        return;
      }

      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      const dragged = state.draggedGroupTab;
      state.draggedGroupTab = null;
      const ids = dragged.tabIds && dragged.tabIds.length > 0 ? dragged.tabIds : [dragged.tabId];
      await chrome.tabs.group({ tabIds: ids, groupId: gid });
      if (dragged.fromBasket || ids.length > 1) {
        state.selectedUngroupedTabIds.clear();
        state.lastUngroupedCheckedId = null;
        state.basketPreviewOpen = false;
      } else if (dragged.fromBasketItem) {
        state.selectedUngroupedTabIds.delete(dragged.tabId);
      }
      setStatus(
        ids.length > 1
          ? `已将 ${ids.length} 个标签移入「${gInfo.title || "未命名分组"}」`
          : `已将「${(dragged.title || "标签页").slice(0, 14)}」移入「${gInfo.title || "未命名分组"}」`
      );
      await appActions.loadTabs();
    });

    strip.appendChild(pill);
  }

  if (state.dockCreatingGroup) {
    let selectedColorName = getNextGroupColor(existingGroupsMap);
    const getSelectedHex = () => GROUP_COLOR_HEX[selectedColorName] || GROUP_COLOR_HEX.blue;
    const pendingIds =
      state.dockCreatePendingTabIds && state.dockCreatePendingTabIds.length > 0
        ? state.dockCreatePendingTabIds
        : state.selectedUngroupedTabIds.size > 0
          ? ungroupedTabs.filter((t) => state.selectedUngroupedTabIds.has(t.id)).map((t) => t.id)
          : [];
    const pendingCount = pendingIds.length;

    const editCreatePill = document.createElement("div");
    editCreatePill.className = "group-dock-create is-editing";
    editCreatePill.style.setProperty("--pill-color", getSelectedHex());
    editCreatePill.addEventListener("click", (e) => e.stopPropagation());

    const dot = document.createElement("span");
    dot.className = "group-dock-dot";
    dot.style.background = getSelectedHex();
    dot.title = "点击切换新分组颜色";
    dot.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const idx = GROUP_COLORS.indexOf(selectedColorName);
      selectedColorName = GROUP_COLORS[(idx + 1) % GROUP_COLORS.length];
      const nextHex = getSelectedHex();
      dot.style.background = nextHex;
      editCreatePill.style.setProperty("--pill-color", nextHex);
    });

    const input = document.createElement("input");
    input.type = "text";
    input.className = "group-dock-create-input";
    input.maxLength = 20;
    input.placeholder = pendingCount > 0 ? "命名新分组..." : "输入分组名...";

    let handled = false;
    const commitCreate = async () => {
      if (handled) return;
      handled = true;
      const rawTitle = input.value.trim();
      if (!rawTitle) {
        state.dockCreatingGroup = false;
        state.dockCreatePendingTabIds = null;
        appActions.render();
        return;
      }
      let targetIds = [];
      if (state.dockCreatePendingTabIds && state.dockCreatePendingTabIds.length > 0) {
        const curWinIdSet = new Set(curWinTabs.map((t) => t.id));
        targetIds = state.dockCreatePendingTabIds.filter((id) => curWinIdSet.has(id));
      } else if (state.selectedUngroupedTabIds.size > 0) {
        targetIds = ungroupedTabs.filter((t) => state.selectedUngroupedTabIds.has(t.id)).map((t) => t.id);
      } else {
        const activeTab = curWinTabs.find((t) => t.active && !t.pinned);
        if (activeTab) {
          targetIds = [activeTab.id];
        } else if (ungroupedTabs.length > 0) {
          targetIds = [ungroupedTabs[0].id];
        }
      }
      state.dockCreatePendingTabIds = null;
      if (targetIds.length === 0) {
        setStatus("当前窗口没有可用于建组的非固定标签页");
        state.dockCreatingGroup = false;
        appActions.render();
        return;
      }
      await createNativeGroupWithTabs(targetIds, rawTitle, selectedColorName);
      setStatus(`已创建分组「${rawTitle}」（${targetIds.length} 个标签）`);
    };

    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        commitCreate();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handled = true;
        state.dockCreatingGroup = false;
        state.dockCreatePendingTabIds = null;
        appActions.render();
      }
    });
    input.addEventListener("blur", commitCreate);

    editCreatePill.append(dot, input);
    if (pendingCount > 0) {
      const countBadge = document.createElement("span");
      countBadge.className = "group-dock-create-count";
      countBadge.textContent = String(pendingCount);
      countBadge.title = `已装入 ${pendingCount} 个标签，输入组名后回车创建`;
      editCreatePill.appendChild(countBadge);
    }

    strip.appendChild(editCreatePill);
    groupsDockWrap.innerHTML = "";
    groupsDockWrap.appendChild(strip);
    requestAnimationFrame(() => input.focus());
    return;
  }

  const createPill = document.createElement("button");
  createPill.type = "button";
  createPill.className = "group-dock-create";
  createPill.textContent = "+ 新建分组";
  createPill.title = "点击直接输入名称建组，或将标签拖到此处新建分组";

  createPill.addEventListener("click", (e) => {
    e.stopPropagation();
    state.dockCreatePendingTabIds = null;
    state.dockCreatingGroup = true;
    appActions.render();
  });

  createPill.addEventListener("dragover", (e) => {
    if (!state.draggedGroupTab) return;
    e.preventDefault();
    createPill.classList.add("group-drag-target");
  });
  createPill.addEventListener("dragleave", () => {
    createPill.classList.remove("group-drag-target");
  });
  createPill.addEventListener("drop", async (e) => {
    createPill.classList.remove("group-drag-target");
    if (!state.draggedGroupTab) return;
    e.preventDefault();
    const dragged = state.draggedGroupTab;
    state.draggedGroupTab = null;
    const ids = dragged.tabIds && dragged.tabIds.length > 0 ? dragged.tabIds : [dragged.tabId];
    state.dockCreatePendingTabIds = ids;
    state.dockCreatingGroup = true;
    appActions.render();
    setStatus(`已装入 ${ids.length} 个标签，请输入新分组名称`);
  });

  strip.appendChild(createPill);
  groupsDockWrap.innerHTML = "";
  groupsDockWrap.appendChild(strip);
}


export function renderGroupPopover(existingGroupsMap, ungroupedTabs) {
  if (
    state.view !== "groups" ||
    state.flashSortMode ||
    state.activeGroupId === null ||
    !existingGroupsMap.has(state.activeGroupId)
  ) {
    closeGroupPopover();
    return;
  }

  const gid = state.activeGroupId;
  const gTabs = existingGroupsMap.get(gid);
  const gInfo = state.tabGroupColorMap.get(gid) || {
    color: GROUP_COLOR_HEX.blue,
    colorName: "blue",
    title: "",
    collapsed: false
  };

  const existingPopover = document.getElementById("groupTabsPopover");
  const existingBackdrop = document.getElementById("groupPopoverBackdrop");
  const isSameGroup = existingPopover && existingPopover.dataset.groupId === String(gid);
  const prevList = isSameGroup ? existingPopover.querySelector(".group-popover-list") : null;
  const prevScrollTop = prevList ? prevList.scrollTop : 0;

  const dockRect = groupsDockWrap ? groupsDockWrap.getBoundingClientRect() : { bottom: 130 };
  const popoverWidth = Math.min(340, window.innerWidth - 20);
  const activePill = groupsDockWrap
    ? groupsDockWrap.querySelector(`.group-dock-pill[data-group-id="${gid}"]`)
    : null;
  const preferredLeft = activePill ? activePill.getBoundingClientRect().left : 14;
  const clampedLeft = Math.max(10, Math.min(preferredLeft, window.innerWidth - popoverWidth - 10));

  let backdrop = existingBackdrop;
  let popover = existingPopover;

  if (!isSameGroup) {
    closeGroupPopover();

    backdrop = document.createElement("div");
    backdrop.id = "groupPopoverBackdrop";
    backdrop.className = "group-popover-backdrop";
    backdrop.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.activeGroupId = null;
      renderGroupsView();
    });
    backdrop.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.activeGroupId = null;
      renderGroupsView();
    });

    popover = document.createElement("div");
    popover.id = "groupTabsPopover";
    popover.dataset.groupId = String(gid);
    popover.className = "group-tabs-popover is-entering";
    popover.addEventListener("click", (e) => e.stopPropagation());
  } else {
    popover.classList.remove("is-entering");
  }

  backdrop.style.top = `${Math.max(0, dockRect.bottom)}px`;
  popover.style.setProperty("--group-color", gInfo.color);
  popover.style.top = `${Math.max(0, dockRect.bottom + 5)}px`;
  popover.style.left = `${clampedLeft}px`;
  popover.style.maxHeight = `${Math.max(180, window.innerHeight - dockRect.bottom - 44)}px`;

  const header = document.createElement("div");
  header.className = "group-popover-header";

  const left = document.createElement("div");
  left.className = "domain-left";

  const colorBtn = document.createElement("button");
  colorBtn.type = "button";
  colorBtn.className = `group-popover-color-btn${state.popoverColorPickerGroupId === gid ? " active" : ""}`;
  colorBtn.title = "点击更换分组颜色";
  colorBtn.setAttribute("aria-label", "点击更换分组颜色");
  const dot = document.createElement("span");
  dot.className = "group-dock-dot";
  dot.style.background = gInfo.color;
  colorBtn.appendChild(dot);
  colorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.popoverColorPickerGroupId = state.popoverColorPickerGroupId === gid ? null : gid;
    renderGroupsView();
  });

  left.appendChild(colorBtn);

  if (state.popoverRenamingGroupId === gid) {
    const renameInput = document.createElement("input");
    renameInput.type = "text";
    renameInput.className = "group-popover-rename-input";
    renameInput.maxLength = 20;
    renameInput.value = gInfo.title || "";
    renameInput.placeholder = "输入分组名";
    let handled = false;
    const commitPopoverRename = async () => {
      if (handled) return;
      handled = true;
      const nextTitle = renameInput.value.trim().slice(0, 20);
      state.popoverRenamingGroupId = null;
      if (nextTitle !== (gInfo.title || "")) {
        await chrome.tabGroups.update(gid, { title: nextTitle });
        setStatus(`分组已重命名为「${nextTitle || "未命名分组"}」`);
        await appActions.loadTabs();
      } else {
        renderGroupsView();
      }
    };
    renameInput.addEventListener("click", (e) => e.stopPropagation());
    renameInput.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        commitPopoverRename();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handled = true;
        state.popoverRenamingGroupId = null;
        renderGroupsView();
      }
    });
    renameInput.addEventListener("blur", commitPopoverRename);
    left.appendChild(renameInput);
    requestAnimationFrame(() => {
      renameInput.focus();
      renameInput.select();
    });
  } else {
    const title = document.createElement("span");
    title.className = "domain-name";
    title.textContent = gInfo.title || "未命名分组";
    title.title = gInfo.title || "未命名分组";
    const cnt = document.createElement("span");
    cnt.className = "domain-count";
    cnt.textContent = String(gTabs.length);
    left.append(title, cnt);
  }

  const actions = document.createElement("div");
  actions.className = "group-popover-actions";

  const addIconBtn = (svgInner, tooltip, onClick, { isActive = false, isDanger = false } = {}) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `group-popover-icon-btn${isActive ? " active" : ""}${isDanger ? " danger" : ""}`;
    btn.title = tooltip;
    btn.setAttribute("aria-label", tooltip);
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgInner}</svg>`;
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await onClick();
    });
    actions.appendChild(btn);
    return btn;
  };

  // 重命名
  addIconBtn(
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    "重命名分组",
    () => {
      state.popoverColorPickerGroupId = null;
      state.popoverRenamingGroupId = state.popoverRenamingGroupId === gid ? null : gid;
      renderGroupsView();
    },
    { isActive: state.popoverRenamingGroupId === gid }
  );

  // 投喂模式
  const isFeeding = state.feedModeGroupId === gid;
  addIconBtn(
    '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    isFeeding ? "退出投喂模式" : "开启投喂模式",
    () => {
      state.feedModeGroupId = isFeeding ? null : gid;
      state.activeGroupId = null;
      renderGroupsView();
    },
    { isActive: isFeeding }
  );

  // 在标签栏折叠 / 展开
  addIconBtn(
    gInfo.collapsed
      ? '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>'
      : '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    gInfo.collapsed ? "在标签栏展开" : "在标签栏折叠",
    async () => {
      await chrome.tabGroups.update(gid, { collapsed: !gInfo.collapsed });
      await appActions.loadTabs();
    },
    { isActive: gInfo.collapsed }
  );

  // 存为快照
  addIconBtn(
    '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    "存为快照",
    async () => {
      await saveGroupAsSnapshot(gid, gInfo, gTabs);
      renderGroupsView();
    }
  );

  // 解散分组
  addIconBtn(
    '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
    "解散分组",
    () => {
      openConfirmModal({
        title: "确认解散分组",
        message: `确定要解散分组「${gInfo.title || "未命名分组"}」吗？组内 ${gTabs.length} 个标签页会保留，但分组名称与颜色将被移除。`,
        confirmLabel: "确认解散",
        onConfirm: async () => {
          await chrome.tabs.ungroup(gTabs.map((t) => t.id));
          if (state.activeGroupId === gid) state.activeGroupId = null;
          if (state.editingNativeGroupId === gid) state.editingNativeGroupId = null;
          if (state.feedModeGroupId === gid) state.feedModeGroupId = null;
          setStatus(`已解散分组「${gInfo.title || "未命名分组"}」`);
          await appActions.loadTabs();
        }
      });
    },
    { isDanger: true }
  );

  header.append(left, actions);

  const children = [header];

  if (state.popoverColorPickerGroupId === gid) {
    const colorBar = document.createElement("div");
    colorBar.className = "group-popover-color-bar";
    const chromeGroupColors = ["blue", "green", "purple", "cyan", "orange", "pink", "yellow", "grey"];
    for (const cname of chromeGroupColors) {
      const cbtn = document.createElement("button");
      cbtn.type = "button";
      cbtn.className = `group-color-dot${gInfo.colorName === cname ? " active" : ""}`;
      cbtn.style.background = GROUP_COLOR_HEX[cname];
      cbtn.title = "选择此颜色";
      cbtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        state.popoverColorPickerGroupId = null;
        await chrome.tabGroups.update(gid, { color: cname });
        await appActions.loadTabs();
      });
      colorBar.appendChild(cbtn);
    }
    children.push(colorBar);
  }

  const groupDomains = new Set(gTabs.map((t) => getDomain(t.url)));
  const sameDomainUngrouped = ungroupedTabs.filter((ut) => groupDomains.has(getDomain(ut.url)));
  if (sameDomainUngrouped.length > 0) {
    const isExpanded = state.popoverSameDomainExpandedGroupId === gid;
    const absorbWrap = document.createElement("div");
    absorbWrap.className = "group-same-domain-wrap";

    const absorbBar = document.createElement("div");
    absorbBar.className = "group-same-domain-bar";
    const infoSpan = document.createElement("span");
    infoSpan.textContent = `发现 ${sameDomainUngrouped.length} 个同站未分组标签`;

    const barActions = document.createElement("div");
    barActions.className = "group-same-domain-actions";

    const viewBtn = document.createElement("button");
    viewBtn.type = "button";
    viewBtn.className = `mini-action-btn${isExpanded ? " active" : ""}`;
    viewBtn.textContent = isExpanded ? "收起" : "查看";
    viewBtn.title = isExpanded ? "收起同站未分组标签列表" : "查看具体的同站未分组标签";
    viewBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.popoverSameDomainExpandedGroupId = isExpanded ? null : gid;
      renderGroupsView();
    });

    const absorbBtn = document.createElement("button");
    absorbBtn.type = "button";
    absorbBtn.className = "mini-action-btn primary-outline";
    absorbBtn.textContent = "一键吸纳";
    absorbBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      state.popoverSameDomainExpandedGroupId = null;
      await chrome.tabs.group({
        tabIds: sameDomainUngrouped.map((t) => t.id),
        groupId: gid
      });
      setStatus(`已吸纳 ${sameDomainUngrouped.length} 个同站标签进入「${gInfo.title || "未命名分组"}」`);
      await appActions.loadTabs();
    });

    barActions.append(viewBtn, absorbBtn);
    absorbBar.append(infoSpan, barActions);
    absorbWrap.appendChild(absorbBar);

    if (isExpanded) {
      const previewList = document.createElement("div");
      previewList.className = "group-same-domain-list";

      sameDomainUngrouped.forEach((ut) => {
        const uRow = document.createElement("div");
        uRow.className = "group-same-domain-row";
        uRow.title = ut.title ? `${ut.title}\n${ut.url || ""}` : ut.url || "";

        const img = document.createElement("img");
        img.className = "tab-favicon";
        img.src = ut.favIconUrl && ut.favIconUrl.startsWith("http") ? ut.favIconUrl : FALLBACK_ICON;
        img.addEventListener("error", () => {
          img.src = FALLBACK_ICON;
        });

        const titleSpan = document.createElement("span");
        titleSpan.className = "group-same-domain-title";
        titleSpan.textContent = ut.title || ut.url || "无标题标签页";

        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = "group-same-domain-pick";
        pickBtn.textContent = "吸纳";
        pickBtn.title = "仅将该标签移入此分组";
        pickBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          await chrome.tabs.group({ tabIds: [ut.id], groupId: gid });
          setStatus(`已将「${(ut.title || "标签页").slice(0, 14)}」移入「${gInfo.title || "未命名分组"}」`);
          await appActions.loadTabs();
        });

        uRow.addEventListener("click", () => switchToTab(ut));
        uRow.append(img, titleSpan, pickBtn);
        previewList.appendChild(uRow);
      });

      absorbWrap.appendChild(previewList);
    }

    children.push(absorbWrap);
  } else if (state.popoverSameDomainExpandedGroupId === gid) {
    state.popoverSameDomainExpandedGroupId = null;
  }

  const itemsWrap = document.createElement("div");
  itemsWrap.className = "group-popover-list group-member-list";

  gTabs.forEach((t) => {
    const mRow = document.createElement("div");
    mRow.className = "group-member-row";
    mRow.dataset.tabId = String(t.id);
    mRow.title = t.url || "";
    mRow.draggable = true;

    mRow.addEventListener("dragstart", (e) => {
      state.draggedGroupTab = { tabId: t.id, sourceGroupId: gid, index: t.index, title: t.title, url: t.url };
      mRow.classList.add("is-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(t.id));
      }
    });
    mRow.addEventListener("dragend", () => {
      state.draggedGroupTab = null;
      mRow.classList.remove("is-dragging");
      document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
      itemsWrap.querySelectorAll(".group-member-row").forEach((el) => {
        el.classList.remove("drag-over-top", "drag-over-bottom");
      });
    });
    mRow.addEventListener("dragover", (e) => {
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId !== gid || state.draggedGroupTab.tabId === t.id) {
        return;
      }
      e.preventDefault();
      itemsWrap.querySelectorAll(".group-member-row").forEach((el) => {
        if (el !== mRow) el.classList.remove("drag-over-top", "drag-over-bottom");
      });
      const rect = mRow.getBoundingClientRect();
      const placeAfter = e.clientY >= rect.top + rect.height / 2;
      mRow.classList.toggle("drag-over-top", !placeAfter);
      mRow.classList.toggle("drag-over-bottom", placeAfter);
    });
    mRow.addEventListener("dragleave", (e) => {
      if (e.relatedTarget && mRow.contains(e.relatedTarget)) return;
      mRow.classList.remove("drag-over-top", "drag-over-bottom");
    });
    mRow.addEventListener("drop", async (e) => {
      mRow.classList.remove("drag-over-top", "drag-over-bottom");
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId !== gid || state.draggedGroupTab.tabId === t.id) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const dragged = state.draggedGroupTab;
      state.draggedGroupTab = null;
      const rect = mRow.getBoundingClientRect();
      const placeAfter = e.clientY >= rect.top + rect.height / 2;
      let targetIndex = placeAfter ? t.index + 1 : t.index;
      if (dragged.index < targetIndex) targetIndex--;

      const draggedEl = itemsWrap.querySelector(`.group-member-row[data-tab-id="${dragged.tabId}"]`);
      if (draggedEl && draggedEl !== mRow) {
        draggedEl.classList.remove("is-dragging");
        if (placeAfter) {
          mRow.after(draggedEl);
        } else {
          mRow.before(draggedEl);
        }
      }

      await chrome.tabs.move(dragged.tabId, { index: Math.max(0, targetIndex) });
      await appActions.loadTabs();
    });

    const dragHandle = document.createElement("span");
    dragHandle.className = "group-member-drag";
    dragHandle.textContent = "⋮⋮";
    dragHandle.title = "拖动调整顺序，或拖到上方其他分组胶囊";

    const img = document.createElement("img");
    img.className = "tab-favicon";
    img.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
    img.addEventListener("error", () => {
      img.src = FALLBACK_ICON;
    });

    const titleSpan = document.createElement("span");
    titleSpan.className = "group-member-title";
    titleSpan.textContent = t.title || t.url || "无标题标签页";

    const rowActions = document.createElement("div");
    rowActions.className = "group-member-actions";

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "group-member-remove";
    removeBtn.textContent = "移出";
    removeBtn.title = "将该标签移出此分组";
    removeBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await chrome.tabs.ungroup(t.id);
      setStatus(`已将「${(t.title || "标签页").slice(0, 14)}」移出分组`);
      await appActions.loadTabs();
    });

    const closeTabBtn = document.createElement("button");
    closeTabBtn.type = "button";
    closeTabBtn.className = "group-member-close";
    closeTabBtn.textContent = "×";
    closeTabBtn.title = "关闭此标签页";
    closeTabBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await closeTabsByIds([t], `已关闭「${(t.title || "标签页").slice(0, 14)}」`);
    });

    rowActions.append(removeBtn, closeTabBtn);
    mRow.addEventListener("click", () => switchToTab(t));
    mRow.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      appActions.openTabContextMenu(e, t);
    });
    mRow.append(dragHandle, img, titleSpan, rowActions);
    itemsWrap.appendChild(mRow);
  });

  children.push(itemsWrap);
  popover.replaceChildren(...children);

  if (!isSameGroup) {
    document.body.appendChild(backdrop);
    document.body.appendChild(popover);
  } else {
    itemsWrap.scrollTop = prevScrollTop;
  }
}

export function renderGroupsView() {
  const prevScroll = contentList.scrollTop;
  const curWinTabs = state.tabs.filter((t) => t.windowId === state.currentWindowId);
  const existingGroupsMap = new Map();
  const ungroupedTabs = [];

  for (const t of curWinTabs) {
    if (t.groupId && t.groupId !== -1) {
      if (!existingGroupsMap.has(t.groupId)) existingGroupsMap.set(t.groupId, []);
      existingGroupsMap.get(t.groupId).push(t);
    } else if (!t.pinned) {
      ungroupedTabs.push(t);
    }
  }

  if (state.feedModeGroupId !== null && !existingGroupsMap.has(state.feedModeGroupId)) {
    state.feedModeGroupId = null;
  }
  if (state.activeGroupId !== null && !existingGroupsMap.has(state.activeGroupId)) {
    state.activeGroupId = null;
  }

  if (state.flashSortMode) {
    closeGroupPopover();
    closeGroupContextMenu();
    renderGroupSelectionBasket([]);
    renderFlashSortView(existingGroupsMap, ungroupedTabs);
    return;
  }

  renderGroupsDock(existingGroupsMap, ungroupedTabs, curWinTabs);

  const candidates = getAutoGroupCandidates();
  if (existingGroupsMap.size === 0 && ungroupedTabs.length === 0) {
    closeGroupPopover();
    renderGroupSelectionBasket([]);
    contentList.innerHTML =
      '<div class="empty-state">当前窗口暂无可分组的标签页。<br/>打开多个网页后，可在此创建、拖拽或按网站智能分组。</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  if (existingGroupsMap.size === 0) {
    const hintCard = document.createElement("div");
    hintCard.className = "snapshot-edit-empty";
    hintCard.textContent = "暂无已建分组 — 点击上方「+ 新建」、拖拽标签到「+ 新建」，或点击下方网站快速建组";
    frag.appendChild(hintCard);
  }

  // Feed mode banner if active
  if (state.feedModeGroupId !== null && existingGroupsMap.has(state.feedModeGroupId)) {
    const feedGroup = state.tabGroupColorMap.get(state.feedModeGroupId);
    const feedBanner = document.createElement("div");
    feedBanner.className = "feed-mode-banner";
    const feedTxt = document.createElement("span");
    feedTxt.textContent = `⚡ 投喂模式：点击下方标签直接收入「${(feedGroup && feedGroup.title) || "未命名分组"}」`;
    const exitFeedBtn = document.createElement("button");
    exitFeedBtn.type = "button";
    exitFeedBtn.className = "mini-action-btn";
    exitFeedBtn.textContent = "完成";
    exitFeedBtn.addEventListener("click", () => {
      state.feedModeGroupId = null;
      renderGroupsView();
    });
    feedBanner.appendChild(feedTxt);
    feedBanner.appendChild(exitFeedBtn);
    frag.appendChild(feedBanner);
  }

  // Section B: Ungrouped tabs pool
  const poolTitle = document.createElement("div");
  poolTitle.className = "group-section-title";
  poolTitle.style.marginTop = "8px";

  const poolLabel = document.createElement("span");
  poolLabel.textContent = `未分组标签 (${ungroupedTabs.length})`;
  poolTitle.appendChild(poolLabel);
  frag.appendChild(poolTitle);

  if (candidates.length > 0) {
    const chipsWrap = document.createElement("div");
    chipsWrap.className = "domain-suggest-chips";
    candidates.forEach(([domain, dTabs], idx) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "domain-suggest-chip";
      chip.title = `一键将 ${dTabs.length} 个 ${domain} 标签建为分组`;
      const fav = dTabs.find((t) => t.favIconUrl && t.favIconUrl.startsWith("http"))?.favIconUrl;
      const icon = document.createElement("img");
      icon.src = fav || FALLBACK_ICON;
      icon.addEventListener("error", () => {
        icon.src = FALLBACK_ICON;
      });
      const txt = document.createElement("span");
      txt.textContent = `${domain.split(".")[0]} (${dTabs.length}) + 建组`;
      chip.appendChild(icon);
      chip.appendChild(txt);
      chip.addEventListener("click", async () => {
        await createNativeGroupWithTabs(
          dTabs.map((t) => t.id),
          domain.split(".")[0],
          GROUP_COLORS[idx % GROUP_COLORS.length]
        );
        setStatus(`已为 ${dTabs.length} 个 ${domain} 标签创建分组`);
      });
      chipsWrap.appendChild(chip);
    });
    frag.appendChild(chipsWrap);
  }

  if (ungroupedTabs.length === 0) {
    const emptyPool = document.createElement("div");
    emptyPool.className = "snapshot-edit-empty";
    emptyPool.textContent = "当前窗口所有非固定标签都已分组啦";
    frag.appendChild(emptyPool);
  } else {
    const poolList = document.createElement("div");
    poolList.className = "ungrouped-pool-list";
    const isFeedActive = state.feedModeGroupId !== null && existingGroupsMap.has(state.feedModeGroupId);

    const createUngroupedTabRow = (ut) => {
      const isSelected = !isFeedActive && state.selectedUngroupedTabIds.has(ut.id);
      const row = document.createElement("div");
      row.dataset.tabId = String(ut.id);
      row.className = `ungrouped-tab-row${isFeedActive ? " is-feed-target" : ""}${isSelected ? " is-selected" : ""}`;
      row.title = isFeedActive ? "点击直接收入当前分组" : `${ut.title || ut.url || ""}（点击勾选，双击或点 ↗ 跳转，右键菜单）`;
      row.draggable = true;

      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        appActions.openTabContextMenu(e, ut);
      });

      row.addEventListener("dragstart", (e) => {
        state.draggedGroupTab = { tabId: ut.id, sourceGroupId: -1, index: ut.index, title: ut.title, url: ut.url };
        row.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(ut.id));
        }
      });
      row.addEventListener("dragend", () => {
        state.draggedGroupTab = null;
        row.classList.remove("is-dragging");
        document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
      });

      const toggleUngroupedSelect = (nextChecked, shiftKey) => {
        if (shiftKey && state.lastUngroupedCheckedId !== null) {
          const visibleIds = ungroupedTabs.map((t) => t.id);
          const start = visibleIds.indexOf(state.lastUngroupedCheckedId);
          const end = visibleIds.indexOf(ut.id);
          if (start !== -1 && end !== -1) {
            const [lo, hi] = start < end ? [start, end] : [end, start];
            for (let i = lo; i <= hi; i++) {
              if (nextChecked) {
                state.selectedUngroupedTabIds.add(visibleIds[i]);
              } else {
                state.selectedUngroupedTabIds.delete(visibleIds[i]);
              }
            }
            state.lastUngroupedCheckedId = ut.id;
            syncUngroupedSelectionUI(ungroupedTabs);
            return;
          }
        }
        if (nextChecked) {
          state.selectedUngroupedTabIds.add(ut.id);
        } else {
          state.selectedUngroupedTabIds.delete(ut.id);
        }
        state.lastUngroupedCheckedId = ut.id;
        syncUngroupedSelectionUI(ungroupedTabs);
      };

      const dragHandle = document.createElement("span");
      dragHandle.className = "group-member-drag";
      dragHandle.textContent = "⋮⋮";
      dragHandle.title = "拖到上方分组胶囊即可移入";
      dragHandle.addEventListener("click", (e) => e.stopPropagation());

      const img = document.createElement("img");
      img.className = "tab-favicon";
      img.src = ut.favIconUrl && ut.favIconUrl.startsWith("http") ? ut.favIconUrl : FALLBACK_ICON;
      img.addEventListener("error", () => {
        img.src = FALLBACK_ICON;
      });

      const titleSpan = document.createElement("span");
      titleSpan.className = "group-member-title";
      titleSpan.textContent = ut.title || ut.url || "无标题标签页";

      const domSpan = document.createElement("span");
      domSpan.className = "ungrouped-tab-domain";
      domSpan.textContent = getDomain(ut.url);

      row.addEventListener("click", async (e) => {
        if (isFeedActive) {
          await chrome.tabs.group({ tabIds: [ut.id], groupId: state.feedModeGroupId });
          const gTitle = (state.tabGroupColorMap.get(state.feedModeGroupId) || {}).title || "未命名分组";
          setStatus(`已将「${(ut.title || "标签页").slice(0, 14)}」收入「${gTitle}」`);
          await appActions.loadTabs();
          return;
        }
        toggleUngroupedSelect(!state.selectedUngroupedTabIds.has(ut.id), e.shiftKey);
      });

      if (!isFeedActive) {
        row.addEventListener("dblclick", (e) => {
          e.preventDefault();
          switchToTab(ut);
        });
      }

      row.appendChild(dragHandle);
      if (!isFeedActive) {
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = isSelected;
        cb.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleUngroupedSelect(cb.checked, e.shiftKey);
        });
        row.appendChild(cb);
      }
      row.appendChild(img);
      row.appendChild(titleSpan);
      row.appendChild(domSpan);

      if (isFeedActive) {
        const hint = document.createElement("span");
        hint.className = "feed-move-hint";
        hint.textContent = "+ 收入";
        row.appendChild(hint);
      } else {
        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.className = "ungrouped-jump-btn";
        jumpBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
        jumpBtn.title = "切换到此标签页";
        jumpBtn.setAttribute("aria-label", "切换到此标签页");
        jumpBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          switchToTab(ut);
        });
        row.appendChild(jumpBtn);
      }

      return row;
    };

    for (const ut of ungroupedTabs) {
      poolList.appendChild(createUngroupedTabRow(ut));
    }

    frag.appendChild(poolList);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
  contentList.scrollTop = prevScroll;
  renderGroupSelectionBasket(ungroupedTabs);
  renderGroupPopover(existingGroupsMap, ungroupedTabs);
}


export function showGroupDissolveHint(title) {
  if (contentList) contentList.classList.add("group-dissolve-zone-active");
  let hint = document.getElementById("groupDissolveHint");
  if (!hint) {
    hint = document.createElement("div");
    hint.id = "groupDissolveHint";
    hint.className = "group-dissolve-hint";
    document.body.appendChild(hint);
  }
  const dockRect = groupsDockWrap ? groupsDockWrap.getBoundingClientRect() : { bottom: 130 };
  hint.style.top = `${Math.max(0, dockRect.bottom + 10)}px`;
  hint.textContent = `松开即可解散分组「${title || "未命名分组"}」`;
}

export function clearGroupDissolveHint(clearPillIndicators = false) {
  if (contentList) contentList.classList.remove("group-dissolve-zone-active");
  const hint = document.getElementById("groupDissolveHint");
  if (hint) hint.remove();
  if (clearPillIndicators) {
    document
      .querySelectorAll(".group-dock-pill.group-drag-before, .group-dock-pill.group-drag-after, .group-dock-pill.is-dragging")
      .forEach((el) => el.classList.remove("group-drag-before", "group-drag-after", "is-dragging"));
  }
}

