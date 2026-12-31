import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import type { PlanItem, PlanKind } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  formatMonthTitle,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
} from "./dateUtils";
import { PlanModal, type PlanFormPayload } from "./PlanModal";
import { PlansMonthGrid } from "./PlansMonthGrid";
import { PlansTimeline } from "./PlansTimeline";

type ViewMode = "timeline" | "month";
type SidebarTab = "backlog" | "reminder";
type FocusBucket = "all" | "overdue" | "today" | "high" | "upcoming" | "done";

function mapPlanError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const msg = err.message && err.message !== err.code ? err.message : "";
    if (err.code === "NOT_FOUND") return "Không tìm thấy kế hoạch hoặc đã bị xóa.";
    if (err.code === "INVALID_INPUT") return msg || "Thông tin kế hoạch không hợp lệ.";
    return msg || fallback;
  }
  return fallback;
}

function pickDateForMonth(nextYear: number, nextMonth: number, currentSelected: string): string {
  const cells = buildMonthGrid(nextYear, nextMonth);
  if (cells.some((c) => c.key === currentSelected)) {
    return currentSelected;
  }
  const today = new Date();
  if (today.getFullYear() === nextYear && today.getMonth() === nextMonth) {
    return toLocalDateKey(today);
  }
  return toLocalDateKey(new Date(nextYear, nextMonth, 1));
}

const GROUPS_STORAGE_KEY = "mehub_plan_groups";

