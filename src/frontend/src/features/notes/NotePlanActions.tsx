import { useEffect, useRef, useState } from "react";
import { BadgeCheck, CalendarDays, Check, Loader2 } from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { PlanGroup, PlanItem } from "../../lib/types";

interface NotePlanActionsProps {
  title: string;
  content: string;
  isPinned: boolean;
  disabled?: boolean;
  onError?: (message: string) => void;
}

type ActionKind = "backlog" | "today";

export function NotePlanActions({
  title,
  content,
  isPinned,
  disabled = false,
  onError,
}: NotePlanActionsProps) {
  const [busy, setBusy] = useState<ActionKind | null>(null);
  const [done, setDone] = useState<ActionKind | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function sendToPlan(kind: ActionKind) {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      onError?.("Vui lòng nhập tiêu đề trước khi thêm vào Kế hoạch.");
      return;
    }

    setBusy(kind);
    setDone(null);
    try {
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

      await apiFetch<{ plan: PlanItem }>("/api/plans", {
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
        }),
      });

      setDone(kind);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setDone(null), 2500);
    } catch {
      onError?.("Không thể thêm ghi chú vào Kế hoạch. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={disabled || busy !== null}
        onClick={() => void sendToPlan("backlog")}
        className={`glass-control inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-55 ${
          done === "backlog" ? "text-emerald-700" : "text-slate-800"
        }`}
      >
        {busy === "backlog" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-600" />
        ) : done === "backlog" ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <BadgeCheck className="h-3.5 w-3.5 fill-slate-900 text-white" />
        )}
        <span>
          {done === "backlog" ? "Đã thêm vào kho công việc" : "Thêm vào kho công việc"}
        </span>
      </button>

      <button
        type="button"
        disabled={disabled || busy !== null}
        onClick={() => void sendToPlan("today")}
        className={`glass-control inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-55 ${
          done === "today" ? "text-emerald-700" : "text-slate-800"
        }`}
      >
        {busy === "today" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-600" />
        ) : done === "today" ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <CalendarDays className="h-3.5 w-3.5 text-slate-800" />
        )}
        <span>
          {done === "today" ? "Đã thêm vào lịch hôm nay" : "Thêm vào lịch hôm nay"}
        </span>
      </button>
    </div>
  );
}
