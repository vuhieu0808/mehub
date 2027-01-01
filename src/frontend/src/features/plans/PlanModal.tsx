import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { AnimatedPanel, useAnimatedPresence } from "../../components/Motion";
import type { PlanItem, PlanKind, PlanPriority, PlanStatus } from "../../lib/types";
import { addDays, endOfLocalDay, fromLocalDateKey, toLocalDateKey } from "./dateUtils";
import {
  formatShortDateLabel,
  GlassDatePicker,
  GlassSelect,
  GlassTimePicker,
} from "./GlassPickers";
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
  defaultGroup?: string | null;
  groups: string[];
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: PlanFormPayload) => Promise<void>;
  onDelete?: (plan: PlanItem) => void;
}

type DateChoice = "today" | "tomorrow" | "after" | "other" | "none";

const pad2 = (n: number) => String(n).padStart(2, "0");

function formatTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function combineDateAndTime(dateKey: string, timeStr: string): string {
  const base = fromLocalDateKey(dateKey);
  if (timeStr && /^\d{2}:\d{2}$/.test(timeStr)) {
    const [h, m] = timeStr.split(":").map(Number);
    base.setHours(h, m, 0, 0);
  } else {
    base.setHours(9, 0, 0, 0);
  }
  return base.toISOString();
}

