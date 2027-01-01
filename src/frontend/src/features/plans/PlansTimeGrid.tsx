import { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  comparePlans,
  formatShortTime,
  formatTimezoneLabel,
  fromLocalDateKey,
  getEventDaySpanInfo,
  getWeekDays,
  isMultiDayEvent,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
  type CalendarCell,
} from "./dateUtils";
import { PRIORITY_META } from "./priority";

export type CalendarScope = "day" | "week" | "month";

interface PlansTimeGridProps {
  scope: "day" | "week";
  selectedDateKey: string;
  plans: PlanItem[];
  onSelectDate: (dateKey: string) => void;
  onEdit: (plan: PlanItem) => void;
  onQuickAdd: (dateKey: string) => void;
}

interface PositionedItem {
  plan: PlanItem;
  startMin: number;
  endMin: number;
  col: number;
  colCount: number;
}

const HOUR_HEIGHT = 56;
const TOTAL_HEIGHT = HOUR_HEIGHT * 24;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const pad2 = (n: number) => String(n).padStart(2, "0");

function formatHourLabel(hour: number): string {
  return `${pad2(hour)}:00`;
}

function getTimedMinutes(plan: PlanItem): { startMin: number; endMin: number } | null {
  if (plan.allDay || isMultiDayEvent(plan)) return null;
  if (plan.kind === "task") {
    if (!plan.dueAt) return null;
    const due = new Date(plan.dueAt);
    if (Number.isNaN(due.getTime())) return null;
    const startMin = due.getHours() * 60 + due.getMinutes();
    const endMin = Math.min(1440, startMin + 40);
    return { startMin, endMin };
  }
  if (!plan.startAt) return null;
  const start = new Date(plan.startAt);
  if (Number.isNaN(start.getTime())) return null;
  const startMin = start.getHours() * 60 + start.getMinutes();
  let endMin = startMin + 60;
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    if (!Number.isNaN(end.getTime())) {
      const parsedEnd = end.getHours() * 60 + end.getMinutes();
      endMin = parsedEnd > startMin ? parsedEnd : startMin + 30;
    }
  }
  return { startMin, endMin: Math.min(1440, Math.max(startMin + 30, endMin)) };
}

function layoutTimedItems(items: PlanItem[]): PositionedItem[] {
  const entries = items
    .map((plan) => {
      const span = getTimedMinutes(plan);
      return span ? { plan, ...span } : null;
    })
    .filter((entry): entry is { plan: PlanItem; startMin: number; endMin: number } => entry !== null)
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || comparePlans(a.plan, b.plan));

  const positioned: PositionedItem[] = [];
  let cluster: Array<{ plan: PlanItem; startMin: number; endMin: number; col: number }> = [];
  let clusterEnd = -1;
  let colEnds: number[] = [];

  const flushCluster = () => {
    const colCount = Math.max(1, colEnds.length);
    for (const item of cluster) {
      positioned.push({ ...item, colCount });
    }
    cluster = [];
    clusterEnd = -1;
    colEnds = [];
  };

  for (const entry of entries) {
    if (cluster.length > 0 && entry.startMin >= clusterEnd) {
      flushCluster();
    }
    let col = colEnds.findIndex((end) => end <= entry.startMin);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(entry.endMin);
    } else {
      colEnds[col] = entry.endMin;
    }
    clusterEnd = Math.max(clusterEnd, entry.endMin);
    cluster.push({ ...entry, col });
  }
  if (cluster.length > 0) flushCluster();

  return positioned;
}

function formatBlockTimeRange(plan: PlanItem): string {
  if (plan.kind === "task") {
    return plan.dueAt ? formatShortTime(plan.dueAt) : "";
  }
  if (!plan.startAt) return "";
  const startText = formatShortTime(plan.startAt);
  if (plan.endAt) {
    const endText = formatShortTime(plan.endAt);
    if (endText) return `${startText} – ${endText}`;
  }
  return startText;
}

