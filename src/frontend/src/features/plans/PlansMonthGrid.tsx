import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Check, Plus, Repeat, X } from "lucide-react";
import { usePresenceValue } from "../../components/Motion";
import type { PlanItem } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  fromLocalDateKey,
  getEventDaySpanInfo,
  isPlanOverdue,
  planOccursOnDateKey,
} from "./dateUtils";
import { PlanCard } from "./PlanCard";
import { PRIORITY_META } from "./priority";
import { expandPlansForRange, isRecurringPlan } from "./recurrence";

const WEEKDAYS_LONG = [
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
  "Chủ Nhật",
];
const WEEKDAYS_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface PlansMonthGridProps {
  year: number;
  monthIndex: number;
  selectedDateKey: string;
  plans: PlanItem[];
  onSelectDate: (dateKey: string) => void;
  onToggleDone: (plan: PlanItem) => void;
  onToggleStar: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onMoveToDate: (plan: PlanItem, dateKey: string | null) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey: string) => void;
}

interface OverflowPopoverState {
  date: Date;
  dateKey: string;
  items: PlanItem[];
  top: number;
  left: number;
}

interface DragState {
  plan: PlanItem;
  sourceKey: string;
}

function formatDayShortHeading(date: Date): { weekday: string; dateLabel: string } {
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(date);
  return {
    weekday: `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`,
    dateLabel: `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`,
  };
}

