import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  FileCode,
  FileJson,
  FileText,
  FileSpreadsheet,
  RefreshCw,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Loader2,
  AlertCircle,
} from 'lucide-react';

export interface FolderTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  ext?: string;
  size?: number;
  children?: FolderTreeNode[];
  /** Web fallback File reference when running outside Tauri desktop */
  webFile?: File;
}

export interface OpenedFolderEntry {
  id: string;
  path: string;
  name: string;
  root: FolderTreeNode | null;
  fileCount: number;
  truncated: boolean;
  isLoading: boolean;
  error?: string;
  isWebFallback?: boolean;
}

interface FolderExplorerSidebarProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  folders: OpenedFolderEntry[];
  activeFilePath: string | null;
  onAddFolder: () => void;
  onAddWebFiles?: (files: FileList) => void;
  onRemoveFolder: (folderPath: string) => void;
  onRefreshFolder: (folderPath: string) => void;
  onSelectFile: (node: FolderTreeNode) => void;
}

const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 420;

function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(ext?: string) {
  const lower = (ext || '').toLowerCase();
  switch (lower) {
    case 'md':
    case 'markdown':
      return <FileCode className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
    case 'json':
      return <FileJson className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    case 'pdf':
      return <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />;
    case 'xlsx':
      return <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 shrink-0" />;
    default:
      return <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  }
}

function getExtBadgeClass(ext?: string): string {
  const lower = (ext || '').toLowerCase();
  switch (lower) {
    case 'md':
    case 'markdown':
      return 'text-emerald-700 bg-emerald-50 border-emerald-200';
    case 'json':
      return 'text-amber-700 bg-amber-50 border-amber-200';
    case 'pdf':
      return 'text-blue-700 bg-blue-50 border-blue-200';
    case 'xlsx':
      return 'text-teal-700 bg-teal-50 border-teal-200';
    default:
      return 'text-slate-600 bg-slate-50 border-slate-200';
  }
}

interface TreeRowProps {
  node: FolderTreeNode;
  depth: number;
  expandedDirs: Set<string>;
  onToggleDir: (path: string) => void;
  activeFilePath: string | null;
  onSelectFile: (node: FolderTreeNode) => void;
}

