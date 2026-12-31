import { useMemo } from "react";
import { Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  formatDayHeading,
  fromLocalDateKey,
  planOccursOnDateKey,
} from "./dateUtils";
import { PlanCard } from "./PlanCard";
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
      {/* Weekday labels aligned above grid */}
      <div>
        <div className="mb-1.5 grid grid-cols-7 text-center text-xs font-semibold text-slate-800">
          {WEEKDAYS_LONG.map((day, i) => (
            <div key={day} className="py-1">
              <span className="hidden md:inline">{day}</span>
              <span className="md:hidden">{WEEKDAYS_SHORT[i]}</span>
            </div>
          ))}
        </div>

        {/* Continuous 6x7 calendar grid with hairline borders */}
        <div className="glass-surface overflow-hidden rounded-[22px]">
          <div className="grid grid-cols-7">
            {cells.map((cell, idx) => {
              const items = plansByDay.get(cell.key) ?? [];
              const isSelected = cell.key === selectedDateKey;
              const isLastCol = (idx + 1) % 7 === 0;
              const isFirstRow = idx < 7;
              const overflowDesktop = Math.max(0, items.length - 3);
              const overflowMobile = Math.max(0, items.length - 4);

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => onSelectDate(cell.key)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[60px] flex-col items-stretch p-1.5 text-left transition sm:min-h-[96px] sm:p-2 ${
                    !isFirstRow ? "border-t border-slate-900/10" : ""
                  } ${!isLastCol ? "border-r border-slate-900/10" : ""} ${
                    isSelected
                      ? "bg-white/55 ring-1 ring-inset ring-sky-500/60"
                      : cell.inCurrentMonth
                        ? "hover:bg-white/40"
                        : "bg-slate-900/8 text-slate-500 hover:bg-slate-900/12"
                  }`}
                >
                  <div className="flex items-center justify-between">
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

                  {/* Desktop: compact priority chips */}
                  {items.length > 0 && (
                    <div className="mt-1.5 hidden space-y-1 md:block">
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
                ? "Không có lời nhắc trong ngày này"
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
