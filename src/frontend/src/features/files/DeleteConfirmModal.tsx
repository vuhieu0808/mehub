import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { FolderStats } from "../../lib/types";
import { formatBytes, mapFileError } from "./file-helpers";

export function DeleteConfirmModal({
  open,
  itemKind,
  itemName,
  stats = null,
  loadingStats = false,
  deleting = false,
  error = null,
  onClose,
  onConfirm,
}: {
  open: boolean;
  itemKind: "folder" | "file";
  itemName: string;
  stats?: FolderStats | null;
  loadingStats?: boolean;
  deleting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
  }, [open, itemName, itemKind]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !deleting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, deleting, onClose]);

  if (!shouldRender) return null;

  const isFolder = itemKind === "folder";
  const displayedError = error ?? localError;

  async function handleConfirm() {
    if (deleting) return;
    setLocalError(null);
    try {
      await onConfirm();
    } catch (err) {
      setLocalError(
        mapFileError(
          err,
          isFolder ? "Không thể xóa thư mục." : "Không thể xóa tệp tin."
        )
      );
    }
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isFolder ? "Xác nhận xóa thư mục" : "Xác nhận xóa tệp"}
        className={`glass-popover w-full max-w-[500px] space-y-4 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-600">
              <AlertTriangle className="h-4.5 w-4.5" />
            </span>
            <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {isFolder ? "Xóa thư mục vĩnh viễn?" : "Xóa tệp tin?"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            aria-label="Đóng hộp thoại"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {isFolder ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-slate-700">
              Bạn có chắc chắn muốn xóa thư mục{" "}
              <span className="font-semibold [overflow-wrap:anywhere] text-slate-900">
                {itemName}
              </span>{" "}
              và toàn bộ nội dung bên trong?
            </p>
            {loadingStats ? (
              <div className="flex items-center gap-2 rounded-2xl border border-slate-900/10 bg-slate-900/[0.03] px-4 py-3 text-xs text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                <span>Đang tính toán số lượng thư mục và tệp con…</span>
              </div>
            ) : (
              <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-800">
                <p className="font-semibold">
                  Hành động này sẽ xóa vĩnh viễn trên cả database và Google Drive:
                </p>
                {stats ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 font-medium">
                    <li>{stats.folderCount} thư mục con</li>
                    <li>{stats.fileCount} tệp tin</li>
                    <li>{formatBytes(stats.totalBytes)} dung lượng</li>
                  </ul>
                ) : (
                  <p className="mt-1">
                    Không thể lấy thống kê chi tiết trước khi xóa.
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-slate-700">
            Bạn có chắc chắn muốn xóa tệp{" "}
            <span className="font-semibold [overflow-wrap:anywhere] text-slate-900">
              {itemName}
            </span>{" "}
            khỏi hệ thống và Google Drive?
          </p>
        )}

        {displayedError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {displayedError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-900/8 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={deleting || (isFolder && loadingStats)}
            className="glass-btn-coral inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {deleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>{deleting ? "Đang xóa…" : "Xóa vĩnh viễn"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