export function PlanModal({
  open,
  initialPlan,
  defaultDateKey,
  defaultGroup = null,
  groups,
  saving,
  error,
  onClose,
  onSave,
  onDelete,
}: PlanModalProps) {
  const [kind, setKind] = useState<PlanKind>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<PlanPriority>(3);
  const [status, setStatus] = useState<PlanStatus>("todo");
  const [selectedGroup, setSelectedGroup] = useState<string>("");
  const [dateKey, setDateKey] = useState(defaultDateKey);
  const [dateChoice, setDateChoice] = useState<DateChoice>("today");
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [endDateKey, setEndDateKey] = useState("");
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);
  const [timeStr, setTimeStr] = useState("");
  const [endTimeStr, setEndTimeStr] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const tomorrowKey = toLocalDateKey(addDays(today, 1));
  const afterKey = toLocalDateKey(addDays(today, 2));

  function resolveChoiceFromKey(key: string): DateChoice {
    if (!key) return "none";
    if (key === todayKey) return "today";
    if (key === tomorrowKey) return "tomorrow";
    if (key === afterKey) return "after";
    return "other";
  }

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (initialPlan) {
      setKind(initialPlan.kind);
      setTitle(initialPlan.title);
      setDescription(initialPlan.description ?? "");
      setPriority(initialPlan.priority);
      setStatus(initialPlan.status);
      setSelectedGroup(initialPlan.tags[0] ?? "");
      const anchor = initialPlan.kind === "task" ? initialPlan.dueAt : initialPlan.startAt;
      const key = anchor ? toLocalDateKey(new Date(anchor)) : "";
      setDateKey(key || defaultDateKey);
      setDateChoice(key ? resolveChoiceFromKey(key) : "none");
      setShowStartDatePicker(false);
      if (initialPlan.kind === "event" && initialPlan.endAt) {
        const parsedEnd = new Date(initialPlan.endAt);
        const endKey = Number.isNaN(parsedEnd.getTime()) ? "" : toLocalDateKey(parsedEnd);
        setEndDateKey(endKey && key && endKey > key ? endKey : "");
      } else {
        setEndDateKey("");
      }
      setShowEndDatePicker(false);
      setTimeStr(initialPlan.allDay ? "" : formatTimeInput(anchor));
      setEndTimeStr(initialPlan.allDay ? "" : formatTimeInput(initialPlan.endAt));
    } else {
      setKind("task");
      setTitle("");
      setDescription("");
      setPriority(3);
      setStatus("todo");
      setSelectedGroup(defaultGroup ?? "");
      setDateKey(defaultDateKey);
      setDateChoice(defaultDateKey ? resolveChoiceFromKey(defaultDateKey) : "none");
      setShowStartDatePicker(false);
      setEndDateKey("");
      setShowEndDatePicker(false);
      setTimeStr("");
      setEndTimeStr("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPlan, defaultDateKey, defaultGroup]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, saving, onClose]);

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);
  if (!shouldRender) return null;

  const TIME_RANGE_ERROR = "Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.";

  function isSameDay(startKey: string, endKey: string): boolean {
    return !endKey || endKey === startKey;
  }

  function validateTimeRange(
    nextStart: string,
    nextEnd: string,
    startKey = dateKey,
    endKey = endDateKey
  ) {
    if (
      kind === "event" &&
      isSameDay(startKey, endKey) &&
      nextStart &&
      nextEnd &&
      nextEnd < nextStart
    ) {
      setLocalError(TIME_RANGE_ERROR);
      return false;
    }
    setLocalError((prev) => (prev === TIME_RANGE_ERROR ? null : prev));
    return true;
  }

  function pickDateChoice(choice: DateChoice) {
    if (choice === "other") {
      setShowEndDatePicker(false);
      if (dateChoice === "other") {
        setShowStartDatePicker((prev) => !prev);
      } else {
        setDateChoice("other");
        setShowStartDatePicker(true);
      }
      return;
    }
    setDateChoice(choice);
    setShowStartDatePicker(false);
    let nextDateKey = dateKey;
    if (choice === "today") nextDateKey = todayKey;
    if (choice === "tomorrow") nextDateKey = tomorrowKey;
    if (choice === "after") nextDateKey = afterKey;
    if (choice === "today" || choice === "tomorrow" || choice === "after") {
      setDateKey(nextDateKey);
      if (endDateKey && nextDateKey > endDateKey) {
        setEndDateKey(nextDateKey);
      }
      setLocalError(null);
    }
    if (choice === "none") {
      setShowEndDatePicker(false);
      setEndDateKey("");
      setTimeStr("");
      setEndTimeStr("");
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

    const hasDate = dateChoice !== "none" && Boolean(dateKey);
    const allDay = !timeStr && !(kind === "event" && endTimeStr);

    let startAt: string | null = null;
    let endAt: string | null = null;
    let dueAt: string | null = null;

    if (kind === "event") {
      if (!hasDate) {
        setLocalError("Sự kiện bắt buộc phải có ngày bắt đầu.");
        return;
      }
      if (endDateKey && endDateKey < dateKey) {
        setLocalError("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
        return;
      }
      startAt = combineDateAndTime(dateKey, timeStr);
      if (endDateKey && endDateKey > dateKey) {
        endAt = allDay
          ? endOfLocalDay(fromLocalDateKey(endDateKey)).toISOString()
          : combineDateAndTime(endDateKey, endTimeStr || timeStr);
      } else if (!allDay && endTimeStr) {
        endAt = combineDateAndTime(dateKey, endTimeStr);
        if (Date.parse(endAt) < Date.parse(startAt)) {
          setLocalError("Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.");
          return;
        }
      }
    } else if (hasDate) {
      dueAt = combineDateAndTime(dateKey, timeStr);
    }

    const extraTags = initialPlan ? initialPlan.tags.slice(1) : [];
    const nextTags = selectedGroup
      ? [selectedGroup, ...extraTags.filter((t) => t !== selectedGroup)]
      : extraTags;

    const payload: PlanFormPayload = {
      kind,
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priority,
      status,
      allDay,
      startAt,
      endAt,
      dueAt,
      tags: nextTags.slice(0, 20),
    };

    await onSave(payload);
  }

  const groupOptions = [
    { value: "", label: "Cần làm (Mặc định)" },
    ...groups.map((g) => ({ value: g, label: g })),
  ];

  const displayError = localError || error;
  const isDone = status === "done";

  return createPortal(
    <div
      data-plan-modal="true"
      className={`fixed inset-0 z-50 flex items-end justify-center bg-slate-900/20 p-3 backdrop-blur-sm md:items-center ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initialPlan ? "Chỉnh sửa kế hoạch" : "Thêm kế hoạch"}
        className={`glass-popover max-h-[90dvh] w-full max-w-[540px] overflow-y-auto rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {/* Header: bold inline title + close */}
          <div className="flex items-start gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === "task" ? "Nhập lời nhắc hoặc công việc…" : "Nhập tên sự kiện…"}
              className="min-w-0 flex-1 bg-transparent text-2xl font-bold tracking-tight text-slate-900 placeholder:text-slate-400 outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Đóng"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-900/8 hover:text-slate-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Nhóm (custom GlassSelect) + Loại */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                Nhóm
              </p>
              <GlassSelect
                value={selectedGroup}
                options={groupOptions}
                onChange={setSelectedGroup}
                placeholder="Chọn nhóm…"
              />
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                Ưu tiên
              </p>
              <div className="flex items-center gap-1.5">
                {PRIORITY_LIST.map((p) => {
                  const active = priority === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setPriority(p.value)}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-2xl border py-2 text-xs font-semibold transition ${
                        active
                          ? p.buttonActiveClass
                          : "border-white/60 bg-white/45 text-slate-700 hover:border-slate-900/20 hover:bg-slate-900/8 hover:text-slate-900"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                      <span>{p.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Date pills + Custom Time picker */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  {kind === "task" ? "Ngày đến hạn" : "Ngày diễn ra"}
                </p>
                <div className="flex items-center gap-2">
                  {kind === "task" && dateChoice !== "none" && (
                    <button
                      type="button"
                      onClick={() => pickDateChoice("none")}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                    >
                      Bỏ ngày
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next: PlanKind = kind === "task" ? "event" : "task";
                      setKind(next);
                      if (next === "event" && dateChoice === "none") {
                        setDateChoice(resolveChoiceFromKey(defaultDateKey || todayKey));
                        setDateKey(defaultDateKey || todayKey);
                      }
                      if (next === "task") {
                        setEndDateKey("");
                        setShowEndDatePicker(false);
                      }
                    }}
                    className="text-[11px] font-semibold text-sky-700 hover:underline"
                  >
                    {kind === "task" ? "Đổi sang Sự kiện" : "Đổi sang Công việc"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-0.5 rounded-full border border-white/65 bg-white/55 p-1">
                {(
                  [
                    ["today", "Hôm nay"],
                    ["tomorrow", "Ngày mai"],
                    ["after", "Ngày mốt"],
                    ["other", dateChoice === "other" ? formatShortDateLabel(dateKey) : "Ngày khác"],
                  ] as const
                ).map(([choice, label]) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => pickDateChoice(choice)}
                    className={`whitespace-nowrap rounded-full py-1.5 text-[11px] font-semibold transition ${
                      choice === "other" ? "px-2.5" : "px-1"
                    } ${
                      dateChoice === choice
                        ? "bg-slate-900 text-white shadow-sm"
                        : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-950"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <AnimatedPanel open={dateChoice === "other" && showStartDatePicker}>
                <GlassDatePicker
                  value={dateKey}
                  onChange={(nextKey) => {
                    setDateKey(nextKey);
                    setDateChoice(resolveChoiceFromKey(nextKey));
                    if (endDateKey && nextKey > endDateKey) {
                      setEndDateKey(nextKey);
                    }
                    setLocalError(null);
                    setShowStartDatePicker(false);
                  }}
                />
              </AnimatedPanel>
              {dateChoice === "none" && (
                <p className="mt-1.5 text-xs text-slate-500">
                  Lưu vào nhóm trong Kho công việc (không gắn ngày).
                </p>
              )}

              {kind === "event" && dateChoice !== "none" && (
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                    Ngày kết thúc
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {endDateKey ? (
                      <div className="inline-flex items-center gap-1 rounded-full border border-white/65 bg-white/60 p-0.5 pl-3 shadow-[0_2px_8px_-4px_rgba(15,23,42,0.12)] transition hover:bg-white/80">
                        <button
                          type="button"
                          onClick={() => {
                            setShowStartDatePicker(false);
                            setShowEndDatePicker((prev) => !prev);
                          }}
                          className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          <Calendar className="h-3.5 w-3.5 text-sky-600" />
                          <span>{formatShortDateLabel(endDateKey)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEndDateKey("");
                            setShowEndDatePicker(false);
                            validateTimeRange(timeStr, endTimeStr, dateKey, "");
                          }}
                          aria-label="Bỏ ngày kết thúc"
                          className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStartDatePicker(false);
                          const nextEnd = toLocalDateKey(addDays(fromLocalDateKey(dateKey), 1));
                          setEndDateKey(nextEnd);
                          setShowEndDatePicker(true);
                          validateTimeRange(timeStr, endTimeStr, dateKey, nextEnd);
                        }}
                        className="glass-control inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition-all duration-150 hover:-translate-y-px hover:shadow-sm"
                      >
                        <Plus className="h-3.5 w-3.5 text-sky-600" />
                        <span>Thêm ngày kết thúc</span>
                      </button>
                    )}
                  </div>
                  <AnimatedPanel open={Boolean(showEndDatePicker && endDateKey)}>
                    <GlassDatePicker
                      value={endDateKey}
                      onChange={(nextKey) => {
                        if (nextKey < dateKey) {
                          setLocalError("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
                          return;
                        }
                        setEndDateKey(nextKey);
                        setShowEndDatePicker(false);
                        validateTimeRange(timeStr, endTimeStr, dateKey, nextKey);
                      }}
                    />
                  </AnimatedPanel>
                </div>
              )}
            </div>

            <div className="hidden h-12 w-px self-center bg-slate-900/12 sm:block" />

            <div className="shrink-0 sm:w-[144px]">
              <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                {kind === "task" ? "Giờ đến hạn" : "Giờ bắt đầu"}
              </p>
              <GlassTimePicker
                value={timeStr}
                disabled={dateChoice === "none"}
                placeholder="Chọn giờ"
                onChange={(nextTime) => {
                  setTimeStr(nextTime);
                  validateTimeRange(nextTime, endTimeStr);
                }}
              />
              {kind === "event" && dateChoice !== "none" && (
                <div className="mt-2">
                  <p className="mb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    Giờ kết thúc
                  </p>
                  <GlassTimePicker
                    value={endTimeStr}
                    placeholder="Chọn giờ"
                    onChange={(nextTime) => {
                      const effectiveStart = nextTime && !timeStr ? "09:00" : timeStr;
                      setEndTimeStr(nextTime);
                      if (nextTime && !timeStr) {
                        setTimeStr("09:00");
                      }
                      validateTimeRange(effectiveStart, nextTime);
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Notes */}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Ghi chú
            </p>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="Thêm chi tiết cho lời nhắc..."
              className="w-full rounded-2xl border border-white/65 bg-white/65 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-white"
            />
          </div>

          {displayError && (
            <p className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3 py-2 text-xs font-medium text-rose-700">
              {displayError}
            </p>
          )}

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {initialPlan ? (
              <button
                type="button"
                onClick={() => setStatus((prev) => (prev === "done" ? "todo" : "done"))}
                className="inline-flex items-center gap-2 rounded-2xl bg-slate-900/8 px-3.5 py-2 text-xs font-semibold text-slate-900 transition hover:bg-slate-900/14"
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full transition ${
                    isDone ? "bg-emerald-700 text-white" : "border-2 border-slate-400 text-transparent"
                  }`}
                >
                  <Check className="h-3 w-3 stroke-[3]" />
                </span>
                <span>{isDone ? "Đã hoàn thành" : "Đánh dấu hoàn thành"}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              {initialPlan && onDelete && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    onDelete(initialPlan);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa</span>
                </button>
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{initialPlan ? "Lưu thay đổi" : "Lưu lời nhắc"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
