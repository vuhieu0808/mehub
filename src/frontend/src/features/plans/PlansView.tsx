import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Loader2, Plus, Search, X } from "lucide-react";
import { AnimatedPanel } from "../../components/Motion";
import { ApiError, apiFetch } from "../../lib/api";
import { loadTabState, saveTabState } from "../../lib/storage";
import type { PlanItem, PlanKind, PlanPriority, RecurrenceScope } from "../../lib/types";
import {
  addDays,
  buildMonthGrid,
  comparePlans,
  formatDayChipLabel,
  formatMonthTitle,
  formatWeekRangeLabel,
  fromLocalDateKey,
  getWeekDays,
  toLocalDateKey,
} from "./dateUtils";
import { PlanModal, type PlanFormPayload } from "./PlanModal";
import { PlansMonthGrid } from "./PlansMonthGrid";
import { GROUP_COLORS, PlansSidebar, type PlanGroup, type SidebarTab } from "./PlansSidebar";
import { PlansTimeGrid, type CalendarScope } from "./PlansTimeGrid";
import { PlansTimeline } from "./PlansTimeline";
import { RecurringScopeModal } from "./RecurringScopeModal";
import { getRealPlanId, isRecurringPlan } from "./recurrence";

function resolveOccurrenceDateKey(plan: PlanItem): string | undefined {
  return (
    plan.occurrenceDateKey ??
    (plan.kind === "task"
      ? plan.dueAt
        ? toLocalDateKey(new Date(plan.dueAt))
        : undefined
      : plan.startAt
        ? toLocalDateKey(new Date(plan.startAt))
        : undefined)
  );
}

type ViewMode = "timeline" | "month";

interface PlansTabState {
  mode: ViewMode;
  calendarScope: CalendarScope;
  sidebarTab: SidebarTab;
  year: number;
  monthIndex: number;
  selectedDateKey: string;
  query: string;
  kindFilter: PlanKind | "all";
  tagFilter: string | null;
  scrollTop: number;
}

const VALID_MODES: ReadonlySet<string> = new Set(["timeline", "month"]);
const VALID_SCOPES: ReadonlySet<string> = new Set(["day", "week", "month"]);
const VALID_SIDEBAR_TABS: ReadonlySet<string> = new Set(["reminder", "group"]);
const VALID_KINDS: ReadonlySet<string> = new Set(["all", "task", "event"]);

const CALENDAR_SCOPE_OPTIONS: ReadonlyArray<{ key: CalendarScope; label: string; buttonLabel: string }> = [
  { key: "day", label: "Ngày", buttonLabel: "Lịch ngày" },
  { key: "week", label: "Tuần", buttonLabel: "Lịch tuần" },
  { key: "month", label: "Tháng", buttonLabel: "Lịch tháng" },
];

const LEGACY_GROUPS_STORAGE_KEY = "mehub_plan_groups_v2";
const ALLOWED_COLOR_KEYS = new Set<string>(GROUP_COLORS.map((c) => c.key));
const DEFAULT_GROUP_SEED = { name: "Cần làm", color: "bg-sky-700" };

function readLegacyLocalGroups(): Array<{ name: string; color: string }> {
  try {
    const raw = localStorage.getItem(LEGACY_GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (g): g is { name: string; color: string } =>
          Boolean(g) && typeof g.name === "string" && g.name.trim().length > 0
      )
      .map((g) => ({
        name: g.name.trim().slice(0, 40),
        color: ALLOWED_COLOR_KEYS.has(g.color) ? g.color : "bg-slate-400",
      }));
  } catch {
    return [];
  }
}

