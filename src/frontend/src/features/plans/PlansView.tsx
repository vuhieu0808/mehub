import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ListTodo, Loader2, Plus, Search, X } from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import type { PlanItem, PlanKind } from "../../lib/types";
import { buildMonthGrid, endOfLocalDay, startOfLocalDay, toLocalDateKey } from "./dateUtils";
import { PlanModal, type PlanFormPayload } from "./PlanModal";
import { PlansMonthGrid } from "./PlansMonthGrid";
import { PlansTimeline } from "./PlansTimeline";

type ViewMode = "timeline" | "month";
type QuickFilter = "all" | "active" | "high" | "done";

function mapPlanError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === "NOT_FOUND") return "Không tìm thấy kế hoạch hoặc đã bị xóa.";
    if (err.code === "INVALID_INPUT") return err.message || "Thông tin kế hoạch không hợp lệ.";
    return err.message || fallback;
  }
  return fallback;
}

export function PlansView() {
  const now = new Date();
  const [mode, setMode] = useState<ViewMode>("timeline");
  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex, setMonthIndex] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState(() => toLocalDateKey(now));

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [kindFilter, setKindFilter] = useState<PlanKind | "all">("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [modalDateKey, setModalDateKey] = useState(() => toLocalDateKey(now));
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setActiveQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveQuery(trimmed);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadPlans = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (mode === "timeline") {
          params.set("includeOverdue", "true");
          params.set("includeUnscheduled", "true");
        } else {
          const cells = buildMonthGrid(year, monthIndex);
          params.set("from", startOfLocalDay(cells[0].date).toISOString());
          params.set("to", endOfLocalDay(cells[cells.length - 1].date).toISOString());
        }
        if (kindFilter !== "all") params.set("kind", kindFilter);
        if (quickFilter === "active") params.set("status", "active");
        if (quickFilter === "done") params.set("status", "done");
        if (quickFilter === "high") params.set("priority", "1,2");
        if (tagFilter) params.set("tag", tagFilter);
        if (activeQuery) params.set("q", activeQuery);

        const data = await apiFetch<{ plans: PlanItem[] }>(`/api/plans?${params.toString()}`, {
          signal,
        });
        setPlans(data.plans);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(mapPlanError(err, "Không thể tải danh sách kế hoạch."));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [mode, year, monthIndex, kindFilter, quickFilter, tagFilter, activeQuery]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPlans(controller.signal);
    return () => controller.abort();
  }, [loadPlans]);

  // Keep union of all tags seen in this session so picking a tag filter does not hide other tags
  useEffect(() => {
    if (plans.length === 0) return;
    setKnownTags((prev) => {
      const set = new Set(prev);
      let changed = false;
      for (const p of plans) {
        for (const t of p.tags) {
          if (!set.has(t)) {
            set.add(t);
            changed = true;
          }
        }
      }
      return changed ? Array.from(set).sort() : prev;
    });
  }, [plans]);

  function openCreateModal(dateKey?: string) {
    setEditingPlan(null);
    setModalError(null);
    setModalDateKey(dateKey ?? selectedDateKey);
    setModalOpen(true);
  }

  function openEditModal(plan: PlanItem) {
    setEditingPlan(plan);
    setModalError(null);
    setModalDateKey(selectedDateKey);
    setModalOpen(true);
  }

  async function handleSave(payload: PlanFormPayload) {
    setSaving(true);
    setModalError(null);
    try {
      if (editingPlan) {
        const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${editingPlan.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setPlans((prev) => prev.map((p) => (p.id === res.plan.id ? res.plan : p)));
      } else {
        await apiFetch<{ plan: PlanItem }>("/api/plans", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        await loadPlans();
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(mapPlanError(err, "Không thể lưu kế hoạch."));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleDone(plan: PlanItem) {
    const nextStatus = plan.status === "done" ? "todo" : "done";
    const previous = plans;
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? { ...p, status: nextStatus } : p)));
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setPlans((prev) => prev.map((p) => (p.id === res.plan.id ? res.plan : p)));
    } catch (err) {
      setPlans(previous);
      setError(mapPlanError(err, "Không thể cập nhật trạng thái."));
    }
  }

  async function handleDelete(plan: PlanItem) {
    const previous = plans;
    setPlans((prev) => prev.filter((p) => p.id !== plan.id));
    try {
      await apiFetch<void>(`/api/plans/${plan.id}`, { method: "DELETE" });
    } catch (err) {
      setPlans(previous);
      setError(mapPlanError(err, "Không thể xóa kế hoạch."));
    }
  }

  function handlePrevMonth() {
    if (monthIndex === 0) {
      setYear((y) => y - 1);
      setMonthIndex(11);
    } else {
      setMonthIndex((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (monthIndex === 11) {
      setYear((y) => y + 1);
      setMonthIndex(0);
    } else {
      setMonthIndex((m) => m + 1);
    }
  }

  function handleJumpToday() {
    const t = new Date();
    setYear(t.getFullYear());
    setMonthIndex(t.getMonth());
    setSelectedDateKey(toLocalDateKey(t));
  }

  function clearFilters() {
    setQuery("");
    setActiveQuery("");
    setQuickFilter("all");
    setKindFilter("all");
    setTagFilter(null);
  }

  const hasFilters = Boolean(
    query.trim() || quickFilter !== "all" || kindFilter !== "all" || tagFilter
  );

  return (
    <div className="space-y-4">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="glass-chrome inline-flex items-center gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => setMode("timeline")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "timeline" ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
            }`}
          >
            <ListTodo className="h-3.5 w-3.5" />
            <span>Dòng thời gian</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("month")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "month" ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>Lịch tháng</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>Thêm</span>
        </button>
      </div>

      {/* Search & quick filter row */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm kế hoạch theo tiêu đề hoặc mô tả…"
            className="glass-control w-full rounded-full py-2 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-500 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveQuery("");
              }}
              aria-label="Xóa từ khóa"
              className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-500 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ["all", "Tất cả"],
              ["active", "Cần làm"],
              ["high", "P1–P2"],
              ["done", "Đã xong"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setQuickFilter(key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                quickFilter === key ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="mx-1 h-4 w-px shrink-0 bg-slate-400/30" />

          {(
            [
              ["all", "Mọi loại"],
              ["task", "Công việc"],
              ["event", "Sự kiện"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setKindFilter(key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                kindFilter === key ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              {label}
            </button>
          ))}

          {knownTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                tagFilter === tag ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/25 bg-rose-500/12 px-4 py-2.5 text-xs font-medium text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadPlans()}
            className="rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-white"
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass-surface flex items-center justify-center gap-2 rounded-[28px] py-12 text-sm text-slate-700">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Đang tải kế hoạch…</span>
        </div>
      ) : plans.length === 0 && hasFilters ? (
        <div className="glass-surface flex flex-col items-center gap-3 rounded-[28px] py-12 text-center">
          <p className="text-sm text-slate-700">Không có kế hoạch nào khớp bộ lọc hiện tại.</p>
          <button
            type="button"
            onClick={clearFilters}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-800"
          >
            Xóa bộ lọc
          </button>
        </div>
      ) : mode === "timeline" ? (
        <PlansTimeline
          plans={plans}
          onToggleDone={(p) => void handleToggleDone(p)}
          onEdit={openEditModal}
          onDelete={(p) => void handleDelete(p)}
          onQuickAdd={openCreateModal}
        />
      ) : (
        <PlansMonthGrid
          year={year}
          monthIndex={monthIndex}
          selectedDateKey={selectedDateKey}
          plans={plans}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onJumpToday={handleJumpToday}
          onSelectDate={setSelectedDateKey}
          onToggleDone={(p) => void handleToggleDone(p)}
          onEdit={openEditModal}
          onDelete={(p) => void handleDelete(p)}
          onQuickAdd={openCreateModal}
        />
      )}

      <PlanModal
        open={modalOpen}
        initialPlan={editingPlan}
        defaultDateKey={modalDateKey}
        saving={saving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
      />
    </div>
  );
}
