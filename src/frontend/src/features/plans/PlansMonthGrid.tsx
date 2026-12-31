import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { usePresenceValue } from "../../components/Motion";
import type { PlanItem } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  planOccursOnDateKey,
} from "./dateUtils";
import { PRIORITY_META } from "./priority";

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
  onEdit: (plan: PlanItem) => void;
  onQuickAdd: (dateKey: string) => void;
}

interface OverflowPopoverState {
  date: Date;
  items: PlanItem[];
  top: number;
  left: number;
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
  onEdit,
  onQuickAdd,
}: PlansMonthGridProps) {
  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);
  const [overflow, setOverflow] = useState<OverflowPopoverState | null>(null);
  const { value: renderedOverflow, isExiting: overflowExiting } = usePresenceValue(overflow, 180);
  const popRef = useRef<HTMLDivElement | null>(null);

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

  const plansByDay = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const cell of cells) {
      const items = plans.filter((p) => planOccursOnDateKey(p, cell.key)).sort(comparePlans);
      if (items.length > 0) map.set(cell.key, items);
    }
    return map;
  }, [cells, plans]);

  function openOverflow(
    e: React.MouseEvent<HTMLElement>,
    date: Date,
    items: PlanItem[]
  ) {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popW = 280;
    const popH = 260;
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popW - 12);
    const top =
      rect.bottom + 8 + popH <= window.innerHeight
        ? rect.bottom + 8
        : Math.max(12, rect.top - popH - 8);
    setOverflow({ date, items, top, left });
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
        <div className="grid h-full grid-cols-7 grid-rows-6">
          {cells.map((cell, idx) => {
            const items = plansByDay.get(cell.key) ?? [];
            const isSelected = cell.key === selectedDateKey;
            const isLastCol = (idx + 1) % 7 === 0;
            const isFirstRow = idx < 7;
            const overflowDesktop = Math.max(0, items.length - 2);
            const overflowMobile = Math.max(0, items.length - 4);

            return (
              <div
                key={cell.key}
                role="button"
                tabIndex={0}
                onClick={() => onSelectDate(cell.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectDate(cell.key);
                  }
                }}
                aria-pressed={isSelected}
                className={`group/cell flex min-h-[60px] cursor-pointer flex-col items-stretch p-1.5 text-left transition sm:min-h-[82px] sm:p-2 lg:min-h-0 ${
                  !isFirstRow ? "border-t border-slate-900/10" : ""
                } ${!isLastCol ? "border-r border-slate-900/10" : ""} ${
                  isSelected
                    ? "bg-white/55 ring-1 ring-inset ring-sky-500/60"
                    : cell.inCurrentMonth
                      ? "hover:bg-white/40"
                      : "bg-slate-900/8 text-slate-500 hover:bg-slate-900/12"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold ${
                      cell.isToday
                        ? "bg-slate-900 text-white"
                        : cell.inCurrentMonth
                          ? "text-slate-900"
                          : "text-slate-500"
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
                    className="flex h-5 w-5 shrink-0 translate-y-1 items-center justify-center rounded-full border border-slate-900/15 bg-white/60 text-slate-700 opacity-70 transition-all duration-200 hover:bg-white hover:text-slate-900 md:opacity-0 md:group-hover/cell:translate-y-0 md:group-hover/cell:opacity-100 md:group-focus-within/cell:opacity-100"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                {/* Mobile: priority dots */}
                {items.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 md:hidden">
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

                {/* Desktop: up to 2 compact priority chips + "+N mục khác" popover trigger */}
                {items.length > 0 && (
                  <div className="mt-1.5 hidden space-y-1 md:block">
                    {items.slice(0, 2).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(p);
                        }}
                        className={`block w-full truncate rounded-full px-2 py-0.5 text-left text-[11px] font-medium leading-tight transition hover:brightness-95 ${
                          p.status === "done"
                            ? "bg-slate-400/20 text-slate-600 line-through"
                            : PRIORITY_META[p.priority].chipClass
                        }`}
                      >
                        {p.title}
                      </button>
                    ))}
                    {overflowDesktop > 0 && (
                      <button
                        type="button"
                        onClick={(e) => openOverflow(e, cell.date, items)}
                        onMouseEnter={(e) => openOverflow(e, cell.date, items)}
                        className="px-1 text-left text-[11px] font-semibold text-slate-700 transition hover:text-slate-900 hover:underline"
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
            onMouseLeave={() => setOverflow(null)}
            className={`glass-surface fixed z-50 w-[280px] rounded-[22px] p-4 shadow-2xl ${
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
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setOverflow(null);
                      onEdit(p);
                    }}
                    className={`flex w-full items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs font-medium transition hover:brightness-95 ${
                      isDone
                        ? "bg-slate-400/20 text-slate-600 line-through"
                        : PRIORITY_META[p.priority].chipClass
                    }`}
                  >
                    {isDone && (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                    <span className="truncate">{p.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