export function PlansMonthGrid({
  year,
  monthIndex,
  selectedDateKey,
  plans,
  onSelectDate,
  onToggleDone,
  onToggleStar,
  onEdit,
  onMoveToDate,
  onDelete,
  onQuickAdd,
}: PlansMonthGridProps) {
  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);
  const [overflow, setOverflow] = useState<OverflowPopoverState | null>(null);
  const { value: renderedOverflow, isExiting: overflowExiting } = usePresenceValue(overflow, 180);
  const [dayModalKey, setDayModalKey] = useState<string | null>(null);
  const { value: renderedDayKey, isExiting: dayModalExiting } = usePresenceValue(dayModalKey, 180);
  const popRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [rowHeight, setRowHeight] = useState<number>(100);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  function cancelCloseOverflow() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function scheduleCloseOverflow() {
    cancelCloseOverflow();
    closeTimerRef.current = window.setTimeout(() => {
      setOverflow(null);
      closeTimerRef.current = null;
    }, 180);
  }

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setRowHeight(h / 6);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!overflow) return;
    function onDocDown(e: MouseEvent) {
      if (!popRef.current?.contains(e.target as Node)) setOverflow(null);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOverflow(null);
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [overflow]);

  useEffect(() => {
    if (!dayModalKey) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[data-plan-modal="true"]')) return;
      setDayModalKey(null);
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [dayModalKey]);

  const expandedPlans = useMemo(() => {
    if (cells.length === 0) return plans;
    return expandPlansForRange(plans, cells[0].key, cells[cells.length - 1].key);
  }, [plans, cells]);

  const plansByDay = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const cell of cells) {
      const items = expandedPlans
        .filter((p) => planOccursOnDateKey(p, cell.key))
        .sort(comparePlans);
      if (items.length > 0) map.set(cell.key, items);
    }
    return map;
  }, [cells, expandedPlans]);

  function openOverflow(
    e: React.MouseEvent<HTMLElement>,
    date: Date,
    dateKey: string,
    items: PlanItem[]
  ) {
    e.stopPropagation();
    cancelCloseOverflow();
    const rect = e.currentTarget.getBoundingClientRect();
    const popW = 280;
    const popH = 260;
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popW - 12);
    const top =
      rect.bottom + 8 + popH <= window.innerHeight
        ? rect.bottom + 8
        : Math.max(12, rect.top - popH - 8);
    setOverflow({ date, dateKey, items, top, left });
  }

  function handleChipDragStart(
    e: DragEvent<HTMLElement>,
    plan: PlanItem,
    sourceKey: string,
    fromOverflow = false
  ) {
    e.stopPropagation();
    e.dataTransfer.setData("text/plain", plan.id);
    e.dataTransfer.effectAllowed = "move";
    setDragState({ plan, sourceKey });
    setDragOverKey(sourceKey);
    if (fromOverflow) {
      window.setTimeout(() => setOverflow(null), 0);
    }
  }

  function handleChipDragEnd() {
    setDragState(null);
    setDragOverKey(null);
  }

  function handleCellDragOver(e: DragEvent<HTMLDivElement>, cellKey: string) {
    if (!dragState) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverKey !== cellKey) {
      setDragOverKey(cellKey);
    }
  }

  function handleCellDragLeave(e: DragEvent<HTMLDivElement>, cellKey: string) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverKey === cellKey) {
      setDragOverKey(null);
    }
  }

  function handleCellActivate(cellKey: string) {
    if (cellKey === selectedDateKey) {
      setOverflow(null);
      setDayModalKey(cellKey);
    } else {
      onSelectDate(cellKey);
    }
  }

  function handleCellDrop(e: DragEvent<HTMLDivElement>, cellKey: string) {
    if (!dragState) return;
    e.preventDefault();
    const { plan, sourceKey } = dragState;
    setDragState(null);
    setDragOverKey(null);
    if (cellKey !== sourceKey) {
      onMoveToDate(plan, cellKey);
      onSelectDate(cellKey);
    }
  }

  return (
    <div className="flex flex-col lg:h-full">
      {/* Weekday labels with frosted glass blur bar matching other cards */}
      <div className="glass-surface sticky top-0 z-10 mb-1.5 grid shrink-0 grid-cols-7 rounded-2xl py-1.5 text-center text-xs font-semibold text-slate-900">
        {WEEKDAYS_LONG.map((day, i) => (
          <div key={day} className="py-0.5">
            <span className="hidden md:inline">{day}</span>
            <span className="md:hidden">{WEEKDAYS_SHORT[i]}</span>
          </div>
        ))}
      </div>

      {/* Continuous 6x7 calendar grid sized to fit cleanly alongside sidebar */}
      <div className="glass-surface flex-1 overflow-hidden rounded-[22px]">
        <div ref={gridRef} className="grid h-full grid-cols-7 grid-rows-6">
          {cells.map((cell, idx) => {
            const items = plansByDay.get(cell.key) ?? [];
            const isSelected = cell.key === selectedDateKey;
            const isDropTarget = Boolean(
              dragState && dragOverKey === cell.key && dragState.sourceKey !== cell.key
            );
            const isLastCol = (idx + 1) % 7 === 0;
            const isFirstRow = idx < 7;
            // Reserve padding (12px) + day header (22px) + gap (4px); chip row ~22px.
            const maxWithoutOverflow = Math.max(1, Math.min(3, Math.floor((rowHeight - 38) / 22)));
            const visibleDesktopCount =
              items.length <= maxWithoutOverflow
                ? items.length
                : Math.max(1, Math.min(3, Math.floor((rowHeight - 58) / 22)));
            const overflowDesktop = Math.max(0, items.length - visibleDesktopCount);
            const overflowMobile = Math.max(0, items.length - 4);

            return (
              <div
                key={cell.key}
                role="button"
                tabIndex={0}
                onClick={() => handleCellActivate(cell.key)}
                onDragOver={(e) => handleCellDragOver(e, cell.key)}
                onDragLeave={(e) => handleCellDragLeave(e, cell.key)}
                onDrop={(e) => handleCellDrop(e, cell.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleCellActivate(cell.key);
                  }
                }}
                aria-pressed={isSelected}
                className={`group/cell flex min-h-[60px] cursor-pointer flex-col items-stretch overflow-hidden p-1.5 text-left transition-all duration-150 sm:min-h-[82px] lg:min-h-0 ${
                  !isFirstRow ? "border-t border-slate-900/10" : ""
                } ${!isLastCol ? "border-r border-slate-900/10" : ""} ${
                  isDropTarget
                    ? "bg-sky-500/14 ring-2 ring-inset ring-sky-500/80"
                    : isSelected
                      ? "bg-white/60 ring-1 ring-inset ring-sky-500/70"
                      : cell.inCurrentMonth
                        ? "hover:bg-white/65 hover:shadow-[inset_0_0_0_1px_rgba(15,23,42,0.14)]"
                        : "bg-slate-900/8 text-slate-500 hover:bg-slate-900/15 hover:shadow-[inset_0_0_0_1px_rgba(15,23,42,0.18)]"
                }`}
              >
                <div className="flex shrink-0 items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold transition-colors duration-150 sm:h-6 sm:min-w-6 sm:text-xs ${
                      cell.isToday
                        ? "bg-slate-900 text-white shadow-sm"
                        : cell.inCurrentMonth
                          ? "text-slate-900"
                          : "text-slate-500 group-hover/cell:text-slate-700"
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickAdd(cell.key);
                    }}
                    aria-label={`Thêm kế hoạch ngày ${cell.date.getDate()}/${cell.date.getMonth() + 1}`}
                    className="flex h-5 w-5 shrink-0 translate-y-0.5 items-center justify-center rounded-full border border-slate-900/15 bg-white/75 text-slate-700 opacity-70 transition-all duration-150 hover:scale-110 hover:shadow-sm md:opacity-0 md:group-hover/cell:translate-y-0 md:group-hover/cell:opacity-100 md:group-focus-within/cell:opacity-100"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                {/* Mobile: priority dots */}
                {items.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 md:hidden">
                    {items.slice(0, 4).map((p) => (
                      <span
                        key={p.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          p.status === "done"
                            ? "bg-emerald-500/70"
                            : PRIORITY_META[p.priority].dotClass
                        }`}
                      />
                    ))}
                    {overflowMobile > 0 && (
                      <span className="text-[9px] font-semibold text-slate-600">
                        +{overflowMobile}
                      </span>
                    )}
                  </div>
                )}

                {/* Desktop: adaptive priority chips + "+N mục khác" popover trigger */}
                {items.length > 0 && (
                  <div className="mt-1 hidden min-h-0 flex-1 flex-col gap-0.5 overflow-hidden md:flex">
                    {items.slice(0, visibleDesktopCount).map((p) => {
                      const isDragging = dragState?.plan.id === p.id;
                      const overdue = isPlanOverdue(p);
                      const span = getEventDaySpanInfo(p, cell.key);
                      const shapeClass = span
                        ? span.position === "start"
                          ? "rounded-l-full rounded-r-[4px]"
                          : span.position === "end"
                            ? "rounded-l-[4px] rounded-r-full"
                            : "rounded-[4px] opacity-85"
                        : "rounded-full";
                      return (
                        <button
                          key={p.id}
                          type="button"
                          draggable
                          onDragStart={(e) => handleChipDragStart(e, p, cell.key)}
                          onDragEnd={handleChipDragEnd}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(p);
                          }}
                          title={
                            span ? `${p.title} (Ngày ${span.dayIndex}/${span.totalDays})` : p.title
                          }
                          className={`flex w-full shrink-0 cursor-grab items-center gap-1 px-2 py-[3px] text-left text-[11px] font-medium leading-none transition-all duration-150 hover:-translate-y-px hover:shadow-sm active:cursor-grabbing ${shapeClass} ${
                            isDragging ? "opacity-45" : ""
                          } ${
                            p.status === "done"
                              ? "bg-slate-400/20 text-slate-600 line-through"
                              : overdue
                                ? "border border-rose-500/45 bg-rose-500/15 text-rose-800"
                                : PRIORITY_META[p.priority].chipClass
                          }`}
                        >
                          {isRecurringPlan(p) && (
                            <Repeat className="h-3 w-3 shrink-0 opacity-70" />
                          )}
                          <span className="truncate">
                            {span ? `${p.title} (${span.dayIndex}/${span.totalDays})` : p.title}
                          </span>
                        </button>
                      );
                    })}
                    {overflowDesktop > 0 && (
                      <button
                        type="button"
                        onClick={(e) => openOverflow(e, cell.date, cell.key, items)}
                        onMouseEnter={(e) => openOverflow(e, cell.date, cell.key, items)}
                        onMouseLeave={scheduleCloseOverflow}
                        className="mt-auto inline-flex w-fit shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-slate-700 transition-all duration-150 hover:bg-slate-900/10 hover:text-slate-950"
                      >
                        +{overflowDesktop} mục khác
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Overflow day items popover with rise-in / drop-out */}
      {renderedOverflow && (() => {
        const heading = formatDayShortHeading(renderedOverflow.date);
        return (
          <div
            ref={popRef}
            style={{ top: renderedOverflow.top, left: renderedOverflow.left }}
            onMouseEnter={cancelCloseOverflow}
            onMouseLeave={scheduleCloseOverflow}
            className={`glass-popover fixed z-50 w-[280px] rounded-[22px] p-4 ${
              overflowExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-500">{heading.weekday}</p>
                <p className="text-lg font-bold leading-tight text-slate-900">
                  {heading.dateLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverflow(null)}
                aria-label="Đóng"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-900/8 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
              {renderedOverflow.items.map((p) => {
                const isDone = p.status === "done";
                const overdue = isPlanOverdue(p);
                const isDragging = dragState?.plan.id === p.id;
                const span = getEventDaySpanInfo(p, renderedOverflow.dateKey);
                return (
                  <button
                    key={p.id}
                    type="button"
                    draggable
                    onDragStart={(e) =>
                      handleChipDragStart(e, p, renderedOverflow.dateKey, true)
                    }
                    onDragEnd={handleChipDragEnd}
                    onClick={() => {
                      setOverflow(null);
                      onEdit(p);
                    }}
                    className={`flex w-full cursor-grab items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs font-medium transition-all duration-150 hover:translate-x-0.5 hover:shadow-sm active:cursor-grabbing ${
                      isDragging ? "opacity-45" : ""
                    } ${
                      isDone
                        ? "bg-slate-400/20 text-slate-600 line-through"
                        : overdue
                          ? "border border-rose-500/45 bg-rose-500/15 text-rose-800"
                          : PRIORITY_META[p.priority].chipClass
                    }`}
                  >
                    {isDone && (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                    {isRecurringPlan(p) && (
                      <Repeat className="h-3 w-3 shrink-0 opacity-70" />
                    )}
                    <span className="truncate">
                      {span ? `${p.title} (${span.dayIndex}/${span.totalDays})` : p.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}
      {/* Expanded day detail modal (re-click already-selected day cell) */}
      {renderedDayKey && (() => {
        const date =
          cells.find((c) => c.key === renderedDayKey)?.date ?? fromLocalDateKey(renderedDayKey);
        const heading = formatDayShortHeading(date);
        const items = plansByDay.get(renderedDayKey) ?? [];

        return createPortal(
          <div
            className={`fixed inset-0 z-40 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
              dayModalExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
            }`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setDayModalKey(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Chi tiết ngày ${heading.dateLabel}`}
              className={`glass-popover flex max-h-[85dvh] w-full max-w-[540px] flex-col gap-4 rounded-[28px] p-6 ${
                dayModalExiting ? "animate-drop-out" : "animate-rise-in"
              }`}
            >
              <div className="flex shrink-0 items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                    {heading.weekday}
                  </p>
                  <div className="mt-0.5 flex items-baseline gap-2.5">
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                      {heading.dateLabel}
                    </h2>
                    <span className="text-xs font-medium text-slate-500">
                      {items.length} mục
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onQuickAdd(renderedDayKey)}
                    className="glass-btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Thêm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDayModalKey(null)}
                    aria-label="Đóng"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="plans-scroll min-h-0 flex-1 overflow-y-auto">
                {items.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-slate-900/15 bg-white/35 py-10 text-center">
                    <CalendarDays className="h-7 w-7 text-slate-400" />
                    <p className="text-sm font-medium text-slate-600">
                      Chưa có kế hoạch nào trong ngày này
                    </p>
                    <button
                      type="button"
                      onClick={() => onQuickAdd(renderedDayKey)}
                      className="glass-control inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Thêm kế hoạch</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {items.map((plan) => {
                      const span = getEventDaySpanInfo(plan, renderedDayKey);
                      return (
                        <PlanCard
                          key={plan.id}
                          plan={plan}
                          daySpanLabel={span ? `Ngày ${span.dayIndex}/${span.totalDays}` : null}
                          onToggleDone={onToggleDone}
                          onToggleStar={onToggleStar}
                          onMoveToDate={onMoveToDate}
                          onDelete={onDelete}
                          onEdit={onEdit}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
