import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Check, ChevronDown, Repeat } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  comparePlans,
  formatShortTime,
  formatTimezoneLabel,
  fromLocalDateKey,
  getWeekDays,
  isMultiDayEvent,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
  type CalendarCell,
} from "./dateUtils";
import { PRIORITY_META } from "./priority";
import { expandPlansForRange, isRecurringPlan } from "./recurrence";

export type CalendarScope = "day" | "week" | "month";

interface PlansTimeGridProps {
  scope: "day" | "week";
  selectedDateKey: string;
  plans: PlanItem[];
  scrollToNowToken?: number;
  skipInitialScroll?: boolean;
  onSelectDate: (dateKey: string) => void;
  onOpenDay?: (dateKey: string) => void;
  onEdit: (plan: PlanItem) => void;
  onMoveToDate?: (plan: PlanItem, dateKey: string) => void;
  onMoveToDateTime?: (plan: PlanItem, dateKey: string, hour: number, minute: number) => void;
  onQuickAdd: (dateKey: string) => void;
}

interface SlotDropTarget {
  dateKey: string;
  hour: number;
  minute: number;
}

interface PositionedItem {
  plan: PlanItem;
  startMin: number;
  endMin: number;
  col: number;
  colCount: number;
}

interface AllDaySegment {
  plan: PlanItem;
  startCol: number;
  endCol: number;
  lane: number;
  clippedStart: boolean;
  clippedEnd: boolean;
}

const HOUR_HEIGHT = 56;
const TOTAL_HEIGHT = HOUR_HEIGHT * 24;
const MAX_VISIBLE_ALL_DAY_LANES = 2;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const WEEKDAY_LONG = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];
const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const pad2 = (n: number) => String(n).padStart(2, "0");

const ALL_DAY_BAR_STYLES: Record<number, string> = {
  1: "bg-violet-500/16 text-violet-950 border-l-[3px] border-l-violet-500",
  2: "bg-amber-500/18 text-amber-950 border-l-[3px] border-l-amber-500",
  3: "bg-sky-500/16 text-sky-950 border-l-[3px] border-l-sky-500",
  4: "bg-slate-500/14 text-slate-900 border-l-[3px] border-l-slate-400",
};

function getPlanDateBounds(plan: PlanItem): { startKey: string; endKey: string } | null {
  if (plan.kind === "task") {
    if (!plan.dueAt) return null;
    const due = new Date(plan.dueAt);
    if (Number.isNaN(due.getTime())) return null;
    const key = toLocalDateKey(due);
    return { startKey: key, endKey: key };
  }
  if (!plan.startAt) return null;
  const start = new Date(plan.startAt);
  if (Number.isNaN(start.getTime())) return null;
  const startKey = toLocalDateKey(start);
  let endKey = startKey;
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    if (!Number.isNaN(end.getTime())) {
      const candidate = toLocalDateKey(end);
      if (candidate >= startKey) endKey = candidate;
    }
  }
  return { startKey, endKey };
}

