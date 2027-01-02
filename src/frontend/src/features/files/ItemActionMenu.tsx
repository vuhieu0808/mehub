import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  FolderInput,
  Loader2,
  MoreVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";

interface ItemActionMenuProps {
  itemKind: "folder" | "file";
  itemName: string;
  downloading?: boolean;
  onDownload: () => void;
  onEdit: () => void;
  onMove: () => void;
  onDelete: () => void;
  alwaysVisible?: boolean;
  buttonClassName?: string;
}

export function ItemActionMenu({
  itemKind,
  itemName,
  downloading = false,
  onDownload,
  onEdit,
  onMove,
  onDelete,
  buttonClassName = "",
}: ItemActionMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 196;
    const estHeight = 176;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= estHeight || rect.top < estHeight
        ? rect.bottom + 6
        : rect.top - estHeight - 6;
    const left = Math.max(
      12,
      Math.min(rect.right - width, window.innerWidth - width - 12)
    );
    setCoords({ top, left });
  }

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
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Tùy chọn cho ${itemKind === "folder" ? "thư mục" : "tệp"} ${itemName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            updateCoords();
            setOpen(true);
          }
        }}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-white/65 text-slate-600 transition-all duration-150 hover:scale-105 hover:bg-white/90 hover:text-slate-900 hover:shadow-sm ${
          open ? "bg-white/95 text-slate-900 shadow-sm" : ""
        } ${buttonClassName}`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {shouldRender &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Thao tác ${itemName}`}
            style={{ top: coords.top, left: coords.left, width: 196 }}
            className={`glass-popover fixed z-[110] rounded-2xl p-1.5 ${
              isExiting
                ? "animate-drop-out pointer-events-none"
                : "animate-rise-in"
            }`}
          >
            <button
              type="button"
              role="menuitem"
              disabled={downloading}
              onClick={() => {
                setOpen(false);
                onDownload();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-sky-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-700" />
              ) : (
                <Download className="h-3.5 w-3.5 shrink-0 text-sky-700" />
              )}
              <span>
                {downloading
                  ? itemKind === "folder"
                    ? "Đang nén…"
                    : "Đang tải…"
                  : itemKind === "folder"
                    ? "Tải xuống (.zip)"
                    : "Tải xuống"}
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-600" />
              <span>{itemKind === "folder" ? "Đổi tên / Sửa" : "Sửa thông tin"}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onMove();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:text-slate-950"
            >
              <FolderInput className="h-3.5 w-3.5 shrink-0 text-slate-600" />
              <span>Di chuyển</span>
            </button>

            <div className="my-1 border-t border-slate-900/10" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Xóa</span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
