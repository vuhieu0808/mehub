import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  Check,
  ChevronDown,
  Loader2,
  Repeat,
  Trash2,
  X,
} from "lucide-react";
import { AnimatedPanel, useAnimatedPresence } from "../../components/Motion";
import type {
  PlanItem,
  PlanKind,
  PlanPriority,
  PlanStatus,
  RecurrenceRule,
} from "../../lib/types";
import { CustomRecurrenceModal } from "./CustomRecurrenceModal";
import {
  endOfLocalDay,
  formatTimezoneLabel,
  fromLocalDateKey,
  toLocalDateKey,
} from "./dateUtils";
import {
  formatShortDateLabel,
  GlassDatePicker,
  GlassSelect,
  GlassTimePicker,
} from "./GlassPickers";
import { PRIORITY_LIST } from "./priority";
import { formatRecurrenceSummary, getRecurrencePresets } from "./recurrence";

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
  recurrence: RecurrenceRule | null;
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

function timeToMinutes(timeStr: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(timeStr)) return null;
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMinutes: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, totalMinutes));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

function shiftEndTimeForDuration(
  prevStart: string,
  prevEnd: string,
  nextStart: string,
): string {
  const nextStartMin = timeToMinutes(nextStart);
  if (nextStartMin === null) return prevEnd;
  const prevStartMin = timeToMinutes(prevStart);
  const prevEndMin = timeToMinutes(prevEnd);
  const duration =
    prevStartMin !== null && prevEndMin !== null && prevEndMin > prevStartMin
      ? prevEndMin - prevStartMin
      : 60;
  return minutesToTime(nextStartMin + duration);
}

function isSameRecurrenceRule(
  a: RecurrenceRule | null | undefined,
  b: RecurrenceRule | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (
    a.freq !== b.freq ||
    a.interval !== b.interval ||
    a.endType !== b.endType ||
    a.endDate !== b.endDate ||
    a.endCount !== b.endCount ||
    (a.monthlyMode ?? undefined) !== (b.monthlyMode ?? undefined)
  ) {
    return false;
  }
  const wa = [...(a.byWeekdays ?? [])].sort((x, y) => x - y);
  const wb = [...(b.byWeekdays ?? [])].sort((x, y) => x - y);
  if (wa.length !== wb.length) return false;
  return wa.every((val, idx) => val === wb[idx]);
}

