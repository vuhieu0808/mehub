import { useEffect, useState } from "react";
import { BadgeCheck, CalendarDays, Check, Loader2, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { PlanGroup, PlanItem } from "../../lib/types";

interface NotePlanActionsProps {
  noteId: string;
  title: string;
  content: string;
  isPinned: boolean;
  disabled?: boolean;
  onError?: (message: string) => void;
}

type ActionKind = "backlog" | "today";

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function NotePlanActions({
  noteId,
  title,
  content,
  isPinned,
  disabled = false,
  onError,
}: NotePlanActionsProps) {
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [backlogPlan, setBacklogPlan] = useState<PlanItem | null>(null);
  const [todayPlan, setTodayPlan] = useState<PlanItem | null>(null);
  const [busy, setBusy] = useState<ActionKind | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingLinks(true);
    setBacklogPlan(null);
    setTodayPlan(null);

    apiFetch<{ plans: PlanItem[] }>(
      `/api/plans?itemId=${encodeURIComponent(noteId)}&includeUnscheduled=true&includeOverdue=true`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const now = new Date();
        const foundBacklog =
          res.plans.find((p) => p.kind === "task" && !p.dueAt) ?? null;
        const foundToday =
          res.plans.find(
            (p) =>
              p.kind === "task" &&
              Boolean(p.dueAt) &&
              isSameLocalDay(new Date(p.dueAt!), now)
          ) ?? null;
        setBacklogPlan(foundBacklog);
        setTodayPlan(foundToday);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLinks(false);
      });

    return () => controller.abort();
  }, [noteId]);

  async function togglePlan(kind: ActionKind) {
    const existing = kind === "backlog" ? backlogPlan : todayPlan;
    setBusy(kind);

    try {
      if (existing) {
        await apiFetch<void>(`/api/plans/${existing.id}`, { method: "DELETE" });
        if (kind === "backlog") setBacklogPlan(null);
        else setTodayPlan(null);
        return;
      }

      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
        onError?.("Vui lòng nhập tiêu đề trước khi thêm vào Kế hoạch.");
        return;
      }

      let tags: string[] = [];
      if (kind === "backlog") {
        try {
          const groupRes = await apiFetch<{ groups: PlanGroup[] }>("/api/plan-groups");
          const targetGroup =
            groupRes.groups.find((g) => g.name === "Cần làm") ?? groupRes.groups[0];
          if (targetGroup) tags = [targetGroup.name];
        } catch {
          // Leave untagged so PlansSidebar still places it in the default group
        }
      }

      const now = new Date();
      const todayIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        9,
        0,
        0,
        0
      ).toISOString();

      const res = await apiFetch<{ plan: PlanItem }>("/api/plans", {
        method: "POST",
        body: JSON.stringify({
          kind: "task",
          title: trimmedTitle.slice(0, 200),
          description: content.trim() ? content.trim().slice(0, 4000) : null,
          priority: isPinned ? 2 : 3,
          status: "todo",
          allDay: true,
          dueAt: kind === "today" ? todayIso : null,
          tags,
          itemId: noteId,
        }),
      });

      if (kind === "backlog") setBacklogPlan(res.plan);
      else setTodayPlan(res.plan);
    } catch {
      onError?.(
        existing
          ? "Không thể xóa mục khỏi Kế hoạch. Vui lòng thử lại."
          : "Không thể thêm ghi chú vào Kế hoạch. Vui lòng thử lại."
      );
    } finally {
      setBusy(null);
    }
  }

  const isDisabled = disabled || loadingLinks || busy !== null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={isDisabled}
        onClick={() => void togglePlan("backlog")}
        title={
          backlogPlan
            ? "Bấm để xóa khỏi kho công việc"
            : "Thêm ghi chú vào kho công việc"
        }
        aria-pressed={Boolean(backlogPlan)}
        className={`group/act inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-55 ${
          backlogPlan
            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-800 hover:bg-rose-500/15 hover:text-rose-700"
            : "glass-control border-white/75 text-slate-800"
        }`}
      >
        {busy === "backlog" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : backlogPlan ? (
          <>
            <Check className="h-3.5 w-3.5 group-hover/act:hidden" />
            <X className="hidden h-3.5 w-3.5 group-hover/act:inline" />
          </>
        ) : (
          <BadgeCheck className="h-3.5 w-3.5 fill-slate-900 text-white" />
        )}
        <span>
          {backlogPlan ? (
            <>
              <span className="group-hover/act:hidden">Đã thêm kho công việc</span>
              <span className="hidden group-hover/act:inline">Xóa khỏi kho công việc</span>
            </>
          ) : (
            "Thêm vào kho công việc"
          )}
        </span>
      </button>

      <button
        type="button"
        disabled={isDisabled}
        onClick={() => void togglePlan("today")}
        title={
          todayPlan
            ? "Bấm để xóa khỏi lịch hôm nay"
            : "Thêm ghi chú vào lịch hôm nay"
        }
        aria-pressed={Boolean(todayPlan)}
        className={`group/act inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-55 ${
          todayPlan
            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-800 hover:bg-rose-500/15 hover:text-rose-700"
            : "glass-control border-white/75 text-slate-800"
        }`}
      >
        {busy === "today" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : todayPlan ? (
          <>
            <Check className="h-3.5 w-3.5 group-hover/act:hidden" />
            <X className="hidden h-3.5 w-3.5 group-hover/act:inline" />
          </>
        ) : (
          <CalendarDays className="h-3.5 w-3.5 text-slate-800" />
        )}
        <span>
          {todayPlan ? (
            <>
              <span className="group-hover/act:hidden">Đã thêm lịch hôm nay</span>
              <span className="hidden group-hover/act:inline">Xóa khỏi lịch hôm nay</span>
            </>
          ) : (
            "Thêm vào lịch hôm nay"
          )}
        </span>
      </button>
    </div>
  );
}