export function PlansTimeGrid({
  scope,
  selectedDateKey,
  plans,
  onSelectDate,
  onEdit,
  onQuickAdd,
}: PlansTimeGridProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const todayKey = toLocalDateKey(now);
  const timezoneLabel = useMemo(() => formatTimezoneLabel(now), [now]);

  const days = useMemo<CalendarCell[]>(() => {
    if (scope === "day") {
      return [
        {
          date: fromLocalDateKey(selectedDateKey),
          key: selectedDateKey,
          inCurrentMonth: true,
          isToday: selectedDateKey === todayKey,
        },
      ];
    }
    return getWeekDays(selectedDateKey, now);
  }, [scope, selectedDateKey, todayKey, now]);

  const hasTodayColumn = days.some((d) => d.isToday);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const targetMinutes = hasTodayColumn ? Math.max(0, currentMinutes - 120) : 7 * 60;
    const scrollTop = Math.max(0, (targetMinutes / 60) * HOUR_HEIGHT - 24);
    el.scrollTop = scrollTop;
    // Scroll when switching between day/week or jumping to a different selection
  }, [scope, hasTodayColumn]);

  const { allDayByKey, timedByKey, hasAnyAllDay } = useMemo(() => {
    const allDayMap = new Map<string, PlanItem[]>();
    const timedMap = new Map<string, PositionedItem[]>();
    let anyAllDay = false;

    for (const day of days) {
      const occurring = plans.filter((p) => planOccursOnDateKey(p, day.key));
      const allDayItems: PlanItem[] = [];
      const timedItems: PlanItem[] = [];

      for (const p of occurring) {
        if (p.allDay || isMultiDayEvent(p)) {
          allDayItems.push(p);
        } else {
          timedItems.push(p);
        }
      }

      if (allDayItems.length > 0) {
        anyAllDay = true;
        allDayMap.set(day.key, allDayItems.sort(comparePlans));
      }
      if (timedItems.length > 0) {
        timedMap.set(day.key, layoutTimedItems(timedItems));
      }
    }

    return { allDayByKey: allDayMap, timedByKey: timedMap, hasAnyAllDay: anyAllDay };
  }, [days, plans]);

  const gridTemplateCols =
    scope === "day"
      ? "grid-cols-[56px_minmax(0,1fr)]"
      : "grid-cols-[56px_repeat(7,minmax(0,1fr))]";

  return (
    <div className="glass-surface flex flex-col overflow-hidden rounded-[22px] lg:h-full">
      <div
        ref={scrollRef}
        className="plans-scroll min-h-0 flex-1 overflow-x-auto overflow-y-auto"
      >
        <div className={scope === "week" ? "min-w-[680px]" : "w-full"}>
          {/* Sticky day header + all-day band */}
          <div className="sticky top-0 z-20 border-b border-slate-900/12 bg-white/85 backdrop-blur-md">
            {/* Weekday + Date circle row */}
            <div className={`grid ${gridTemplateCols} items-center`}>
              <div className="flex h-full items-end justify-center pb-2 text-[10px] font-semibold tracking-wide text-slate-500">
                {timezoneLabel}
              </div>

              {days.map((day) => {
                const isSelected = day.key === selectedDateKey;
                const weekdayText = WEEKDAY_SHORT[day.date.getDay()];
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => onSelectDate(day.key)}
                    className={`group flex flex-col items-center justify-center gap-1 py-2.5 transition-colors duration-150 ${
                      scope === "week" ? "border-l border-slate-900/8" : ""
                    } hover:bg-slate-900/5`}
                  >
                    <span
                      className={`text-[10px] font-semibold tracking-wider uppercase ${
                        day.isToday
                          ? "text-sky-700"
                          : isSelected && scope === "week"
                            ? "text-slate-900"
                            : "text-slate-500"
                      }`}
                    >
                      {weekdayText}
                    </span>
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold transition-colors duration-150 ${
                        day.isToday
                          ? "bg-slate-900 text-white shadow-sm"
                          : isSelected && scope === "week"
                            ? "bg-sky-500/15 text-sky-800 ring-1 ring-sky-500/40"
                            : "text-slate-900 group-hover:bg-slate-900/8"
                      }`}
                    >
                      {day.date.getDate()}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* All-day & multi-day events band */}
            {hasAnyAllDay && (
              <div className={`grid ${gridTemplateCols} border-t border-slate-900/10 py-1.5`}>
                <div className="flex items-start justify-center pt-1 text-[10px] font-medium text-slate-500">
                  Cả ngày
                </div>
                {days.map((day) => {
                  const items = allDayByKey.get(day.key) ?? [];
                  return (
                    <div
                      key={`allday-${day.key}`}
                      className={`flex min-w-0 flex-col gap-1 px-1.5 ${
                        scope === "week" ? "border-l border-slate-900/8" : ""
                      }`}
                    >
                      {items.map((p) => {
                        const isDone = p.status === "done";
                        const overdue = isPlanOverdue(p);
                        const span = getEventDaySpanInfo(p, day.key);
                        const shapeClass =
                          scope === "week" && span
                            ? span.position === "start"
                              ? "rounded-l-full rounded-r-[4px]"
                              : span.position === "end"
                                ? "rounded-l-[4px] rounded-r-full"
                                : "rounded-[4px] opacity-85"
                            : "rounded-full";
                        return (
                          <button
                            key={`ad-${day.key}-${p.id}`}
                            type="button"
                            onClick={() => onEdit(p)}
                            title={
                              span ? `${p.title} (Ngày ${span.dayIndex}/${span.totalDays})` : p.title
                            }
                            className={`flex w-full items-center gap-1 truncate px-2.5 py-1 text-left text-[11px] font-medium leading-tight transition-all duration-150 hover:-translate-y-px hover:shadow-sm ${shapeClass} ${
                              isDone
                                ? "bg-slate-400/20 text-slate-600 line-through"
                                : overdue
                                  ? "border border-rose-500/45 bg-rose-500/15 text-rose-800"
                                  : PRIORITY_META[p.priority].chipClass
                            }`}
                          >
                            {isDone && (
                              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                                <Check className="h-2.5 w-2.5 stroke-[3]" />
                              </span>
                            )}
                            <span className="truncate">
                              {span ? `${p.title} (${span.dayIndex}/${span.totalDays})` : p.title}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 24-hour time grid body */}
          <div className={`grid ${gridTemplateCols}`} style={{ height: TOTAL_HEIGHT }}>
            {/* Time gutter */}
            <div className="relative select-none">
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  style={{ top: hour * HOUR_HEIGHT }}
                  className="pointer-events-none absolute right-2 -translate-y-1/2 text-[10px] font-medium text-slate-500 first:translate-y-1"
                >
                  {hour === 0 ? "" : formatHourLabel(hour)}
                </div>
              ))}
            </div>

            {/* Day columns */}
            {days.map((day) => {
              const items = timedByKey.get(day.key) ?? [];
              const isTodayCol = day.isToday;

              return (
                <div
                  key={`col-${day.key}`}
                  className={`relative ${scope === "week" ? "border-l border-slate-900/10" : ""}`}
                >
                  {/* Hour slots (clickable to quick-add) */}
                  {HOURS.map((hour) => (
                    <button
                      key={`${day.key}-${hour}`}
                      type="button"
                      onClick={() => {
                        onSelectDate(day.key);
                        onQuickAdd(day.key);
                      }}
                      aria-label={`Thêm kế hoạch ngày ${day.date.getDate()}/${day.date.getMonth() + 1} lúc ${formatHourLabel(hour)}`}
                      style={{ top: hour * HOUR_HEIGHT, height: HOUR_HEIGHT }}
                      className="group absolute inset-x-0 border-t border-slate-900/10 text-left transition-colors duration-150 first:border-t-0 hover:bg-white/45"
                    >
                      <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-900/6" />
                    </button>
                  ))}

                  {/* Current time indicator */}
                  {isTodayCol && (
                    <div
                      style={{ top: (currentMinutes / 60) * HOUR_HEIGHT }}
                      className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                    >
                      <span className="-ml-[5px] h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 shadow-sm" />
                      <div className="h-[2px] flex-1 bg-rose-500" />
                    </div>
                  )}

                  {/* Timed events & tasks */}
                  {items.map((item) => {
                    const { plan, startMin, endMin, col, colCount } = item;
                    const top = (startMin / 60) * HOUR_HEIGHT;
                    const rawHeight = ((endMin - startMin) / 60) * HOUR_HEIGHT;
                    const height = Math.max(26, rawHeight - 2);
                    const widthPct = 100 / colCount;
                    const leftPct = col * widthPct;
                    const isDone = plan.status === "done";
                    const overdue = isPlanOverdue(plan);
                    const meta = PRIORITY_META[plan.priority];
                    const timeLabel = formatBlockTimeRange(plan);
                    const showDescription = Boolean(plan.description?.trim()) && height >= 68;
                    const isCompact = height < 42;

                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(plan);
                        }}
                        title={`${plan.title}${timeLabel ? ` (${timeLabel})` : ""}`}
                        style={{
                          top: top + 1,
                          height,
                          left: `calc(${leftPct}% + 3px)`,
                          width: `calc(${widthPct}% - 6px)`,
                        }}
                        className={`absolute z-[5] flex cursor-pointer flex-col overflow-hidden rounded-lg px-2 py-1 text-left shadow-sm transition-all duration-150 hover:z-10 hover:-translate-y-px hover:shadow-md ${
                          isDone
                            ? "border border-slate-400/30 border-l-[3px] border-l-slate-400 bg-slate-400/20 text-slate-600 line-through opacity-75"
                            : overdue
                              ? "border border-rose-500/45 border-l-[3px] border-l-rose-500 bg-rose-500/15 text-rose-900"
                              : `border border-white/60 backdrop-blur-sm ${meta.chipClass} ${meta.borderClass}`
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1">
                          {isDone && (
                            <span className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                              <Check className="h-2 w-2 stroke-[3]" />
                            </span>
                          )}
                          <span className="truncate text-[11px] font-semibold leading-tight">
                            {plan.title}
                          </span>
                        </div>
                        {!isCompact && timeLabel && (
                          <span className="truncate text-[10px] font-medium leading-tight opacity-80">
                            {timeLabel}
                          </span>
                        )}
                        {showDescription && (
                          <span className="mt-0.5 line-clamp-2 text-[10px] leading-snug opacity-75">
                            {plan.description}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