function loadSavedGroups(): string[] {
  try {
    const raw = localStorage.getItem(GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function saveGroups(groups: string[]) {
  try {
    localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
  } catch {
    // ignore storage quota errors
  }
}

export function PlansView() {
  const now = new Date();
  const [mode, setMode] = useState<ViewMode>("timeline");
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("reminder");
  const [focusBucket, setFocusBucket] = useState<FocusBucket>("all");
  const [showFilters, setShowFilters] = useState(false);

  const [savedGroups, setSavedGroups] = useState<string[]>(loadSavedGroups);
  const [newGroupName, setNewGroupName] = useState("");
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string | null>(null);
  const [modalDefaultGroup, setModalDefaultGroup] = useState<string | null>(null);

  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex, setMonthIndex] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState(() => toLocalDateKey(now));

  const [allPlans, setAllPlans] = useState<PlanItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<PlanKind | "all">("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [modalDateKey, setModalDateKey] = useState(() => toLocalDateKey(now));
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const activeFetchRef = useRef<AbortController | null>(null);

  // Fetch all plans once (including overdue & unscheduled) so switching
  // between Timeline / Month / Months / Filters is instant with zero flicker.
  const loadPlans = useCallback(async () => {
    activeFetchRef.current?.abort();
    const controller = new AbortController();
    activeFetchRef.current = controller;
    setError(null);

    try {
      const data = await apiFetch<{ plans: PlanItem[] }>(
        "/api/plans?includeOverdue=true&includeUnscheduled=true",
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setAllPlans(data.plans);
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        return;
      }
      setError(mapPlanError(err, "Không thể tải danh sách kế hoạch."));
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
    return () => {
      activeFetchRef.current?.abort();
    };
  }, [loadPlans]);

  const allTags = useMemo(() => {
    const set = new Set<string>(savedGroups);
    for (const p of allPlans) {
      for (const t of p.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [allPlans, savedGroups]);

  function handleCreateGroup(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    if (!savedGroups.includes(name)) {
      const next = [...savedGroups, name].sort();
      setSavedGroups(next);
      saveGroups(next);
    }
    setNewGroupName("");
  }

  function handleRemoveGroup(name: string) {
    const next = savedGroups.filter((g) => g !== name);
    setSavedGroups(next);
    saveGroups(next);
    if (selectedGroupFilter === name) setSelectedGroupFilter(null);
    if (tagFilter === name) setTagFilter(null);
  }

  const counts = useMemo(() => {
    const currentNow = new Date();
    const todayKey = toLocalDateKey(currentNow);
    let overdue = 0;
    let today = 0;
    let high = 0;
    let upcoming = 0;
    let done = 0;

    for (const p of allPlans) {
      if (p.status === "done") {
        done++;
        continue;
      }
      if (isPlanOverdue(p, currentNow)) overdue++;
      if (planOccursOnDateKey(p, todayKey)) today++;
      if (p.priority === 1 || p.priority === 2) high++;
      const anchor = p.kind === "task" ? p.dueAt : p.startAt;
      if (anchor && toLocalDateKey(new Date(anchor)) > todayKey) upcoming++;
    }
    return { overdue, today, high, upcoming, done };
  }, [allPlans]);

  const backlogPlans = useMemo(
    () => allPlans.filter((p) => p.kind === "task" && !p.dueAt).sort(comparePlans),
    [allPlans]
  );

  const filteredPlans = useMemo(() => {
    const currentNow = new Date();
    const todayKey = toLocalDateKey(currentNow);
    const q = query.trim().toLowerCase();

    return allPlans
      .filter((p) => {
        if (kindFilter !== "all" && p.kind !== kindFilter) return false;
        if (tagFilter && !p.tags.includes(tagFilter)) return false;
        if (selectedGroupFilter && !p.tags.includes(selectedGroupFilter)) return false;
        if (q) {
          const hay = `${p.title} ${p.description ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (focusBucket === "overdue") return isPlanOverdue(p, currentNow);
        if (focusBucket === "today") return planOccursOnDateKey(p, todayKey);
        if (focusBucket === "high") return p.status !== "done" && (p.priority === 1 || p.priority === 2);
        if (focusBucket === "upcoming") {
          if (p.status === "done") return false;
          const anchor = p.kind === "task" ? p.dueAt : p.startAt;
          return Boolean(anchor && toLocalDateKey(new Date(anchor)) > todayKey);
        }
        if (focusBucket === "done") return p.status === "done";
        return true;
      })
      .sort(comparePlans);
  }, [allPlans, kindFilter, tagFilter, selectedGroupFilter, query, focusBucket]);

  function openCreateModal(dateKey?: string, group?: string | null) {
    setEditingPlan(null);
    setModalError(null);
    setModalDateKey(dateKey ?? selectedDateKey);
    setModalDefaultGroup(group ?? selectedGroupFilter);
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
        setAllPlans((prev) =>
          prev.map((p) => (p.id === res.plan.id ? res.plan : p)).sort(comparePlans)
        );
      } else {
        const res = await apiFetch<{ plan: PlanItem }>("/api/plans", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setAllPlans((prev) => [res.plan, ...prev].sort(comparePlans));
      }
    } catch (err) {
      setModalError(mapPlanError(err, "Không thể lưu kế hoạch."));
      setSaving(false);
      return;
    }
    setModalOpen(false);
    setSaving(false);
  }

  async function handleToggleDone(plan: PlanItem) {
    const nextStatus = plan.status === "done" ? "todo" : "done";
    setAllPlans((prev) =>
      prev.map((p) => (p.id === plan.id ? { ...p, status: nextStatus } : p))
    );
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setAllPlans((prev) =>
        prev.map((p) => (p.id === res.plan.id ? res.plan : p)).sort(comparePlans)
      );
    } catch (err) {
      setAllPlans((prev) =>
        prev.map((p) => (p.id === plan.id ? plan : p)).sort(comparePlans)
      );
      setError(mapPlanError(err, "Không thể cập nhật trạng thái."));
    }
  }

  async function handleDelete(plan: PlanItem) {
    setAllPlans((prev) => prev.filter((p) => p.id !== plan.id));
    try {
      await apiFetch<void>(`/api/plans/${plan.id}`, { method: "DELETE" });
    } catch (err) {
      setAllPlans((prev) =>
        prev.some((p) => p.id === plan.id) ? prev : [...prev, plan].sort(comparePlans)
      );
      setError(mapPlanError(err, "Không thể xóa kế hoạch."));
    }
  }

  function handlePrevMonth() {
    const nextYear = monthIndex === 0 ? year - 1 : year;
    const nextMonth = monthIndex === 0 ? 11 : monthIndex - 1;
    setYear(nextYear);
    setMonthIndex(nextMonth);
    setSelectedDateKey((prev) => pickDateForMonth(nextYear, nextMonth, prev));
  }

  function handleNextMonth() {
    const nextYear = monthIndex === 11 ? year + 1 : year;
    const nextMonth = monthIndex === 11 ? 0 : monthIndex + 1;
    setYear(nextYear);
    setMonthIndex(nextMonth);
    setSelectedDateKey((prev) => pickDateForMonth(nextYear, nextMonth, prev));
  }

  function handleJumpToday() {
    const t = new Date();
    setYear(t.getFullYear());
    setMonthIndex(t.getMonth());
    setSelectedDateKey(toLocalDateKey(t));
    setFocusBucket("all");
  }

  function handleBucketClick(bucket: Exclude<FocusBucket, "all">) {
    setFocusBucket((prev) => (prev === bucket ? "all" : bucket));
    if (mode === "month" && (bucket === "overdue" || bucket === "high" || bucket === "done" || bucket === "upcoming")) {
      setMode("timeline");
    }
  }

  const hasSecondaryFilters = Boolean(query.trim() || kindFilter !== "all" || tagFilter);

  const SUMMARY_ITEMS: Array<{
    key: Exclude<FocusBucket, "all">;
    label: string;
    count: number;
    dotClass: string;
  }> = [
    { key: "overdue", label: "Quá hạn", count: counts.overdue, dotClass: "bg-rose-400" },
    { key: "today", label: "Hôm nay", count: counts.today, dotClass: "bg-sky-600" },
    { key: "high", label: "Quan trọng", count: counts.high, dotClass: "bg-amber-400" },
    { key: "upcoming", label: "Sắp tới", count: counts.upcoming, dotClass: "bg-emerald-500" },
    { key: "done", label: "Đã hoàn thành", count: counts.done, dotClass: "bg-slate-400" },
  ];

  return (
    <div className="flex flex-col gap-5 lg:h-[calc(100dvh-4rem)] lg:flex-row lg:items-stretch lg:overflow-hidden">
      {/* Left column: aligned page heading + summary card */}
      <div className="flex w-full shrink-0 flex-col gap-3.5 lg:w-[252px] lg:min-h-0">
        <h1 className="shrink-0 text-2xl font-bold leading-8 tracking-tight text-slate-900">
          Kế hoạch
        </h1>

        <aside className="glass-surface flex flex-col rounded-[26px] p-3.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <div className="grid shrink-0 grid-cols-2 gap-1 rounded-full border border-white/60 bg-white/40 p-1">
            <button
              type="button"
              onClick={() => setSidebarTab("backlog")}
              className={`rounded-full py-1.5 text-xs font-semibold transition ${
                sidebarTab === "backlog"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-700 hover:bg-white/40"
              }`}
            >
              Kho công việc
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("reminder")}
              className={`rounded-full py-1.5 text-xs font-semibold transition ${
                sidebarTab === "reminder"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-700 hover:bg-white/40"
              }`}
            >
              Reminder
            </button>
          </div>

          {sidebarTab === "reminder" ? (
            <div className="mt-4 space-y-1">
              {SUMMARY_ITEMS.map((item) => {
                const active = focusBucket === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleBucketClick(item.key)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm transition ${
                      active
                        ? "glass-pill-active font-semibold"
                        : "text-slate-800 hover:bg-white/45"
                    }`}
                  >
                    <span
                      className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 ${item.dotClass}`}
                    />
                    <span className="font-semibold">{item.label}</span>
                    <span className="text-xs font-medium text-slate-600">• {item.count}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
              {/* Create group form */}
              <form onSubmit={handleCreateGroup} className="flex shrink-0 items-center gap-1.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Tên nhóm mới…"
                  className="min-w-0 flex-1 rounded-full border border-white/60 bg-white/55 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 outline-none focus:border-white"
                />
                <button
                  type="submit"
                  aria-label="Tạo nhóm"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>

              {/* Groups list */}
              <div className="space-y-1 overflow-y-auto pr-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedGroupFilter(null)}
                  className={`flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-xs font-semibold transition ${
                    selectedGroupFilter === null
                      ? "glass-pill-active"
                      : "text-slate-700 hover:bg-white/45"
                  }`}
                >
                  <span>Tất cả công việc</span>
                  <span className="text-[11px] font-medium text-slate-600">
                    • {backlogPlans.length}
                  </span>
                </button>

                {allTags.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-white/60 bg-white/25 px-3 py-4 text-center text-xs text-slate-600">
                    Tạo nhóm mới để gom và thêm việc nhanh.
                  </p>
                ) : (
                  allTags.map((group) => {
                    const active = selectedGroupFilter === group;
                    const groupCount = allPlans.filter((p) => p.tags.includes(group)).length;
                    const isCustomSaved = savedGroups.includes(group);
                    return (
                      <div
                        key={group}
                        className={`group/grp flex items-center gap-1 rounded-2xl px-2.5 py-1.5 transition ${
                          active ? "glass-pill-active" : "hover:bg-white/45"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedGroupFilter((prev) => (prev === group ? null : group))
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold text-slate-800"
                        >
                          <span className="truncate">{group}</span>
                          <span className="shrink-0 text-[11px] font-medium text-slate-600">
                            • {groupCount}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openCreateModal("", group)}
                          title={`Thêm việc vào nhóm ${group}`}
                          aria-label={`Thêm việc vào nhóm ${group}`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-700 transition hover:bg-white/80 hover:text-slate-900"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        {isCustomSaved && groupCount === 0 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGroup(group)}
                            title={`Xóa nhóm ${group}`}
                            aria-label={`Xóa nhóm ${group}`}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Right column: pinned month header + toolbar, scrollable inner calendar/timeline */}
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 lg:min-h-0">
        <div className="shrink-0 space-y-3.5">
          <h2 className="text-2xl font-bold leading-8 tracking-tight text-slate-900">
            {formatMonthTitle(year, monthIndex)}
          </h2>

          {/* Toolbar row matching reference screenshot */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="glass-chrome inline-flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                onClick={() => setMode("timeline")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  mode === "timeline"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-700 hover:bg-white/40"
                }`}
              >
                Dòng thời gian
              </button>
              <button
                type="button"
                onClick={() => setMode("month")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  mode === "month"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-700 hover:bg-white/40"
                }`}
              >
                Lịch tháng
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Tháng trước"
                  className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="glass-control inline-flex h-8 items-center rounded-full px-4 text-xs font-semibold text-slate-900">
                  Tháng {monthIndex + 1}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Tháng sau"
                  className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleJumpToday}
                className="glass-control h-8 rounded-full px-3.5 text-xs font-semibold text-slate-800"
              >
                Hôm nay
              </button>

              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                aria-pressed={showFilters}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition ${
                  showFilters || hasSecondaryFilters
                    ? "glass-pill-active"
                    : "glass-control text-slate-800"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Hiển thị</span>
              </button>

              <button
                type="button"
                onClick={() => openCreateModal()}
                className="glass-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm</span>
              </button>
            </div>
          </div>

          {/* Collapsible search & filter bar */}
          {(showFilters || hasSecondaryFilters) && (
            <div className="glass-surface space-y-2.5 rounded-2xl p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm kế hoạch theo tiêu đề hoặc mô tả…"
                  className="glass-control w-full rounded-full py-1.5 pr-9 pl-10 text-xs text-slate-900 placeholder:text-slate-500 outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Xóa từ khóa"
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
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
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      kindFilter === key ? "glass-pill-active" : "glass-control text-slate-700"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      tagFilter === tag ? "glass-pill-active" : "glass-control text-slate-700"
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
                {(hasSecondaryFilters || focusBucket !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setKindFilter("all");
                      setTagFilter(null);
                      setFocusBucket("all");
                    }}
                    className="ml-auto text-xs font-semibold text-sky-700 hover:underline"
                  >
                    Đặt lại
                  </button>
                )}
              </div>
            </div>
          )}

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
        </div>

        {/* Scrollable inner calendar / timeline area */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {!hasLoaded ? (
            <div className="glass-surface flex items-center justify-center gap-2 rounded-[24px] py-16 text-sm text-slate-700">
              <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
              <span>Đang tải kế hoạch…</span>
            </div>
          ) : mode === "timeline" ? (
            <PlansTimeline
              year={year}
              monthIndex={monthIndex}
              plans={filteredPlans}
              focusBucket={focusBucket}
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
              plans={filteredPlans}
              onSelectDate={setSelectedDateKey}
              onEdit={openEditModal}
              onQuickAdd={openCreateModal}
            />
          )}
        </div>
      </div>

      <PlanModal
        open={modalOpen}
        initialPlan={editingPlan}
        defaultDateKey={modalDateKey}
        defaultGroup={modalDefaultGroup}
        groups={allTags}
        saving={saving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
        onDelete={(p) => void handleDelete(p)}
      />
    </div>
  );
}
