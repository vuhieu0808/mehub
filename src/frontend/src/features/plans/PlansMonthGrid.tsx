import { useMemo } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  formatDayHeading,
  formatMonthTitle,
  fromLocalDateKey,
  planOccursOnDateKey,
} from "./dateUtils";
import { PlanCard } from "./PlanCard";
import { PRIORITY_META } from "./priority";

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface PlansMonthGridProps {
  year: number;
  monthIndex: number;
  selectedDateKey: string;
  plans: PlanItem[];
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDate: (dateKey: string) => void;
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey: string) => void;
}

export function PlansMonthGrid({
  year,
  monthIndex,
  selectedDateKey,
  plans,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDate,
  onToggleDone,
  onEdit,
  onDelete,
  onQuickAdd,
}: PlansMonthGridProps) {
  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);

  const plansByDay = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const cell of cells) {
      const items = plans.filter((p) => planOccursOnDateKey(p, cell.key)).sort(comparePlans);
      if (items.length > 0) map.set(cell.key, items);
    }
    return map;
  }, [cells, plans]);

  const selectedItems = plansByDay.get(selectedDateKey) ?? [];

  return (
    <div className="space-y-4">
      <div className="glass-surface rounded-[28px] p-3 sm:p-4">
        {/* Month navigation header */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrevMonth}
              aria-label="Tháng trước"
              className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="min-w-[128px] text-center text-sm font-semibold text-slate-900 sm:text-base">
              {formatMonthTitle(year, monthIndex)}
            </h2>
            <button
              type="button"
              onClick={onNextMonth}
              aria-label="Tháng sau"
              className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onJumpToday}
            className="glass-control rounded-full px-3 py-1.5 text-xs font-semibold text-sky-800"
          >
            Hôm nay
          </button>
        </div>

        {/* Weekday headers */}
        <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-600">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        {/* 6x7 day grid */}
        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell) => {
            const items = plansByDay.get(cell.key) ?? [];
            const isSelected = cell.key === selectedDateKey;
            const overflowDesktop = Math.max(0, items.length - 3);
            const overflowMobile = Math.max(0, items.length - 4);

            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => onSelectDate(cell.key)}
                aria-pressed={isSelected}
                className={`flex min-h-[54px] flex-col items-stretch rounded-2xl border p-1.5 text-left transition sm:min-h-[86px] sm:p-2 ${
                  isSelected
                    ? "border-sky-500/70 bg-white/75 shadow-[0_4px_14px_-4px_rgba(2,132,199,0.3)]"
                    : cell.inCurrentMonth
                      ? "border-white/50 bg-white/35 hover:bg-white/55"
                      : "border-transparent bg-white/15 opacity-50 hover:opacity-75"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${
                      cell.isToday
                        ? "bg-sky-500 text-white"
                        : "text-slate-800"
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                </div>

                {/* Mobile: compact priority dots */}
                {items.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 sm:hidden">
                    {items.slice(0, 4).map((p) => (
                      <span
                        key={p.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          p.status === "done" ? "bg-emerald-400/70" : PRIORITY_META[p.priority].dotClass
                        }`}
                      />
                    ))}
                    {overflowMobile > 0 && (
                      <span className="text-[9px] font-semibold text-slate-600">+{overflowMobile}</span>
                    )}
                  </div>
                )}

                {/* Desktop: up to 3 compact priority chips */}
                {items.length > 0 && (
                  <div className="mt-1 hidden space-y-0.5 sm:block">
                    {items.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className={`truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight ${
                          p.status === "done"
                            ? "bg-slate-400/15 text-slate-500 line-through"
                            : PRIORITY_META[p.priority].chipClass
                        }`}
                      >
                        {p.title}
                      </div>
                    ))}
                    {overflowDesktop > 0 && (
                      <div className="px-1 text-[10px] font-semibold text-slate-600">
                        +{overflowDesktop} nữa
                      </div>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected day detail panel */}
      <section className="glass-surface rounded-[24px] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {formatDayHeading(fromLocalDateKey(selectedDateKey))}
            </h3>
            <p className="text-xs text-slate-600">
              {selectedItems.length === 0
                ? "Không có kế hoạch trong ngày này"
                : `${selectedItems.length} mục (sắp xếp theo mức ưu tiên)`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onQuickAdd(selectedDateKey)}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm vào ngày này</span>
          </button>
        </div>

        {selectedItems.length > 0 && (
          <div className="space-y-2">
            {selectedItems.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                onToggleDone={onToggleDone}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
