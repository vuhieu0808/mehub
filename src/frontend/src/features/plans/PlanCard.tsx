import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  History,
  Repeat,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import { usePresenceValue } from "../../components/Motion";
import type { PlanItem } from "../../lib/types";
import {
  addDays,
  formatPlanWhen,
  fromLocalDateKey,
  isPlanOverdue,
  toLocalDateKey,
} from "./dateUtils";
import { GlassDatePicker } from "./GlassPickers";
import { PRIORITY_META } from "./priority";
import { isRecurringPlan } from "./recurrence";

interface PlanCardProps {
  plan: PlanItem;
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onToggleStar?: (plan: PlanItem) => void;
  onMoveToDate?: (plan: PlanItem, dateKey: string | null) => void;
  daySpanLabel?: string | null;
  draggable?: boolean;
  isDragging?: boolean;
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
  onDragEnd?: (e: DragEvent<HTMLElement>) => void;
}

export function PlanCard({
  plan,
  onToggleDone,
  onEdit,
  onDelete,
  onToggleStar,
  onMoveToDate,
  daySpanLabel = null,
  draggable = false,
  isDragging = false,
  onDragStart,
  onDragEnd,
}: PlanCardProps) {
  const meta = PRIORITY_META[plan.priority];
  const isDone = plan.status === "done";
  const isStarred = plan.priority === 1 || plan.priority === 2;
  const overdue = isPlanOverdue(plan);
  const whenLabel = formatPlanWhen(plan);

  const [menuPos, setMenuPos] = useState<{ top: number; left: number; pickingDate: boolean } | null>(
    null
  );
  const { value: renderedMenu, isExiting: menuExiting } = usePresenceValue(menuPos, 180);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  function cancelCloseMenu() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function scheduleCloseMenu() {
    cancelCloseMenu();
    closeTimerRef.current = window.setTimeout(() => {
      setMenuPos(null);
      closeTimerRef.current = null;
    }, 180);
  }

  useEffect(() => {
    if (!menuPos) return;
    function onOutside(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuPos(null);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuPos(null);
    }
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [menuPos]);

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const tomorrowKey = toLocalDateKey(addDays(today, 1));

  function openMenu(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    cancelCloseMenu();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 236;
    const estHeight = 250;
    const left = Math.min(
      Math.max(12, rect.right - menuWidth),
      window.innerWidth - menuWidth - 12
    );
    const top =
      rect.bottom + 8 + estHeight <= window.innerHeight
        ? rect.bottom + 8
        : Math.max(12, rect.top - estHeight - 8);
    setMenuPos({ top, left, pickingDate: false });
  }

  return (
    <>
      <article
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={() => onEdit(plan)}
        className={`group flex items-start gap-3 rounded-2xl border px-3.5 py-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.08)] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
          draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
        } ${
          overdue
            ? "border-rose-500/35 border-l-[3px] border-l-rose-500 bg-rose-500/8"
            : `border-white/75 bg-white/70 ${meta.borderClass}`
        } ${isDragging ? "opacity-45" : isDone ? "opacity-55" : ""}`}
      >
        {plan.kind === "task" ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleDone(plan);
            }}
            aria-label={isDone ? `Đánh dấu chưa xong: ${plan.title}` : `Đánh dấu hoàn thành: ${plan.title}`}
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-150 hover:scale-110 hover:shadow-sm ${
              isDone
                ? "border-emerald-700 bg-emerald-700 text-white"
                : overdue
                  ? "border-rose-500 bg-white/55 text-rose-600"
                  : `${meta.ringClass} bg-white/55`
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
            {isRecurringPlan(plan) && (
              <Repeat className="h-3 w-3 shrink-0 opacity-70" aria-label="Lặp lại" />
            )}
            <span
              className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                overdue
                  ? "border-rose-500/30 bg-rose-500/15 text-rose-700"
                  : meta.badgeClass
              }`}
            >
              {meta.code}
            </span>
            {daySpanLabel && (
              <span className="inline-flex items-center rounded-full border border-indigo-500/25 bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-indigo-800">
                {daySpanLabel}
              </span>
            )}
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

          {plan.description && (
            <p className="mt-1 line-clamp-2 text-xs text-slate-600">{plan.description}</p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
            {whenLabel && (
              <span className={`inline-flex items-center gap-1 ${overdue ? "font-medium text-rose-700" : ""}`}>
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

        {/* Unified Star + Arrow action buttons matching Reminder sidebar */}
        {!isDone && (
          <div className="flex shrink-0 items-center gap-0.5 self-center">
            {onToggleStar && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStar(plan);
                }}
                aria-label={isStarred ? `Bỏ quan trọng: ${plan.title}` : `Đánh dấu quan trọng: ${plan.title}`}
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:shadow-sm"
              >
                <Star
                  className={`h-4 w-4 ${isStarred ? "fill-amber-400 text-amber-500" : ""}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={openMenu}
              onMouseEnter={openMenu}
              onMouseLeave={scheduleCloseMenu}
              aria-label={`Tùy chọn cho ${plan.title}`}
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition-all duration-150 hover:scale-110 hover:shadow-sm"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </article>

      {renderedMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: renderedMenu.top, left: renderedMenu.left }}
            onMouseEnter={cancelCloseMenu}
            onMouseLeave={scheduleCloseMenu}
            className={`glass-popover fixed z-[60] w-[236px] rounded-2xl p-1.5 ${
              menuExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
          {renderedMenu.pickingDate ? (
            <div className="p-1">
              <div className="mb-1 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-800">Chọn ngày</span>
                <button
                  type="button"
                  onClick={() => setMenuPos((prev) => (prev ? { ...prev, pickingDate: false } : null))}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Quay lại
                </button>
              </div>
              <GlassDatePicker
                value={
                  plan.dueAt
                    ? toLocalDateKey(new Date(plan.dueAt))
                    : plan.startAt
                      ? toLocalDateKey(new Date(plan.startAt))
                      : todayKey
                }
                onChange={(key) => {
                  const chosen = fromLocalDateKey(key);
                  if (!Number.isNaN(chosen.getTime()) && onMoveToDate) {
                    onMoveToDate(plan, key);
                  }
                  setMenuPos(null);
                }}
              />
            </div>
          ) : (
            <div className="space-y-0.5 text-xs font-medium text-slate-800">
              {onMoveToDate && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onMoveToDate(plan, todayKey);
                      setMenuPos(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                  >
                    <ArrowRight className="h-4 w-4 text-slate-600" />
                    <span>Chuyển sang hôm nay</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onMoveToDate(plan, tomorrowKey);
                      setMenuPos(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                  >
                    <History className="h-4 w-4 text-slate-600" />
                    <span>Chuyển sang ngày mai</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setMenuPos((prev) => (prev ? { ...prev, pickingDate: true } : null))
                    }
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                  >
                    <Calendar className="h-4 w-4 text-slate-600" />
                    <span>Chuyển sang ngày khác</span>
                  </button>

                  {plan.kind === "task" && (
                    <button
                      type="button"
                      onClick={() => {
                        onMoveToDate(plan, null);
                        setMenuPos(null);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                    >
                      <Undo2 className="h-4 w-4 text-slate-600" />
                      <span>Chuyển về kho công việc</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-900/10" />
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  onDelete(plan);
                  setMenuPos(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-semibold text-rose-600 transition-all duration-150 hover:translate-x-0.5 hover:bg-rose-500/15"
              >
                <Trash2 className="h-4 w-4" />
                <span>Xoá lời nhắc</span>
              </button>
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
