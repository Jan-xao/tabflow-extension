import {
  THUMB_KEY_PREFIX,
  THUMB_META_KEY,
  LEGACY_THUMBS_KEY,
  TRACKING_PARAMS,
  TWO_PART_TLDS,
  DEFAULT_SETTINGS
} from "./shared.js";

export {
  THUMB_KEY_PREFIX,
  THUMB_META_KEY,
  LEGACY_THUMBS_KEY,
  TRACKING_PARAMS,
  TWO_PART_TLDS,
  DEFAULT_SETTINGS
};

export const FALLBACK_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#5b6e64" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18"/></svg>'
  );

export const GROUP_COLORS = ["green", "blue", "purple", "cyan", "orange", "pink", "yellow"];
export const GROUP_COLOR_HEX = {
  grey: "#64748b",
  blue: "#3b82f6",
  red: "#ef4444",
  yellow: "#eab308",
  green: "#22c55e",
  pink: "#ec4899",
  purple: "#a855f7",
  cyan: "#06b6d4",
  orange: "#f97316"
};

export const state = {
  tabs: [],
  filteredTabs: [],
  tabGroupColorMap: new Map(),
  view: "tabs", // "tabs" | "groups" | "overview" | "snapshots"
  sortBy: "default", // "default" | "recent" | "oldest" | "title"
  query: "",
  selectedIndex: -1,
  allWindows: true,
  currentWindowId: null,
  windowIndexMap: new Map(),
  collapsedDomains: new Set(),
  collapsedFlatGroups: new Set(),
  selectedDomains: new Set(),
  expandedPopoverDomains: new Set(),
  expandedSnapshots: new Set(),
  editingSnapshotId: null,
  renamingSnapshotId: null,
  manualAddSnapshotId: null,
  pendingDeleteSnapshotId: null,
  pendingConfirmAction: null,
  snapshotModalMode: "new",
  snapshots: [],
  thumbnails: {},
  hasTabPreviewPermission: false,
  settings: { ...DEFAULT_SETTINGS },
  multiSelect: false,
  selectedTabIds: new Set(),
  lastCheckedTabId: null,
  lastClosedTabs: [],
  discardMode: false,
  discardExcludedIds: new Set(),
  dedupeMode: false,
  editingNativeGroupId: null,
  selectedUngroupedTabIds: new Set(),
  lastUngroupedCheckedId: null,
  basketPreviewOpen: false,
  draggedGroupTab: null,
  draggedListTab: null,
  draggedDockGroup: null,
  isReorderingTab: false,
  suppressAutoReloadUntil: 0,
  groupModalMode: "new",
  groupModalSource: "batch",
  groupModalTargetTab: null,
  batchGroupColor: "blue",
  statusFilter: null,
  activeGroupId: null,
  popoverSameDomainExpandedGroupId: null,
  popoverColorPickerGroupId: null,
  popoverRenamingGroupId: null,
  dockCreatingGroup: false,
  dockCreatePendingTabIds: null,
  feedModeGroupId: null,
  flashSortMode: false,
  flashSkippedIds: new Set(),
  flashHistory: [],
  flashCreatingGroup: false
};

export const searchInput = document.getElementById("searchInput");
export const clearSearchBtn = document.getElementById("clearSearchBtn");
export const contentList = document.getElementById("contentList");
export const tabStats = document.getElementById("tabStats");
export const statusMsg = document.getElementById("statusMsg");
export const undoBtn = document.getElementById("undoBtn");
export const dupeBadge = document.getElementById("dupeBadge");
export const snapshotBar = document.getElementById("snapshotBar");
export const snapshotNameInput = document.getElementById("snapshotNameInput");
export const allWindowsToggle = document.getElementById("allWindowsToggle");
export const groupsToolbar = document.getElementById("groupsToolbar");
export const groupsDockWrap = document.getElementById("groupsDockWrap");
export const groupsFlashBtn = document.getElementById("groupsFlashBtn");
export const groupSelectionBasket = document.getElementById("groupSelectionBasket");
export const dedupeBar = document.getElementById("dedupeBar");
export const dedupeCountText = document.getElementById("dedupeCountText");
export const cleanDedupeConfirmBtn = document.getElementById("cleanDedupeConfirmBtn");
export const dedupeBtn = document.getElementById("dedupeBtn");
export const discardBar = document.getElementById("discardBar");
export const discardMinutesSelect = document.getElementById("discardMinutesSelect");
export const discardCountText = document.getElementById("discardCountText");
export const discardConfirmBtn = document.getElementById("discardConfirmBtn");
export const discardCancelBtn = document.getElementById("discardCancelBtn");
export const discardBtn = document.getElementById("discardBtn");
export const batchBar = document.getElementById("batchBar");
export const batchCountText = document.getElementById("batchCountText");
export const batchGroupBtn = document.getElementById("batchGroupBtn");
export const multiSelectBtn = document.getElementById("multiSelectBtn");
export const settingsModal = document.getElementById("settingsModal");
export const snapshotModal = document.getElementById("snapshotModal");
export const groupModal = document.getElementById("groupModal");
export const batchGroupTitleInput = document.getElementById("batchGroupTitleInput");
export const groupModalHint = document.getElementById("groupModalHint");
export const confirmDeleteModal = document.getElementById("confirmDeleteModal");
export const batchSnapshotBtn = document.getElementById("batchSnapshotBtn");
export const batchSnapshotNameInput = document.getElementById("batchSnapshotNameInput");
export const snapshotModalHint = document.getElementById("snapshotModalHint");

export const omniFilterBox = document.getElementById("omniFilterBox");
export const domainFilterBtn = document.getElementById("domainFilterBtn");
export const domainPopover = document.getElementById("domainPopover");
export const selectAllMatchedDomainsBtn = document.getElementById("selectAllMatchedDomainsBtn");
export const clearDomainFilterBtn = document.getElementById("clearDomainFilterBtn");
export const viewOptionsAnchor = document.getElementById("viewOptionsAnchor");
export const viewOptionsBtn = document.getElementById("viewOptionsBtn");
export const viewOptionsPopover = document.getElementById("viewOptionsPopover");
export const viewOptionsLabel = document.getElementById("viewOptionsLabel");

export const uiMeta = {
  tabContextMenuOpenedAt: 0,
  groupContextMenuOpenedAt: 0,
  lastPillLabelClick: null
};

// Late-bound orchestrator actions to keep module dependency graph strictly acyclic
export const appActions = {};
