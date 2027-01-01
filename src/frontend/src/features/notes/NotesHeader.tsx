import { useState } from "react";
import { CheckSquare, Eye, Plus, Search, X } from "lucide-react";
import type { NoteViewMode } from "../../lib/types";
import { NotesDisplayPopover } from "./NotesDisplayPopover";

interface NotesHeaderProps {
  mode: NoteViewMode;
  multiSelect: boolean;
  searchQuery: string;
  onChangeSearch: (value: string) => void;
  onToggleMultiSelect: () => void;
  onChangeMode: (next: NoteViewMode) => void;
  onOpenAddGroup: () => void;
  onOpenAddNote: () => void;
}

export function NotesHeader({
  mode,
  multiSelect,
  searchQuery,
  onChangeSearch,
  onToggleMultiSelect,
  onChangeMode,
  onOpenAddGroup,
  onOpenAddNote,
}: NotesHeaderProps) {
  const [displayOpen, setDisplayOpen] = useState(false);

  return (
    <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <h1 className="shrink-0 text-2xl font-bold leading-8 tracking-tight text-slate-900">
        Quick Note
      </h1>

      <div className="flex flex-wrap items-center gap-2">
        {mode === "board" && (
          <button
            type="button"
            onClick={onToggleMultiSelect}
            aria-pressed={multiSelect}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              multiSelect
                ? "bg-slate-900 text-white shadow-sm"
                : "glass-control text-slate-800"
            }`}
          >
            {multiSelect && <CheckSquare className="h-3.5 w-3.5" />}
            <span>Chọn nhiều</span>
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            data-notes-display-trigger="true"
            onClick={() => setDisplayOpen((prev) => !prev)}
            aria-expanded={displayOpen}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              displayOpen ? "glass-pill-active" : "glass-control text-slate-800"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Hiển thị</span>
          </button>

          <NotesDisplayPopover
            open={displayOpen}
            mode={mode}
            onChangeMode={onChangeMode}
            onClose={() => setDisplayOpen(false)}
          />
        </div>

        <div className="relative min-w-[180px] flex-1 sm:w-52 sm:flex-none">
          <Search className="pointer-events-none absolute top-1/2 left-3 z-10 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Tìm ghi chú..."
            aria-label="Tìm ghi chú"
            className="glass-control h-9 w-full rounded-full pr-8 pl-8.5 text-xs text-slate-900 placeholder:text-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearch("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-0.5 text-slate-500 transition-all duration-150 hover:scale-110 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {mode === "board" && (
          <>
            <button
              type="button"
              onClick={onOpenAddGroup}
              className="glass-control inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm nhóm</span>
            </button>

            <button
              type="button"
              onClick={onOpenAddNote}
              className="glass-control inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-semibold text-slate-900 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm ghi chú</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
