/**
 * YPmind - PDF 분석 및 마인드맵 스튜디오
 * Windows 스타일 마인드맵 제작 및 계층적 노드 구조 편집/내보내기 애플리케이션
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  MindmapNode,
  parseMarkdownToMindmap,
  exportMindmapToMarkdown,
  addChildNode,
  addSiblingNode,
  deleteNode,
  updateNodeText,
  toggleNodeCollapse,
  toggleNodeInverted,
  toggleNodeStrikethrough,
  moveNodeOrder,
  promoteNode,
  demoteNode,
  reparentNode,
  moveOrReorderNode,
  DropPosition,
  setAllCollapsed,
  expandToLevel,
  countNodes,
  findNodeById,
  cloneTree,
  searchNodes,
  expandAncestorsOfNodes,
  getImageStoreSnapshot,
  hydrateImageStore,
  transferCollapsedStates,
  findMatchingNodeId,
  findNearestVisibleNodeId,
  collapseNodeSubtreeAndGetParent,
  stripFileExtension,
  isPlaceholderRootTitle,
  hasExplicitH1Heading,
} from './utils/mindmapParser.ts';

import { WindowsTitleBar } from './components/WindowsTitleBar.tsx';
import { RibbonToolbar, ViewMode } from './components/RibbonToolbar.tsx';
import { MindmapCanvas } from './components/MindmapCanvas.tsx';
import {
  FolderExplorerSidebar,
  FolderTreeNode,
  OpenedFolderEntry,
} from './components/FolderExplorerSidebar.tsx';
import { MindmapTabBar, MindmapTabSummary } from './components/MindmapTabBar.tsx';
import {
  LayoutMode,
  PositionedNode,
  ArrowNavDirection,
  findAdjacentNodeInDirection,
  shouldArrowExpandCollapsedNode,
  getExpandedFirstChildId,
  shouldCtrlArrowCollapseToParent,
} from './utils/mindmapLayout.ts';
import {
  MindmapThemeId,
  applyThemePaletteToTree,
} from './utils/mindmapTheme.ts';
import { MarkdownEditor } from './components/MarkdownEditor.tsx';
import { NodeInspector } from './components/NodeInspector.tsx';
import { PdfAnalysisModal } from './components/PdfAnalysisModal.tsx';
import { MdAnalysisModal } from './components/MdAnalysisModal.tsx';
import { JsonAnalysisModal } from './components/JsonAnalysisModal.tsx';
import { ExcelAnalysisModal } from './components/ExcelAnalysisModal.tsx';
import { FlowSyncModal } from './components/FlowSyncModal.tsx';
import { ExportModal } from './components/ExportModal.tsx';
import { HelpShortcutsModal } from './components/HelpShortcutsModal.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { generateMindmapSvgString } from './utils/mindmapExporters.ts';
import { resolveDesktopApiUrl } from './desktopBridge.ts';

const STORAGE_KEY = 'ypmind_persisted_mindmap_v1';
const DEFAULT_VIEW_STORAGE_KEY = 'ypmind_default_view_mode_v1';
const OPEN_FOLDERS_STORAGE_KEY = 'ypmind_open_folders_v1';
const OPEN_SESSION_STORAGE_KEY = 'ypmind_open_session_v1';
const MAX_PERSISTED_TABS = 20;
const SUPPORTED_EXT_SET = new Set(['md', 'markdown', 'json', 'pdf', 'xlsx']);

interface PersistedTabEntry {
  documentTitle: string;
  sourceFilePath: string | null;
  markdown: string;
}

interface PersistedSessionState {
  activeIndex: number;
  tabs: PersistedTabEntry[];
}

interface MindmapTab {
  id: string;
  documentTitle: string;
  root: MindmapNode;
  currentMarkdown: string;
  past: MindmapNode[];
  future: MindmapNode[];
  selectedNodeId: string | null;
  isModified: boolean;
  searchQuery: string;
  activeSearchMatchIndex: number;
  sourceFilePath: string | null;
}

let tabIdCounter = 1;
function nextTabId(): string {
  tabIdCounter += 1;
  return `tab_${Date.now()}_${tabIdCounter}`;
}

function loadDefaultViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(DEFAULT_VIEW_STORAGE_KEY);
    if (saved === 'canvas' || saved === 'split' || saved === 'editor') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'canvas';
}

function loadSavedFolderPaths(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveFolderPaths(paths: string[]) {
  try {
    localStorage.setItem(OPEN_FOLDERS_STORAGE_KEY, JSON.stringify(paths));
  } catch {
    // ignore storage errors
  }
}

function saveOpenTabsSession(tabs: MindmapTab[], activeTabId: string) {
  try {
    const trimmed = tabs.slice(0, MAX_PERSISTED_TABS);
    const activeIndex = Math.max(
      0,
      trimmed.findIndex((t) => t.id === activeTabId)
    );
    const payload: PersistedSessionState = {
      activeIndex,
      tabs: trimmed.map((t) => ({
        documentTitle: t.documentTitle,
        sourceFilePath: t.sourceFilePath ?? null,
        markdown: t.currentMarkdown,
      })),
    };
    localStorage.setItem(OPEN_SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota/storage errors
  }
}

function loadOpenTabsSession(): { tabs: MindmapTab[]; activeTabId: string } | null {
  try {
    const raw = localStorage.getItem(OPEN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSessionState>;
    if (!parsed || !Array.isArray(parsed.tabs) || parsed.tabs.length === 0) {
      return null;
    }
    const restored: MindmapTab[] = [];
    for (const entry of parsed.tabs.slice(0, MAX_PERSISTED_TABS)) {
      if (!entry || typeof entry.markdown !== 'string' || !entry.markdown.trim()) {
        continue;
      }
      const fileBase = entry.sourceFilePath
        ? stripFileExtension(folderBaseName(entry.sourceFilePath))
        : '';
      const rawTitle =
        typeof entry.documentTitle === 'string' ? entry.documentTitle.trim() : '';
      const fallbackTitle =
        (!isPlaceholderRootTitle(rawTitle) ? rawTitle : '') || fileBase || rawTitle;
      const tab = createTabFromMarkdown(
        entry.markdown,
        fallbackTitle || '새 마인드맵',
        {
          sourceFilePath:
            typeof entry.sourceFilePath === 'string' ? entry.sourceFilePath : null,
          collapseAll: true,
        }
      );
      if (fallbackTitle && isPlaceholderRootTitle(tab.root.text)) {
        tab.root.text = fallbackTitle;
        tab.currentMarkdown = exportMindmapToMarkdown(tab.root);
        tab.documentTitle = fallbackTitle;
      }
      restored.push(tab);
    }
    if (restored.length === 0) return null;
    const idx =
      typeof parsed.activeIndex === 'number' &&
      parsed.activeIndex >= 0 &&
      parsed.activeIndex < restored.length
        ? parsed.activeIndex
        : 0;
    return { tabs: restored, activeTabId: restored[idx].id };
  } catch {
    return null;
  }
}

function folderBaseName(folderPath: string): string {
  const cleaned = folderPath.replace(/[\\/]+$/, '');
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || folderPath;
}

function normalizeSourcePath(filePath?: string | null): string | null {
  if (!filePath) return null;
  return filePath.trim().replace(/\\/g, '/').toLowerCase();
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function getMimeTypeForExt(ext: string): string {
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'json':
      return 'application/json';
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    default:
      return 'application/octet-stream';
  }
}

function buildWebFolderEntry(files: FileList): OpenedFolderEntry | null {
  if (!files || files.length === 0) return null;
  const firstRel = (files[0] as any).webkitRelativePath || files[0].name;
  const rootName = firstRel.split('/')[0] || '열린 폴더';
  const virtualRootPath = `web://${rootName}_${Date.now()}`;
  const dirMap = new Map<string, FolderTreeNode>();
  const rootNode: FolderTreeNode = {
    name: rootName,
    path: virtualRootPath,
    isDir: true,
    children: [],
  };
  dirMap.set('', rootNode);

  let fileCount = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = getFileExtension(file.name);
    if (!SUPPORTED_EXT_SET.has(ext)) continue;

    const rel = ((file as any).webkitRelativePath || `${rootName}/${file.name}`)
      .replace(/\\/g, '/');
    const segments = rel.split('/').filter(Boolean);
    const innerDirs = segments.slice(1, -1);

    let currentKey = '';
    let parentNode = rootNode;
    for (const seg of innerDirs) {
      const nextKey = currentKey ? `${currentKey}/${seg}` : seg;
      let existing = dirMap.get(nextKey);
      if (!existing) {
        existing = {
          name: seg,
          path: `${virtualRootPath}/${nextKey}`,
          isDir: true,
          children: [],
        };
        dirMap.set(nextKey, existing);
        parentNode.children = parentNode.children || [];
        parentNode.children.push(existing);
      }
      parentNode = existing;
      currentKey = nextKey;
    }

    parentNode.children = parentNode.children || [];
    parentNode.children.push({
      name: file.name,
      path: `${virtualRootPath}/${segments.slice(1).join('/')}`,
      isDir: false,
      ext,
      size: file.size,
      webFile: file,
    });
    fileCount += 1;
  }

  return {
    id: virtualRootPath,
    path: virtualRootPath,
    name: rootName,
    root: rootNode,
    fileCount,
    truncated: false,
    isLoading: false,
    isWebFallback: true,
  };
}

const INITIAL_EMPTY_MD = `# 새 마인드맵
## 1. 첫 번째 주제
* 세부 아이디어 1
* 세부 아이디어 2
`;

function createTabFromMarkdown(
  markdown: string,
  documentTitle: string,
  options?: {
    id?: string;
    sourceFilePath?: string | null;
    collapseAll?: boolean;
    isModified?: boolean;
  }
): MindmapTab {
  const parsed = parseMarkdownToMindmap(markdown);
  const root = options?.collapseAll === false ? parsed : setAllCollapsed(parsed, true);
  const normalizedMd = exportMindmapToMarkdown(root);
  return {
    id: options?.id || nextTabId(),
    documentTitle: documentTitle || '새 마인드맵',
    root,
    currentMarkdown: normalizedMd,
    past: [],
    future: [],
    selectedNodeId: root.id,
    isModified: Boolean(options?.isModified),
    searchQuery: '',
    activeSearchMatchIndex: 0,
    sourceFilePath: options?.sourceFilePath ?? null,
  };
}

const isDesktopRuntime =
  typeof window !== 'undefined' && Boolean((window as any).ypmindDesktop?.isDesktop);

const isFreshMindmapWindow =
  typeof window !== 'undefined' &&
  (Boolean((window as any).__YPMBOK_YPMIND_FRESH__) ||
    new URLSearchParams(window.location.search).get('fresh') === '1');

function loadLocalPersistedMindmap(): { markdown: string; documentTitle: string } | null {
  if (isDesktopRuntime || isFreshMindmapWindow) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.imageStore) {
        hydrateImageStore(parsed.imageStore);
      }
      if (parsed && typeof parsed.markdown === 'string' && parsed.markdown.trim()) {
        return {
          markdown: parsed.markdown,
          documentTitle: parsed.documentTitle || '새 마인드맵',
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

let persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistPayload: { markdown: string; documentTitle: string } | null = null;
let lastSyncedSignature = '';

function flushPendingMindmapOnUnload() {
  if (persistDebounceTimer) {
    clearTimeout(persistDebounceTimer);
    persistDebounceTimer = null;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    if (pendingPersistPayload) {
      const payload = pendingPersistPayload;
      pendingPersistPayload = null;
      const blob = new Blob([JSON.stringify({ ...payload, flush: true })], {
        type: 'application/json',
      });
      navigator.sendBeacon('/api/last-mindmap?flush=1', blob);
      return;
    }
    navigator.sendBeacon('/api/flush-mindmap');
  }
}

const MAX_HISTORY = 30;

if (typeof window !== 'undefined' && !(window as any).__YPMBOK_UNLOAD_BOUND__) {
  (window as any).__YPMBOK_UNLOAD_BOUND__ = true;
  window.addEventListener('beforeunload', flushPendingMindmapOnUnload);
}

function saveLocalPersistedMindmap(markdown: string, documentTitle: string) {
  const sig = `${documentTitle}\0${markdown}`;
  if (sig === lastSyncedSignature && !pendingPersistPayload) {
    return;
  }

  pendingPersistPayload = { markdown, documentTitle };

  if (persistDebounceTimer) {
    clearTimeout(persistDebounceTimer);
  }
  persistDebounceTimer = setTimeout(() => {
    persistDebounceTimer = null;
    const payload = pendingPersistPayload;
    pendingPersistPayload = null;
    if (!payload) return;

    const currentSig = `${payload.documentTitle}\0${payload.markdown}`;
    if (currentSig === lastSyncedSignature) return;
    lastSyncedSignature = currentSig;

    if (!isDesktopRuntime) {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            markdown: payload.markdown,
            documentTitle: payload.documentTitle,
            savedAt: new Date().toISOString(),
          })
        );
      } catch {
        // ignore quota/storage errors
      }
    }

    fetch('/api/last-mindmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }, 1500);
}

export default function App() {
  const initialSession = useMemo(() => {
    if (!isFreshMindmapWindow) {
      const saved = loadOpenTabsSession();
      if (saved) {
        return { ...saved, fromSession: true };
      }
    }
    const persisted = loadLocalPersistedMindmap();
    const tab = createTabFromMarkdown(
      persisted ? persisted.markdown : INITIAL_EMPTY_MD,
      persisted ? persisted.documentTitle : '새 마인드맵',
      { id: 'tab_initial', collapseAll: true }
    );
    return { tabs: [tab], activeTabId: tab.id, fromSession: false };
  }, []);

  // Multi-tab state
  const [tabs, setTabs] = useState<MindmapTab[]>(() => initialSession.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(
    () => initialSession.activeTabId
  );

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );
  const openTabIds = useMemo(() => tabs.map((t) => t.id), [tabs]);

  const root = activeTab.root;
  const past = activeTab.past;
  const future = activeTab.future;
  const selectedNodeId = activeTab.selectedNodeId;
  const documentTitle = activeTab.documentTitle;
  const isModified = activeTab.isModified;
  const currentMarkdown = activeTab.currentMarkdown;
  const searchQuery = activeTab.searchQuery;
  const activeSearchMatchIndex = activeTab.activeSearchMatchIndex;

  // Refs for stable shortcut/callback access without stale closures
  const tabsRef = useRef<MindmapTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTab.id);
  activeTabIdRef.current = activeTab.id;
  const layoutNodesRef = useRef<PositionedNode[]>([]);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const justAppliedModalRef = useRef<boolean>(false);
  const pendingSourceFileNameRef = useRef<string | null>(null);

  // Update helper scoped to active tab
  const updateActiveTab = useCallback(
    (updater: (tab: MindmapTab) => MindmapTab) => {
      const targetId = activeTabIdRef.current;
      setTabs((prev) =>
        prev.map((tab) => (tab.id === targetId ? updater(tab) : tab))
      );
    },
    []
  );

  // Left Folder Explorer state (expanded by default per user approval)
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [openedFolders, setOpenedFolders] = useState<OpenedFolderEntry[]>([]);
  const [activeExplorerFilePath, setActiveExplorerFilePath] = useState<string | null>(
    () => {
      const initialActive = initialSession.tabs.find(
        (t) => t.id === initialSession.activeTabId
      );
      return initialActive?.sourceFilePath ?? null;
    }
  );
  const [explorerNotice, setExplorerNotice] = useState<{
    type: 'loading' | 'error';
    message: string;
  } | null>(null);
  const explorerNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showExplorerError = useCallback((message: string) => {
    setExplorerNotice({ type: 'error', message });
    if (explorerNoticeTimerRef.current) {
      clearTimeout(explorerNoticeTimerRef.current);
    }
    explorerNoticeTimerRef.current = setTimeout(() => {
      explorerNoticeTimerRef.current = null;
      setExplorerNotice(null);
    }, 3500);
  }, []);

  // Cleanup any in-flight file fetch & toast timer on unmount
  useEffect(() => {
    return () => {
      activeFetchAbortRef.current?.abort();
      activeFetchAbortRef.current = null;
      if (explorerNoticeTimerRef.current) {
        clearTimeout(explorerNoticeTimerRef.current);
        explorerNoticeTimerRef.current = null;
      }
    };
  }, []);

  // Global view/UI state
  const [nodeSelectTrigger, setNodeSelectTrigger] = useState<number>(0);
  const [focusNodeRequest, setFocusNodeRequest] = useState<{
    id: string;
    trigger: number;
  } | null>(null);
  const [editNodeRequest, setEditNodeRequest] = useState<{
    id: string;
    trigger: number;
  } | null>(null);
  const [zoomAtNodeRequest, setZoomAtNodeRequest] = useState<{
    id: string;
    delta: 1 | -1;
    trigger: number;
  } | null>(null);
  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode>(loadDefaultViewMode);
  const [viewMode, setViewMode] = useState<ViewMode>(loadDefaultViewMode);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('balanced');
  const [themeId, setThemeId] = useState<MindmapThemeId>('fluent-light');
  const [autoLayoutTrigger, setAutoLayoutTrigger] = useState<number>(0);
  const [zoom, setZoom] = useState(1);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [inspectorPosition, setInspectorPosition] = useState<
    { x: number; y: number } | undefined
  >(undefined);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isMdModalOpen, setIsMdModalOpen] = useState(false);
  const [isJsonModalOpen, setIsJsonModalOpen] = useState(false);
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [isFlowSyncModalOpen, setIsFlowSyncModalOpen] = useState(false);
  const [pendingFlowSyncFile, setPendingFlowSyncFile] = useState<{
    fileName: string;
    content: string;
  } | null>(null);
  const [pendingPdfFile, setPendingPdfFile] = useState<File | null>(null);
  const [pendingMdFile, setPendingMdFile] = useState<File | null>(null);
  const [pendingJsonFile, setPendingJsonFile] = useState<File | null>(null);
  const [pendingExcelFile, setPendingExcelFile] = useState<File | null>(null);
  const [pendingSourcePathForModal, setPendingSourcePathForModal] = useState<
    string | null
  >(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isAiExpanding, setIsAiExpanding] = useState(false);

  const isAnyModalOpen =
    isPdfModalOpen ||
    isMdModalOpen ||
    isJsonModalOpen ||
    isExcelModalOpen ||
    isFlowSyncModalOpen ||
    isExportModalOpen ||
    isHelpModalOpen ||
    isInspectorOpen;

  // Setters scoped to active tab
  const setSelectedNodeId = useCallback(
    (updater: string | null | ((prev: string | null) => string | null)) => {
      updateActiveTab((tab) => ({
        ...tab,
        selectedNodeId:
          typeof updater === 'function' ? updater(tab.selectedNodeId) : updater,
      }));
    },
    [updateActiveTab]
  );

  const setCurrentMarkdown = useCallback(
    (md: string) => {
      updateActiveTab((tab) => ({ ...tab, currentMarkdown: md }));
    },
    [updateActiveTab]
  );

  // Sync tree to active tab + history + persistence (pure state updater, React 19 safe)
  const updateTreeState = useCallback(
    (newRoot: MindmapNode, recordHistory: boolean = true) => {
      const targetId = activeTabIdRef.current;
      const currentTab = tabsRef.current.find((t) => t.id === targetId);
      const md = exportMindmapToMarkdown(newRoot);
      const title = currentTab?.documentTitle || '새 마인드맵';
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === targetId
            ? {
                ...tab,
                root: newRoot,
                currentMarkdown: md,
                past: recordHistory
                  ? [...tab.past.slice(-(MAX_HISTORY - 1)), cloneTree(tab.root)]
                  : tab.past,
                future: recordHistory ? [] : tab.future,
                isModified: recordHistory ? true : tab.isModified,
              }
            : tab
        )
      );
      saveLocalPersistedMindmap(md, title);
    },
    []
  );

  // Undo (active tab)
  const handleUndo = useCallback(() => {
    const targetId = activeTabIdRef.current;
    const currentTab = tabsRef.current.find((t) => t.id === targetId);
    if (!currentTab || currentTab.past.length === 0) return;
    const previous = currentTab.past[currentTab.past.length - 1];
    const md = exportMindmapToMarkdown(previous);
    const title = currentTab.documentTitle;
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === targetId && tab.past.length > 0
          ? {
              ...tab,
              root: previous,
              currentMarkdown: md,
              past: tab.past.slice(0, tab.past.length - 1),
              future: [cloneTree(tab.root), ...tab.future].slice(0, MAX_HISTORY),
              selectedNodeId:
                tab.selectedNodeId && findNodeById(previous, tab.selectedNodeId)
                  ? tab.selectedNodeId
                  : previous.id,
            }
          : tab
      )
    );
    saveLocalPersistedMindmap(md, title);
  }, []);

  // Redo (active tab)
  const handleRedo = useCallback(() => {
    const targetId = activeTabIdRef.current;
    const currentTab = tabsRef.current.find((t) => t.id === targetId);
    if (!currentTab || currentTab.future.length === 0) return;
    const next = currentTab.future[0];
    const md = exportMindmapToMarkdown(next);
    const title = currentTab.documentTitle;
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === targetId && tab.future.length > 0
          ? {
              ...tab,
              root: next,
              currentMarkdown: md,
              past: [...tab.past.slice(-(MAX_HISTORY - 1)), cloneTree(tab.root)],
              future: tab.future.slice(1),
              selectedNodeId:
                tab.selectedNodeId && findNodeById(next, tab.selectedNodeId)
                  ? tab.selectedNodeId
                  : next.id,
            }
          : tab
      )
    );
    saveLocalPersistedMindmap(md, title);
  }, []);

  // Persist open tabs session whenever tabs change (debounced) & on window unload
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveOpenTabsSession(tabs, activeTabId);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [tabs, activeTabId]);

  useEffect(() => {
    const handleBeforeUnloadSession = () => {
      saveOpenTabsSession(tabsRef.current, activeTabIdRef.current);
    };
    window.addEventListener('beforeunload', handleBeforeUnloadSession);
    return () =>
      window.removeEventListener('beforeunload', handleBeforeUnloadSession);
  }, []);

  // Helper to close modal and restore sidebar highlight to active tab's file on cancel
  const closeExplorerModal = useCallback((closeFn: () => void) => {
    closeFn();
    setPendingSourcePathForModal(null);
    pendingSourceFileNameRef.current = null;
    if (justAppliedModalRef.current) {
      justAppliedModalRef.current = false;
      return;
    }
    const active = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    setActiveExplorerFilePath(active?.sourceFilePath ?? null);
  }, []);
  // Tab management
  const handleSelectTab = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    const target = tabsRef.current.find((t) => t.id === tabId);
    setActiveExplorerFilePath(target?.sourceFilePath ?? null);
    setIsInspectorOpen(false);
  }, []);

  const handleCycleTab = useCallback((delta: 1 | -1) => {
    const list = tabsRef.current;
    if (list.length <= 1) return;
    const currentIdx = list.findIndex((t) => t.id === activeTabIdRef.current);
    const baseIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextTab = list[(baseIdx + delta + list.length) % list.length];
    setActiveTabId(nextTab.id);
    setActiveExplorerFilePath(nextTab.sourceFilePath ?? null);
    setIsInspectorOpen(false);
  }, []);

  const handleAddTab = useCallback(() => {
    const newTab = createTabFromMarkdown(INITIAL_EMPTY_MD, '새 마인드맵', {
      collapseAll: true,
    });
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setIsInspectorOpen(false);
    setAutoLayoutTrigger((t) => t + 1);
  }, []);

  const handleCloseTab = useCallback((tabId: string) => {
    const prev = tabsRef.current;
    if (prev.length <= 1) {
      const replacement = createTabFromMarkdown(INITIAL_EMPTY_MD, '새 마인드맵', {
        collapseAll: true,
      });
      setTabs([replacement]);
      setActiveTabId(replacement.id);
      setAutoLayoutTrigger((t) => t + 1);
      setIsInspectorOpen(false);
      return;
    }
    const idx = prev.findIndex((t) => t.id === tabId);
    const nextTabs = prev.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabIdRef.current === tabId) {
      const nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)];
      setActiveTabId(nextActive.id);
    }
    setIsInspectorOpen(false);
  }, []);

  // Open applied analysis result in a new tab (or focus/update matching sourceFilePath tab)
  const openMindmapInTab = useCallback(
    (
      newMd: string,
      newDocName?: string,
      options?: {
        sourceFilePath?: string | null;
        sourceFileName?: string | null;
        collapseAll?: boolean;
        fitView?: boolean;
      }
    ) => {
      const sourcePath = options?.sourceFilePath ?? null;
      const inferredFileTitle = stripFileExtension(
        options?.sourceFileName ||
          pendingSourceFileNameRef.current ||
          (sourcePath ? folderBaseName(sourcePath) : '')
      );
      const hasExplicitH1 = hasExplicitH1Heading(newMd);
      const fallbackTitle =
        (hasExplicitH1 && !isPlaceholderRootTitle(newDocName)
          ? newDocName?.trim()
          : '') ||
        inferredFileTitle ||
        (!isPlaceholderRootTitle(newDocName) ? newDocName?.trim() : '') ||
        newDocName?.trim() ||
        '';

      const parsed = parseMarkdownToMindmap(newMd, fallbackTitle || undefined);
      const finalTree =
        options?.collapseAll === false ? parsed : setAllCollapsed(parsed, true);
      if (
        inferredFileTitle &&
        (!hasExplicitH1 || isPlaceholderRootTitle(finalTree.text))
      ) {
        finalTree.text = inferredFileTitle;
      } else if (fallbackTitle && isPlaceholderRootTitle(finalTree.text)) {
        finalTree.text = fallbackTitle;
      }
      const normalizedMd = exportMindmapToMarkdown(finalTree);
      const resolvedTitle =
        (!isPlaceholderRootTitle(finalTree.text)
          ? finalTree.text.replace(/^[#\s🧠]+/, '').trim()
          : '') ||
        inferredFileTitle ||
        fallbackTitle ||
        '마인드맵';

      const normalizedSource = normalizeSourcePath(sourcePath);
      const existing = normalizedSource
        ? tabsRef.current.find(
            (t) => normalizeSourcePath(t.sourceFilePath) === normalizedSource
          )
        : undefined;

      if (existing) {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  documentTitle: resolvedTitle,
                  root: finalTree,
                  currentMarkdown: normalizedMd,
                  past: [...t.past.slice(-(MAX_HISTORY - 1)), cloneTree(t.root)],
                  future: [],
                  selectedNodeId: finalTree.id,
                  isModified: true,
                  searchQuery: '',
                  activeSearchMatchIndex: 0,
                  sourceFilePath: sourcePath || t.sourceFilePath,
                }
              : t
          )
        );
        setActiveTabId(existing.id);
      } else {
        const created: MindmapTab = {
          id: nextTabId(),
          documentTitle: resolvedTitle,
          root: finalTree,
          currentMarkdown: normalizedMd,
          past: [],
          future: [],
          selectedNodeId: finalTree.id,
          isModified: false,
          searchQuery: '',
          activeSearchMatchIndex: 0,
          sourceFilePath: sourcePath,
        };
        setTabs((prev) => [...prev, created]);
        setActiveTabId(created.id);
      }

      justAppliedModalRef.current = true;
      setActiveExplorerFilePath(sourcePath);
      saveLocalPersistedMindmap(normalizedMd, resolvedTitle);
      if (options?.fitView !== false) {
        setAutoLayoutTrigger((t) => t + 1);
      }
      setPendingSourcePathForModal(null);
      pendingSourceFileNameRef.current = null;
    },
    []
  );

  // Restore persisted last mindmap on startup (without multi-MB base64 images)
  useEffect(() => {
    if (isFreshMindmapWindow) {
      return;
    }

    const initialSnapshot = getImageStoreSnapshot();
    if (Object.keys(initialSnapshot).length > 0) {
      fetch('/api/ypimg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageStore: initialSnapshot }),
      }).catch(() => {});
    }

    // If previous multi-tab session was restored, keep all restored tabs intact
    if (initialSession.fromSession) {
      return;
    }

    fetch(resolveDesktopApiUrl('/api/last-mindmap?lite=1'), { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (data?.imageStore && typeof data.imageStore === 'object') {
          hydrateImageStore(data.imageStore);
        }
        if (data.success && data.hasData && data.markdown && data.markdown.trim()) {
          const parsed = setAllCollapsed(parseMarkdownToMindmap(data.markdown), true);
          const normalizedMd = exportMindmapToMarkdown(parsed);
          const resolvedTitle = data.documentTitle || '마인드맵';
          lastSyncedSignature = `${resolvedTitle}\0${normalizedMd}`;
          setTabs((prev) =>
            prev.map((tab, i) =>
              i === 0 && tab.id === 'tab_initial'
                ? {
                    ...tab,
                    root: parsed,
                    selectedNodeId: parsed.id,
                    currentMarkdown: normalizedMd,
                    documentTitle: resolvedTitle,
                    isModified: false,
                  }
                : tab
            )
          );
          setAutoLayoutTrigger((t) => t + 1);
          if (!isDesktopRuntime) {
            try {
              localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                  markdown: normalizedMd,
                  documentTitle: resolvedTitle,
                })
              );
            } catch {}
          }
        }
      })
      .catch(() => {
        // Fallback already preloaded
      });
  }, []);

  // Scan a single folder path via Tauri IPC
  const scanDesktopFolder = useCallback(async (folderPath: string) => {
    if (!window.ypmindDesktop?.scanFolder) return;
    setOpenedFolders((prev) =>
      prev.map((f) =>
        f.path === folderPath ? { ...f, isLoading: true, error: undefined } : f
      )
    );
    try {
      const result = await window.ypmindDesktop.scanFolder(folderPath);
      setOpenedFolders((prev) =>
        prev.map((f) =>
          f.path === folderPath
            ? {
                ...f,
                name: result.root?.name || f.name,
                root: result.root,
                fileCount: result.fileCount,
                truncated: result.truncated,
                isLoading: false,
                error: undefined,
              }
            : f
        )
      );
    } catch (err: any) {
      setOpenedFolders((prev) =>
        prev.map((f) =>
          f.path === folderPath
            ? {
                ...f,
                isLoading: false,
                error: err?.message || '폴더를 읽을 수 없습니다.',
              }
            : f
        )
      );
    }
  }, []);

  // Restore saved folders on startup (desktop only)
  useEffect(() => {
    let cancelled = false;
    const savedPaths = loadSavedFolderPaths();
    if (savedPaths.length === 0 || !window.ypmindDesktop?.scanFolder) {
      return;
    }

    setOpenedFolders(
      savedPaths.map((p) => ({
        id: p,
        path: p,
        name: folderBaseName(p),
        root: null,
        fileCount: 0,
        truncated: false,
        isLoading: true,
      }))
    );

    const bootstrap = async () => {
      try {
        await window.ypmindDesktop?.registerFolders?.(savedPaths);
      } catch {
        // ignore
      }
      if (cancelled) return;
      for (const p of savedPaths) {
        if (cancelled) break;
        await scanDesktopFolder(p);
      }
    };
    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [scanDesktopFolder]);

  // Add folder handler (desktop native picker)
  const handleAddFolder = useCallback(async () => {
    if (!window.ypmindDesktop?.pickFolder || !window.ypmindDesktop?.scanFolder) {
      showExplorerError('현재 환경에서는 네이티브 폴더 선택기를 사용할 수 없습니다.');
      return;
    }
    try {
      const picked = await window.ypmindDesktop.pickFolder();
      if (picked.canceled || !picked.path) return;
      if (picked.error) {
        showExplorerError(picked.error);
        return;
      }
      const folderPath = picked.path;
      setOpenedFolders((prev) => {
        if (prev.some((f) => f.path.toLowerCase() === folderPath.toLowerCase())) {
          return prev;
        }
        const next: OpenedFolderEntry[] = [
          ...prev,
          {
            id: folderPath,
            path: folderPath,
            name: folderBaseName(folderPath),
            root: null,
            fileCount: 0,
            truncated: false,
            isLoading: true,
          },
        ];
        saveFolderPaths(next.filter((f) => !f.isWebFallback).map((f) => f.path));
        return next;
      });
      await scanDesktopFolder(folderPath);
    } catch (err: any) {
      showExplorerError(err?.message || '폴더 열기 중 오류가 발생했습니다.');
    }
  }, [scanDesktopFolder, showExplorerError]);

  // Web fallback folder add handler
  const handleAddWebFiles = useCallback((files: FileList) => {
    const entry = buildWebFolderEntry(files);
    if (!entry) return;
    setOpenedFolders((prev) => [...prev, entry]);
  }, []);

  // Remove folder from sidebar and Rust allowlist
  const handleRemoveFolder = useCallback((folderPath: string) => {
    setOpenedFolders((prev) => {
      const next = prev.filter((f) => f.path !== folderPath);
      saveFolderPaths(next.filter((f) => !f.isWebFallback).map((f) => f.path));
      return next;
    });
    void window.ypmindDesktop?.removeFolder?.(folderPath);
  }, []);

  // Refresh single folder
  const handleRefreshFolder = useCallback(
    (folderPath: string) => {
      void scanDesktopFolder(folderPath);
    },
    [scanDesktopFolder]
  );

  // Open PDF -> .md modal, requesting API_KEY first if not yet configured in desktop mode
  const handleOpenPdfModal = useCallback(async () => {
    if (window.ypmindDesktop?.getInfo && window.ypmindDesktop?.changeApiKey) {
      try {
        const info = await window.ypmindDesktop.getInfo();
        if (!info.hasApiKey) {
          await window.ypmindDesktop.changeApiKey('pdf');
        }
      } catch {
        // ignore and open modal
      }
    }
    setIsPdfModalOpen(true);
  }, []);

  // Clicking a supported file in the left explorer focuses the open tab if already open,
  // otherwise opens its matching analysis modal so applying opens a brand-new tab.
  const handleSelectExplorerFile = useCallback(
    async (node: FolderTreeNode) => {
      if (node.isDir) return;
      const ext = (node.ext || getFileExtension(node.name)).toLowerCase();
      if (!SUPPORTED_EXT_SET.has(ext)) return;

      // Cancel any previous in-flight workspace file fetch
      activeFetchAbortRef.current?.abort();
      activeFetchAbortRef.current = null;

      setActiveExplorerFilePath(node.path);

      // If this exact file is already open in a tab, switch straight to that tab
      const normalizedTarget = normalizeSourcePath(node.path);
      const alreadyOpenTab = normalizedTarget
        ? tabsRef.current.find(
            (t) => normalizeSourcePath(t.sourceFilePath) === normalizedTarget
          )
        : undefined;
      if (alreadyOpenTab) {
        setActiveTabId(alreadyOpenTab.id);
        setIsInspectorOpen(false);
        return;
      }

      try {
        let file: File;
        if (node.webFile) {
          file = node.webFile;
        } else {
          const controller = new AbortController();
          activeFetchAbortRef.current = controller;
          setExplorerNotice({
            type: 'loading',
            message: `${node.name} 불러오는 중...`,
          });

          const res = await fetch(
            `/api/workspace-file?path=${encodeURIComponent(node.path)}`,
            { signal: controller.signal }
          );
          if (!res.ok) {
            throw new Error(`파일 불러오기 실패 (HTTP ${res.status})`);
          }
          const blob = await res.blob();
          if (controller.signal.aborted) return;

          file = new File([blob], node.name, {
            type: blob.type || getMimeTypeForExt(ext),
          });
          setExplorerNotice(null);
          if (activeFetchAbortRef.current === controller) {
            activeFetchAbortRef.current = null;
          }
        }

        setPendingSourcePathForModal(node.path);
        pendingSourceFileNameRef.current = node.name;
        if (ext === 'pdf') {
          setPendingPdfFile(file);
          await handleOpenPdfModal();
        } else if (ext === 'md' || ext === 'markdown') {
          setPendingMdFile(file);
          setIsMdModalOpen(true);
        } else if (ext === 'json') {
          setPendingJsonFile(file);
          setIsJsonModalOpen(true);
        } else if (ext === 'xlsx') {
          setPendingExcelFile(file);
          setIsExcelModalOpen(true);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        showExplorerError(err?.message || '파일을 열지 못했습니다.');
      }
    },
    [handleOpenPdfModal, showExplorerError]
  );

  // Selected Node reference
  const selectedNode = selectedNodeId ? findNodeById(root, selectedNodeId) : null;

  // Add Child Node
  const handleAddChild = useCallback(
    (parentId?: string, customText?: string) => {
      const targetParentId = parentId || selectedNodeId || root.id;
      const { updatedRoot, newId } = addChildNode(
        root,
        targetParentId,
        customText || '새 하위 항목'
      );
      updateTreeState(updatedRoot);
      setSelectedNodeId(newId);
      setFocusNodeRequest((prev) => ({ id: newId, trigger: (prev?.trigger ?? 0) + 1 }));
    },
    [root, selectedNodeId, setSelectedNodeId, updateTreeState]
  );

  // Add Sibling Node
  const handleAddSibling = useCallback(
    (targetId?: string, customText?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) {
        handleAddChild(root.id, customText);
        return;
      }
      const { updatedRoot, newId } = addSiblingNode(root, target, customText || '새 항목');
      updateTreeState(updatedRoot);
      setSelectedNodeId(newId);
      setFocusNodeRequest((prev) => ({ id: newId, trigger: (prev?.trigger ?? 0) + 1 }));
    },
    [handleAddChild, root, selectedNodeId, setSelectedNodeId, updateTreeState]
  );

  // Delete Node
  const handleDeleteNode = useCallback(
    (targetId?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) return;
      const updated = deleteNode(root, target);
      updateTreeState(updated);
      setSelectedNodeId(updated.id);
    },
    [root, selectedNodeId, setSelectedNodeId, updateTreeState]
  );

  // Promote / Demote / Move
  const handlePromoteNode = useCallback(
    (targetId?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) return;
      updateTreeState(promoteNode(root, target));
    },
    [root, selectedNodeId, updateTreeState]
  );

  const handleDemoteNode = useCallback(
    (targetId?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) return;
      updateTreeState(demoteNode(root, target));
    },
    [root, selectedNodeId, updateTreeState]
  );

  const handleMoveUp = useCallback(
    (targetId?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) return;
      updateTreeState(moveNodeOrder(root, target, 'up'));
    },
    [root, selectedNodeId, updateTreeState]
  );

  const handleMoveDown = useCallback(
    (targetId?: string) => {
      const target = targetId || selectedNodeId;
      if (!target || target === root.id) return;
      updateTreeState(moveNodeOrder(root, target, 'down'));
    },
    [root, selectedNodeId, updateTreeState]
  );

  // Update Text / Note / Images / Schedule
  const handleUpdateText = useCallback(
    (
      id: string,
      text: string,
      note?: string,
      images?: string[],
      schedule?: { startDate?: string; workingDays?: number }
    ) => {
      const updated = updateNodeText(root, id, text, note, images, schedule);
      updateTreeState(updated);
    },
    [root, updateTreeState]
  );

  // Update Node Color
  const handleUpdateColor = useCallback(
    (id: string, color: string) => {
      const cloned = cloneTree(root);
      const target = findNodeById(cloned, id);
      if (target) {
        target.color = color;
        target.children.forEach((c) => (c.color = color));
      }
      updateTreeState(cloned);
    },
    [root, updateTreeState]
  );

  // Switch Visual Theme
  const handleChangeTheme = useCallback((newThemeId: MindmapThemeId) => {
    setThemeId(newThemeId);
    setTabs((prev) =>
      prev.map((tab) => ({
        ...tab,
        root: applyThemePaletteToTree(tab.root, newThemeId),
      }))
    );
  }, []);

  // Reparent or Reorder Same-Level Node (Drag & Drop)
  const handleReparentNode = useCallback(
    (sourceId: string, targetId: string, position: DropPosition = 'inside') => {
      const updated =
        position === 'inside'
          ? reparentNode(root, sourceId, targetId)
          : moveOrReorderNode(root, sourceId, targetId, position);
      updateTreeState(updated);
    },
    [root, updateTreeState]
  );

  const handleChangeDefaultViewMode = useCallback((mode: ViewMode) => {
    setDefaultViewMode(mode);
    setViewMode(mode);
    try {
      localStorage.setItem(DEFAULT_VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Collapse / Expand
  const handleToggleCollapse = useCallback(
    (id: string) => {
      updateActiveTab((tab) => {
        const updated = toggleNodeCollapse(tab.root, id);
        return {
          ...tab,
          root: updated,
          selectedNodeId: findNearestVisibleNodeId(updated, tab.selectedNodeId),
        };
      });
    },
    [updateActiveTab]
  );

  const handleToggleNodeInverted = useCallback(() => {
    if (!selectedNodeId) return;
    updateTreeState(toggleNodeInverted(root, selectedNodeId));
  }, [root, selectedNodeId, updateTreeState]);

  const handleToggleNodeStrikethrough = useCallback(() => {
    if (!selectedNodeId) return;
    updateTreeState(toggleNodeStrikethrough(root, selectedNodeId));
  }, [root, selectedNodeId, updateTreeState]);

  const handleCollapseAll = useCallback(() => {
    updateActiveTab((tab) => {
      const updated = setAllCollapsed(tab.root, true);
      return {
        ...tab,
        root: updated,
        selectedNodeId: findNearestVisibleNodeId(updated, tab.selectedNodeId),
      };
    });
    setAutoLayoutTrigger((t) => t + 1);
  }, [updateActiveTab]);

  const handleExpandAll = useCallback(() => {
    updateActiveTab((tab) => {
      const updated = setAllCollapsed(tab.root, false);
      return {
        ...tab,
        root: updated,
        selectedNodeId: findNearestVisibleNodeId(updated, tab.selectedNodeId),
      };
    });
    setAutoLayoutTrigger((t) => t + 1);
  }, [updateActiveTab]);

  const handleExpandToLevel = useCallback(
    (level: number) => {
      updateActiveTab((tab) => {
        const updated = expandToLevel(tab.root, level);
        return {
          ...tab,
          root: updated,
          selectedNodeId: findNearestVisibleNodeId(updated, tab.selectedNodeId),
        };
      });
      setAutoLayoutTrigger((t) => t + 1);
    },
    [updateActiveTab]
  );

  const treeStats = useMemo(() => countNodes(root), [root]);

  // AI Expand Node Ideas
  const handleAiExpandNode = useCallback(async () => {
    if (!selectedNode) return;
    setIsAiExpanding(true);
    try {
      const res = await fetch('/api/expand-node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeText: selectedNode.text,
          parentContext: selectedNode.note || '',
          documentTopic: root.text,
        }),
      });
      const data = await res.json();
      if (data.suggestions && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        let currentRoot = cloneTree(root);
        for (const sug of data.suggestions) {
          const { updatedRoot } = addChildNode(currentRoot, selectedNode.id, sug);
          currentRoot = updatedRoot;
        }
        updateTreeState(currentRoot);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsAiExpanding(false);
    }
  }, [root, selectedNode, updateTreeState]);

  // Apply Markdown into the active tab (used by MarkdownEditor & FlowSync into current map)
  const handleApplyMarkdown = useCallback(
    (
      newMd: string,
      newDocName?: string,
      options?: { collapseAll?: boolean; fitView?: boolean }
    ) => {
      try {
        const parsed = parseMarkdownToMindmap(newMd);
        const finalTree = options?.collapseAll
          ? setAllCollapsed(parsed, true)
          : transferCollapsedStates(root, parsed);
        const normalizedMd = exportMindmapToMarkdown(finalTree);
        const title =
          newDocName ||
          (finalTree.text ? finalTree.text.replace(/^[#\s🧠]+/, '') : '마인드맵');
        const matchedSelectedId = findMatchingNodeId(root, selectedNodeId, finalTree);
        updateActiveTab((tab) => ({
          ...tab,
          root: finalTree,
          currentMarkdown: normalizedMd,
          documentTitle: title,
          selectedNodeId: matchedSelectedId || finalTree.id,
          past: [...tab.past.slice(-(MAX_HISTORY - 1)), cloneTree(tab.root)],
          future: [],
          isModified: true,
        }));
        saveLocalPersistedMindmap(normalizedMd, title);
        if (options?.fitView) {
          setAutoLayoutTrigger((t) => t + 1);
        }
      } catch (err) {
        console.error('Markdown parse error', err);
      }
    },
    [root, selectedNodeId, updateActiveTab]
  );

  // Search Matches Computation (active tab)
  const searchMatches = useMemo(
    () => searchNodes(root, searchQuery),
    [root, searchQuery]
  );

  const matchedNodeIds = useMemo(
    () => new Set(searchMatches.map((m) => m.id)),
    [searchMatches]
  );

  const activeMatchNodeId =
    searchMatches.length > 0
      ? searchMatches[activeSearchMatchIndex % searchMatches.length]?.id ?? null
      : null;

  const handleSearchQueryChange = useCallback(
    (newQuery: string) => {
      updateActiveTab((tab) => {
        let nextRoot = tab.root;
        if (newQuery.trim()) {
          const matches = searchNodes(tab.root, newQuery);
          if (matches.length > 0) {
            const matchSet = new Set(matches.map((m) => m.id));
            nextRoot = expandAncestorsOfNodes(tab.root, matchSet);
          }
        }
        return {
          ...tab,
          root: nextRoot,
          searchQuery: newQuery,
          activeSearchMatchIndex: 0,
        };
      });
    },
    [updateActiveTab]
  );

  const handleNextSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    updateActiveTab((tab) => ({
      ...tab,
      activeSearchMatchIndex: (tab.activeSearchMatchIndex + 1) % searchMatches.length,
    }));
  }, [searchMatches.length, updateActiveTab]);

  const handlePrevSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    updateActiveTab((tab) => ({
      ...tab,
      activeSearchMatchIndex:
        (tab.activeSearchMatchIndex - 1 + searchMatches.length) % searchMatches.length,
    }));
  }, [searchMatches.length, updateActiveTab]);

  const handleClearSearch = useCallback(() => {
    updateActiveTab((tab) => ({
      ...tab,
      searchQuery: '',
      activeSearchMatchIndex: 0,
    }));
  }, [updateActiveTab]);

  // Reset active tab to clean mindmap
  const handleResetNew = useCallback(() => {
    const freshMd = `# 새 프로젝트 마인드맵\n## 1. 첫 번째 주제\n* 세부 아이디어 1\n* 세부 아이디어 2\n`;
    handleApplyMarkdown(freshMd, '새 프로젝트 마인드맵', {
      collapseAll: true,
      fitView: true,
    });
  }, [handleApplyMarkdown]);

  // Lazily generate vector SVG data URL only when printing or ExportModal is open
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  const printMindmapSvgDataUrl = useMemo(() => {
    if (!isPrinting && !isExportModalOpen) return '';
    const svg = generateMindmapSvgString(root, layoutMode);
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  }, [root, layoutMode, isPrinting, isExportModalOpen]);

  const handleSelectNodeOnCanvas = useCallback(
    (id: string | null) => {
      setSelectedNodeId(id);
      setNodeSelectTrigger((t) => t + 1);
    },
    [setSelectedNodeId]
  );

  const handleContextMenuNodeOnCanvas = useCallback(
    (id: string, pos?: { x: number; y: number }) => {
      setSelectedNodeId(id);
      setNodeSelectTrigger((t) => t + 1);
      setInspectorPosition(pos);
      setIsInspectorOpen(true);
    },
    [setSelectedNodeId]
  );

  const handleAiExpandNodeOnCanvas = useCallback(
    (nid: string) => {
      setSelectedNodeId(nid);
      handleAiExpandNode();
    },
    [handleAiExpandNode, setSelectedNodeId]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt+Tab / Ctrl+Tab (+ Shift for reverse): cycle sequentially across open mindmap tabs
      // Note: On Windows, Alt+Tab may be intercepted by OS DWM; Ctrl+Tab provides guaranteed in-app switching.
      if ((e.altKey || e.ctrlKey) && !e.metaKey && e.key === 'Tab') {
        if (!isAnyModalOpen && tabsRef.current.length > 1) {
          e.preventDefault();
          handleCycleTab(e.shiftKey ? -1 : 1);
        }
        return;
      }

      // Ctrl+F / Cmd+F: Focus Node Search input
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // Skip shortcuts if focus is inside an input, textarea, select, or contentEditable
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      // Skip canvas node editing/navigation shortcuts when any modal is open
      if (isAnyModalOpen) {
        return;
      }

      // Ctrl+Enter / Cmd+Enter: Edit selected node inline (MUST precede plain Enter!)
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (selectedNodeId) {
          e.preventDefault();
          setEditNodeRequest((prev) => ({
            id: selectedNodeId,
            trigger: (prev?.trigger ?? 0) + 1,
          }));
        }
        return;
      }

      // Ctrl+Up / Ctrl+Down: zoom in/out anchored on the currently selected node
      const isUpArrow = e.key === 'ArrowUp' || e.code === 'ArrowUp';
      const isDownArrow = e.key === 'ArrowDown' || e.code === 'ArrowDown';
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (isUpArrow || isDownArrow)
      ) {
        e.preventDefault();
        e.stopPropagation();
        const targetId = selectedNodeId || root.id;
        const delta: 1 | -1 = isUpArrow ? 1 : -1;
        setZoomAtNodeRequest((prev) => ({
          id: targetId,
          delta,
          trigger: (prev?.trigger ?? 0) + 1,
        }));
        return;
      }

      // Ctrl+Left / Ctrl+Right: collapse selected node (including descendants) & select parent
      // (right branch -> Ctrl+ArrowLeft, left branch -> Ctrl+ArrowRight)
      const isLeftArrow = e.key === 'ArrowLeft' || e.code === 'ArrowLeft';
      const isRightArrow = e.key === 'ArrowRight' || e.code === 'ArrowRight';
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (isLeftArrow || isRightArrow)
      ) {
        const direction: ArrowNavDirection = isLeftArrow ? 'left' : 'right';
        const currentId = selectedNodeId || root.id;
        const currentPos = layoutNodesRef.current.find(
          (n) => n.node.id === currentId
        );
        if (shouldCtrlArrowCollapseToParent(currentPos, direction)) {
          e.preventDefault();
          e.stopPropagation();
          const { updatedRoot, parentId } = collapseNodeSubtreeAndGetParent(
            root,
            currentId
          );
          const nextSelectedId = parentId || currentId;
          updateActiveTab((tab) => ({
            ...tab,
            root: updatedRoot,
            selectedNodeId: nextSelectedId,
          }));
          setNodeSelectTrigger((t) => t + 1);
          setFocusNodeRequest((prev) => ({
            id: nextSelectedId,
            trigger: (prev?.trigger ?? 0) + 1,
          }));
          return;
        }
      }

      // Arrow keys: navigate between adjacent visible nodes
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const dirMap: Record<string, ArrowNavDirection> = {
          ArrowUp: 'up',
          ArrowDown: 'down',
          ArrowLeft: 'left',
          ArrowRight: 'right',
        };
        const direction = dirMap[e.key];
        const currentId = selectedNodeId || root.id;
        const currentPos = layoutNodesRef.current.find(
          (n) => n.node.id === currentId
        );

        // Expand collapsed branch AND immediately move selection to its FIRST child on that side
        if (shouldArrowExpandCollapsedNode(currentPos, direction, layoutMode)) {
          const firstChildId = getExpandedFirstChildId(
            currentPos!.node,
            direction,
            layoutMode
          );
          updateActiveTab((tab) => {
            const updated = toggleNodeCollapse(tab.root, currentPos!.node.id);
            return {
              ...tab,
              root: updated,
              selectedNodeId: firstChildId || currentPos!.node.id,
            };
          });
          if (firstChildId) {
            setNodeSelectTrigger((t) => t + 1);
            setFocusNodeRequest((prev) => ({
              id: firstChildId,
              trigger: (prev?.trigger ?? 0) + 1,
            }));
          }
          return;
        }

        const nextId = findAdjacentNodeInDirection(
          layoutNodesRef.current,
          currentId,
          direction
        );
        if (nextId) {
          setSelectedNodeId(nextId);
          setNodeSelectTrigger((t) => t + 1);
          setFocusNodeRequest((prev) => ({
            id: nextId,
            trigger: (prev?.trigger ?? 0) + 1,
          }));
        }
        return;
      }

      // Ctrl+A / Cmd+A (outside text inputs/modals): Fit entire mindmap to view ("전체 맞춤")
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key.toLowerCase() === 'a' || e.code === 'KeyA')
      ) {
        e.preventDefault();
        e.stopPropagation();
        setAutoLayoutTrigger((t) => t + 1);
        return;
      }

      // Ctrl+B: Toggle node black/white inverted style
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.shiftKey) {
        if (selectedNodeId) {
          e.preventDefault();
          handleToggleNodeInverted();
        }
        return;
      }

      // Ctrl+5: Toggle strikethrough on node text
      if ((e.ctrlKey || e.metaKey) && (e.key === '5' || e.code === 'Digit5')) {
        if (selectedNodeId) {
          e.preventDefault();
          handleToggleNodeStrikethrough();
        }
        return;
      }

      // Undo: Ctrl+Z
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Redo: Ctrl+Y or Ctrl+Shift+Z
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Tab: Add child node (Shift+Tab: Promote)
      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          handlePromoteNode();
        } else {
          handleAddChild();
        }
        return;
      }

      // Enter: Add sibling node
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSibling();
        return;
      }

      // Delete / Backspace: Delete selected node
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedNodeId && selectedNodeId !== root.id) {
          e.preventDefault();
          handleDeleteNode();
        }
        return;
      }

      // Escape: Deselect node
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    handleAddChild,
    handleAddSibling,
    handleCycleTab,
    handleDeleteNode,
    handlePromoteNode,
    handleRedo,
    handleToggleNodeInverted,
    handleToggleNodeStrikethrough,
    handleUndo,
    isAnyModalOpen,
    layoutMode,
    root,
    selectedNodeId,
    setSelectedNodeId,
    updateActiveTab,
  ]);

  const tabSummaries = useMemo<MindmapTabSummary[]>(
    () =>
      tabs.map((t) => ({
        id: t.id,
        title: t.documentTitle,
        isModified: t.isModified,
        sourceFilePath: t.sourceFilePath,
      })),
    [tabs]
  );

  return (
    <>
      <div className="no-print-screen flex flex-col h-screen w-screen overflow-hidden bg-slate-100 text-slate-800 font-sans select-none">
        {/* 1. Windows Native TitleBar */}
        <WindowsTitleBar
          documentTitle={documentTitle}
          isModified={isModified}
          onOpenPdfModal={handleOpenPdfModal}
          onOpenMdModal={() => setIsMdModalOpen(true)}
          onOpenJsonModal={() => setIsJsonModalOpen(true)}
          onOpenExcelModal={() => setIsExcelModalOpen(true)}
          onOpenFlowSyncModal={() => setIsFlowSyncModalOpen(true)}
          onNewMindmap={handleResetNew}
          onExportMarkdown={() => setIsExportModalOpen(true)}
          onExportImage={() => setIsExportModalOpen(true)}
          onToggleHelp={() => setIsHelpModalOpen(true)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          onAddChild={() => handleAddChild()}
          onAddSibling={() => handleAddSibling()}
          onDeleteNode={() => handleDeleteNode()}
          selectedNodeId={selectedNodeId}
          onFitView={() => {
            setAutoLayoutTrigger((t) => t + 1);
          }}
        />

        {/* 2. Desktop Ribbon Toolbar */}
        <RibbonToolbar
          onOpenPdfModal={handleOpenPdfModal}
          onOpenMdModal={() => setIsMdModalOpen(true)}
          onOpenJsonModal={() => setIsJsonModalOpen(true)}
          onOpenExcelModal={() => setIsExcelModalOpen(true)}
          onOpenFlowSyncModal={() => setIsFlowSyncModalOpen(true)}
          onResetNew={handleResetNew}
          onAddChild={() => handleAddChild()}
          onAddSibling={() => handleAddSibling()}
          onDeleteNode={() => handleDeleteNode()}
          onPromoteNode={() => handlePromoteNode()}
          onDemoteNode={() => handleDemoteNode()}
          onMoveUp={() => handleMoveUp()}
          onMoveDown={() => handleMoveDown()}
          hasSelectedNode={Boolean(selectedNodeId && selectedNodeId !== root.id)}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(2.5, z + 0.1))}
          onZoomOut={() => setZoom((z) => Math.max(0.3, z - 0.1))}
          onZoomReset={() => setZoom(1)}
          onFitView={() => {
            setAutoLayoutTrigger((t) => t + 1);
          }}
          onCollapseAll={handleCollapseAll}
          onExpandAll={handleExpandAll}
          onExpandToLevel={handleExpandToLevel}
          maxTreeDepth={treeStats.maxDepth}
          layoutMode={layoutMode}
          onChangeLayoutMode={(mode) => {
            setLayoutMode(mode);
            setAutoLayoutTrigger((t) => t + 1);
          }}
          onAutoLayout={() => {
            setAutoLayoutTrigger((t) => t + 1);
          }}
          themeId={themeId}
          onChangeTheme={handleChangeTheme}
          searchQuery={searchQuery}
          onSearchQueryChange={handleSearchQueryChange}
          searchMatchCount={searchMatches.length}
          activeSearchMatchIndex={
            searchMatches.length > 0
              ? activeSearchMatchIndex % searchMatches.length
              : 0
          }
          onNextSearchMatch={handleNextSearchMatch}
          onPrevSearchMatch={handlePrevSearchMatch}
          onClearSearch={handleClearSearch}
          searchInputRef={searchInputRef}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          defaultViewMode={defaultViewMode}
          onChangeDefaultViewMode={handleChangeDefaultViewMode}
          onOpenExportModal={() => setIsExportModalOpen(true)}
          onAiExpandNode={handleAiExpandNode}
          isAiExpanding={isAiExpanding}
        />

        {/* 3. Main Workspace Area: Left Multi-Folder Explorer + Right Multi-Tab Mindmap Area */}
        <div className="relative flex-1 flex overflow-hidden min-h-0">
          <FolderExplorerSidebar
            isOpen={isSidebarOpen}
            onToggleOpen={() => setIsSidebarOpen((prev) => !prev)}
            folders={openedFolders}
            activeFilePath={activeExplorerFilePath}
            onAddFolder={handleAddFolder}
            onAddWebFiles={handleAddWebFiles}
            onRemoveFolder={handleRemoveFolder}
            onRefreshFolder={handleRefreshFolder}
            onSelectFile={handleSelectExplorerFile}
          />

          <div className="flex-1 flex flex-col overflow-hidden min-w-0">
            {/* Multi-Mindmap Tab Bar */}
            <MindmapTabBar
              tabs={tabSummaries}
              activeTabId={activeTab.id}
              onSelectTab={handleSelectTab}
              onCloseTab={handleCloseTab}
              onAddTab={handleAddTab}
            />

            {/* Explorer File Loading / Error Toast */}
            {explorerNotice && (
              <div
                role="status"
                className={`px-3 py-1 text-[11px] font-medium border-b shrink-0 ${
                  explorerNotice.type === 'error'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-blue-50 text-blue-700 border-blue-200'
                }`}
              >
                {explorerNotice.message}
              </div>
            )}

            {/* Main Canvas / Split Editor */}
            <main className="relative flex-1 flex overflow-hidden min-h-0">
              {(viewMode === 'canvas' || viewMode === 'split') && (
                <div
                  className={`h-full relative overflow-hidden transition-all duration-150 ${
                    viewMode === 'split' ? 'w-3/5 border-r border-slate-300' : 'w-full'
                  }`}
                >
                  <MindmapCanvas
                    root={root}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={handleSelectNodeOnCanvas}
                    onContextMenuNode={handleContextMenuNodeOnCanvas}
                    onUpdateText={handleUpdateText}
                    onToggleCollapse={handleToggleCollapse}
                    onAddChild={handleAddChild}
                    onAddSibling={handleAddSibling}
                    onDeleteNode={handleDeleteNode}
                    onReparentNode={handleReparentNode}
                    onAiExpandNode={handleAiExpandNodeOnCanvas}
                    zoom={zoom}
                    setZoom={setZoom}
                    layoutStyle={layoutMode}
                    autoLayoutTrigger={autoLayoutTrigger}
                    themeId={themeId}
                    onChangeTheme={handleChangeTheme}
                    searchQuery={searchQuery}
                    matchedNodeIds={matchedNodeIds}
                    activeMatchNodeId={activeMatchNodeId}
                    focusNodeRequest={focusNodeRequest}
                    editNodeRequest={editNodeRequest}
                    zoomAtNodeRequest={zoomAtNodeRequest}
                    activeTabId={activeTab.id}
                    openTabIds={openTabIds}
                    layoutNodesRef={layoutNodesRef}
                  />
                </div>
              )}

              {(viewMode === 'editor' || viewMode === 'split') && (
                <div
                  className={`h-full relative overflow-hidden transition-all duration-150 ${
                    viewMode === 'split' ? 'w-2/5' : 'w-full'
                  }`}
                >
                  <MarkdownEditor
                    markdown={currentMarkdown}
                    root={root}
                    selectedNodeId={selectedNodeId}
                    nodeSelectTrigger={nodeSelectTrigger}
                    onChangeMarkdown={setCurrentMarkdown}
                    onApplyToMindmap={handleApplyMarkdown}
                    onExportMarkdown={() => setIsExportModalOpen(true)}
                  />
                </div>
              )}
            </main>
          </div>
        </div>

        {/* 4. Windows Desktop Status Bar */}
        <StatusBar
          root={root}
          selectedNode={selectedNode}
          zoom={zoom}
          setZoom={setZoom}
          onOpenHelp={() => setIsHelpModalOpen(true)}
        />

        {/* Modals */}
        <NodeInspector
          isOpen={isInspectorOpen && Boolean(selectedNode)}
          node={selectedNode}
          initialPosition={inspectorPosition}
          onClose={() => setIsInspectorOpen(false)}
          onUpdateNode={handleUpdateText}
          onUpdateColor={handleUpdateColor}
          onAddChild={(pid, txt) => handleAddChild(pid, txt)}
          onAddSibling={(tid) => handleAddSibling(tid)}
          onDeleteNode={(nid) => handleDeleteNode(nid)}
          onPromoteNode={(nid) => handlePromoteNode(nid)}
          onDemoteNode={(nid) => handleDemoteNode(nid)}
          onMoveUp={(nid) => handleMoveUp(nid)}
          onMoveDown={(nid) => handleMoveDown(nid)}
        />

        <PdfAnalysisModal
          isOpen={isPdfModalOpen}
          onClose={() => closeExplorerModal(() => setIsPdfModalOpen(false))}
          initialFile={pendingPdfFile}
          onConsumeInitialFile={() => setPendingPdfFile(null)}
          onApplyMarkdown={(md, name) =>
            openMindmapInTab(md, name, {
              sourceFilePath: pendingSourcePathForModal,
              collapseAll: true,
              fitView: true,
            })
          }
        />

        <MdAnalysisModal
          isOpen={isMdModalOpen}
          onClose={() => closeExplorerModal(() => setIsMdModalOpen(false))}
          initialFile={pendingMdFile}
          onConsumeInitialFile={() => setPendingMdFile(null)}
          onApplyMarkdown={(md, name) =>
            openMindmapInTab(md, name, {
              sourceFilePath: pendingSourcePathForModal,
              collapseAll: true,
              fitView: true,
            })
          }
          defaultMarkdown={
            pendingMdFile || pendingSourcePathForModal ? '' : currentMarkdown
          }
        />

        <JsonAnalysisModal
          isOpen={isJsonModalOpen}
          onClose={() => closeExplorerModal(() => setIsJsonModalOpen(false))}
          initialFile={pendingJsonFile}
          onConsumeInitialFile={() => setPendingJsonFile(null)}
          onDetectFlowJson={(fileName, content) => {
            setIsJsonModalOpen(false);
            setPendingFlowSyncFile({ fileName, content });
            setIsFlowSyncModalOpen(true);
          }}
          onApplyJson={(md, title, store) => {
            openMindmapInTab(md, title, {
              sourceFilePath: pendingSourcePathForModal,
              collapseAll: true,
              fitView: true,
            });
            if (store && Object.keys(store).length > 0) {
              hydrateImageStore(store);
              fetch('/api/ypimg', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageStore: store }),
              }).catch(() => {});
              setTabs((prev) =>
                prev.map((tab) =>
                  tab.id === activeTabIdRef.current
                    ? { ...tab, root: cloneTree(tab.root) }
                    : tab
                )
              );
            }
          }}
        />

        <ExcelAnalysisModal
          isOpen={isExcelModalOpen}
          onClose={() => closeExplorerModal(() => setIsExcelModalOpen(false))}
          initialFile={pendingExcelFile}
          onConsumeInitialFile={() => setPendingExcelFile(null)}
          onApplyExcel={(md, title) =>
            openMindmapInTab(md, title, {
              sourceFilePath: pendingSourcePathForModal,
              collapseAll: true,
              fitView: true,
            })
          }
        />

        <FlowSyncModal
          isOpen={isFlowSyncModalOpen}
          onClose={() => closeExplorerModal(() => setIsFlowSyncModalOpen(false))}
          currentRoot={root}
          currentDocumentTitle={documentTitle}
          initialFlowFile={pendingFlowSyncFile}
          onConsumeInitialFlowFile={() => setPendingFlowSyncFile(null)}
          defaultCreateNewFromFile={Boolean(pendingSourcePathForModal)}
          onApplySyncedMarkdown={(md, title, opts) => {
            if (
              opts?.openInNewTab ||
              opts?.isExternalMdTarget ||
              Boolean(pendingSourcePathForModal)
            ) {
              openMindmapInTab(md, title, {
                sourceFilePath: pendingSourcePathForModal,
                collapseAll: true,
                fitView: true,
              });
            } else {
              handleApplyMarkdown(md, title, {
                collapseAll: false,
                fitView: false,
              });
            }
          }}
        />

        <ExportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          root={root}
          documentTitle={documentTitle}
          layoutMode={layoutMode}
        />

        <HelpShortcutsModal
          isOpen={isHelpModalOpen}
          onClose={() => setIsHelpModalOpen(false)}
        />
      </div>

      {/* Dedicated Print Area: Prints the final created Mindmap cleanly */}
      <div id="mindmap-print-root" className="print-only-mindmap">
        <div className="print-mindmap-header">
          <div style={{ fontWeight: 700, fontSize: '15px', color: '#0f172a' }}>
            {documentTitle}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b' }}>
            YPmind 마인드맵 • 총 {treeStats.total}개 노드 ({layoutMode === 'balanced' ? '좌우 균형형' : '우측 트리형'})
          </div>
        </div>
        <div className="print-mindmap-figure">
          {printMindmapSvgDataUrl && (
            <img
              src={printMindmapSvgDataUrl}
              alt={`${documentTitle} 마인드맵 인쇄 이미지`}
              className="print-mindmap-img"
            />
          )}
        </div>
      </div>
    </>
  );
}