function buildAllDaySegments(days: CalendarCell[], plans: PlanItem[]): {
  segments: AllDaySegment[];
  totalLanes: number;
} {
  if (days.length === 0) return { segments: [], totalLanes: 0 };
  const firstKey = days[0].key;
  const lastKey = days[days.length - 1].key;
  const colIndexByKey = new Map(days.map((d, i) => [d.key, i]));

  const seen = new Set<string>();
  const raw: Array<{
    plan: PlanItem;
    startCol: number;
    endCol: number;
    clippedStart: boolean;
    clippedEnd: boolean;
  }> = [];

  for (const plan of plans) {
    if (!(plan.allDay || isMultiDayEvent(plan))) continue;
    if (seen.has(plan.id)) continue;
    const bounds = getPlanDateBounds(plan);
    if (!bounds) continue;
    if (bounds.endKey < firstKey || bounds.startKey > lastKey) continue;
    seen.add(plan.id);

    const clippedStart = bounds.startKey < firstKey;
    const clippedEnd = bounds.endKey > lastKey;
    const startCol = clippedStart ? 0 : (colIndexByKey.get(bounds.startKey) ?? 0);
    const endCol = clippedEnd ? days.length - 1 : (colIndexByKey.get(bounds.endKey) ?? days.length - 1);
    raw.push({ plan, startCol, endCol, clippedStart, clippedEnd });
  }

  raw.sort(
    (a, b) =>
      b.endCol - b.startCol - (a.endCol - a.startCol) ||
      a.startCol - b.startCol ||
      comparePlans(a.plan, b.plan)
  );

  // Track occupied column intervals per lane
  const laneOccupied: Array<Array<[number, number]>> = [];
  const segments: AllDaySegment[] = [];

  for (const item of raw) {
    let lane = laneOccupied.findIndex((ranges) =>
      ranges.every(([s, e]) => item.endCol < s || item.startCol > e)
    );
    if (lane === -1) {
      lane = laneOccupied.length;
      laneOccupied.push([]);
    }
    laneOccupied[lane].push([item.startCol, item.endCol]);
    segments.push({ ...item, lane });
  }

  return { segments, totalLanes: laneOccupied.length };
}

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
  scrollToNowToken = 0,
  skipInitialScroll = false,
  onSelectDate,
  onOpenDay,
  onEdit,
  onMoveToDate,
  onMoveToDateTime,
  onQuickAdd,
}: PlansTimeGridProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  const [draggingPlan, setDraggingPlan] = useState<PlanItem | null>(null);
  const [slotDropTarget, setSlotDropTarget] = useState<SlotDropTarget | null>(null);
  const [allDayDropKey, setAllDayDropKey] = useState<string | null>(null);

  function handlePlanDragStart(e: DragEvent<HTMLElement>, plan: PlanItem) {
    e.stopPropagation();
    e.dataTransfer.setData("text/plain", plan.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingPlan(plan);
  }

  function handlePlanDragEnd() {
    setDraggingPlan(null);
    setSlotDropTarget(null);
    setAllDayDropKey(null);
  }

  function getMinuteFromSlotEvent(e: DragEvent<HTMLElement>): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    return relY >= rect.height / 2 ? 30 : 0;
  }

  function handleSlotDragOver(e: DragEvent<HTMLElement>, dateKey: string, hour: number) {
    if (!draggingPlan) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const minute = getMinuteFromSlotEvent(e);
    if (
      !slotDropTarget ||
      slotDropTarget.dateKey !== dateKey ||
      slotDropTarget.hour !== hour ||
      slotDropTarget.minute !== minute
    ) {
      setSlotDropTarget({ dateKey, hour, minute });
    }
    if (allDayDropKey) setAllDayDropKey(null);
  }

  function handleSlotDrop(e: DragEvent<HTMLElement>, dateKey: string, hour: number) {
    if (!draggingPlan) return;
    e.preventDefault();
    const minute = getMinuteFromSlotEvent(e);
    const plan = draggingPlan;
    handlePlanDragEnd();
    onMoveToDateTime?.(plan, dateKey, hour, minute);
    onSelectDate(dateKey);
  }

  function handleAllDayDragOver(e: DragEvent<HTMLElement>, dateKey: string) {
    if (!draggingPlan) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (allDayDropKey !== dateKey) setAllDayDropKey(dateKey);
    if (slotDropTarget) setSlotDropTarget(null);
  }

  function handleAllDayDrop(e: DragEvent<HTMLElement>, dateKey: string) {
    if (!draggingPlan) return;
    e.preventDefault();
    const plan = draggingPlan;
    handlePlanDragEnd();
    onMoveToDate?.(plan, dateKey);
    onSelectDate(dateKey);
  }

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

  const skippedInitialScrollRef = useRef(false);
  useEffect(() => {
    if (skipInitialScroll && !skippedInitialScrollRef.current) {
      skippedInitialScrollRef.current = true;
      return;
    }
    const el = scrollRef.current?.closest(".plans-scroll");
    if (!el) return;
    const targetMinutes = hasTodayColumn ? Math.max(0, currentMinutes - 120) : 7 * 60;
    const scrollTop = Math.max(0, (targetMinutes / 60) * HOUR_HEIGHT - 24);
    el.scrollTop = scrollTop;
    // Scroll when switching between day/week or jumping to a different selection
  }, [scope, hasTodayColumn, skipInitialScroll]);

  useEffect(() => {
    if (scrollToNowToken === 0) return;
    const raf = window.requestAnimationFrame(() => {
      const container = scrollRef.current?.closest(".plans-scroll");
      if (!container) return;
      const freshNow = new Date();
      const mins = freshNow.getHours() * 60 + freshNow.getMinutes();
      const headerHeight = 140;
      const lineY = (mins / 60) * HOUR_HEIGHT;
      const targetTop = Math.max(0, lineY - Math.max(120, container.clientHeight / 2 - headerHeight));
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollToNowToken]);

  const expandedPlans = useMemo(() => {
    if (days.length === 0) return plans;
    return expandPlansForRange(plans, days[0].key, days[days.length - 1].key);
  }, [plans, days]);

  const { allDaySegments, totalAllDayLanes, timedByKey } = useMemo(() => {
    const timedMap = new Map<string, PositionedItem[]>();

    for (const day of days) {
      const timedItems = expandedPlans.filter(
        (p) => !p.allDay && !isMultiDayEvent(p) && planOccursOnDateKey(p, day.key)
      );
      if (timedItems.length > 0) {
        timedMap.set(day.key, layoutTimedItems(timedItems));
      }
    }

    const { segments, totalLanes } = buildAllDaySegments(days, expandedPlans);
    return {
      allDaySegments: segments,
      totalAllDayLanes: totalLanes,
      timedByKey: timedMap,
    };
  }, [days, expandedPlans]);

  const hasAllDayOverflow = totalAllDayLanes > MAX_VISIBLE_ALL_DAY_LANES;
  const collapsedAllDayHeight = MAX_VISIBLE_ALL_DAY_LANES * 22 + (MAX_VISIBLE_ALL_DAY_LANES - 1) * 4;
  const expandedAllDayHeight = Math.max(
    collapsedAllDayHeight,
    totalAllDayLanes * 22 + Math.max(0, totalAllDayLanes - 1) * 4
  );
  const hiddenCountByCol = useMemo(() => {
    const counts = Array.from({ length: days.length }, () => 0);
    if (!hasAllDayOverflow) return counts;
    for (const seg of allDaySegments) {
      if (seg.lane < MAX_VISIBLE_ALL_DAY_LANES) continue;
      for (let c = seg.startCol; c <= seg.endCol; c++) {
        if (c >= 0 && c < counts.length) counts[c] += 1;
      }
    }
    return counts;
  }, [days.length, allDaySegments, hasAllDayOverflow]);
  const hasAnyHiddenByCol = hasAllDayOverflow && hiddenCountByCol.some((c) => c > 0);

  const gridTemplateCols =
    scope === "day"
      ? "grid-cols-[56px_minmax(0,1fr)]"
      : "grid-cols-[56px_repeat(7,minmax(0,1fr))]";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Separate pinned header stack above the scroll viewport so nothing ever scrolls behind the rounded corners */}
      <div className="mb-1.5 flex shrink-0 flex-col gap-1.5 md:pr-[18px]">
        <div className="glass-surface rounded-2xl">
          <div className={scope === "week" ? "overflow-x-auto overflow-y-hidden" : ""}>
            <div
              className={`grid ${gridTemplateCols} items-center ${
                scope === "week" ? "min-w-[680px] lg:min-w-0" : "w-full"
              }`}
            >
              <div className="flex h-full items-center justify-center text-[10px] font-semibold tracking-wide text-slate-500">
                {timezoneLabel}
              </div>

              {days.map((day) => {
                const isSelected = day.key === selectedDateKey;
                const weekdayLong = WEEKDAY_LONG[day.date.getDay()];
                const weekdayShort = WEEKDAY_SHORT[day.date.getDay()];
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => {
                      if (scope === "week" && onOpenDay) {
                        onOpenDay(day.key);
                      } else {
                        onSelectDate(day.key);
                      }
                    }}
                    title={
                      scope === "week"
                        ? `Xem lịch ngày ${day.date.getDate()}/${day.date.getMonth() + 1}`
                        : undefined
                    }
                    className={`group flex flex-col items-center justify-center gap-1 py-2 transition-colors duration-150 hover:bg-white/45 ${
                      scope === "week" ? "border-l border-slate-900/8 cursor-pointer" : ""
                    }`}
                  >
                    <span
                      className={`text-[11px] font-semibold tracking-tight ${
                        day.isToday
                          ? "text-sky-700"
                          : isSelected && scope === "week"
                            ? "text-slate-900"
                            : "text-slate-600"
                      }`}
                    >
                      <span className="hidden md:inline">{weekdayLong}</span>
                      <span className="md:hidden">{weekdayShort}</span>
                    </span>
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors duration-150 ${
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
          </div>
        </div>

        {/* Sticky all-day & multi-day continuous bars band with smooth expand/collapse */}
        {allDaySegments.length > 0 && (
          <div className="glass-surface overflow-hidden rounded-2xl">
            <div className={scope === "week" ? "overflow-x-auto overflow-y-hidden" : ""}>
              <div
                className={`grid ${gridTemplateCols} ${
                  scope === "week" ? "min-w-[680px] lg:min-w-0" : "w-full"
                }`}
              >
                {/* Gutter expand/collapse chevron pinned at bottom so it moves with the band */}
                <div className="flex items-end justify-center pb-1.5">
                  {hasAllDayOverflow && (
                    <button
                      type="button"
                      onClick={() => setAllDayExpanded((prev) => !prev)}
                      aria-expanded={allDayExpanded}
                      aria-label={allDayExpanded ? "Thu gọn sự kiện cả ngày" : "Xem thêm sự kiện cả ngày"}
                      className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition-colors duration-150 hover:bg-slate-900/10 hover:text-slate-900"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-300 ease-out ${
                          allDayExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  )}
                </div>

                {/* Spanning bars grid aligned directly over day columns */}
                <div
                  style={{
                    gridColumn: `2 / ${days.length + 2}`,
                  }}
                  className="relative py-1.5"
                >
                  {/* Subtle vertical column dividers + drop targets for all-day drag-and-drop */}
                  <div
                    style={{
                      gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                    }}
                    className="absolute inset-0 grid"
                  >
                    {days.map((day) => {
                      const isDropOver = Boolean(draggingPlan && allDayDropKey === day.key);
                      return (
                        <div
                          key={`ad-bg-${day.key}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onSelectDate(day.key);
                            onQuickAdd(day.key);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectDate(day.key);
                              onQuickAdd(day.key);
                            }
                          }}
                          onDragOver={(e) => handleAllDayDragOver(e, day.key)}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null) && allDayDropKey === day.key) {
                              setAllDayDropKey(null);
                            }
                          }}
                          onDrop={(e) => handleAllDayDrop(e, day.key)}
                          aria-label={`Thêm kế hoạch ngày ${day.date.getDate()}/${day.date.getMonth() + 1}`}
                          title={`Thêm kế hoạch ngày ${day.date.getDate()}/${day.date.getMonth() + 1}`}
                          className={`cursor-pointer transition-colors duration-150 hover:bg-white/45 ${
                            scope === "week" ? "border-l border-slate-900/8" : ""
                          } ${isDropOver ? "bg-sky-500/18 ring-2 ring-inset ring-sky-500/70" : ""}`}
                        />
                      );
                    })}
                  </div>

                  {/* Smoothly animated height wrapper for expand/collapse */}
                  <div
                    style={{
                      maxHeight: hasAllDayOverflow
                        ? allDayExpanded
                          ? `${expandedAllDayHeight}px`
                          : `${collapsedAllDayHeight}px`
                        : undefined,
                    }}
                    className="pointer-events-none overflow-hidden transition-[max-height] duration-300 ease-out"
                  >
                    <div
                      style={{
                        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                      }}
                      className="relative grid gap-y-1"
                    >
                      {allDaySegments.map((seg) => {
                        const p = seg.plan;
                        const isDone = p.status === "done";
                        const overdue = isPlanOverdue(p);
                        const cornerClass = `${seg.clippedStart ? "rounded-l-[2px]" : "rounded-l-md"} ${
                          seg.clippedEnd ? "rounded-r-[2px]" : "rounded-r-md"
                        }`;
                        const barClass = isDone
                          ? "bg-slate-400/18 text-slate-600 line-through border-l-[3px] border-l-slate-400"
                          : overdue
                            ? "bg-rose-500/16 text-rose-900 border-l-[3px] border-l-rose-500"
                            : (ALL_DAY_BAR_STYLES[p.priority] ?? ALL_DAY_BAR_STYLES[4]);

                        return (
                          <button
                            key={`ad-seg-${p.id}`}
                            type="button"
                            draggable
                            onDragStart={(e) => handlePlanDragStart(e, p)}
                            onDragEnd={handlePlanDragEnd}
                            onClick={(e) => {
                              e.stopPropagation();
                              onEdit(p);
                            }}
                            title={p.title}
                            style={{
                              gridColumn: `${seg.startCol + 1} / ${seg.endCol + 2}`,
                              gridRow: seg.lane + 1,
                            }}
                            className={`pointer-events-auto mx-1 flex h-[22px] min-w-0 cursor-grab items-center gap-1 px-2 text-left text-[11px] font-medium leading-none transition-all duration-150 hover:-translate-y-px hover:shadow-sm active:cursor-grabbing ${
                              draggingPlan?.id === p.id ? "opacity-45" : ""
                            } ${cornerClass} ${barClass}`}
                          >
                            {isDone && (
                              <span className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                                <Check className="h-2 w-2 stroke-[3]" />
                              </span>
                            )}
                            {isRecurringPlan(p) && (
                              <Repeat className="h-3 w-3 shrink-0 opacity-70" />
                            )}
                            <span className="truncate">{p.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Per-column "+N mục khác" smoothly collapses out when expanded */}
                  {hasAnyHiddenByCol && (
                    <div
                      style={{
                        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                        maxHeight: allDayExpanded ? "0px" : "24px",
                      }}
                      className={`pointer-events-none relative grid overflow-hidden transition-all duration-200 ease-out ${
                        allDayExpanded ? "mt-0 opacity-0" : "mt-1 opacity-100"
                      }`}
                    >
                      {days.map((day, colIdx) => {
                        const count = hiddenCountByCol[colIdx] ?? 0;
                        return (
                          <div key={`ad-more-${day.key}`} className="flex min-w-0 px-1">
                            {count > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAllDayExpanded(true);
                                }}
                                className="pointer-events-auto flex h-[22px] w-full items-center rounded-md px-2 text-left text-[10px] font-semibold leading-none text-slate-600 transition-colors duration-150 hover:bg-slate-900/10 hover:text-slate-950"
                              >
                                +{count} mục khác
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Fixed blurred glass backdrop behind transparent scroll viewport: real blur(28px) + silky scrolling + scrollbar outside card */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className="glass-surface pointer-events-none absolute inset-y-0 left-0 right-0 rounded-[22px] md:right-[18px]"
        />

        <div className="plans-scroll relative z-[1] min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="overflow-hidden rounded-[22px]">
            <div
              ref={scrollRef}
              className={scope === "week" ? "overflow-x-auto overflow-y-hidden" : ""}
            >
              <div className={scope === "week" ? "min-w-[680px] lg:min-w-0" : "w-full"}>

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
                  {/* Hour slots (clickable to quick-add, drop targets to reschedule) */}
                  {HOURS.map((hour) => {
                    const isDropSlot = Boolean(
                      draggingPlan &&
                        slotDropTarget?.dateKey === day.key &&
                        slotDropTarget.hour === hour
                    );
                    const isBottomHalf = isDropSlot && slotDropTarget?.minute === 30;
                    return (
                      <button
                        key={`${day.key}-${hour}`}
                        type="button"
                        onClick={() => {
                          onSelectDate(day.key);
                          onQuickAdd(day.key);
                        }}
                        onDragOver={(e) => handleSlotDragOver(e, day.key, hour)}
                        onDragLeave={(e) => {
                          if (
                            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                            slotDropTarget?.dateKey === day.key &&
                            slotDropTarget.hour === hour
                          ) {
                            setSlotDropTarget(null);
                          }
                        }}
                        onDrop={(e) => handleSlotDrop(e, day.key, hour)}
                        aria-label={`Thêm kế hoạch ngày ${day.date.getDate()}/${day.date.getMonth() + 1} lúc ${formatHourLabel(hour)}`}
                        style={{ top: hour * HOUR_HEIGHT, height: HOUR_HEIGHT }}
                        className="group absolute inset-x-0 border-t border-slate-900/10 text-left transition-colors duration-150 first:border-t-0 hover:bg-white/45"
                      >
                        <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-900/6" />
                        {isDropSlot && (
                          <span
                            className={`pointer-events-none absolute inset-x-0.5 rounded-md border border-sky-500/80 bg-sky-500/20 ${
                              isBottomHalf ? "top-1/2 bottom-0.5" : "top-0.5 bottom-1/2"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}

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
                        draggable
                        onDragStart={(e) => handlePlanDragStart(e, plan)}
                        onDragEnd={handlePlanDragEnd}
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
                        className={`absolute z-[5] flex cursor-grab flex-col overflow-hidden rounded-lg px-2 py-1 text-left shadow-sm transition-all duration-150 hover:z-10 hover:-translate-y-px hover:shadow-md active:cursor-grabbing ${
                          draggingPlan?.id === plan.id ? "opacity-45" : ""
                        } ${
                          isDone
                            ? "border border-slate-400/30 border-l-[3px] border-l-slate-400 bg-slate-400/20 text-slate-600 line-through opacity-75"
                            : overdue
                              ? "border border-rose-500/45 border-l-[3px] border-l-rose-500 bg-rose-500/15 text-rose-900"
                              : `border border-white/60 ${meta.chipClass} ${meta.borderClass}`
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1">
                          {isDone && (
                            <span className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                              <Check className="h-2 w-2 stroke-[3]" />
                            </span>
                          )}
                          {isRecurringPlan(plan) && (
                            <Repeat className="h-3 w-3 shrink-0 opacity-70" />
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
      </div>
      </div>
    </div>
  );
}