const TreeNodeRow: React.FC<TreeRowProps> = React.memo(
  ({ node, depth, expandedDirs, onToggleDir, activeFilePath, onSelectFile }) => {
    const paddingLeft = 8 + depth * 12;

    if (node.isDir) {
      const isExpanded = expandedDirs.has(node.path);
      return (
        <div>
          <button
            type="button"
            onClick={() => onToggleDir(node.path)}
            title={node.path}
            style={{ paddingLeft: `${paddingLeft}px` }}
            className="w-full flex items-center gap-1 pr-2 py-1 text-left text-[11.5px] text-slate-700 hover:bg-slate-200/70 rounded-xs transition-colors"
          >
            {isExpanded ? (
              <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
            )}
            {isExpanded ? (
              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
            <span className="truncate font-medium">{node.name}</span>
          </button>
          {isExpanded && node.children && node.children.length > 0 && (
            <div>
              {node.children.map((child) => (
                <TreeNodeRow
                  key={child.path}
                  node={child}
                  depth={depth + 1}
                  expandedDirs={expandedDirs}
                  onToggleDir={onToggleDir}
                  activeFilePath={activeFilePath}
                  onSelectFile={onSelectFile}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    const isActive = Boolean(activeFilePath && activeFilePath === node.path);
    const extLabel = node.ext ? `.${node.ext}` : '';
    const sizeLabel = formatFileSize(node.size);

    return (
      <button
        type="button"
        onClick={() => onSelectFile(node)}
        title={`${node.name}${sizeLabel ? ` (${sizeLabel})` : ''}\n${node.path}`}
        style={{ paddingLeft: `${paddingLeft + 14}px` }}
        className={`w-full flex items-center justify-between gap-1.5 pr-2 py-1 text-left text-[11.5px] rounded-xs transition-colors ${
          isActive
            ? 'bg-blue-100 text-blue-800 font-semibold ring-1 ring-inset ring-blue-300/70'
            : 'text-slate-700 hover:bg-slate-200/60'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {getFileIcon(node.ext)}
          <span className="truncate">{node.name}</span>
        </span>
        {extLabel && (
          <span
            className={`text-[9px] px-1 py-0 rounded border shrink-0 font-mono uppercase leading-tight ${getExtBadgeClass(
              node.ext
            )}`}
          >
            {node.ext === 'markdown' ? 'md' : node.ext}
          </span>
        )}
      </button>
    );
  }
);
TreeNodeRow.displayName = 'TreeNodeRow';

export const FolderExplorerSidebar: React.FC<FolderExplorerSidebarProps> = ({
  isOpen,
  onToggleOpen,
  folders,
  activeFilePath,
  onAddFolder,
  onAddWebFiles,
  onRemoveFolder,
  onRefreshFolder,
  onSelectFile,
}) => {
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const webDirInputRef = useRef<HTMLInputElement | null>(null);
  const resizeStartRef = useRef<{ x: number; width: number }>({
    x: 0,
    width: DEFAULT_SIDEBAR_WIDTH,
  });

  // Auto-expand top-level root folder when newly added
  useEffect(() => {
    setExpandedDirs((prev) => {
      let changed = false;
      const validPaths = new Set<string>();
      const collectDirs = (node: FolderTreeNode) => {
        if (!node.isDir) return;
        validPaths.add(node.path);
        node.children?.forEach(collectDirs);
      };
      for (const f of folders) {
        if (f.root) collectDirs(f.root);
      }

      const next = new Set<string>();
      prev.forEach((p) => {
        if (validPaths.has(p)) {
          next.add(p);
        } else {
          changed = true;
        }
      });

      for (const f of folders) {
        if (f.root && f.root.isDir && !prev.has(f.root.path)) {
          next.add(f.root.path);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [folders]);

  const handleToggleDir = useCallback((dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) {
        next.delete(dirPath);
      } else {
        next.add(dirPath);
      }
      return next;
    });
  }, []);

  // Attach global resize listeners only while dragging
  useEffect(() => {
    if (!isResizing) return;

    const handleMove = (e: MouseEvent) => {
      const dx = e.clientX - resizeStartRef.current.x;
      const nextW = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, resizeStartRef.current.width + dx)
      );
      setSidebarWidth(nextW);
    };

    const handleUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('mousemove', handleMove, { passive: true });
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isResizing]);

  const handleAddClick = () => {
    if (window.ypmindDesktop?.pickFolder) {
      onAddFolder();
    } else if (webDirInputRef.current) {
      webDirInputRef.current.click();
    } else {
      onAddFolder();
    }
  };

  if (!isOpen) {
    return (
      <div className="h-full w-8 bg-slate-50 border-r border-slate-200 flex flex-col items-center py-2 shrink-0 select-none">
        <button
          type="button"
          onClick={onToggleOpen}
          title="폴더 탐색기 펼치기"
          aria-label="폴더 탐색기 펼치기"
          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded transition-colors"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
        <div
          className="mt-3 text-[10px] font-semibold text-slate-400 tracking-wider"
          style={{ writingMode: 'vertical-rl' }}
        >
          폴더 ({folders.length})
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label="열린 폴더 탐색기"
      style={{ width: `${sidebarWidth}px` }}
      className="relative h-full bg-slate-50 border-r border-slate-200 flex flex-col shrink-0 select-none"
    >
      {/* Hidden Web Fallback Directory Input */}
      <input
        ref={webDirInputRef}
        type="file"
        // @ts-expect-error webkitdirectory is supported in Chromium/WebView2
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0 && onAddWebFiles) {
            onAddWebFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Sidebar Header */}
      <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-200 bg-white shrink-0">
        <span className="text-[12px] font-bold text-slate-700 truncate">
          열린 폴더 ({folders.length})
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleAddClick}
            title="로컬 폴더 추가 (.md, .json, .pdf, .xlsx 탐색)"
            className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>추가</span>
          </button>
          <button
            type="button"
            onClick={onToggleOpen}
            title="폴더 탐색기 접기"
            aria-label="폴더 탐색기 접기"
            className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors"
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Folder Tree Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-1.5 px-1 space-y-1.5">
        {folders.length === 0 ? (
          <div className="px-3 py-8 text-center text-[11px] text-slate-500 space-y-2.5">
            <FolderOpen className="w-8 h-8 mx-auto text-slate-300" />
            <p className="leading-relaxed">
              열린 폴더가 없습니다.
              <br />
              <span className="text-slate-400">
                지원 형식: .md, .json, .pdf, .xlsx
              </span>
            </p>
            <button
              type="button"
              onClick={handleAddClick}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-semibold shadow-2xs transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>폴더 열기</span>
            </button>
          </div>
        ) : (
          folders.map((entry) => {
            const isExpanded = entry.root ? expandedDirs.has(entry.root.path) : false;
            return (
              <div
                key={entry.path}
                className="rounded-md bg-white/70 border border-slate-200/70 overflow-hidden"
              >
                {/* Root Folder Header Row */}
                <div className="group flex items-center justify-between gap-1 px-1.5 py-1 bg-slate-100/90 hover:bg-slate-200/70 transition-colors">
                  <button
                    type="button"
                    onClick={() => entry.root && handleToggleDir(entry.root.path)}
                    title={entry.path}
                    className="flex items-center gap-1 min-w-0 flex-1 text-left"
                  >
                    {entry.isLoading ? (
                      <Loader2 className="w-3 h-3 text-blue-500 animate-spin shrink-0" />
                    ) : isExpanded ? (
                      <ChevronDown className="w-3 h-3 text-slate-600 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />
                    )}
                    <span className="text-[11.5px] font-bold text-slate-800 truncate">
                      {entry.name}
                    </span>
                    {!entry.isLoading && !entry.error && (
                      <span className="text-[10px] text-slate-400 shrink-0">
                        ({entry.fileCount})
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                    {!entry.isWebFallback && (
                      <button
                        type="button"
                        onClick={() => onRefreshFolder(entry.path)}
                        title="폴더 새로고침"
                        aria-label={`${entry.name} 새로고침`}
                        className="p-0.5 text-slate-500 hover:text-blue-600 hover:bg-white rounded"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveFolder(entry.path)}
                      title="폴더 목록에서 닫기"
                      aria-label={`${entry.name} 닫기`}
                      className="p-0.5 text-slate-500 hover:text-red-600 hover:bg-white rounded"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Error State */}
                {entry.error && (
                  <div className="px-2 py-1.5 text-[10.5px] text-red-600 bg-red-50 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span className="truncate" title={entry.error}>
                      {entry.error}
                    </span>
                  </div>
                )}

                {/* Children Tree */}
                {!entry.error && entry.root && isExpanded && (
                  <div className="py-0.5">
                    {entry.root.children && entry.root.children.length > 0 ? (
                      entry.root.children.map((child) => (
                        <TreeNodeRow
                          key={child.path}
                          node={child}
                          depth={0}
                          expandedDirs={expandedDirs}
                          onToggleDir={handleToggleDir}
                          activeFilePath={activeFilePath}
                          onSelectFile={onSelectFile}
                        />
                      ))
                    ) : (
                      <div className="px-3 py-2 text-[10.5px] text-slate-400">
                        지원 파일 없음
                      </div>
                    )}
                    {entry.truncated && (
                      <div className="px-2.5 py-1 text-[10px] text-amber-700 bg-amber-50 border-t border-amber-100">
                        일부 항목 생략됨 (최대 5,000개)
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Hint */}
      <div className="px-2.5 py-1 border-t border-slate-200 bg-slate-100/70 text-[10px] text-slate-500 shrink-0 truncate">
        파일 클릭 시 분석 창 자동 열기 (.md .json .pdf .xlsx)
      </div>

      {/* Right Edge Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="폴더 탐색기 너비 조절"
        onMouseDown={(e) => {
          e.preventDefault();
          resizeStartRef.current = { x: e.clientX, width: sidebarWidth };
          setIsResizing(true);
        }}
        className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-blue-400/60 transition-colors ${
          isResizing ? 'bg-blue-500/80' : ''
        }`}
      />
    </aside>
  );
};