function clearLegacyLocalGroups() {
  try {
    localStorage.removeItem(LEGACY_GROUPS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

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

export function PlansView() {
  const now = new Date();
  const initialStateRef = useRef<PlansTabState | null>(null);
  if (initialStateRef.current === null) {
    const fallback: PlansTabState = {
      mode: "timeline",
      calendarScope: "month",
      sidebarTab: "reminder",
      year: now.getFullYear(),
      monthIndex: now.getMonth(),
      selectedDateKey: toLocalDateKey(now),
      query: "",
      kindFilter: "all",
      tagFilter: null,
      scrollTop: 0,
    };
    const raw = loadTabState<PlansTabState>("plans", fallback);
    const validDateKey =
      typeof raw.selectedDateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.selectedDateKey)
        ? raw.selectedDateKey
        : fallback.selectedDateKey;
    initialStateRef.current = {
      mode: VALID_MODES.has(raw.mode) ? raw.mode : "timeline",
      calendarScope: VALID_SCOPES.has(raw.calendarScope) ? raw.calendarScope : "month",
      sidebarTab: VALID_SIDEBAR_TABS.has(raw.sidebarTab) ? raw.sidebarTab : "reminder",
      year:
        typeof raw.year === "number" && Number.isInteger(raw.year) && raw.year >= 1970 && raw.year <= 2100
          ? raw.year
          : fallback.year,
      monthIndex:
        typeof raw.monthIndex === "number" && Number.isInteger(raw.monthIndex) && raw.monthIndex >= 0 && raw.monthIndex <= 11
          ? raw.monthIndex
          : fallback.monthIndex,
      selectedDateKey: validDateKey,
      query: typeof raw.query === "string" ? raw.query : "",
      kindFilter: VALID_KINDS.has(raw.kindFilter) ? raw.kindFilter : "all",
      tagFilter: typeof raw.tagFilter === "string" && raw.tagFilter.trim() ? raw.tagFilter : null,
      scrollTop:
        typeof raw.scrollTop === "number" && Number.isFinite(raw.scrollTop)
          ? Math.max(0, raw.scrollTop)
          : 0,
    };
  }
  const initialState = initialStateRef.current;
  const plansRootRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);
  const hasSavedScroll = initialState.scrollTop > 0;

  const [mode, setMode] = useState<ViewMode>(initialState.mode);
  const [calendarScope, setCalendarScope] = useState<CalendarScope>(initialState.calendarScope);
  const [calendarMenuOpen, setCalendarMenuOpen] = useState(false);
  const calendarMenuRef = useRef<HTMLDivElement | null>(null);
  const [animateMode, setAnimateMode] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(initialState.sidebarTab);
  const [showFilters, setShowFilters] = useState(false);

  function handleSelectMode(next: ViewMode) {
    if (next === "timeline") {
      setCalendarMenuOpen(false);
      if (mode === "timeline") return;
      setAnimateMode(true);
      setMode("timeline");
      return;
    }
    if (mode !== "month") {
      // First click into calendar goes straight to month view as before
      setAnimateMode(true);
      setCalendarScope("month");
      setMode("month");
      setCalendarMenuOpen(false);
      return;
    }
    // Second click while already in calendar toggles scope dropdown
    setCalendarMenuOpen((prev) => !prev);
  }

  function handleSelectCalendarScope(next: CalendarScope) {
    setCalendarMenuOpen(false);
    if (next === calendarScope) return;
    setAnimateMode(true);
    setCalendarScope(next);
  }

  useEffect(() => {
    if (!calendarMenuOpen) return;
    function onDocDown(e: MouseEvent) {
      if (!calendarMenuRef.current?.contains(e.target as Node)) setCalendarMenuOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setCalendarMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [calendarMenuOpen]);

  const [savedGroups, setSavedGroups] = useState<PlanGroup[]>([]);
  const [modalDefaultGroup, setModalDefaultGroup] = useState<string | null>(null);

  const [year, setYear] = useState(initialState.year);
  const [monthIndex, setMonthIndex] = useState(initialState.monthIndex);
  const [selectedDateKey, setSelectedDateKey] = useState(initialState.selectedDateKey);
  const [scrollToNowToken, setScrollToNowToken] = useState(0);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(initialState.year);
  const [pickerMonth, setPickerMonth] = useState(initialState.monthIndex);
  const monthPickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!monthPickerOpen) return;
    function onDocDown(e: MouseEvent) {
      if (!monthPickerRef.current?.contains(e.target as Node)) setMonthPickerOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMonthPickerOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [monthPickerOpen]);

  const [allPlans, setAllPlans] = useState<PlanItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState(initialState.query);
  const [kindFilter, setKindFilter] = useState<PlanKind | "all">(initialState.kindFilter);
  const [tagFilter, setTagFilter] = useState<string | null>(initialState.tagFilter);

  useEffect(() => {
    saveTabState<PlansTabState>("plans", {
      mode,
      calendarScope,
      sidebarTab,
      year,
      monthIndex,
      selectedDateKey,
      query,
      kindFilter,
      tagFilter,
    });
  }, [mode, calendarScope, sidebarTab, year, monthIndex, selectedDateKey, query, kindFilter, tagFilter]);

  useEffect(() => {
    const persistScroll = () => {
      const el = plansRootRef.current?.querySelector(".plans-scroll");
      if (!el) return;
      saveTabState<PlansTabState>("plans", { scrollTop: Math.max(0, el.scrollTop) });
    };
    window.addEventListener("beforeunload", persistScroll);
    return () => {
      window.removeEventListener("beforeunload", persistScroll);
      persistScroll();
    };
  }, []);

  useEffect(() => {
    if (!hasLoaded || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const savedTop = initialStateRef.current?.scrollTop ?? 0;
    if (savedTop <= 0) return;
    const raf = window.requestAnimationFrame(() => {
      const el = plansRootRef.current?.querySelector(".plans-scroll");
      if (el) el.scrollTop = savedTop;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [hasLoaded]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [modalDateKey, setModalDateKey] = useState(() => toLocalDateKey(now));
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [pendingScopeAction, setPendingScopeAction] = useState<{
    action: "edit" | "delete" | "move";
    plan: PlanItem;
    execute: (scope: RecurrenceScope) => Promise<void>;
  } | null>(null);

  const activeFetchRef = useRef<AbortController | null>(null);

  const loadPlans = useCallback(async () => {
    activeFetchRef.current?.abort();
    const controller = new AbortController();
    activeFetchRef.current = controller;
    setError(null);

    try {
      const [plansData, groupsData] = await Promise.all([
        apiFetch<{ plans: PlanItem[] }>(
          "/api/plans?includeOverdue=true&includeUnscheduled=true",
          { signal: controller.signal }
        ),
        apiFetch<{ groups: PlanGroup[] }>("/api/plan-groups", { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;

      let resolvedGroups = groupsData.groups;
      if (resolvedGroups.length === 0) {
        const legacy = readLegacyLocalGroups();
        const seed = legacy.length > 0 ? legacy : [DEFAULT_GROUP_SEED];
        const migrated = await apiFetch<{ groups: PlanGroup[] }>("/api/plan-groups/batch", {
          method: "POST",
          body: JSON.stringify({ groups: seed }),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        resolvedGroups = migrated.groups;
      }
      clearLegacyLocalGroups();

      setAllPlans(plansData.plans);
      setSavedGroups(resolvedGroups);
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

  const allGroups = useMemo(() => {
    const set = new Set<string>(savedGroups.map((g) => g.name));
    for (const p of allPlans) {
      for (const t of p.tags) set.add(t);
    }
    return Array.from(set);
  }, [allPlans, savedGroups]);

  async function handleCreateGroup(name: string) {
    const trimmed = name.trim();
    if (!trimmed || savedGroups.some((g) => g.name === trimmed)) return;
    setError(null);
    try {
      const res = await apiFetch<{ group: PlanGroup }>("/api/plan-groups", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, color: "bg-slate-400" }),
      });
      setSavedGroups((prev) => [...prev, res.group]);
    } catch (err) {
      setError(mapPlanError(err, "Không thể tạo nhóm mới."));
    }
  }

  async function handleRenameGroup(groupId: string, oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    if (savedGroups.some((g) => g.name === trimmed && g.id !== groupId)) {
      setError("Tên nhóm đã tồn tại.");
      return;
    }

    const prevGroups = savedGroups;
    const prevPlans = allPlans;
    setError(null);
    setSavedGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)));
    setAllPlans((prev) =>
      prev.map((p) =>
        p.tags[0] === oldName ? { ...p, tags: [trimmed, ...p.tags.slice(1)] } : p
      )
    );
    if (tagFilter === oldName) setTagFilter(trimmed);

    try {
      const res = await apiFetch<{ group: PlanGroup }>(`/api/plan-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setSavedGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setSavedGroups(prevGroups);
      setAllPlans(prevPlans);
      if (tagFilter === oldName) setTagFilter(oldName);
      setError(mapPlanError(err, "Không thể đổi tên nhóm."));
    }
  }

  async function handleDeleteGroup(groupId: string, name: string) {
    const prevGroups = savedGroups;
    const prevPlans = allPlans;
    setError(null);
    setSavedGroups((prev) => prev.filter((g) => g.id !== groupId));
    setAllPlans((prev) =>
      prev.map((p) =>
        p.tags.includes(name) ? { ...p, tags: p.tags.filter((t) => t !== name) } : p
      )
    );
    if (tagFilter === name) setTagFilter(null);

    try {
      await apiFetch<void>(`/api/plan-groups/${groupId}`, { method: "DELETE" });
    } catch (err) {
      setSavedGroups(prevGroups);
      setAllPlans(prevPlans);
      setError(mapPlanError(err, "Không thể xóa nhóm."));
    }
  }

  async function handleChangeGroupColor(groupId: string, color: string) {
    const prevGroups = savedGroups;
    setError(null);
    setSavedGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, color } : g)));
    try {
      const res = await apiFetch<{ group: PlanGroup }>(`/api/plan-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ color }),
      });
      setSavedGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setSavedGroups(prevGroups);
      setError(mapPlanError(err, "Không thể đổi màu nhóm."));
    }
  }

  async function handleReorderGroups(fromId: string, toIndex: number) {
    const fromIdx = savedGroups.findIndex((g) => g.id === fromId);
    if (fromIdx === -1) return;
    const clamped = Math.max(0, Math.min(toIndex, savedGroups.length - 1));
    if (fromIdx === clamped) return;

    const prevGroups = savedGroups;
    const next = [...savedGroups];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(clamped, 0, moved);
    setError(null);
    setSavedGroups(next);

    try {
      const res = await apiFetch<{ groups: PlanGroup[] }>("/api/plan-groups/reorder", {
        method: "PATCH",
        body: JSON.stringify({ ids: next.map((g) => g.id) }),
      });
      setSavedGroups(res.groups);
    } catch (err) {
      setSavedGroups(prevGroups);
      setError(mapPlanError(err, "Không thể lưu thứ tự nhóm."));
    }
  }

  const filteredPlans = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allPlans
      .filter((p) => {
        if (kindFilter !== "all" && p.kind !== kindFilter) return false;
        if (tagFilter && !p.tags.includes(tagFilter)) return false;
        if (q) {
          const hay = `${p.title} ${p.description ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(comparePlans);
  }, [allPlans, kindFilter, tagFilter, query]);

  function openCreateModal(dateKey?: string, group?: string | null) {
    setEditingPlan(null);
    setModalError(null);
    setModalDateKey(dateKey ?? selectedDateKey);
    setModalDefaultGroup(group ?? null);
    setModalOpen(true);
  }

  function openEditModal(plan: PlanItem) {
    setEditingPlan(plan);
    setModalError(null);
    setModalDateKey(selectedDateKey);
    setModalDefaultGroup(null);
    setModalOpen(true);
  }

  async function handleSave(payload: PlanFormPayload) {
    if (editingPlan && isRecurringPlan(editingPlan)) {
      const targetPlan = editingPlan;
      const realId = getRealPlanId(targetPlan);
      const occurrenceDateKey = resolveOccurrenceDateKey(targetPlan);
      setModalOpen(false);
      setModalError(null);
      setPendingScopeAction({
        action: "edit",
        plan: targetPlan,
        execute: async (scope) => {
          setError(null);
          try {
            await apiFetch<{ plan: PlanItem }>(`/api/plans/${realId}`, {
              method: "PATCH",
              body: JSON.stringify({ ...payload, scope, occurrenceDateKey }),
            });
            await loadPlans();
          } catch (err) {
            setError(mapPlanError(err, "Không thể lưu kế hoạch."));
          }
        },
      });
      return;
    }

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
    if (isRecurringPlan(plan)) {
      const realId = getRealPlanId(plan);
      const occurrenceDateKey = resolveOccurrenceDateKey(plan);
      setError(null);
      try {
        await apiFetch<{ plan: PlanItem }>(`/api/plans/${realId}`, {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus, scope: "this", occurrenceDateKey }),
        });
        await loadPlans();
      } catch (err) {
        setError(mapPlanError(err, "Không thể cập nhật trạng thái."));
      }
      return;
    }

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

  async function handleToggleStar(plan: PlanItem) {
    const nextPriority: PlanPriority = plan.priority === 1 || plan.priority === 2 ? 3 : 2;
    if (isRecurringPlan(plan)) {
      const realId = getRealPlanId(plan);
      const occurrenceDateKey = resolveOccurrenceDateKey(plan);
      setError(null);
      try {
        await apiFetch<{ plan: PlanItem }>(`/api/plans/${realId}`, {
          method: "PATCH",
          body: JSON.stringify({ priority: nextPriority, scope: "this", occurrenceDateKey }),
        });
        await loadPlans();
      } catch (err) {
        setError(mapPlanError(err, "Không thể cập nhật mức độ ưu tiên."));
      }
      return;
    }

    setAllPlans((prev) =>
      prev.map((p) => (p.id === plan.id ? { ...p, priority: nextPriority } : p)).sort(comparePlans)
    );
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ priority: nextPriority }),
      });
      setAllPlans((prev) =>
        prev.map((p) => (p.id === res.plan.id ? res.plan : p)).sort(comparePlans)
      );
    } catch (err) {
      setAllPlans((prev) =>
        prev.map((p) => (p.id === plan.id ? plan : p)).sort(comparePlans)
      );
      setError(mapPlanError(err, "Không thể cập nhật mức độ ưu tiên."));
    }
  }

  async function handleMoveToDate(plan: PlanItem, dateKey: string | null) {
    const prevPlan = plan;
    let body: Record<string, unknown>;
    let optimisticPlan: PlanItem;
    if (dateKey === null) {
      // Move task back to backlog (unscheduled)
      body = { dueAt: null, allDay: true };
      optimisticPlan = { ...plan, dueAt: null, allDay: true };
    } else {
      const target = fromLocalDateKey(dateKey);
      const sourceIso = plan.kind === "task" ? plan.dueAt : plan.startAt;
      if (sourceIso && !plan.allDay) {
        const src = new Date(sourceIso);
        target.setHours(src.getHours(), src.getMinutes(), 0, 0);
      } else {
        target.setHours(9, 0, 0, 0);
      }
      if (plan.kind === "event") {
        let nextEndAt: string | null = null;
        if (plan.endAt && plan.startAt) {
          const durationMs = Math.max(0, Date.parse(plan.endAt) - Date.parse(plan.startAt));
          nextEndAt = new Date(target.getTime() + durationMs).toISOString();
        }
        body = { startAt: target.toISOString(), endAt: nextEndAt };
        optimisticPlan = { ...plan, startAt: target.toISOString(), endAt: nextEndAt };
      } else {
        body = { dueAt: target.toISOString() };
        optimisticPlan = { ...plan, dueAt: target.toISOString() };
      }
    }

    if (isRecurringPlan(plan)) {
      const realId = getRealPlanId(plan);
      const occurrenceDateKey = resolveOccurrenceDateKey(plan);
      setPendingScopeAction({
        action: "move",
        plan,
        execute: async (scope) => {
          setError(null);
          try {
            await apiFetch<{ plan: PlanItem }>(`/api/plans/${realId}`, {
              method: "PATCH",
              body: JSON.stringify({ ...body, scope, occurrenceDateKey }),
            });
            await loadPlans();
          } catch (err) {
            setError(mapPlanError(err, "Không thể di chuyển kế hoạch."));
          }
        },
      });
      return;
    }

    setAllPlans((prev) =>
      prev.map((p) => (p.id === plan.id ? optimisticPlan : p)).sort(comparePlans)
    );
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setAllPlans((prev) =>
        prev.map((p) => (p.id === res.plan.id ? res.plan : p)).sort(comparePlans)
      );
    } catch (err) {
      setAllPlans((prev) =>
        prev.map((p) => (p.id === prevPlan.id ? prevPlan : p)).sort(comparePlans)
      );
      setError(mapPlanError(err, "Không thể di chuyển kế hoạch."));
    }
  }

  async function handleMoveToDateTime(
    plan: PlanItem,
    dateKey: string,
    hour: number,
    minute: number
  ) {
    const prevPlan = plan;
    const target = fromLocalDateKey(dateKey);
    target.setHours(hour, minute, 0, 0);

    let body: Record<string, unknown>;
    let optimisticPlan: PlanItem;

    if (plan.kind === "event") {
      let durationMs = 60 * 60 * 1000;
      if (!plan.allDay && plan.startAt && plan.endAt) {
        const diff = Date.parse(plan.endAt) - Date.parse(plan.startAt);
        if (diff > 0) durationMs = diff;
      }
      const nextStartAt = target.toISOString();
      const nextEndAt = new Date(target.getTime() + durationMs).toISOString();
      body = { allDay: false, startAt: nextStartAt, endAt: nextEndAt };
      optimisticPlan = { ...plan, allDay: false, startAt: nextStartAt, endAt: nextEndAt };
    } else {
      const nextDueAt = target.toISOString();
      body = { allDay: false, dueAt: nextDueAt };
      optimisticPlan = { ...plan, allDay: false, dueAt: nextDueAt };
    }

    if (isRecurringPlan(plan)) {
      const realId = getRealPlanId(plan);
      const occurrenceDateKey = resolveOccurrenceDateKey(plan);
      setPendingScopeAction({
        action: "move",
        plan,
        execute: async (scope) => {
          setError(null);
          try {
            await apiFetch<{ plan: PlanItem }>(`/api/plans/${realId}`, {
              method: "PATCH",
              body: JSON.stringify({ ...body, scope, occurrenceDateKey }),
            });
            await loadPlans();
          } catch (err) {
            setError(mapPlanError(err, "Không thể cập nhật giờ kế hoạch."));
          }
        },
      });
      return;
    }

    setAllPlans((prev) =>
      prev.map((p) => (p.id === plan.id ? optimisticPlan : p)).sort(comparePlans)
    );
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setAllPlans((prev) =>
        prev.map((p) => (p.id === res.plan.id ? res.plan : p)).sort(comparePlans)
      );
    } catch (err) {
      setAllPlans((prev) =>
        prev.map((p) => (p.id === prevPlan.id ? prevPlan : p)).sort(comparePlans)
      );
      setError(mapPlanError(err, "Không thể cập nhật giờ kế hoạch."));
    }
  }

  async function handleDelete(plan: PlanItem) {
    if (isRecurringPlan(plan)) {
      const realId = getRealPlanId(plan);
      const occurrenceDateKey = resolveOccurrenceDateKey(plan);
      setModalOpen(false);
      setPendingScopeAction({
        action: "delete",
        plan,
        execute: async (scope) => {
          setError(null);
          try {
            const params = new URLSearchParams({ scope });
            if (occurrenceDateKey) params.set("occurrenceDateKey", occurrenceDateKey);
            await apiFetch<void>(`/api/plans/${realId}?${params.toString()}`, {
              method: "DELETE",
            });
            await loadPlans();
          } catch (err) {
            setError(mapPlanError(err, "Không thể xóa kế hoạch."));
          }
        },
      });
      return;
    }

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

  function handleSelectDate(dateKey: string) {
    setSelectedDateKey(dateKey);
    const d = fromLocalDateKey(dateKey);
    setYear(d.getFullYear());
    setMonthIndex(d.getMonth());
  }

  function handlePrevPeriod() {
    if (mode === "month" && calendarScope === "day") {
      const nextDate = addDays(fromLocalDateKey(selectedDateKey), -1);
      setSelectedDateKey(toLocalDateKey(nextDate));
      setYear(nextDate.getFullYear());
      setMonthIndex(nextDate.getMonth());
      return;
    }
    if (mode === "month" && calendarScope === "week") {
      const nextDate = addDays(fromLocalDateKey(selectedDateKey), -7);
      setSelectedDateKey(toLocalDateKey(nextDate));
      setYear(nextDate.getFullYear());
      setMonthIndex(nextDate.getMonth());
      return;
    }
    const nextYear = monthIndex === 0 ? year - 1 : year;
    const nextMonth = monthIndex === 0 ? 11 : monthIndex - 1;
    setYear(nextYear);
    setMonthIndex(nextMonth);
    setSelectedDateKey((prev) => pickDateForMonth(nextYear, nextMonth, prev));
  }

  function handleNextPeriod() {
    if (mode === "month" && calendarScope === "day") {
      const nextDate = addDays(fromLocalDateKey(selectedDateKey), 1);
      setSelectedDateKey(toLocalDateKey(nextDate));
      setYear(nextDate.getFullYear());
      setMonthIndex(nextDate.getMonth());
      return;
    }
    if (mode === "month" && calendarScope === "week") {
      const nextDate = addDays(fromLocalDateKey(selectedDateKey), 7);
      setSelectedDateKey(toLocalDateKey(nextDate));
      setYear(nextDate.getFullYear());
      setMonthIndex(nextDate.getMonth());
      return;
    }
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
    if (mode === "timeline" || (mode === "month" && (calendarScope === "day" || calendarScope === "week"))) {
      setScrollToNowToken((n) => n + 1);
    }
  }

  function handleOpenDayFromWeek(dateKey: string) {
    handleSelectDate(dateKey);
    setAnimateMode(true);
    setCalendarScope("day");
  }

  const activeCalendarOption =
    CALENDAR_SCOPE_OPTIONS.find((opt) => opt.key === calendarScope) ?? CALENDAR_SCOPE_OPTIONS[2];
  const isDayOrWeek = mode === "month" && (calendarScope === "day" || calendarScope === "week");
  const prevAriaLabel =
    mode === "month" && calendarScope === "day"
      ? "Ngày trước"
      : mode === "month" && calendarScope === "week"
        ? "Tuần trước"
        : "Tháng trước";
  const nextAriaLabel =
    mode === "month" && calendarScope === "day"
      ? "Ngày sau"
      : mode === "month" && calendarScope === "week"
        ? "Tuần sau"
        : "Tháng sau";
  const periodChipLabel =
    mode === "month" && calendarScope === "day"
      ? formatDayChipLabel(selectedDateKey)
      : mode === "month" && calendarScope === "week"
        ? formatWeekRangeLabel(getWeekDays(selectedDateKey))
        : `Tháng ${monthIndex + 1}`;
  const miniPickerCells = useMemo(
    () => (isDayOrWeek ? buildMonthGrid(pickerYear, pickerMonth) : []),
    [isDayOrWeek, pickerYear, pickerMonth]
  );
  const selectedWeekKeys = useMemo(() => {
    if (mode !== "month" || calendarScope !== "week") return new Set<string>();
    return new Set(getWeekDays(selectedDateKey).map((d) => d.key));
  }, [mode, calendarScope, selectedDateKey]);

  const hasSecondaryFilters = Boolean(query.trim() || kindFilter !== "all" || tagFilter);

  return (
    <div
      ref={plansRootRef}
      className="flex flex-col gap-5 lg:h-[calc(100dvh-4rem)] lg:flex-row lg:items-stretch lg:overflow-hidden"
    >
      {/* Left column: aligned page heading + Kho công việc / Reminder sidebar */}
      <div className="flex w-full shrink-0 flex-col gap-3.5 lg:min-h-0 lg:w-[276px]">
        <h1 className="shrink-0 text-2xl font-bold leading-8 tracking-tight text-slate-900">
          Kế hoạch
        </h1>

        <PlansSidebar
          sidebarTab={sidebarTab}
          onChangeTab={setSidebarTab}
          allPlans={allPlans}
          groups={savedGroups}
          onCreateGroup={handleCreateGroup}
          onRenameGroup={handleRenameGroup}
          onDeleteGroup={handleDeleteGroup}
          onChangeGroupColor={handleChangeGroupColor}
          onReorderGroups={handleReorderGroups}
          onQuickAdd={openCreateModal}
          onEdit={openEditModal}
          onToggleDone={(p) => void handleToggleDone(p)}
          onToggleStar={(p) => void handleToggleStar(p)}
          onMoveToDate={(p, key) => void handleMoveToDate(p, key)}
          onDelete={(p) => void handleDelete(p)}
        />
      </div>

      {/* Right column: pinned month header + toolbar, scrollable inner calendar/timeline */}
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 lg:min-h-0">
        <div className="shrink-0 space-y-3.5 md:pr-[18px]">
          <h2 className="text-2xl font-bold leading-8 tracking-tight text-slate-900">
            {formatMonthTitle(year, monthIndex)}
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div ref={calendarMenuRef} className="relative inline-flex items-center">
              <div className="glass-chrome isolate transform-gpu inline-flex items-center gap-1 rounded-full p-1">
                <button
                  type="button"
                  onClick={() => handleSelectMode("timeline")}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                    mode === "timeline"
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-700 hover:bg-white/55"
                  }`}
                >
                  Dòng thời gian
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode("month")}
                  aria-expanded={mode === "month" ? calendarMenuOpen : undefined}
                  aria-haspopup={mode === "month" ? "menu" : undefined}
                  className={`inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                    mode === "month"
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-700 hover:bg-white/55"
                  }`}
                >
                  <span>{mode === "month" ? activeCalendarOption.buttonLabel : "Lịch tháng"}</span>
                  {mode === "month" && (
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                        calendarMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  )}
                </button>
              </div>

              <AnimatedPanel
                open={calendarMenuOpen}
                className="glass-popover absolute top-full right-0 z-50 mt-2 w-40 rounded-2xl p-1.5"
              >
                <div role="menu" aria-label="Chọn kiểu hiển thị lịch" className="flex flex-col gap-0.5">
                  {CALENDAR_SCOPE_OPTIONS.map((opt) => {
                    const active = opt.key === calendarScope;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => handleSelectCalendarScope(opt.key)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition-all duration-150 hover:translate-x-0.5 ${
                          active
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </AnimatedPanel>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div ref={monthPickerRef} className="relative inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevPeriod}
                  aria-label={prevAriaLabel}
                  className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const anchor = fromLocalDateKey(selectedDateKey);
                    setPickerYear(isDayOrWeek ? anchor.getFullYear() : year);
                    setPickerMonth(isDayOrWeek ? anchor.getMonth() : monthIndex);
                    setMonthPickerOpen((prev) => !prev);
                  }}
                  aria-expanded={monthPickerOpen}
                  className="glass-control inline-flex h-8 items-center rounded-full px-4 text-xs font-semibold text-slate-900"
                >
                  {periodChipLabel}
                </button>
                <button
                  type="button"
                  onClick={handleNextPeriod}
                  aria-label={nextAriaLabel}
                  className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <AnimatedPanel
                  open={monthPickerOpen}
                  className="glass-popover absolute top-full left-1/2 z-50 mt-2 w-[272px] -translate-x-1/2 rounded-[24px] p-4"
                >
                  {isDayOrWeek ? (
                    <>
                      <div className="mb-3 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => {
                            if (pickerMonth === 0) {
                              setPickerYear((y) => y - 1);
                              setPickerMonth(11);
                            } else {
                              setPickerMonth((m) => m - 1);
                            }
                          }}
                          aria-label="Tháng trước"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-slate-900/10 hover:text-slate-950"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="text-sm font-bold text-slate-900">
                          Tháng {pickerMonth + 1}, {pickerYear}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (pickerMonth === 11) {
                              setPickerYear((y) => y + 1);
                              setPickerMonth(0);
                            } else {
                              setPickerMonth((m) => m + 1);
                            }
                          }}
                          aria-label="Tháng sau"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-slate-900/10 hover:text-slate-950"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-semibold text-slate-500">
                        {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => (
                          <span key={d}>{d}</span>
                        ))}
                      </div>
                      <div className="grid grid-cols-7 gap-y-1">
                        {miniPickerCells.map((cell) => {
                          const isSelectedDay = calendarScope === "day" && cell.key === selectedDateKey;
                          const inSelectedWeek = calendarScope === "week" && selectedWeekKeys.has(cell.key);
                          return (
                            <button
                              key={cell.key}
                              type="button"
                              onClick={() => {
                                handleSelectDate(cell.key);
                                setMonthPickerOpen(false);
                              }}
                              className={`flex h-8 w-full items-center justify-center text-xs font-semibold transition-colors duration-150 ${
                                isSelectedDay
                                  ? "rounded-full bg-slate-900 text-white shadow-sm"
                                  : inSelectedWeek
                                    ? "rounded-lg bg-sky-500/18 text-sky-900 hover:bg-sky-500/28"
                                    : cell.isToday
                                      ? "rounded-full ring-1 ring-slate-900/35 text-slate-900 hover:bg-slate-900/10"
                                      : cell.inCurrentMonth
                                        ? "rounded-full text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                                        : "rounded-full text-slate-400 hover:bg-slate-900/8 hover:text-slate-700"
                              }`}
                            >
                              {cell.date.getDate()}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mb-3 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setPickerYear((y) => y - 1)}
                          aria-label="Năm trước"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-slate-900/10 hover:text-slate-950"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="text-sm font-bold text-slate-900">{pickerYear}</span>
                        <button
                          type="button"
                          onClick={() => setPickerYear((y) => y + 1)}
                          aria-label="Năm sau"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-slate-900/10 hover:text-slate-950"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {Array.from({ length: 12 }, (_, m) => {
                          const active = pickerYear === year && m === monthIndex;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setYear(pickerYear);
                                setMonthIndex(m);
                                setSelectedDateKey((prev) =>
                                  pickDateForMonth(pickerYear, m, prev)
                                );
                                setMonthPickerOpen(false);
                              }}
                              className={`rounded-xl py-2 text-xs font-semibold transition-all duration-150 ${
                                active
                                  ? "bg-slate-900 text-white shadow-sm"
                                  : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                              }`}
                            >
                              Tháng {m + 1}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </AnimatedPanel>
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

          <AnimatedPanel
            open={showFilters || hasSecondaryFilters}
            className="glass-surface space-y-2.5 rounded-2xl p-3"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-500" />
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
              {allGroups.map((tag) => (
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
              {hasSecondaryFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setKindFilter("all");
                    setTagFilter(null);
                  }}
                  className="ml-auto text-xs font-semibold text-sky-700 hover:underline"
                >
                  Đặt lại
                </button>
              )}
            </div>
          </AnimatedPanel>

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

        <div
          className={
            mode === "month" && calendarScope !== "month"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "plans-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
          }
        >
          {!hasLoaded ? (
            <div className="glass-surface flex items-center justify-center gap-2 rounded-[24px] py-16 text-sm text-slate-700">
              <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
              <span>Đang tải kế hoạch…</span>
            </div>
          ) : mode === "timeline" ? (
            <div key="mode-timeline" className={animateMode ? "tab-enter" : undefined}>
              <PlansTimeline
                year={year}
                monthIndex={monthIndex}
                plans={filteredPlans}
                focusBucket="all"
                scrollToTodayToken={scrollToNowToken}
                skipInitialScroll={hasSavedScroll}
                onToggleDone={(p) => void handleToggleDone(p)}
                onToggleStar={(p) => void handleToggleStar(p)}
                onMoveToDate={(p, key) => void handleMoveToDate(p, key)}
                onEdit={openEditModal}
                onDelete={(p) => void handleDelete(p)}
                onQuickAdd={(dateKey) => openCreateModal(dateKey)}
              />
            </div>
          ) : calendarScope === "month" ? (
            <div
              key="mode-month"
              className={`${animateMode ? "tab-enter " : ""}lg:h-full lg:overflow-hidden`}
            >
              <PlansMonthGrid
                year={year}
                monthIndex={monthIndex}
                selectedDateKey={selectedDateKey}
                plans={filteredPlans}
                onSelectDate={handleSelectDate}
                onToggleDone={(p) => void handleToggleDone(p)}
                onToggleStar={(p) => void handleToggleStar(p)}
                onEdit={openEditModal}
                onMoveToDate={(p, key) => void handleMoveToDate(p, key)}
                onDelete={(p) => void handleDelete(p)}
                onQuickAdd={(dateKey) => openCreateModal(dateKey)}
              />
            </div>
          ) : (
            <div
              key={`mode-${calendarScope}`}
              className={`${animateMode ? "tab-enter " : ""}flex min-h-0 flex-1 flex-col`}
            >
              <PlansTimeGrid
                scope={calendarScope}
                selectedDateKey={selectedDateKey}
                plans={filteredPlans}
                scrollToNowToken={scrollToNowToken}
                skipInitialScroll={hasSavedScroll}
                onSelectDate={handleSelectDate}
                onOpenDay={handleOpenDayFromWeek}
                onEdit={openEditModal}
                onMoveToDate={(p, key) => void handleMoveToDate(p, key)}
                onMoveToDateTime={(p, key, h, m) => void handleMoveToDateTime(p, key, h, m)}
                onQuickAdd={(dateKey) => openCreateModal(dateKey)}
              />
            </div>
          )}
        </div>
      </div>

      <PlanModal
        open={modalOpen}
        initialPlan={editingPlan}
        defaultDateKey={modalDateKey}
        defaultGroup={modalDefaultGroup}
        groups={allGroups}
        saving={saving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
        onDelete={(p) => void handleDelete(p)}
      />

      <RecurringScopeModal
        open={pendingScopeAction !== null}
        action={pendingScopeAction?.action ?? "edit"}
        title={pendingScopeAction?.plan.title}
        onClose={() => setPendingScopeAction(null)}
        onConfirm={(scope) => {
          const current = pendingScopeAction;
          setPendingScopeAction(null);
          if (current) {
            void current.execute(scope);
          }
        }}
      />
    </div>
  );
}