const TIME_RANGE_ERROR = "Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.";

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
  const todayKey = toLocalDateKey(new Date());

  const [kind, setKind] = useState<PlanKind>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<PlanPriority>(3);
  const [status, setStatus] = useState<PlanStatus>("todo");
  const [selectedGroup, setSelectedGroup] = useState<string>("");
  const [hasDate, setHasDate] = useState<boolean>(true);
  const [dateKey, setDateKey] = useState(defaultDateKey || todayKey);
  const [endDateKey, setEndDateKey] = useState(defaultDateKey || todayKey);
  const [allDay, setAllDay] = useState<boolean>(true);
  const [timeStr, setTimeStr] = useState("");
  const [endTimeStr, setEndTimeStr] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceRule | null>(null);
  const [customRecurrenceOpen, setCustomRecurrenceOpen] = useState(false);
  const [recurrenceMenuOpen, setRecurrenceMenuOpen] = useState(false);
  const [activeDatePopover, setActiveDatePopover] = useState<"start" | "end" | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const recurrenceMenuRef = useRef<HTMLDivElement | null>(null);
  const startDatePopoverRef = useRef<HTMLDivElement | null>(null);
  const endDatePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setCustomRecurrenceOpen(false);
    setRecurrenceMenuOpen(false);
    setActiveDatePopover(null);
    if (initialPlan) {
      setKind(initialPlan.kind);
      setTitle(initialPlan.title);
      setDescription(initialPlan.description ?? "");
      setPriority(initialPlan.priority);
      setStatus(initialPlan.status);
      setSelectedGroup(initialPlan.tags[0] ?? "");
      const anchor = initialPlan.kind === "task" ? initialPlan.dueAt : initialPlan.startAt;
      const key = anchor ? toLocalDateKey(new Date(anchor)) : "";
      const effectiveKey = key || defaultDateKey || todayKey;
      setHasDate(initialPlan.kind === "event" ? true : Boolean(key));
      setDateKey(effectiveKey);
      if (initialPlan.kind === "event" && initialPlan.endAt) {
        const parsedEnd = new Date(initialPlan.endAt);
        const endKey = Number.isNaN(parsedEnd.getTime()) ? "" : toLocalDateKey(parsedEnd);
        setEndDateKey(endKey && endKey >= effectiveKey ? endKey : effectiveKey);
      } else {
        setEndDateKey(effectiveKey);
      }
      const nextAllDay = Boolean(initialPlan.allDay);
      setAllDay(nextAllDay);
      setTimeStr(nextAllDay ? "" : formatTimeInput(anchor));
      setEndTimeStr(nextAllDay ? "" : formatTimeInput(initialPlan.endAt));
      setRecurrence(initialPlan.recurrence ?? null);
    } else {
      const effectiveKey = defaultDateKey || todayKey;
      setKind("task");
      setTitle("");
      setDescription("");
      setPriority(3);
      setStatus("todo");
      setSelectedGroup(defaultGroup ?? "");
      setHasDate(Boolean(defaultDateKey));
      setDateKey(effectiveKey);
      setEndDateKey(effectiveKey);
      setAllDay(true);
      setTimeStr("");
      setEndTimeStr("");
      setRecurrence(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPlan, defaultDateKey, defaultGroup]);

  useEffect(() => {
    if (!recurrenceMenuOpen) return;
    function onDocMouseDown(e: MouseEvent) {
      if (!recurrenceMenuRef.current?.contains(e.target as Node)) {
        setRecurrenceMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [recurrenceMenuOpen]);

  useEffect(() => {
    if (!activeDatePopover) return;
    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      const inStart = startDatePopoverRef.current?.contains(target);
      const inEnd = endDatePopoverRef.current?.contains(target);
      if (activeDatePopover === "start" && !inStart) {
        setActiveDatePopover(null);
      } else if (activeDatePopover === "end" && !inEnd) {
        setActiveDatePopover(null);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [activeDatePopover]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (customRecurrenceOpen) return;
      if (recurrenceMenuOpen) {
        e.preventDefault();
        setRecurrenceMenuOpen(false);
        return;
      }
      if (activeDatePopover !== null) {
        e.preventDefault();
        setActiveDatePopover(null);
        return;
      }
      if (!saving) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, saving, onClose, customRecurrenceOpen, recurrenceMenuOpen, activeDatePopover]);

  const safeDateKey = dateKey || todayKey;
  const presets = useMemo(() => getRecurrencePresets(safeDateKey), [safeDateKey]);
  const timezoneLabel = useMemo(() => formatTimezoneLabel(), []);
  const matchedPreset = useMemo(
    () => presets.some((p) => isSameRecurrenceRule(p.rule, recurrence)),
    [presets, recurrence],
  );

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);
  if (!shouldRender) return null;

  function isSameDay(startKey: string, endKey: string): boolean {
    return !endKey || endKey === startKey;
  }

  function validateTimeRange(
    nextStart: string,
    nextEnd: string,
    startKey = dateKey,
    endKey = endDateKey,
  ) {
    if (
      kind === "event" &&
      !allDay &&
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

  function handleToggleAllDay(nextAllDay: boolean) {
    setAllDay(nextAllDay);
    setLocalError((prev) => (prev === TIME_RANGE_ERROR ? null : prev));
    if (!nextAllDay) {
      if (!timeStr) setTimeStr("09:00");
      if (kind === "event" && !endTimeStr) setEndTimeStr("10:00");
    }
  }

  function handleRemoveDate() {
    setHasDate(false);
    setActiveDatePopover(null);
    setRecurrenceMenuOpen(false);
    setRecurrence(null);
    setAllDay(true);
    setTimeStr("");
    setEndTimeStr("");
    setLocalError(null);
  }

  function handleAddDate() {
    const nextKey = defaultDateKey || todayKey;
    setHasDate(true);
    setDateKey(nextKey);
    setEndDateKey(nextKey);
    setLocalError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setLocalError(null);
    if (!title.trim()) {
      setLocalError("Vui lòng nhập tiêu đề kế hoạch.");
      return;
    }

    const effectiveHasDate = kind === "event" ? Boolean(dateKey) : hasDate && Boolean(dateKey);

    let startAt: string | null = null;
    let endAt: string | null = null;
    let dueAt: string | null = null;

    if (kind === "event") {
      if (!effectiveHasDate) {
        setLocalError("Sự kiện bắt buộc phải có ngày bắt đầu.");
        return;
      }
      const effectiveEndKey = endDateKey || dateKey;
      if (effectiveEndKey < dateKey) {
        setLocalError("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
        return;
      }
      startAt = combineDateAndTime(dateKey, allDay ? "" : timeStr);
      if (effectiveEndKey > dateKey) {
        endAt = allDay
          ? endOfLocalDay(fromLocalDateKey(effectiveEndKey)).toISOString()
          : combineDateAndTime(effectiveEndKey, endTimeStr || timeStr);
      } else if (!allDay && endTimeStr) {
        endAt = combineDateAndTime(dateKey, endTimeStr);
        if (Date.parse(endAt) < Date.parse(startAt)) {
          setLocalError(TIME_RANGE_ERROR);
          return;
        }
      }
    } else if (effectiveHasDate) {
      dueAt = combineDateAndTime(dateKey, allDay ? "" : timeStr);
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
      recurrence: effectiveHasDate ? recurrence : null,
    };

    await onSave(payload);
  }

  const groupOptions = [
    { value: "", label: "Cần làm (Mặc định)" },
    ...groups.map((g) => ({ value: g, label: g })),
  ];

  const displayError = localError || error;
  const isDone = status === "done";
  const recurrenceDisabled = kind === "task" && !hasDate;

  return (
    <>
      {createPortal(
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
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-900/10 hover:text-slate-900"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Nhóm (custom GlassSelect) + Ưu tiên */}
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
                              : "border-white/60 bg-white/45 text-slate-700 hover:border-slate-900/20 hover:bg-slate-900/10 hover:text-slate-900"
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

              {/* Google Calendar-style Date & Time row */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                    Ngày &amp; giờ
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const next: PlanKind = kind === "task" ? "event" : "task";
                      setKind(next);
                      setActiveDatePopover(null);
                      setLocalError(null);
                      if (next === "event") {
                        const fallbackKey = dateKey || defaultDateKey || todayKey;
                        if (!hasDate) {
                          setHasDate(true);
                          setDateKey(fallbackKey);
                          setEndDateKey(fallbackKey);
                        } else if (!endDateKey || endDateKey < fallbackKey) {
                          setEndDateKey(fallbackKey);
                        }
                        if (!allDay && !endTimeStr) {
                          const start = timeStr || "09:00";
                          if (!timeStr) setTimeStr(start);
                          setEndTimeStr(shiftEndTimeForDuration(start, "", start));
                        }
                      } else {
                        setEndDateKey(dateKey || defaultDateKey || todayKey);
                      }
                    }}
                    className="text-[11px] font-semibold text-sky-700 hover:underline"
                  >
                    {kind === "task" ? "Đổi sang Sự kiện" : "Đổi sang Công việc"}
                  </button>
                </div>

                {kind === "event" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Start date pill + anchored popover */}
                    <div ref={startDatePopoverRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setRecurrenceMenuOpen(false);
                          setActiveDatePopover((prev) => (prev === "start" ? null : "start"));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/65 bg-white/60 px-3 py-2 text-xs font-semibold text-slate-900 transition hover:border-slate-900/20 hover:bg-slate-900/10"
                      >
                        <Calendar className="h-3.5 w-3.5 text-sky-600" />
                        <span>{formatShortDateLabel(safeDateKey)}</span>
                      </button>

                      <AnimatedPanel
                        open={activeDatePopover === "start"}
                        className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[272px] rounded-2xl p-2 pt-0"
                      >
                        <GlassDatePicker
                          value={safeDateKey}
                          onChange={(nextKey) => {
                            setDateKey(nextKey);
                            const nextEnd = !endDateKey || nextKey > endDateKey ? nextKey : endDateKey;
                            setEndDateKey(nextEnd);
                            setActiveDatePopover(null);
                            validateTimeRange(timeStr, endTimeStr, nextKey, nextEnd);
                          }}
                        />
                      </AnimatedPanel>
                    </div>

                    {!allDay && (
                      <div className="w-[104px]">
                        <GlassTimePicker
                          value={timeStr}
                          placeholder="09:00"
                          onChange={(nextTime) => {
                            if (!nextTime) {
                              setAllDay(true);
                              setTimeStr("");
                              setLocalError(null);
                              return;
                            }
                            const prevStart = timeStr;
                            setTimeStr(nextTime);
                            if (isSameDay(safeDateKey, endDateKey || safeDateKey)) {
                              const nextEnd = shiftEndTimeForDuration(prevStart, endTimeStr, nextTime);
                              setEndTimeStr(nextEnd);
                              validateTimeRange(nextTime, nextEnd);
                            } else {
                              validateTimeRange(nextTime, endTimeStr);
                            }
                          }}
                        />
                      </div>
                    )}

                    <span className="px-0.5 text-xs font-medium text-slate-500">đến</span>

                    {!allDay && (
                      <div className="w-[104px]">
                        <GlassTimePicker
                          value={endTimeStr}
                          placeholder="10:00"
                          onChange={(nextTime) => {
                            if (!nextTime) {
                              setEndTimeStr("");
                              setLocalError((prev) => (prev === TIME_RANGE_ERROR ? null : prev));
                              return;
                            }
                            const effectiveStart = timeStr || "09:00";
                            if (!timeStr) setTimeStr(effectiveStart);
                            setEndTimeStr(nextTime);
                            validateTimeRange(effectiveStart, nextTime);
                          }}
                        />
                      </div>
                    )}

                    {/* End date pill + anchored popover */}
                    <div ref={endDatePopoverRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setRecurrenceMenuOpen(false);
                          setActiveDatePopover((prev) => (prev === "end" ? null : "end"));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/65 bg-white/60 px-3 py-2 text-xs font-semibold text-slate-900 transition hover:border-slate-900/20 hover:bg-slate-900/10"
                      >
                        <Calendar className="h-3.5 w-3.5 text-sky-600" />
                        <span>{formatShortDateLabel(endDateKey || safeDateKey)}</span>
                      </button>

                      <AnimatedPanel
                        open={activeDatePopover === "end"}
                        className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[272px] rounded-2xl p-2 pt-0 sm:left-auto sm:right-0"
                      >
                        <GlassDatePicker
                          value={endDateKey || safeDateKey}
                          onChange={(nextKey) => {
                            if (nextKey < safeDateKey) {
                              setLocalError("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
                              return;
                            }
                            setEndDateKey(nextKey);
                            setActiveDatePopover(null);
                            validateTimeRange(timeStr, endTimeStr, safeDateKey, nextKey);
                          }}
                        />
                      </AnimatedPanel>
                    </div>
                  </div>
                ) : hasDate ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div ref={startDatePopoverRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setRecurrenceMenuOpen(false);
                          setActiveDatePopover((prev) => (prev === "start" ? null : "start"));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/65 bg-white/60 px-3 py-2 text-xs font-semibold text-slate-900 transition hover:border-slate-900/20 hover:bg-slate-900/10"
                      >
                        <Calendar className="h-3.5 w-3.5 text-sky-600" />
                        <span>{formatShortDateLabel(safeDateKey)}</span>
                      </button>

                      <AnimatedPanel
                        open={activeDatePopover === "start"}
                        className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[272px] rounded-2xl p-2 pt-0"
                      >
                        <GlassDatePicker
                          value={safeDateKey}
                          onChange={(nextKey) => {
                            setDateKey(nextKey);
                            setEndDateKey(nextKey);
                            setActiveDatePopover(null);
                            setLocalError(null);
                          }}
                        />
                      </AnimatedPanel>
                    </div>

                    {!allDay && (
                      <div className="w-[104px]">
                        <GlassTimePicker
                          value={timeStr}
                          placeholder="09:00"
                          onChange={(nextTime) => {
                            if (!nextTime) {
                              setAllDay(true);
                              setTimeStr("");
                              return;
                            }
                            setTimeStr(nextTime);
                          }}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleRemoveDate}
                      className="rounded-full px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-900/10 hover:text-slate-900"
                    >
                      Bỏ ngày
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500">
                      Chưa xếp lịch (lưu vào Kho công việc)
                    </span>
                    <button
                      type="button"
                      onClick={handleAddDate}
                      className="inline-flex items-center gap-1 rounded-full border border-white/65 bg-white/60 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:border-slate-900/20 hover:bg-slate-900/10"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>Thêm ngày</span>
                    </button>
                  </div>
                )}

                {/* Row 2: Cả ngày + Recurrence dropdown + Timezone */}
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <label
                    className={`inline-flex items-center gap-2 text-xs font-medium text-slate-700 select-none ${
                      recurrenceDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={allDay}
                      disabled={recurrenceDisabled}
                      onChange={(e) => handleToggleAllDay(e.target.checked)}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-slate-900 disabled:cursor-not-allowed"
                    />
                    <span>Cả ngày</span>
                  </label>

                  <div ref={recurrenceMenuRef} className="relative">
                    <button
                      type="button"
                      disabled={recurrenceDisabled}
                      onClick={() => {
                        setActiveDatePopover(null);
                        setRecurrenceMenuOpen((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/65 bg-white/55 px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:border-slate-900/20 hover:bg-slate-900/10 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Repeat className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="max-w-[230px] truncate">
                        {formatRecurrenceSummary(recurrence, safeDateKey)}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition ${
                          recurrenceMenuOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    <AnimatedPanel
                      open={recurrenceMenuOpen && !recurrenceDisabled}
                      className="glass-popover absolute left-0 top-full z-50 mt-1.5 w-[264px] rounded-2xl p-1.5"
                    >
                      {presets.map((preset) => {
                        const active = isSameRecurrenceRule(preset.rule, recurrence);
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            onClick={() => {
                              setRecurrence(preset.rule);
                              setRecurrenceMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                              active
                                ? "bg-slate-900 font-semibold text-white"
                                : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                            }`}
                          >
                            <span className="truncate">{preset.label}</span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}

                      <div className="my-1 h-px bg-slate-900/10" />

                      <button
                        type="button"
                        onClick={() => {
                          setRecurrenceMenuOpen(false);
                          setCustomRecurrenceOpen(true);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                          recurrence && !matchedPreset
                            ? "bg-slate-900 font-semibold text-white"
                            : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                        }`}
                      >
                        <span>Tùy chỉnh…</span>
                        {recurrence && !matchedPreset && (
                          <Check className="h-3.5 w-3.5 shrink-0" />
                        )}
                      </button>
                    </AnimatedPanel>
                  </div>

                  {kind === "event" && (
                    <span className="text-[11px] font-medium text-slate-500">
                      {timezoneLabel}
                    </span>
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
                        isDone
                          ? "bg-emerald-700 text-white"
                          : "border-2 border-slate-400 text-transparent"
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
        document.body,
      )}

      <CustomRecurrenceModal
        open={customRecurrenceOpen && open}
        anchorDateKey={safeDateKey}
        initialRule={recurrence}
        onClose={() => setCustomRecurrenceOpen(false)}
        onApply={(rule) => {
          setRecurrence(rule);
          setCustomRecurrenceOpen(false);
        }}
      />
    </>
  );
}
