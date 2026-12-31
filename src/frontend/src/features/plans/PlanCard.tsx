import { AlertCircle, CalendarClock, Check, Clock, Pencil, Trash2 } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import { formatPlanWhen, isPlanOverdue } from "./dateUtils";
import { PRIORITY_META } from "./priority";

interface PlanCardProps {
  plan: PlanItem;
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  compact?: boolean;
}

export function PlanCard({
  plan,
  onToggleDone,
  onEdit,
  onDelete,
  compact = false,
}: PlanCardProps) {
  const meta = PRIORITY_META[plan.priority];
  const isDone = plan.status === "done";
  const overdue = isPlanOverdue(plan);
  const whenLabel = formatPlanWhen(plan);

  return (
    <article
      className={`glass-surface group flex items-start gap-3 rounded-2xl transition ${
        compact ? "px-3 py-2" : "px-3.5 py-3"
      } ${meta.borderClass} ${isDone ? "opacity-55" : ""}`}
    >
      {plan.kind === "task" ? (
        <button
          type="button"
          onClick={() => onToggleDone(plan)}
          aria-label={
            isDone ? `Đánh dấu chưa xong: ${plan.title}` : `Đánh dấu hoàn thành: ${plan.title}`
          }
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
            isDone
              ? "border-emerald-500 bg-emerald-500 text-white"
              : `${meta.ringClass} bg-white/55 hover:bg-white/85`
          }`}
        >
          {isDone && <Check className="h-3 w-3 stroke-[3]" />}
        </button>
      ) : (
        <div
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${meta.badgeClass}`}
          title="Sự kiện"
        >
          <Clock className="h-3 w-3" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3
            className={`text-sm font-semibold ${
              isDone ? "line-through text-slate-600" : "text-slate-900"
            }`}
          >
            {plan.title}
          </h3>
          <span
            className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${meta.badgeClass}`}
          >
            {meta.code}
          </span>
          {overdue && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-rose-700">
              <AlertCircle className="h-2.5 w-2.5" />
              Quá hạn
            </span>
          )}
          {plan.status === "in_progress" && !isDone && (
            <span className="inline-flex items-center rounded-full border border-sky-500/25 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-800">
              Đang làm
            </span>
          )}
        </div>

        {!compact && plan.description && (
          <p className="mt-1 line-clamp-2 text-xs text-slate-600">{plan.description}</p>
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
          {whenLabel && (
            <span
              className={`inline-flex items-center gap-1 ${
                overdue ? "font-medium text-rose-700" : ""
              }`}
            >
              <CalendarClock className="h-3 w-3" />
              {whenLabel}
            </span>
          )}
          {plan.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-white/60 bg-white/45 px-2 py-0.5 text-[10px] font-medium text-slate-700"
            >
              #{tag}
            </span>
          ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 opacity-85 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
        <button
          type="button"
          onClick={() => onEdit(plan)}
          aria-label={`Sửa ${plan.title}`}
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:text-sky-700"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(plan)}
          aria-label={`Xóa ${plan.title}`}
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:text-rose-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}
