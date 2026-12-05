import {
  FALLBACK_ICON,
  GROUP_COLOR_HEX,
  state,
  contentList,
  snapshotNameInput,
  snapshotModal,
  confirmDeleteModal,
  batchSnapshotBtn,
  batchSnapshotNameInput,
  snapshotModalHint,
  appActions
} from "./state.js";
import {
  isSidePanelMode,
  getDomain,
  setStatus,
  normalizeSnapshotTabOrder,
  openAccessibleModal,
  closeAccessibleModal
} from "./utils.js";
import { loadSnapshots } from "./storage.js";
import { validateAndNormalizeImportedSnapshot } from "./shared.js";

export async function restoreSnapshot(snap, inCurrentWindow = false) {
  const validTabs = (snap.tabs || []).filter((t) => t.url);
  if (validTabs.length === 0) return;

  let targetWindowId;
  const createdTabs = [];

  if (inCurrentWindow) {
    targetWindowId = state.currentWindowId;
    for (const t of validTabs) {
      const created = await chrome.tabs.create({
        windowId: targetWindowId,
        url: t.url,
        pinned: Boolean(t.pinned),
        active: false
      });
      createdTabs.push({ created, meta: t });
    }
  } else {
    const win = await chrome.windows.create({ url: validTabs[0].url });
    targetWindowId = win.id;
    const firstTab = win.tabs && win.tabs[0];
    if (firstTab) {
      if (validTabs[0].pinned) {
        await chrome.tabs.update(firstTab.id, { pinned: true });
      }
      createdTabs.push({ created: firstTab, meta: validTabs[0] });
    }
    for (let i = 1; i < validTabs.length; i++) {
      const t = validTabs[i];
      const created = await chrome.tabs.create({
        windowId: targetWindowId,
        url: t.url,
        pinned: Boolean(t.pinned),
        active: false
      });
      createdTabs.push({ created, meta: t });
    }
  }

  if (snap.groups && Object.keys(snap.groups).length > 0) {
    const byGroupKey = new Map();
    for (const item of createdTabs) {
      if (item.meta.groupKey && !item.meta.pinned) {
        if (!byGroupKey.has(item.meta.groupKey)) byGroupKey.set(item.meta.groupKey, []);
        byGroupKey.get(item.meta.groupKey).push(item.created.id);
      }
    }
    for (const [groupKey, tabIds] of byGroupKey.entries()) {
      const groupMeta = snap.groups[groupKey];
      if (!groupMeta || tabIds.length === 0) continue;
      try {
        const gid = await chrome.tabs.group({
          tabIds,
          createProperties: { windowId: targetWindowId }
        });
        await chrome.tabGroups.update(gid, {
          title: groupMeta.title || "",
          color: groupMeta.color || "blue",
          collapsed: Boolean(groupMeta.collapsed)
        });
      } catch {
        // Ignore if group update fails
      }
    }
  }

  setStatus(`已恢复工作区「${snap.name}」（${validTabs.length} 个标签）`);
}


export function openConfirmModal({ title, message, confirmLabel = "确认", onConfirm }) {
  const titleEl = document.getElementById("confirmDeleteTitle");
  const textEl = document.getElementById("confirmDeleteText");
  const btnEl = document.getElementById("confirmDeleteModalBtn");
  if (titleEl) titleEl.textContent = title || "确认操作";
  if (textEl) textEl.textContent = message || "确定要执行此操作吗？";
  if (btnEl) btnEl.textContent = confirmLabel;
  state.pendingConfirmAction = typeof onConfirm === "function" ? onConfirm : null;
  openAccessibleModal(confirmDeleteModal, document.getElementById("cancelDeleteModalBtn"));
}

export function closeConfirmModal() {
  state.pendingDeleteSnapshotId = null;
  state.pendingConfirmAction = null;
  closeAccessibleModal(confirmDeleteModal);
}

