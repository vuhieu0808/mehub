import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, X } from "lucide-react";

export interface UploadProgressState {
  total: number;
  completed: number;
  failed: number;
  currentFileName: string;
  currentStage: string;
  currentPercent: number;
}

export interface UploadSummaryError {
  name: string;
  reason: string;
}

export interface UploadSummaryState {
  total: number;
  succeeded: number;
  errors: UploadSummaryError[];
}

export function UploadProgressPanel({
  progress,
  summary,
  onDismissSummary,
}: {
  progress: UploadProgressState | null;
  summary: UploadSummaryState | null;
  onDismissSummary: () => void;
}) {
  const [errorsExpanded, setErrorsExpanded] = useState(true);

  if (!progress && !summary) {
    return null;
  }

  const clampedPercent = progress
    ? Math.min(100, Math.max(0, Math.round(progress.currentPercent)))
    : 0;
  const hasErrors = summary !== null && summary.errors.length > 0;
  const allFailed = summary !== null && hasErrors && summary.succeeded === 0;

  return (
    <div className="space-y-3">
      {progress && (
        <div aria-live="polite" className="glass-surface rounded-[24px] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium text-slate-900">
                  {progress.currentFileName}
                </p>
                {progress.total > 1 && (
                  <span className="shrink-0 rounded-full border border-sky-500/20 bg-sky-500/12 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                    {progress.completed}/{progress.total}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {progress.currentStage}
                {progress.failed > 0 ? ` • ${progress.failed} lỗi` : ""}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold text-sky-700">
              {clampedPercent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={clampedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-900/10"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-150"
              style={{ width: `${clampedPercent}%` }}
            />
          </div>
        </div>
      )}

      {summary && (
        <div
          role={hasErrors ? "alert" : "status"}
          className={`glass-surface rounded-[24px] border p-4 ${
            allFailed
              ? "border-rose-500/30 bg-rose-500/10"
              : hasErrors
                ? "border-amber-500/30 bg-amber-500/10"
                : "border-emerald-500/25 bg-emerald-500/10"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {hasErrors ? (
                <AlertTriangle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    allFailed ? "text-rose-600" : "text-amber-600"
                  }`}
                />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-semibold ${
                    allFailed
                      ? "text-rose-900"
                      : hasErrors
                        ? "text-amber-900"
                        : "text-emerald-900"
                  }`}
                >
                  Đã tải lên {summary.succeeded}/{summary.total} tệp
                  {hasErrors ? ` • ${summary.errors.length} lỗi` : ""}
                </p>

                {hasErrors && (
                  <button
                    type="button"
                    onClick={() => setErrorsExpanded((prev) => !prev)}
                    className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${
                      allFailed
                        ? "text-rose-700 hover:text-rose-900"
                        : "text-amber-800 hover:text-amber-950"
                    }`}
                  >
                    <span>
                      {errorsExpanded
                        ? "Ẩn chi tiết lỗi"
                        : `Xem chi tiết ${summary.errors.length} tệp lỗi`}
                    </span>
                    {errorsExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onDismissSummary}
              aria-label="Đóng tóm tắt tải lên"
              className={`shrink-0 rounded-full p-1 transition-colors ${
                allFailed
                  ? "text-rose-700 hover:bg-rose-500/15"
                  : hasErrors
                    ? "text-amber-800 hover:bg-amber-500/15"
                    : "text-emerald-700 hover:bg-emerald-500/15"
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {hasErrors && errorsExpanded && (
            <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {summary.errors.map((item, idx) => (
                <li
                  key={`${item.name}-${idx}`}
                  className={`rounded-2xl border px-3 py-2 text-xs ${
                    allFailed
                      ? "border-rose-500/20 bg-white/60 text-rose-900"
                      : "border-amber-500/20 bg-white/60 text-amber-950"
                  }`}
                >
                  <p className="truncate font-semibold">{item.name}</p>
                  <p className="mt-0.5 text-[11px] opacity-85">{item.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
