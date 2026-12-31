import { useEffect, useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import type { PlanItem, PlanKind, PlanPriority, PlanStatus } from "../../lib/types";
import {
  fromDateOnlyValue,
  fromDatetimeLocalValue,
  toDateOnlyValue,
  toDatetimeLocalValue,
} from "./dateUtils";
import { PRIORITY_LIST } from "./priority";

export interface PlanFormPayload {
  kind: PlanKind;
  title: string;
  description: string | null;
  priority: PlanPriority;
  status: PlanStatus;
  allDay: boolean;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  tags: string[];
}

interface PlanModalProps {
  open: boolean;
  initialPlan: PlanItem | null;
  defaultDateKey: string;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: PlanFormPayload) => Promise<void>;
}

function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(",")) {
    const t = part.trim();
    if (t && !seen.has(t)) seen.add(t);
  }
  return Array.from(seen).slice(0, 20);
}

export function PlanModal({
  open,
  initialPlan,
  defaultDateKey,
  saving,
  error,
  onClose,
  onSave,
}: PlanModalProps) {
  const [kind, setKind] = useState<PlanKind>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<PlanPriority>(3);
  const [status, setStatus] = useState<PlanStatus>("todo");
  const [allDay, setAllDay] = useState(false);
  const [dueInput, setDueInput] = useState("");
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (initialPlan) {
      setKind(initialPlan.kind);
      setTitle(initialPlan.title);
      setDescription(initialPlan.description ?? "");
      setPriority(initialPlan.priority);
      setStatus(initialPlan.status);
      setAllDay(initialPlan.allDay);
      setDueInput(
        initialPlan.dueAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.dueAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.dueAt, defaultDateKey)
          : ""
      );
      setStartInput(
        initialPlan.startAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.startAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.startAt, defaultDateKey)
          : initialPlan.allDay
            ? toDateOnlyValue(null, defaultDateKey)
            : toDatetimeLocalValue(null, defaultDateKey)
      );
      setEndInput(
        initialPlan.endAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.endAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.endAt, defaultDateKey)
          : ""
      );
      setTagsInput(initialPlan.tags.join(", "));
    } else {
      setKind("task");
      setTitle("");
      setDescription("");
      setPriority(3);
      setStatus("todo");
      setAllDay(false);
      setDueInput(toDatetimeLocalValue(null, defaultDateKey));
      setStartInput(toDatetimeLocalValue(null, defaultDateKey));
      setEndInput("");
      setTagsInput("");
    }
  }, [open, initialPlan, defaultDateKey]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  function handleAllDayChange(next: boolean) {
    setAllDay(next);
    if (next) {
      setDueInput((prev) => (prev ? prev.slice(0, 10) : ""));
      setStartInput((prev) => (prev ? prev.slice(0, 10) : defaultDateKey));
      setEndInput((prev) => (prev ? prev.slice(0, 10) : ""));
    } else {
      setDueInput((prev) => (prev ? `${prev.slice(0, 10)}T09:00` : ""));
      setStartInput((prev) => (prev ? `${prev.slice(0, 10)}T09:00` : `${defaultDateKey}T09:00`));
      setEndInput((prev) => (prev ? `${prev.slice(0, 10)}T10:00` : ""));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setLocalError(null);
    if (!title.trim()) {
      setLocalError("Vui lòng nhập tiêu đề kế hoạch.");
      return;
    }

    const toIso = allDay ? fromDateOnlyValue : fromDatetimeLocalValue;
    const payload: PlanFormPayload = {
      kind,
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priority,
      status,
      allDay,
      startAt: kind === "event" ? toIso(startInput) : null,
      endAt: kind === "event" && endInput ? toIso(endInput) : null,
      dueAt: kind === "task" && dueInput ? toIso(dueInput) : null,
      tags: parseTags(tagsInput),
    };

    if (kind === "event" && !payload.startAt) {
      setLocalError("Sự kiện bắt buộc phải có thời gian bắt đầu.");
      return;
    }
    if (
      kind === "event" &&
      payload.startAt &&
      payload.endAt &&
      Date.parse(payload.endAt) < Date.parse(payload.startAt)
    ) {
      setLocalError("Thời gian kết thúc phải sau hoặc bằng thời gian bắt đầu.");
      return;
    }

    await onSave(payload);
  }

  const displayError = localError || error;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/25 p-3 backdrop-blur-sm md:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-modal-title"
        className="glass-surface max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[28px] p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="plan-modal-title" className="text-base font-semibold text-slate-900">
            {initialPlan ? "Chỉnh sửa kế hoạch" : "Thêm kế hoạch mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {/* Kind segmented control */}
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/60 bg-white/40 p-1">
            {(["task", "event"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  kind === k ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
                }`}
              >
                {k === "task" ? "Công việc (Task)" : "Sự kiện (Event)"}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Tiêu đề *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === "task" ? "Ví dụ: Nộp báo cáo đồ án" : "Ví dụ: Họp nhóm dự án"}
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-400 focus:bg-white/80"
              autoFocus
            />
          </div>

          {/* Priority quick buttons */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Mức độ ưu tiên</label>
            <div className="grid grid-cols-4 gap-1.5">
              {PRIORITY_LIST.map((p) => {
                const active = priority === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setPriority(p.value)}
                    className={`flex flex-col items-center gap-0.5 rounded-2xl border px-2 py-2 text-[11px] font-semibold transition ${
                      active
                        ? p.buttonActiveClass
                        : "border-white/60 bg-white/45 text-slate-700 hover:bg-white/70"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                    <span>
                      {p.code} · {p.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* All day toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/60 bg-white/40 px-3.5 py-2">
            <span className="text-xs font-medium text-slate-800">
              Cả ngày (không cần giờ cụ thể)
            </span>
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => handleAllDayChange(e.target.checked)}
              className="h-4 w-4 accent-sky-600"
            />
          </label>

          {/* Date/Time fields */}
          {kind === "task" ? (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  Hạn chót (để trống = chưa xếp lịch)
                </label>
                {dueInput && (
                  <button
                    type="button"
                    onClick={() => setDueInput("")}
                    className="text-[11px] font-medium text-sky-700 hover:underline"
                  >
                    Xóa hạn
                  </button>
                )}
              </div>
              <input
                type={allDay ? "date" : "datetime-local"}
                value={dueInput}
                onChange={(e) => setDueInput(e.target.value)}
                className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Bắt đầu *</label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  className="w-full rounded-2xl border border-white/60 bg-white/60 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kết thúc</label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  className="w-full rounded-2xl border border-white/60 bg-white/60 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
                />
              </div>
            </div>
          )}

          {/* Status */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Trạng thái</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PlanStatus)}
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            >
              <option value="todo">Chưa làm</option>
              <option value="in_progress">Đang làm</option>
              <option value="done">Đã xong</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Mô tả</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Ghi chú ngắn gọn, địa điểm, đường dẫn họp…"
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Thẻ (cách nhau bằng dấu phẩy)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="học tập, công việc, cá nhân"
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            />
          </div>

          {displayError && (
            <p className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3 py-2 text-xs font-medium text-rose-700">
              {displayError}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="glass-control flex-1 rounded-2xl px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="glass-btn-primary inline-flex flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{initialPlan ? "Lưu thay đổi" : "Tạo kế hoạch"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
