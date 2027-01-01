import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Folder,
  FolderPlus,
  FolderUp,
  Home,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Upload,
} from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { BreadcrumbItem } from "../../lib/types";

export type FileViewMode = "list" | "grid";

interface FileBreadcrumbsProps {
  breadcrumbs: BreadcrumbItem[];
  currentFolderId: string | null;
  viewMode: FileViewMode;
  onViewModeChange: (mode: FileViewMode) => void;
  dropTargetKey: string | null;
  uploading?: boolean;
  downloadingCurrentFolder?: boolean;
  canDropOn: (targetFolderId: string | null) => boolean;
  onNavigate: (folderId: string | null) => void;
  onDragTargetChange: (key: string | null) => void;
  onDropOn: (
    event: DragEvent<HTMLElement>,
    targetFolderId: string | null
  ) => void;
  onCreateFolder: () => void;
  onUploadFiles: () => void;
  onUploadFolder: () => void;
  onRenameCurrentFolder: () => void;
  onDownloadCurrentFolder: () => void;
}

const MAX_VISIBLE_AFTER_HOME = 3;
const TAIL_VISIBLE_COUNT = 2;
const CLOSE_DELAY_MS = 180;

type OpenMenuKind = "hidden" | "home" | "current" | null;

export function FileBreadcrumbs({
  breadcrumbs,
  currentFolderId,
  viewMode,
  onViewModeChange,
  dropTargetKey,
  uploading = false,
  downloadingCurrentFolder = false,
  canDropOn,
  onNavigate,
  onDragTargetChange,
  onDropOn,
  onCreateFolder,
  onUploadFiles,
  onUploadFolder,
  onRenameCurrentFolder,
  onDownloadCurrentFolder,
}: FileBreadcrumbsProps) {
  const hiddenTriggerRef = useRef<HTMLButtonElement | null>(null);
  const homeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const currentTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollDirRef = useRef<-1 | 0 | 1>(0);

  const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null);
  const [renderedMenu, setRenderedMenu] = useState<OpenMenuKind>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const { shouldRender, isExiting } = useAnimatedPresence(
    openMenu !== null,
    180
  );

  useEffect(() => {
    if (openMenu !== null) {
      setRenderedMenu(openMenu);
    }
  }, [openMenu]);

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

  function updateCoordsFor(kind: OpenMenuKind) {
    const el =
      kind === "hidden"
        ? hiddenTriggerRef.current
        : kind === "home"
          ? homeTriggerRef.current
          : currentTriggerRef.current;
    const rect = el?.getBoundingClientRect();
    if (!rect) return;
    const width = 220;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - width - 12)
    );
    setCoords({ top: rect.bottom + 6, left });
  }

  function showMenu(kind: Exclude<OpenMenuKind, null>) {
    clearCloseTimer();
    updateCoordsFor(kind);
    setOpenMenu(kind);
  }

  function stopAutoScroll() {
    scrollDirRef.current = 0;
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }

  function startAutoScroll(dir: -1 | 1) {
    if (scrollDirRef.current === dir && scrollRafRef.current !== null) return;
    scrollDirRef.current = dir;
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
    }
    const tick = () => {
      const el = menuRef.current;
      if (!el || scrollDirRef.current === 0) {
        scrollRafRef.current = null;
        return;
      }
      el.scrollTop += scrollDirRef.current * 4;
      scrollRafRef.current = window.requestAnimationFrame(tick);
    };
    scrollRafRef.current = window.requestAnimationFrame(tick);
  }

  function updateAutoScrollFromPointer(clientY: number) {
    const el = menuRef.current;
    if (!el || el.scrollHeight <= el.clientHeight) {
      stopAutoScroll();
      return;
    }
    const rect = el.getBoundingClientRect();
    const edgeThreshold = 36;
    if (clientY - rect.top < edgeThreshold && el.scrollTop > 0) {
      startAutoScroll(-1);
    } else if (
      rect.bottom - clientY < edgeThreshold &&
      el.scrollTop + el.clientHeight < el.scrollHeight
    ) {
      startAutoScroll(1);
    } else {
      stopAutoScroll();
    }
  }

  function closeMenuNow() {
    clearCloseTimer();
    stopAutoScroll();
    setOpenMenu(null);
  }

  function scheduleClose() {
    clearCloseTimer();
    stopAutoScroll();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, CLOSE_DELAY_MS);
  }

  useEffect(() => {
    return () => {
      clearCloseTimer();
      stopAutoScroll();
    };
  }, []);

  useEffect(() => {
    if (openMenu === null) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        hiddenTriggerRef.current?.contains(target) ||
        homeTriggerRef.current?.contains(target) ||
        currentTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenMenu(null);
    }
    function onScrollOrResize() {
      updateCoordsFor(openMenu);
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
  }, [openMenu]);

  const activeMenuKind = openMenu ?? renderedMenu;

  return (
    <>
      <nav
        aria-label="Đường dẫn thư mục"
        className="glass-surface flex items-center justify-between gap-2 rounded-[20px] px-3.5 py-2 text-sm"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap">
        <button
          ref={homeTriggerRef}
          type="button"
          onClick={() => {
            if (currentFolderId === null) {
              if (openMenu === "home") {
                closeMenuNow();
              } else {
                showMenu("home");
              }
            } else {
              closeMenuNow();
              onNavigate(null);
            }
          }}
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
          aria-haspopup={currentFolderId === null ? "menu" : undefined}
          aria-expanded={currentFolderId === null ? openMenu === "home" : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 transition-all duration-150 ${
            dropTargetKey === "crumb-root"
              ? "bg-sky-500/15 font-semibold text-sky-800 ring-2 ring-sky-500/50"
              : currentFolderId === null
                ? "font-semibold text-sky-700 hover:bg-white/60"
                : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
          }`}
        >
          <Home className="h-3.5 w-3.5 shrink-0" />
          <span>Home</span>
          {currentFolderId === null && (
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-sky-600/80 transition-transform duration-150 ${
                openMenu === "home" ? "rotate-180" : ""
              }`}
            />
          )}
        </button>

        {shouldCollapse && (
          <span className="inline-flex shrink-0 items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <button
              ref={hiddenTriggerRef}
              type="button"
              aria-label="Xem các thư mục trung gian"
              aria-haspopup="menu"
              aria-expanded={openMenu === "hidden"}
              onMouseEnter={() => showMenu("hidden")}
              onMouseLeave={scheduleClose}
              onDragEnter={() => {
                clearCloseTimer();
                showMenu("hidden");
              }}
              onDragOver={(e) => {
                e.preventDefault();
                clearCloseTimer();
                if (openMenu !== "hidden") {
                  showMenu("hidden");
                }
              }}
              onDragLeave={scheduleClose}
              onClick={() => {
                if (openMenu === "hidden") {
                  closeMenuNow();
                } else {
                  showMenu("hidden");
                }
              }}
              className={`inline-flex items-center rounded-full px-2 py-1 text-slate-600 transition-colors duration-150 hover:bg-white/60 hover:text-slate-900 ${
                openMenu === "hidden" ? "bg-white/65 text-slate-900" : ""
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
            <span
              key={crumb.id}
              className="inline-flex min-w-0 shrink-0 items-center gap-1"
            >
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <button
                ref={isLast ? currentTriggerRef : undefined}
                type="button"
                onClick={() => {
                  if (isLast) {
                    if (openMenu === "current") {
                      closeMenuNow();
                    } else {
                      showMenu("current");
                    }
                  } else {
                    closeMenuNow();
                    onNavigate(crumb.id);
                  }
                }}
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
                aria-haspopup={isLast ? "menu" : undefined}
                aria-expanded={isLast ? openMenu === "current" : undefined}
                className={`inline-flex max-w-[200px] items-center gap-1 rounded-full px-2.5 py-1 transition-all duration-150 ${
                  isDropActive
                    ? "bg-sky-500/15 font-semibold text-sky-800 ring-2 ring-sky-500/50"
                    : isLast
                      ? "font-semibold text-sky-700 hover:bg-white/60"
                      : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                }`}
              >
                <span className="truncate">{crumb.name}</span>
                {isLast && (
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-sky-600/80 transition-transform duration-150 ${
                      openMenu === "current" ? "rotate-180" : ""
                    }`}
                  />
                )}
              </button>
            </span>
          );
        })}
        </div>

        <div
          role="group"
          aria-label="Chế độ hiển thị"
          className="flex shrink-0 items-center gap-1 rounded-full border border-slate-900/10 bg-white/45 p-0.5"
        >
          <button
            type="button"
            onClick={() => onViewModeChange("list")}
            aria-label="Hiển thị dạng danh sách"
            aria-pressed={viewMode === "list"}
            title="Danh sách"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
              viewMode === "list"
                ? "glass-pill-active text-sky-700"
                : "text-slate-500 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange("grid")}
            aria-label="Hiển thị dạng lưới"
            aria-pressed={viewMode === "grid"}
            title="Lưới"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
              viewMode === "grid"
                ? "glass-pill-active text-sky-700"
                : "text-slate-500 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        </div>
      </nav>

      {shouldRender &&
        activeMenuKind &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={
              activeMenuKind === "hidden"
                ? "Các thư mục trung gian"
                : "Thao tác nhanh"
            }
            onMouseEnter={activeMenuKind === "hidden" ? clearCloseTimer : undefined}
            onMouseLeave={activeMenuKind === "hidden" ? scheduleClose : undefined}
            onDragEnter={activeMenuKind === "hidden" ? clearCloseTimer : undefined}
            onDragOver={
              activeMenuKind === "hidden"
                ? (e) => {
                    e.preventDefault();
                    clearCloseTimer();
                    updateAutoScrollFromPointer(e.clientY);
                  }
                : undefined
            }
            onDragLeave={
              activeMenuKind === "hidden"
                ? (e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      stopAutoScroll();
                      scheduleClose();
                    }
                  }
                : undefined
            }
            style={{ top: coords.top, left: coords.left, minWidth: 220 }}
            className={`glass-popover fixed z-[110] max-w-[300px] overflow-y-auto rounded-2xl p-1.5 ${
              activeMenuKind === "hidden"
                ? "plans-scroll max-h-[196px]"
                : "max-h-72"
            } ${
              isExiting
                ? "animate-drop-out pointer-events-none"
                : "animate-rise-in"
            }`}
          >
            {activeMenuKind === "hidden" &&
              hiddenCrumbs.map((crumb) => {
                const targetKey = `crumb-${crumb.id}`;
                const isDropActive = dropTargetKey === targetKey;
                return (
                  <button
                    key={crumb.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenuNow();
                      onNavigate(crumb.id);
                    }}
                    onDragOver={(e) => {
                      if (!canDropOn(crumb.id)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      clearCloseTimer();
                      updateAutoScrollFromPointer(e.clientY);
                      e.dataTransfer.dropEffect = "move";
                      onDragTargetChange(targetKey);
                    }}
                    onDragLeave={() => {
                      if (dropTargetKey === targetKey) onDragTargetChange(null);
                    }}
                    onDrop={(e) => {
                      e.stopPropagation();
                      closeMenuNow();
                      onDropOn(e, crumb.id);
                    }}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all duration-150 ${
                      isDropActive
                        ? "bg-sky-500/15 font-semibold text-sky-800 ring-2 ring-sky-500/50"
                        : "text-slate-700 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950"
                    }`}
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span className="min-w-0 flex-1 truncate">{crumb.name}</span>
                  </button>
                );
              })}

            {(activeMenuKind === "home" || activeMenuKind === "current") && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploading}
                  onClick={() => {
                    closeMenuNow();
                    onCreateFolder();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950 disabled:opacity-50"
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  <span>Tạo thư mục</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploading}
                  onClick={() => {
                    closeMenuNow();
                    onUploadFiles();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  <span>Tải tệp lên</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploading}
                  onClick={() => {
                    closeMenuNow();
                    onUploadFolder();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950 disabled:opacity-50"
                >
                  <FolderUp className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  <span>Tải thư mục lên</span>
                </button>

                {activeMenuKind === "current" && (
                  <>
                    <div className="my-1 border-t border-slate-900/10" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenuNow();
                        onRenameCurrentFolder();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950"
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      <span>Đổi tên / Sửa thư mục</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={downloadingCurrentFolder}
                      onClick={() => {
                        closeMenuNow();
                        onDownloadCurrentFolder();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-sky-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                      <span>
                        {downloadingCurrentFolder
                          ? "Đang nén & tải xuống…"
                          : "Tải xuống (.zip)"}
                      </span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
