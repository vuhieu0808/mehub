import { useMemo } from "react";
import { Plus } from "lucide-react";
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

  const plansByDay = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const cell of cells) {
      const items = plans.filter((p) => planOccursOnDateKey(p, cell.key)).sort(comparePlans);
      if (items.length > 0) map.set(cell.key, items);
    }
    return map;
  }, [cells, plans]);

  return (
    <div>
      {/* Weekday labels aligned above grid */}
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
                className={`group/cell flex min-h-[64px] cursor-pointer flex-col items-stretch p-1.5 text-left transition sm:min-h-[104px] sm:p-2 ${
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
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-900/15 bg-white/60 text-slate-700 opacity-70 transition hover:bg-white hover:text-slate-900 md:opacity-0 md:group-hover/cell:opacity-100 md:group-focus-within/cell:opacity-100"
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

                {/* Desktop: compact priority chips (click to edit) */}
                {items.length > 0 && (
                  <div className="mt-1.5 hidden space-y-1 md:block">
                    {items.slice(0, 3).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(p);
                        }}
                        className={`block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[10px] font-medium leading-tight transition hover:brightness-95 ${
                          p.status === "done"
                            ? "bg-slate-400/15 text-slate-500 line-through"
                            : PRIORITY_META[p.priority].chipClass
                        }`}
                      >
                        {p.title}
                      </button>
                    ))}
                    {overflowDesktop > 0 && (
                      <div className="px-1 text-[10px] font-semibold text-slate-600">
                        +{overflowDesktop} nữa
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