export function openDeleteSnapshotModal(snap) {
  state.pendingDeleteSnapshotId = snap.id;
  openConfirmModal({
    title: "确认删除快照",
    message: `确定要删除快照「${snap.name}」（共 ${snap.tabs.length} 个标签）吗？删除后无法恢复。`,
    confirmLabel: "确认删除",
    onConfirm: async () => {
      const targetId = snap.id;
      state.snapshots = state.snapshots.filter((s) => s.id !== targetId);
      state.expandedSnapshots.delete(targetId);
      if (state.editingSnapshotId === targetId) state.editingSnapshotId = null;
      if (state.renamingSnapshotId === targetId) state.renamingSnapshotId = null;
      if (state.manualAddSnapshotId === targetId) state.manualAddSnapshotId = null;
      await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
      setStatus(`已删除工作区「${snap.name}」`);
      renderSnapshotsView();
    }
  });
}

export function renderSnapshotsView() {
  if (state.snapshots.length === 0) {
    contentList.innerHTML =
      '<div class="empty-state">暂无工作区快照。<br/>在下方输入名称并点击“保存当前窗口”，即可暂存标签、固定状态与原生分组。</div>';
    return;
  }

  const prevListScroll = contentList.scrollTop;
  const prevItemScrolls = new Map();
  contentList.querySelectorAll(".snapshot-card[data-snap-id]").forEach((c) => {
    const itemsEl = c.querySelector(".snapshot-items");
    if (itemsEl) prevItemScrolls.set(c.dataset.snapId, itemsEl.scrollTop);
  });

  const frag = document.createDocumentFragment();
  for (const snap of state.snapshots) {
    const isEditing = state.editingSnapshotId === snap.id;
    const isRenaming = state.renamingSnapshotId === snap.id;
    const card = document.createElement("div");
    card.className = "snapshot-card";
    card.dataset.snapId = snap.id;

    const head = document.createElement("div");
    head.className = "snapshot-head";

    const topRow = document.createElement("div");
    topRow.className = "snapshot-top-row";

    const meta = document.createElement("div");
    meta.className = "snapshot-meta";

    if (isRenaming) {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "snapshot-rename-input";
      input.maxLength = 15;
      input.value = snap.name.slice(0, 15);
      let handled = false;
      const commitRename = async () => {
        if (handled) return;
        handled = true;
        const nextName = input.value.trim().slice(0, 15);
        state.renamingSnapshotId = null;
        if (nextName && nextName !== snap.name) {
          snap.name = nextName;
          await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
          setStatus(`快照已重命名为「${nextName}」`);
        }
        renderSnapshotsView();
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitRename();
        } else if (e.key === "Escape") {
          e.preventDefault();
          handled = true;
          state.renamingSnapshotId = null;
          renderSnapshotsView();
        }
      });
      input.addEventListener("blur", commitRename);
      meta.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const h3 = document.createElement("h3");
      h3.textContent = snap.name;
      h3.title = "双击修改名称（最多15字）";
      h3.addEventListener("dblclick", () => {
        state.renamingSnapshotId = snap.id;
        renderSnapshotsView();
      });
      meta.appendChild(h3);
    }

    const p = document.createElement("p");
    const groupCount = snap.groups ? Object.keys(snap.groups).length : 0;
    p.textContent = `${snap.tabs.length} 个标签${groupCount ? ` · ${groupCount} 个分组` : ""} · ${new Date(
      snap.createdAt
    ).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    })}`;
    meta.appendChild(p);

    const isExpanded = isEditing || state.expandedSnapshots.has(snap.id);
    const previewBtn = document.createElement("button");
    previewBtn.className = "mini-action-btn";
    previewBtn.textContent = isExpanded ? "收起明细" : "展开明细";
    previewBtn.disabled = isEditing;
    previewBtn.addEventListener("click", () => {
      if (state.expandedSnapshots.has(snap.id)) {
        state.expandedSnapshots.delete(snap.id);
      } else {
        state.expandedSnapshots.add(snap.id);
      }
      renderSnapshotsView();
    });

    topRow.appendChild(meta);
    topRow.appendChild(previewBtn);

    const actionsRow = document.createElement("div");
    actionsRow.className = "snapshot-actions-row";

    const leftActions = document.createElement("div");
    leftActions.className = "domain-actions";

    const restoreBtn = document.createElement("button");
    restoreBtn.className = "mini-action-btn primary-outline";
    restoreBtn.textContent = "新窗口打开";
    restoreBtn.disabled = snap.tabs.length === 0;
    restoreBtn.addEventListener("click", () => restoreSnapshot(snap, false));

    const appendBtn = document.createElement("button");
    appendBtn.className = "mini-action-btn";
    appendBtn.textContent = "追加到当前窗口";
    appendBtn.disabled = snap.tabs.length === 0;
    appendBtn.addEventListener("click", () => restoreSnapshot(snap, true));

    leftActions.appendChild(restoreBtn);
    leftActions.appendChild(appendBtn);

    const rightActions = document.createElement("div");
    rightActions.className = "domain-actions";

    const editBtn = document.createElement("button");
    editBtn.className = `mini-action-btn snapshot-edit-btn${isEditing ? " primary-outline" : ""}`;
    editBtn.textContent = isEditing ? "完成" : "编辑";
    editBtn.addEventListener("click", () => {
      if (isEditing) {
        state.editingSnapshotId = null;
        state.manualAddSnapshotId = null;
        setStatus(`已保存快照「${snap.name}」`);
      } else {
        state.editingSnapshotId = snap.id;
        state.manualAddSnapshotId = null;
        state.expandedSnapshots.add(snap.id);
      }
      renderSnapshotsView();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "mini-action-btn danger";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => openDeleteSnapshotModal(snap));

    rightActions.appendChild(editBtn);
    rightActions.appendChild(delBtn);

    actionsRow.appendChild(leftActions);
    actionsRow.appendChild(rightActions);

    head.appendChild(topRow);
    head.appendChild(actionsRow);
    card.appendChild(head);

    if (isExpanded) {
      const itemsWrap = document.createElement("div");
      itemsWrap.className = "snapshot-items";

      if (isEditing) {
        normalizeSnapshotTabOrder(snap);
        if (snap.tabs.length === 0) {
          const emptyHint = document.createElement("div");
          emptyHint.className = "snapshot-edit-empty";
          emptyHint.textContent = "当前快照暂无标签，可通过下方按钮添加";
          itemsWrap.appendChild(emptyHint);
        } else {
          let dragSrcIdx = null;
          snap.tabs.forEach((t, idx) => {
            if (idx > 0 && snap.tabs[idx - 1].pinned && !t.pinned) {
              const divider = document.createElement("div");
              divider.className = "snapshot-zone-divider";
              divider.title = "固定区与普通区分隔线";
              itemsWrap.appendChild(divider);
            }

            const row = document.createElement("div");
            row.className = `snapshot-edit-row${t.pinned ? " is-pinned-row" : ""}`;
            row.draggable = true;

            row.addEventListener("dragstart", (e) => {
              dragSrcIdx = idx;
              row.classList.add("is-dragging");
              itemsWrap.classList.add(t.pinned ? "dragging-pinned" : "dragging-normal");
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(idx));
              }
            });
            row.addEventListener("dragend", () => {
              dragSrcIdx = null;
              row.classList.remove("is-dragging");
              itemsWrap.classList.remove("dragging-pinned", "dragging-normal");
              itemsWrap.querySelectorAll(".snapshot-edit-row").forEach((el) => {
                el.classList.remove("drag-over-top", "drag-over-bottom");
              });
            });
            row.addEventListener("dragover", (e) => {
              if (dragSrcIdx === null || dragSrcIdx === idx) return;
              const srcTab = snap.tabs[dragSrcIdx];
              if (!srcTab || Boolean(srcTab.pinned) !== Boolean(t.pinned)) {
                return;
              }
              e.preventDefault();
              const rect = row.getBoundingClientRect();
              const placeAfter = e.clientY >= rect.top + rect.height / 2;
              row.classList.toggle("drag-over-top", !placeAfter);
              row.classList.toggle("drag-over-bottom", placeAfter);
            });
            row.addEventListener("dragleave", () => {
              row.classList.remove("drag-over-top", "drag-over-bottom");
            });
            row.addEventListener("drop", async (e) => {
              row.classList.remove("drag-over-top", "drag-over-bottom");
              if (dragSrcIdx === null || dragSrcIdx === idx) return;
              const srcTab = snap.tabs[dragSrcIdx];
              if (!srcTab || Boolean(srcTab.pinned) !== Boolean(t.pinned)) {
                return;
              }
              e.preventDefault();
              const rect = row.getBoundingClientRect();
              const placeAfter = e.clientY >= rect.top + rect.height / 2;

              let insertIdx = placeAfter ? idx + 1 : idx;
              const [moved] = snap.tabs.splice(dragSrcIdx, 1);
              if (dragSrcIdx < insertIdx) insertIdx--;
              snap.tabs.splice(insertIdx, 0, moved);
              normalizeSnapshotTabOrder(snap);
              dragSrcIdx = null;

              await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
              renderSnapshotsView();
            });

            const handle = document.createElement("span");
            handle.className = "snapshot-drag-handle";
            handle.textContent = "⋮⋮";
            handle.title = "拖动调整同区顺序";

            const titleSpan = document.createElement("span");
            titleSpan.className = "snapshot-edit-title";
            titleSpan.textContent = t.title || t.url;
            titleSpan.title = t.url;

            const itemActions = document.createElement("div");
            itemActions.className = "snapshot-item-actions";

            const pinBtn = document.createElement("button");
            pinBtn.type = "button";
            pinBtn.className = `snapshot-pin-btn${t.pinned ? " is-pinned" : ""}`;
            pinBtn.textContent = t.pinned ? "已固定" : "固定";
            pinBtn.title = t.pinned ? "取消固定" : "恢复时固定此标签";
            pinBtn.addEventListener("click", async () => {
              t.pinned = !t.pinned;
              normalizeSnapshotTabOrder(snap);
              await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
              renderSnapshotsView();
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "snapshot-remove-btn";
            removeBtn.textContent = "×";
            removeBtn.title = "从快照中移除";
            removeBtn.addEventListener("click", () => {
              const itemTitle = (t.title || t.url || "该网页").slice(0, 24);
              openConfirmModal({
                title: "确认移除网页",
                message: `确定要从快照「${snap.name}」中移除「${itemTitle}」吗？此操作无法撤销。`,
                confirmLabel: "确认移除",
                onConfirm: async () => {
                  snap.tabs.splice(idx, 1);
                  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
                  renderSnapshotsView();
                }
              });
            });

            itemActions.appendChild(pinBtn);
            itemActions.appendChild(removeBtn);

            row.appendChild(handle);
            row.appendChild(titleSpan);
            row.appendChild(itemActions);
            itemsWrap.appendChild(row);
          });
        }

        const addBar = document.createElement("div");
        addBar.className = "snapshot-add-bar";

        const addCurrentBtn = document.createElement("button");
        addCurrentBtn.type = "button";
        addCurrentBtn.className = "mini-action-btn primary-outline";
        addCurrentBtn.textContent = "+ 加入当前网页";
        addCurrentBtn.addEventListener("click", async () => {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!activeTab || !activeTab.url || activeTab.url.startsWith("chrome://")) {
            setStatus("当前标签页不支持添加到快照");
            return;
          }
          const exists = snap.tabs.some((item) => item.url === activeTab.url);
          if (exists) {
            setStatus("我已经在啦，不要重复添加喔～");
            return;
          }
          snap.tabs.push({
            title: activeTab.title || activeTab.url,
            url: activeTab.url,
            pinned: Boolean(activeTab.pinned),
            groupKey: null
          });
          normalizeSnapshotTabOrder(snap);
          await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
          setStatus(`已将「${(activeTab.title || activeTab.url).slice(0, 18)}」加入快照`);
          renderSnapshotsView();
        });

        const toggleManualBtn = document.createElement("button");
        toggleManualBtn.type = "button";
        toggleManualBtn.className = "mini-action-btn";
        toggleManualBtn.textContent =
          state.manualAddSnapshotId === snap.id ? "收起手动添加" : "+ 手动添加网址";
        toggleManualBtn.addEventListener("click", () => {
          state.manualAddSnapshotId = state.manualAddSnapshotId === snap.id ? null : snap.id;
          renderSnapshotsView();
        });

        addBar.appendChild(addCurrentBtn);
        addBar.appendChild(toggleManualBtn);
        itemsWrap.appendChild(addBar);

        if (state.manualAddSnapshotId === snap.id) {
          const form = document.createElement("div");
          form.className = "snapshot-manual-form";

          const urlInput = document.createElement("input");
          urlInput.type = "text";
          urlInput.placeholder = "输入网址（如：https://github.com）";

          const nameInput = document.createElement("input");
          nameInput.type = "text";
          nameInput.placeholder = "网页标题（可选，留空自动使用域名）";

          const formActions = document.createElement("div");
          formActions.className = "snapshot-manual-actions";

          const cancelAddBtn = document.createElement("button");
          cancelAddBtn.type = "button";
          cancelAddBtn.className = "mini-action-btn";
          cancelAddBtn.textContent = "取消";
          cancelAddBtn.addEventListener("click", () => {
            state.manualAddSnapshotId = null;
            renderSnapshotsView();
          });

          const confirmAddBtn = document.createElement("button");
          confirmAddBtn.type = "button";
          confirmAddBtn.className = "mini-action-btn primary-outline";
          confirmAddBtn.textContent = "添加";
          const doManualAdd = async () => {
            let rawUrl = urlInput.value.trim();
            if (!rawUrl) {
              urlInput.focus();
              return;
            }
            if (!/^https?:\/\//i.test(rawUrl)) {
              rawUrl = `https://${rawUrl}`;
            }
            let parsed;
            try {
              parsed = new URL(rawUrl);
            } catch {
              setStatus("请输入有效的网址");
              urlInput.focus();
              return;
            }
            if (snap.tabs.some((item) => item.url === parsed.toString())) {
              setStatus("我已经在啦，不要重复添加喔～");
              return;
            }
            const customTitle = nameInput.value.trim() || parsed.hostname.replace(/^www\./, "");
            snap.tabs.push({
              title: customTitle,
              url: parsed.toString(),
              pinned: false,
              groupKey: null
            });
            state.manualAddSnapshotId = null;
            await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
            setStatus(`已添加「${customTitle}」到快照`);
            renderSnapshotsView();
          };
          confirmAddBtn.addEventListener("click", doManualAdd);
          urlInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              doManualAdd();
            }
          });
          nameInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              doManualAdd();
            }
          });

          formActions.appendChild(cancelAddBtn);
          formActions.appendChild(confirmAddBtn);
          form.appendChild(urlInput);
          form.appendChild(nameInput);
          form.appendChild(formActions);
          itemsWrap.appendChild(form);
          requestAnimationFrame(() => urlInput.focus());
        }
      } else {
        for (const t of snap.tabs) {
          const btn = document.createElement("button");
          btn.className = "snapshot-tab-link";
          btn.title = t.url;

          const titleSpan = document.createElement("span");
          titleSpan.className = "snapshot-tab-title";
          titleSpan.textContent = t.title || t.url;
          btn.appendChild(titleSpan);

          if (t.pinned) {
            const badge = document.createElement("span");
            badge.className = "snapshot-tab-badge";
            badge.textContent = "固定";
            btn.appendChild(badge);
          } else if (t.groupKey && snap.groups && snap.groups[t.groupKey]) {
            const badge = document.createElement("span");
            badge.className = "snapshot-tab-badge";
            badge.textContent = snap.groups[t.groupKey].title || "分组";
            btn.appendChild(badge);
          }

          btn.addEventListener("click", async () => {
            await chrome.tabs.create({ url: t.url, active: true });
          });
          itemsWrap.appendChild(btn);
        }
      }
      card.appendChild(itemsWrap);
    }

    frag.appendChild(card);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
  contentList.scrollTop = prevListScroll;
  contentList.querySelectorAll(".snapshot-card[data-snap-id]").forEach((c) => {
    const savedScroll = prevItemScrolls.get(c.dataset.snapId);
    if (savedScroll !== undefined) {
      const itemsEl = c.querySelector(".snapshot-items");
      if (itemsEl) itemsEl.scrollTop = savedScroll;
    }
  });
}


