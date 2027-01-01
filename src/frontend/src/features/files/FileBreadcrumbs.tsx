import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  Folder,
  Home,
  MoreHorizontal,
} from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { BreadcrumbItem } from "../../lib/types";

interface FileBreadcrumbsProps {
  breadcrumbs: BreadcrumbItem[];
  currentFolderId: string | null;
  dropTargetKey: string | null;
  canDropOn: (targetFolderId: string | null) => boolean;
  onNavigate: (folderId: string | null) => void;
  onDragTargetChange: (key: string | null) => void;
  onDropOn: (
    event: DragEvent<HTMLElement>,
    targetFolderId: string | null
  ) => void;
}

const MAX_VISIBLE_AFTER_HOME = 3;
const TAIL_VISIBLE_COUNT = 2;
const CLOSE_DELAY_MS = 180;

export function FileBreadcrumbs({
  breadcrumbs,
  currentFolderId,
  dropTargetKey,
  canDropOn,
  onNavigate,
  onDragTargetChange,
  onDropOn,
}: FileBreadcrumbsProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const shouldCollapse = breadcrumbs.length > MAX_VISIBLE_AFTER_HOME;
  const hiddenCrumbs = shouldCollapse
    ? breadcrumbs.slice(0, breadcrumbs.length - TAIL_VISIBLE_COUNT)
    : [];
  const visibleCrumbs = shouldCollapse
    ? breadcrumbs.slice(breadcrumbs.length - TAIL_VISIBLE_COUNT)
    : breadcrumbs;

  function clearCloseTimer() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 220;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - width - 12)
    );
    setCoords({ top: rect.bottom + 6, left });
  }

  function openMenu() {
    clearCloseTimer();
    updateCoords();
    setOpen(true);
  }

  function scheduleClose() {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, CLOSE_DELAY_MS);
  }

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScrollOrResize() {
      updateCoords();
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open]);

  return (
    <>
      <nav
        aria-label="Đường dẫn thư mục"
        className="glass-surface flex items-center gap-1 overflow-x-auto rounded-[20px] px-3.5 py-2 text-sm whitespace-nowrap"
      >
        <button
          type="button"
          onClick={() => onNavigate(null)}
          onDragOver={(e) => {
            if (!canDropOn(null)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            onDragTargetChange("crumb-root");
          }}
          onDragLeave={() => {
            if (dropTargetKey === "crumb-root") onDragTargetChange(null);
          }}
          onDrop={(e) => onDropOn(e, null)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 transition-all duration-150 ${
            dropTargetKey === "crumb-root"
              ? "bg-sky-500/15 font-semibold text-sky-800 ring-2 ring-sky-500/50"
              : currentFolderId === null
                ? "font-semibold text-sky-700"
                : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
          }`}
        >
          <Home className="h-3.5 w-3.5 shrink-0" />
          <span>Home</span>
        </button>

        {shouldCollapse && (
          <span className="inline-flex shrink-0 items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <button
              ref={triggerRef}
              type="button"
              aria-label="Xem các thư mục trung gian"
              aria-haspopup="menu"
              aria-expanded={open}
              onMouseEnter={openMenu}
              onMouseLeave={scheduleClose}
              onClick={() => {
                if (open) {
                  clearCloseTimer();
                  setOpen(false);
                } else {
                  openMenu();
                }
              }}
              className={`inline-flex items-center rounded-full px-2 py-1 text-slate-600 transition-colors duration-150 hover:bg-white/60 hover:text-slate-900 ${
                open ? "bg-white/65 text-slate-900" : ""
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </span>
        )}

        {visibleCrumbs.map((crumb, index) => {
          const isLast = index === visibleCrumbs.length - 1;
          const targetKey = `crumb-${crumb.id}`;
          const isDropActive = dropTargetKey === targetKey;
          return (
            <span key={crumb.id} className="inline-flex min-w-0 shrink-0 items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <button
                type="button"
                onClick={() => onNavigate(crumb.id)}
                onDragOver={(e) => {
                  if (!canDropOn(crumb.id)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  onDragTargetChange(targetKey);
                }}
                onDragLeave={() => {
                  if (dropTargetKey === targetKey) onDragTargetChange(null);
                }}
                onDrop={(e) => onDropOn(e, crumb.id)}
                className={`max-w-[180px] truncate rounded-full px-2.5 py-1 transition-all duration-150 ${
                  isDropActive
                    ? "bg-sky-500/15 font-semibold text-sky-800 ring-2 ring-sky-500/50"
                    : isLast
                      ? "font-semibold text-sky-700"
                      : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                }`}
              >
                {crumb.name}
              </button>
            </span>
          );
        })}
      </nav>

      {shouldRender &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Các thư mục trung gian"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            style={{ top: coords.top, left: coords.left, minWidth: 220 }}
            className={`glass-popover fixed z-[110] max-h-64 max-w-[300px] overflow-y-auto rounded-2xl p-1.5 ${
              isExiting
                ? "animate-drop-out pointer-events-none"
                : "animate-rise-in"
            }`}
          >
            {hiddenCrumbs.map((crumb) => (
              <button
                key={crumb.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  clearCloseTimer();
                  setOpen(false);
                  onNavigate(crumb.id);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950"
              >
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span className="min-w-0 flex-1 truncate">{crumb.name}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
