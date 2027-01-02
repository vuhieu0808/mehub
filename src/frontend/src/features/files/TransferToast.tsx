import { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import type {
  UploadProgressState,
  UploadSummaryState,
} from "./UploadProgressPanel";

export interface DownloadTaskItem {
  id: string;
  name: string;
  kind: "file" | "folder";
  status: "active" | "done" | "error";
  error?: string;
}

interface TransferToastProps {
  uploadProgress: UploadProgressState | null;
  uploadSummary: UploadSummaryState | null;
  downloads: DownloadTaskItem[];
  onDismissUploadSummary: () => void;
  onDismissDownload: (id: string) => void;
  onDismissAllFinished: () => void;
}

export function TransferToast({
  uploadProgress,
  uploadSummary,
  downloads,
  onDismissUploadSummary,
  onDismissDownload,
  onDismissAllFinished,
}: TransferToastProps) {
  const [collapsed, setCollapsed] = useState(false);

  const hasContent =
    uploadProgress !== null || uploadSummary !== null || downloads.length > 0;

  if (!hasContent) return null;

  const activeDownloads = downloads.filter((d) => d.status === "active").length;
  const activeCount = (uploadProgress ? 1 : 0) + activeDownloads;
  const hasErrors =
    (uploadSummary?.errors.length ?? 0) > 0 ||
    downloads.some((d) => d.status === "error");

  const headerTitle =
    activeCount > 0
      ? uploadProgress && activeDownloads > 0
        ? `Đang tải lên & tải xuống (${activeCount})`
        : uploadProgress
          ? `Đang tải lên (${uploadProgress.completed}/${uploadProgress.total})`
          : activeDownloads === 1 && downloads.find((d) => d.status === "active")?.kind === "folder"
            ? "Đang nén & tải xuống (.zip)…"
            : `Đang tải xuống (${activeDownloads})`
      : hasErrors
        ? "Hoàn tất với một số lỗi"
        : "Hoàn tất";

  const uploadOverallPercent = uploadProgress
    ? uploadProgress.total > 0
      ? Math.min(
          100,
          Math.round(
            ((uploadProgress.completed + uploadProgress.currentPercent / 100) /
              uploadProgress.total) *
              100
          )
        )
      : uploadProgress.currentPercent
    : 0;

  return createPortal(
    <aside
      aria-live="polite"
      aria-label="Tiến trình tải lên và tải xuống"
      className="glass-popover animate-rise-in fixed right-4 bottom-4 z-[120] w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[22px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-900/10 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {activeCount > 0 ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600" />
          ) : hasErrors ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <span className="truncate text-xs font-semibold text-slate-900">
            {headerTitle}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Mở rộng" : "Thu gọn"}
            className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/8 hover:text-slate-800"
          >
            {collapsed ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          {activeCount === 0 && (
            <button
              type="button"
              onClick={() => {
                onDismissUploadSummary();
                onDismissAllFinished();
              }}
              aria-label="Đóng cửa sổ tiến trình"
              className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/8 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {!collapsed && (
        <div className="max-h-72 space-y-2 overflow-y-auto p-3">
          {/* Active Upload */}
          {uploadProgress && (
            <div className="rounded-2xl border border-slate-900/8 bg-white/70 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Upload className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {uploadProgress.currentFileName}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-sky-700">
                  {uploadProgress.currentPercent}%
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {uploadProgress.currentStage}
              </p>
              <div
                role="progressbar"
                aria-valuenow={uploadOverallPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-150"
                  style={{ width: `${uploadProgress.currentPercent}%` }}
                />
              </div>
              {uploadProgress.total > 1 && (
                <p className="mt-1 text-[10px] text-slate-500">
                  Tiến độ chung: {uploadProgress.completed}/{uploadProgress.total} tệp ({uploadOverallPercent}%)
                </p>
              )}
            </div>
          )}

          {/* Upload Summary */}
          {uploadSummary && (
            <div
              className={`rounded-2xl border p-3 ${
                uploadSummary.errors.length > 0
                  ? "border-amber-200/80 bg-amber-50/85"
                  : "border-emerald-200/80 bg-emerald-50/85"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`text-xs font-semibold ${
                    uploadSummary.errors.length > 0
                      ? "text-amber-900"
                      : "text-emerald-900"
                  }`}
                >
                  Đã tải lên {uploadSummary.succeeded}/{uploadSummary.total} tệp
                  {uploadSummary.errors.length > 0
                    ? ` • ${uploadSummary.errors.length} lỗi`
                    : ""}
                </p>
                <button
                  type="button"
                  onClick={onDismissUploadSummary}
                  aria-label="Đóng tổng kết tải lên"
                  className="rounded-full p-0.5 text-slate-500 hover:bg-slate-900/10 hover:text-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {uploadSummary.errors.length > 0 && (
                <ul className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-[11px] text-amber-900/90">
                  {uploadSummary.errors.map((err, i) => (
                    <li key={`${err.name}-${i}`} className="break-words [overflow-wrap:anywhere]">
                      <span className="font-semibold">{err.name}:</span> {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Download Tasks */}
          {downloads.map((task) => (
            <div
              key={task.id}
              className={`rounded-2xl border p-3 ${
                task.status === "error"
                  ? "border-rose-200/80 bg-rose-50/85"
                  : "border-slate-900/8 bg-white/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {task.status === "active" ? (
                    <Download className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  ) : task.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  )}
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {task.kind === "folder" ? `${task.name}.zip` : task.name}
                  </p>
                </div>
                {task.status !== "active" && (
                  <button
                    type="button"
                    onClick={() => onDismissDownload(task.id)}
                    aria-label={`Đóng ${task.name}`}
                    className="rounded-full p-0.5 text-slate-500 hover:bg-slate-900/10 hover:text-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <p
                className={`mt-0.5 text-[11px] ${
                  task.status === "error"
                    ? "text-rose-700"
                    : task.status === "done"
                      ? "text-emerald-700"
                      : "text-slate-500"
                }`}
              >
                {task.status === "active"
                  ? task.kind === "folder"
                    ? "Đang nén thư mục & tải xuống từ Google Drive…"
                    : "Đang tải xuống từ Google Drive…"
                  : task.status === "done"
                    ? "Đã tải xuống hoàn tất"
                    : task.error || "Tải xuống thất bại"}
              </p>

              {task.status === "active" && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10">
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-sky-400 to-sky-600" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </aside>,
    document.body
  );
}
