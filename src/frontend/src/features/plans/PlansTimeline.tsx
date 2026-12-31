import { useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import { groupPlansForTimeline } from "./dateUtils";
import { PlanCard } from "./PlanCard";

interface PlansTimelineProps {
  plans: PlanItem[];
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey?: string) => void;
}

export function PlansTimeline({
  plans,
  onToggleDone,
  onEdit,
  onDelete,
  onQuickAdd,
}: PlansTimelineProps) {
  const [unscheduledOpen, setUnscheduledOpen] = useState(true);
  const [pastOpen, setPastOpen] = useState(false);
  const groups = groupPlansForTimeline(plans);

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const isToday = group.tone === "today";
        const isOverdue = group.tone === "overdue";
        const isUnscheduled = group.tone === "unscheduled";
        const isPast = group.tone === "past";
        const isCollapsible = isUnscheduled || isPast;
        const isOpen = isUnscheduled ? unscheduledOpen : isPast ? pastOpen : true;

        const p1Count = group.items.filter((i) => i.priority === 1 && i.status !== "done").length;
        const eventCount = group.items.filter((i) => i.kind === "event").length;
        const taskItems = group.items.filter((i) => i.kind === "task");
        const taskDone = taskItems.filter((i) => i.status === "done").length;

        function handleToggleGroup() {
          if (isUnscheduled) {
            setUnscheduledOpen((prev) => !prev);
          } else if (isPast) {
            setPastOpen((prev) => !prev);
          }
        }

        return (
          <section
            key={group.id}
            className={`rounded-[24px] p-3.5 ${
              isOverdue
                ? "border border-rose-500/25 bg-rose-500/8"
                : isPast
                  ? "glass-surface bg-white/30"
                  : "glass-surface"
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 ${
                isOpen ? "mb-2.5" : ""
              } ${isPast ? "opacity-85" : ""}`}
            >
              <div className="flex items-center gap-2">
                {isCollapsible ? (
                  <button
                    type="button"
                    onClick={handleToggleGroup}
                    aria-expanded={isOpen}
                    className={`inline-flex items-center gap-1 text-sm font-semibold ${
                      isPast ? "text-slate-700" : "text-slate-900"
                    }`}
                  >
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-600" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-600" />
                    )}
                    <span>{group.label}</span>
                  </button>
                ) : (
                  <h2
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                      isOverdue ? "text-rose-700" : "text-slate-900"
                    }`}
                  >
                    {isOverdue && <AlertCircle className="h-4 w-4" />}
                    <span>{group.label}</span>
                  </h2>
                )}

                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    isPast
                      ? "bg-white/45 text-slate-600"
                      : "bg-white/55 text-slate-700"
                  }`}
                >
                  {group.items.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                {isToday && (
                  <>
                    {p1Count > 0 && (
                      <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700">
                        {p1Count} P1
                      </span>
                    )}
                    {eventCount > 0 && <span>{eventCount} sự kiện</span>}
                    {taskItems.length > 0 && (
                      <span>
                        {taskDone}/{taskItems.length} xong
                      </span>
                    )}
                  </>
                )}
                {group.dateKey && (
                  <button
                    type="button"
                    onClick={() => onQuickAdd(group.dateKey)}
                    className="glass-control inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-sky-700"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm</span>
                  </button>
                )}
              </div>
            </div>

            {!isOpen ? null : group.items.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/60 bg-white/25 px-3 py-4 text-center text-xs text-slate-600">
                Hôm nay chưa có kế hoạch nào.
              </p>
            ) : (
              <div className="space-y-2">
                {group.items.map((plan) => (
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
        );
      })}
    </div>
  );
}
