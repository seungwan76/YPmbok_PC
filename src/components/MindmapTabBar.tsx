import React from 'react';
import { Plus, X } from 'lucide-react';

export interface MindmapTabSummary {
  id: string;
  title: string;
  isModified: boolean;
  sourceFilePath?: string | null;
}

interface MindmapTabBarProps {
  tabs: MindmapTabSummary[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onAddTab: () => void;
}

export const MindmapTabBar: React.FC<MindmapTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onAddTab,
}) => {
  return (
    <div
      role="tablist"
      aria-label="열린 마인드맵 탭"
      className="flex items-stretch h-8 bg-slate-100 border-b border-slate-200 px-1 gap-0.5 overflow-x-auto overflow-y-hidden shrink-0 select-none"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const tooltip = tab.sourceFilePath
          ? `${tab.title}\n${tab.sourceFilePath}`
          : tab.title;

        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            title={tooltip}
            onClick={() => onSelectTab(tab.id)}
            onMouseDown={(e) => {
              // Middle click closes tab
              if (e.button === 1) {
                e.preventDefault();
                onCloseTab(tab.id);
              }
            }}
            className={`group relative flex items-center gap-1.5 min-w-[110px] max-w-[220px] px-2.5 text-[11.5px] cursor-pointer rounded-t-md border-x border-t transition-colors shrink-0 ${
              isActive
                ? 'bg-white text-slate-900 font-semibold border-slate-300 shadow-2xs z-10'
                : 'bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200 hover:text-slate-800'
            }`}
          >
            {/* Active Tab Blue Bottom Accent */}
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-600" />
            )}

            {/* Modified Dot */}
            {tab.isModified && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                title="수정됨"
              />
            )}

            <span className="truncate flex-1">{tab.title || '새 마인드맵'}</span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab.id);
              }}
              aria-label={`${tab.title} 탭 닫기`}
              title="탭 닫기"
              className={`p-0.5 rounded hover:bg-slate-300/80 transition-colors shrink-0 ${
                isActive
                  ? 'text-slate-500 hover:text-slate-900'
                  : 'text-slate-400 opacity-60 group-hover:opacity-100 hover:text-slate-800'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}

      {/* Add New Tab Button */}
      <button
        type="button"
        onClick={onAddTab}
        title="새 마인드맵 탭 열기"
        aria-label="새 마인드맵 탭 열기"
        className="flex items-center justify-center w-7 my-1 ml-0.5 rounded hover:bg-slate-200 text-slate-600 hover:text-blue-700 transition-colors shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