export function setSnapshotModalMode(mode) {
  state.snapshotModalMode = mode === "append" ? "append" : "new";
  const newField = document.getElementById("snapshotNewNameField");
  const targetField = document.getElementById("snapshotTargetField");
  const confirmBtn = document.getElementById("confirmSnapshotModalBtn");
  document.querySelectorAll(".snapshot-modal-tabs .view-tab").forEach((btn) => {
    const active = btn.dataset.snapMode === state.snapshotModalMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  if (newField) newField.classList.toggle("hidden", state.snapshotModalMode !== "new");
  if (targetField) targetField.classList.toggle("hidden", state.snapshotModalMode !== "append");
  if (confirmBtn) {
    confirmBtn.textContent = state.snapshotModalMode === "append" ? "追加到快照" : "保存快照";
  }
}

export async function openBatchSnapshotModal() {
  const selectedTabs = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.url && !t.url.startsWith("chrome://")
  );
  if (selectedTabs.length < 2) {
    setStatus("请至少选择 2 个有效网页标签后再添加到快照");
    return;
  }
  await loadSnapshots();

  const targetSelect = document.getElementById("targetSnapshotSelect");
  const appendTabBtn = document.querySelector('.snapshot-modal-tabs .view-tab[data-snap-mode="append"]');
  if (targetSelect) {
    targetSelect.innerHTML = "";
    for (const s of state.snapshots) {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = `${s.name}（${s.tabs.length} 个标签）`;
      targetSelect.appendChild(opt);
    }
  }
  if (appendTabBtn) {
    appendTabBtn.disabled = state.snapshots.length === 0;
    appendTabBtn.title = state.snapshots.length === 0 ? "暂无已有快照" : "";
  }

  setSnapshotModalMode("new");
  if (snapshotModalHint) {
    snapshotModalHint.textContent = `已选择 ${selectedTabs.length} 个标签页`;
  }
  if (batchSnapshotNameInput) {
    batchSnapshotNameInput.value = "";
  }
  openAccessibleModal(snapshotModal, batchSnapshotNameInput);
}

export function closeBatchSnapshotModal() {
  closeAccessibleModal(snapshotModal);
}

function buildSnapshotGroupMeta(groupId) {
  const gInfo = state.tabGroupColorMap.get(groupId);
  return {
    title: (gInfo && gInfo.title) || "",
    color: (gInfo && gInfo.colorName) || "blue",
    collapsed: Boolean(gInfo && gInfo.collapsed)
  };
}

export async function saveBatchSnapshot() {
  const selectedTabs = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.url && !t.url.startsWith("chrome://")
  );
  if (selectedTabs.length < 2) {
    closeBatchSnapshotModal();
    setStatus("请至少选择 2 个有效网页标签");
    return;
  }

  await loadSnapshots();

  if (state.snapshotModalMode === "append") {
    const targetSelect = document.getElementById("targetSnapshotSelect");
    const targetId = targetSelect ? targetSelect.value : null;
    const targetSnap = state.snapshots.find((s) => s.id === targetId);
    if (!targetSnap) {
      setStatus("请选择要追加的目标快照");
      return;
    }
    const existingUrls = new Set(targetSnap.tabs.map((t) => t.url));
    let addedCount = 0;
    let skippedCount = 0;
    if (!targetSnap.groups) targetSnap.groups = {};

    for (const t of selectedTabs) {
      if (existingUrls.has(t.url)) {
        skippedCount++;
        continue;
      }
      if (t.groupId && t.groupId !== -1 && !targetSnap.groups[String(t.groupId)]) {
        targetSnap.groups[String(t.groupId)] = buildSnapshotGroupMeta(t.groupId);
      }
      targetSnap.tabs.push({
        title: t.title,
        url: t.url,
        pinned: Boolean(t.pinned),
        groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
      });
      existingUrls.add(t.url);
      addedCount++;
    }

    await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
    closeBatchSnapshotModal();
    state.multiSelect = false;
    state.selectedTabIds.clear();
    state.lastCheckedTabId = null;
    appActions.updateBatchBar();
    appActions.render();
    setStatus(
      skippedCount > 0
        ? `已向「${targetSnap.name}」追加 ${addedCount} 个标签（跳过 ${skippedCount} 个重复）`
        : `已向「${targetSnap.name}」追加 ${addedCount} 个标签`
    );
    return;
  }

  const name =
    (batchSnapshotNameInput && batchSnapshotNameInput.value.trim()) ||
    `工作区 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;

  const groupsMap = {};
  for (const t of selectedTabs) {
    if (t.groupId && t.groupId !== -1 && !groupsMap[String(t.groupId)]) {
      groupsMap[String(t.groupId)] = buildSnapshotGroupMeta(t.groupId);
    }
  }

  const snapshot = {
    id: String(Date.now()),
    name,
    createdAt: Date.now(),
    groups: groupsMap,
    tabs: selectedTabs.map((t) => ({
      title: t.title,
      url: t.url,
      pinned: Boolean(t.pinned),
      groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
    }))
  };

  state.snapshots.unshift(snapshot);
  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });

  closeBatchSnapshotModal();
  state.multiSelect = false;
  state.selectedTabIds.clear();
  state.lastCheckedTabId = null;
  appActions.updateBatchBar();
  appActions.render();
  setStatus(`已将 ${snapshot.tabs.length} 个标签保存到快照「${name}」`);
}


export function bindSnapshotEvents() {
  document.querySelectorAll(".snapshot-modal-tabs .view-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      setSnapshotModalMode(btn.dataset.snapMode);
      if (state.snapshotModalMode === "new" && batchSnapshotNameInput) {
        batchSnapshotNameInput.focus();
      }
    });
  });

  if (batchSnapshotBtn) {
    batchSnapshotBtn.addEventListener("click", openBatchSnapshotModal);
  }

  const closeSnapshotModalBtn = document.getElementById("closeSnapshotModalBtn");
  const cancelSnapshotModalBtn = document.getElementById("cancelSnapshotModalBtn");
  const confirmSnapshotModalBtn = document.getElementById("confirmSnapshotModalBtn");

  if (closeSnapshotModalBtn) closeSnapshotModalBtn.addEventListener("click", closeBatchSnapshotModal);
  if (cancelSnapshotModalBtn) cancelSnapshotModalBtn.addEventListener("click", closeBatchSnapshotModal);
  if (confirmSnapshotModalBtn) confirmSnapshotModalBtn.addEventListener("click", saveBatchSnapshot);
  if (snapshotModal) {
    snapshotModal.addEventListener("click", (e) => {
      if (e.target === snapshotModal) closeBatchSnapshotModal();
    });
  }
  if (batchSnapshotNameInput) {
    batchSnapshotNameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveBatchSnapshot();
      }
    });
  }

  const closeDeleteModalBtn = document.getElementById("closeDeleteModalBtn");
  const cancelDeleteModalBtn = document.getElementById("cancelDeleteModalBtn");
  const confirmDeleteModalBtn = document.getElementById("confirmDeleteModalBtn");

  if (closeDeleteModalBtn) closeDeleteModalBtn.addEventListener("click", closeConfirmModal);
  if (cancelDeleteModalBtn) cancelDeleteModalBtn.addEventListener("click", closeConfirmModal);
  if (confirmDeleteModal) {
    confirmDeleteModal.addEventListener("click", (e) => {
      if (e.target === confirmDeleteModal) closeConfirmModal();
    });
  }
  if (confirmDeleteModalBtn) {
    confirmDeleteModalBtn.addEventListener("click", async () => {
      const action = state.pendingConfirmAction;
      closeConfirmModal();
      if (typeof action === "function") {
        await action();
      }
    });
  }


  document.getElementById("saveSnapshotBtn").addEventListener("click", async () => {
    const win = await chrome.windows.getCurrent();
    const curTabs = await chrome.tabs.query({ windowId: win.id });
    const rawGroups = await chrome.tabGroups.query({ windowId: win.id });
    const groupsMap = {};
    for (const g of rawGroups) {
      groupsMap[String(g.id)] = {
        title: g.title || "",
        color: g.color || "blue",
        collapsed: Boolean(g.collapsed)
      };
    }

    const name =
      snapshotNameInput.value.trim() ||
      `工作区 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;

    const snapshot = {
      id: String(Date.now()),
      name,
      createdAt: Date.now(),
      groups: groupsMap,
      tabs: curTabs
        .filter((t) => t.url && !t.url.startsWith("chrome://"))
        .map((t) => ({
          title: t.title,
          url: t.url,
          pinned: Boolean(t.pinned),
          groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
        }))
    };

    await loadSnapshots();
    state.snapshots.unshift(snapshot);
    await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
    snapshotNameInput.value = "";
    setStatus(`已保存「${name}」（${snapshot.tabs.length} 个标签）`);
    appActions.render();
  });

  document.getElementById("exportSnapshotsBtn").addEventListener("click", async () => {
    await loadSnapshots();
    if (state.snapshots.length === 0) {
      setStatus("没有可导出的快照");
      return;
    }
    const blob = new Blob([JSON.stringify(state.snapshots, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tabflow-snapshots-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`已导出 ${state.snapshots.length} 个工作区快照`);
  });

  const importSnapshotsInput = document.getElementById("importSnapshotsInput");
  document.getElementById("importSnapshotsBtn").addEventListener("click", () => {
    importSnapshotsInput.click();
  });

  importSnapshotsInput.addEventListener("change", async () => {
    const file = importSnapshotsInput.files && importSnapshotsInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error("Invalid format");
      await loadSnapshots();
      const existingIds = new Set(state.snapshots.map((s) => s.id));
      let added = 0;
      let skipped = 0;
      for (const item of parsed) {
        const normalized = validateAndNormalizeImportedSnapshot(item);
        if (!normalized || existingIds.has(normalized.id)) {
          skipped++;
          continue;
        }
        existingIds.add(normalized.id);
        state.snapshots.push(normalized);
        added++;
      }
      await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
      setStatus(
        skipped > 0
          ? `成功导入 ${added} 个工作区快照（跳过 ${skipped} 个重复或无效项）`
          : `成功导入 ${added} 个工作区快照`
      );
      renderSnapshotsView();
    } catch {
      setStatus("导入失败：请确认选择的是有效的 TabFlow JSON 文件");
    } finally {
      importSnapshotsInput.value = "";
    }
  });

}
