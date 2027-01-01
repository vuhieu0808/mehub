import { useEffect, useRef } from "react";
import { AnimatedPanel } from "../../components/Motion";
import type { NoteViewMode } from "../../lib/types";

interface NotesDisplayPopoverProps {
  open: boolean;
  mode: NoteViewMode;
  onChangeMode: (next: NoteViewMode) => void;
  onClose: () => void;
}

export function NotesDisplayPopover({
  open,
  mode,
  onChangeMode,
  onClose,
}: NotesDisplayPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-notes-display-trigger="true"]')) return;
        onClose();
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open, onClose]);

  return (
    <AnimatedPanel
      open={open}
      className="glass-popover absolute top-full right-0 z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-[24px] p-4 sm:w-[360px]"
    >
      <div ref={ref} className="space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-900">Kiểu xem ghi chú</h3>

        <div className="glass-chrome isolate transform-gpu grid grid-cols-2 gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => onChangeMode("board")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
              mode === "board"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            Bảng nhóm
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("library")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
              mode === "library"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            Kho ghi chú
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onChangeMode("board");
              onClose();
            }}
            className={`rounded-2xl border p-2.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
              mode === "board"
                ? "border-slate-900 bg-white/85 shadow-sm"
                : "border-white/75 bg-white/55"
            }`}
          >
            <div className="mb-2 flex h-20 items-start gap-1.5 rounded-xl bg-slate-900/5 p-2">
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-5 rounded-md bg-white/90 shadow-xs" />
                <div className="h-3 rounded-md bg-white/90 shadow-xs" />
                <div className="h-3 rounded-md bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
              </div>
            </div>
            <span className="text-xs font-medium text-slate-700">Đơn giản dễ nhìn</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeMode("library");
              onClose();
            }}
            className={`rounded-2xl border p-2.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
              mode === "library"
                ? "border-slate-900 bg-white/85 shadow-sm"
                : "border-white/75 bg-white/55"
            }`}
          >
            <div className="mb-2 flex h-20 items-stretch gap-1.5 rounded-xl bg-slate-900/5 p-2">
              <div className="flex w-7 flex-col gap-1 rounded-lg bg-slate-900/8 p-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-1.5 rounded bg-white/85" />
                <div className="h-1.5 rounded bg-white/85" />
                <div className="h-1.5 rounded bg-white/85" />
              </div>
              <div className="flex w-9 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded bg-white/90 shadow-xs" />
                <div className="h-4 rounded bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1.5 rounded-lg bg-white/90 p-1.5 shadow-xs">
                <div className="h-2.5 w-3/4 rounded-full bg-slate-900" />
                <div className="h-1.5 rounded-full bg-slate-300" />
                <div className="h-1.5 w-5/6 rounded-full bg-slate-300" />
              </div>
            </div>
            <span className="text-xs font-medium text-slate-700">Sắp xếp gọn gàng hơn</span>
          </button>
        </div>
      </div>
    </AnimatedPanel>
  );
}
