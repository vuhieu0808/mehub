import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AlertCircle, Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  addDays,
  comparePlans,
  getEventDaySpanInfo,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
} from "./dateUtils";
import { PlanCard } from "./PlanCard";
import { expandPlansForRange } from "./recurrence";

interface PlansTimelineProps {
  year: number;
  monthIndex: number;
  plans: PlanItem[];
  focusBucket: "all" | "overdue" | "today" | "high" | "upcoming" | "done";
  scrollToTodayToken?: number;
  skipInitialScroll?: boolean;
  onToggleDone: (plan: PlanItem) => void;
  onToggleStar: (plan: PlanItem) => void;
  onMoveToDate: (plan: PlanItem, dateKey: string | null) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey?: string) => void;
}

function getRelativeDayLabel(date: Date, todayKey: string, tomorrowKey: string): string {
  const key = toLocalDateKey(date);
  if (key === todayKey) return "Hôm Nay";
  if (key === tomorrowKey) return "Ngày Mai";
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`;
}

interface DragState {
  plan: PlanItem;
  sourceKey: string;
}

export function PlansTimeline({
  year,
  monthIndex,
  plans,
  focusBucket,
  scrollToTodayToken = 0,
  skipInitialScroll = false,
  onToggleDone,
  onToggleStar,
  onMoveToDate,
  onEdit,
  onDelete,
  onQuickAdd,
}: PlansTimelineProps) {
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const todayRowRef = useRef<HTMLDivElement | null>(null);
  const todayKeyRef = toLocalDateKey(new Date());
  const hasAutoScrolledRef = useRef(false);

  // Scroll straight to "Hôm nay" on initial visit / switching into Timeline
  useEffect(() => {
    if (skipInitialScroll) {
      hasAutoScrolledRef.current = true;
      return;
    }
    if (hasAutoScrolledRef.current) return;
    if (focusBucket !== "all") return;
    const el = todayRowRef.current;
    if (!el) return;
    hasAutoScrolledRef.current = true;
    const raf = window.requestAnimationFrame(() => {
      el.scrollIntoView({ block: "start", behavior: "auto" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusBucket, plans.length, skipInitialScroll]);

  // Smooth scroll to "Hôm nay" whenever user clicks the "Hôm nay" button
  useEffect(() => {
    if (scrollToTodayToken === 0) return;
    const raf = window.requestAnimationFrame(() => {
      todayRowRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollToTodayToken]);

  function handleCardDragStart(
    e: DragEvent<HTMLElement>,
    plan: PlanItem,
    sourceKey: string
  ) {
    e.stopPropagation();
    e.dataTransfer.setData("text/plain", plan.id);
    e.dataTransfer.effectAllowed = "move";
    setDragState({ plan, sourceKey });
    setDragOverKey(sourceKey);
  }

  function handleCardDragEnd() {
    setDragState(null);
    setDragOverKey(null);
  }

  function handleRowDragOver(e: DragEvent<HTMLDivElement>, rowKey: string) {
    if (!dragState) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverKey !== rowKey) {
      setDragOverKey(rowKey);
    }
  }

  function handleRowDragLeave(e: DragEvent<HTMLDivElement>, rowKey: string) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverKey === rowKey) {
      setDragOverKey(null);
    }
  }

  function handleRowDrop(e: DragEvent<HTMLDivElement>, rowKey: string) {
    if (!dragState) return;
    e.preventDefault();
    const { plan, sourceKey } = dragState;
    setDragState(null);
    setDragOverKey(null);
    if (rowKey !== sourceKey) {
      onMoveToDate(plan, rowKey);
    }
  }
  const expandedPlans = useMemo(() => {
    const today = new Date();
    const monthStart = toLocalDateKey(new Date(year, monthIndex, 1));
    const monthEnd = toLocalDateKey(new Date(year, monthIndex + 1, 0));
    const recentStart = toLocalDateKey(addDays(today, -7));
    const recentEnd = toLocalDateKey(addDays(today, 30));
    const rangeStart = monthStart < recentStart ? monthStart : recentStart;
    const rangeEnd = monthEnd > recentEnd ? monthEnd : recentEnd;
    return expandPlansForRange(plans, rangeStart, rangeEnd);
  }, [plans, year, monthIndex]);

  const { overdueItems, dayRows } = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDateKey(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowKey = toLocalDateKey(tomorrow);

    const overdue = expandedPlans.filter((p) => isPlanOverdue(p, now)).sort(comparePlans);

    // Render the full month (day 1 .. end of month) so past days and completed items stay visible above "Hôm Nay"
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const startDay = 1;

    const rows: Array<{
      key: string;
      dayNumber: number;
      label: string;
      monthYearLabel: string;
      items: PlanItem[];
    }> = [];

    for (let d = startDay; d <= daysInMonth; d++) {
      const date = new Date(year, monthIndex, d);
      const key = toLocalDateKey(date);
      const items = expandedPlans
        .filter((p) => planOccursOnDateKey(p, key))
        .filter((p) => !(focusBucket === "all" && isPlanOverdue(p, now)))
        .sort(comparePlans);

      rows.push({
        key,
        dayNumber: d,
        label: getRelativeDayLabel(date, todayKey, tomorrowKey),
        monthYearLabel: `tháng ${monthIndex + 1} · ${year}`,
        items,
      });
    }

    return { overdueItems: overdue, dayRows: rows };
  }, [year, monthIndex, expandedPlans, focusBucket]);

  // Focused flat view for sidebar quick buckets (overdue / high / done / upcoming)
  if (focusBucket !== "all" && focusBucket !== "today") {
    const headingMap = {
      overdue: "Quá hạn",
      high: "Quan trọng (P1–P2)",
      upcoming: "Sắp tới",
      done: "Đã hoàn thành",
    };
    return (
      <div className="glass-surface overflow-hidden rounded-[24px]">
        <div className="flex items-center justify-between border-b border-slate-900/10 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">
            {headingMap[focusBucket]} · {expandedPlans.length}
          </h3>
          <button
            type="button"
            onClick={() => onQuickAdd()}
            className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-slate-700 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
          >
            <Plus className="h-3 w-3" />
            <span>Thêm</span>
          </button>
        </div>
        <div className="p-4 sm:p-5">
          {expandedPlans.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Không có lời nhắc</p>
          ) : (
            <div className="space-y-2.5">
              {expandedPlans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  onToggleDone={onToggleDone}
                  onToggleStar={onToggleStar}
                  onMoveToDate={onMoveToDate}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const visibleRows =
    focusBucket === "today"
      ? dayRows.filter((r) => r.key === toLocalDateKey(new Date()))
      : dayRows;

  return (
    <div className="glass-surface overflow-hidden rounded-[24px]">
      {focusBucket === "all" && overdueItems.length > 0 && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/8 px-4 py-4 sm:flex-row sm:gap-6 sm:px-5">
          <div className="flex shrink-0 flex-row items-center justify-between gap-2 sm:w-[118px] sm:flex-col sm:items-start">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Quá hạn</span>
            </div>
            <span className="text-3xl font-bold leading-none text-rose-700">
              {overdueItems.length}
            </span>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            {overdueItems.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                onToggleDone={onToggleDone}
                onToggleStar={onToggleStar}
                onMoveToDate={onMoveToDate}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        </div>
      )}

      <div className="divide-y divide-slate-900/10">
        {visibleRows.map((row) => {
          const isDropTarget = Boolean(
            dragState && dragOverKey === row.key && dragState.sourceKey !== row.key
          );
          const isTodayRow = row.key === todayKeyRef;
          return (
            <div
              key={row.key}
              ref={isTodayRow ? todayRowRef : undefined}
              onDragOver={(e) => handleRowDragOver(e, row.key)}
              onDragLeave={(e) => handleRowDragLeave(e, row.key)}
              onDrop={(e) => handleRowDrop(e, row.key)}
              className={`flex flex-col gap-3 px-4 py-5 transition-colors duration-150 sm:flex-row sm:items-start sm:gap-6 sm:px-5 ${
                isDropTarget ? "bg-sky-500/12 ring-2 ring-inset ring-sky-500/75" : ""
              }`}
            >
              {/* Left date rail */}
              <div className="flex shrink-0 items-center justify-between sm:w-[118px] sm:flex-col sm:items-start sm:justify-start">
                <div>
                  <p className="text-xs font-semibold text-slate-900">{row.label}</p>
                  <p className="mt-0.5 text-4xl font-bold leading-none tracking-tight text-slate-900">
                    {row.dayNumber}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600">{row.monthYearLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickAdd(row.key)}
                  className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md sm:mt-2.5"
                >
                  <Plus className="h-3 w-3" />
                  <span>Thêm</span>
                </button>
              </div>

              {/* Right items list */}
              <div className="min-w-0 flex-1 sm:pt-1">
                {row.items.length === 0 ? (
                  <p className="text-sm text-slate-500">Không có lời nhắc</p>
                ) : (
                  <div className="space-y-2">
                    {row.items.map((plan) => {
                      const span = getEventDaySpanInfo(plan, row.key);
                      return (
                        <PlanCard
                          key={plan.id}
                          plan={plan}
                          daySpanLabel={span ? `Ngày ${span.dayIndex}/${span.totalDays}` : null}
                          draggable
                          isDragging={dragState?.plan.id === plan.id}
                          onDragStart={(e) => handleCardDragStart(e, plan, row.key)}
                          onDragEnd={handleCardDragEnd}
                          onToggleDone={onToggleDone}
                          onToggleStar={onToggleStar}
                          onMoveToDate={onMoveToDate}
                          onEdit={onEdit}
                          onDelete={onDelete}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
