import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  GripVertical,
  History,
  Plus,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { usePresenceValue } from "../../components/Motion";
import type { PlanGroup, PlanItem } from "../../lib/types";
export type { PlanGroup };
import {
  addDays,
  comparePlans,
  fromLocalDateKey,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
} from "./dateUtils";
import { GlassDatePicker } from "./GlassPickers";
import { PRIORITY_META } from "./priority";
import { expandPlansForRange } from "./recurrence";

export type SidebarTab = "backlog" | "reminder";

export const GROUP_COLORS = [
  { key: "bg-sky-700", label: "Xanh dương" },
  { key: "bg-indigo-500", label: "Chàm" },
  { key: "bg-emerald-500", label: "Xanh lá" },
  { key: "bg-amber-400", label: "Vàng" },
  { key: "bg-orange-500", label: "Cam" },
  { key: "bg-rose-400", label: "Đỏ hồng" },
  { key: "bg-pink-400", label: "Hồng" },
  { key: "bg-slate-400", label: "Xám" },
] as const;

interface PlansSidebarProps {
  sidebarTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  allPlans: PlanItem[];
  groups: PlanGroup[];
  onCreateGroup: (name: string) => void;
  onRenameGroup: (groupId: string, oldName: string, newName: string) => void;
  onDeleteGroup: (groupId: string, name: string) => void;
  onChangeGroupColor: (groupId: string, color: string) => void;
  onReorderGroups: (fromId: string, toIndex: number) => void;
  onQuickAdd: (dateKey?: string, group?: string | null) => void;
  onEdit: (plan: PlanItem) => void;
  onToggleDone: (plan: PlanItem) => void;
  onToggleStar: (plan: PlanItem) => void;
  onMoveToDate: (plan: PlanItem, dateKey: string | null) => void;
  onDelete: (plan: PlanItem) => void;
}

interface MenuState {
  plan: PlanItem;
  mode: "backlog" | "reminder";
  top: number;
  left: number;
  pickingDate: boolean;
}

interface ColorPopoverState {
  groupId: string;
  top: number;
  left: number;
}

interface DragState {
  groupId: string;
  pointerId: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  x: number;
  y: number;
  originIndex: number;
  targetIndex: number;
}

function formatShortVN(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export function PlansSidebar({
  sidebarTab,
  onChangeTab,
  allPlans,
  groups,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onChangeGroupColor,
  onReorderGroups,
  onQuickAdd,
  onEdit,
  onToggleDone,
  onToggleStar,
  onMoveToDate,
  onDelete,
}: PlansSidebarProps) {
  const [addingGroup, setAddingGroup] = useState(false);
  const [animateTab, setAnimateTab] = useState(false);

  function handleSelectTab(tab: SidebarTab) {
    if (tab === sidebarTab) return;
    setAnimateTab(true);
    onChangeTab(tab);
  }
  const [newGroupName, setNewGroupName] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedReminders, setExpandedReminders] = useState<Record<string, boolean>>({
    overdue: true,
    today: true,
    important: true,
    upcoming: true,
    done: true,
  });
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [drag, setDrag] = useState<DragState | null>(null);
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [colorPopover, setColorPopover] = useState<ColorPopoverState | null>(null);
  const { value: renderedMenu, isExiting: menuExiting } = usePresenceValue(menu, 180);
  const { value: renderedColor, isExiting: colorExiting } = usePresenceValue(colorPopover, 180);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const colorRef = useRef<HTMLDivElement | null>(null);
  const menuCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (menuCloseTimerRef.current !== null) {
        window.clearTimeout(menuCloseTimerRef.current);
      }
    };
  }, []);

  function cancelCloseMenu() {
    if (menuCloseTimerRef.current !== null) {
      window.clearTimeout(menuCloseTimerRef.current);
      menuCloseTimerRef.current = null;
    }
  }

  function scheduleCloseMenu() {
    cancelCloseMenu();
    menuCloseTimerRef.current = window.setTimeout(() => {
      setMenu(null);
      menuCloseTimerRef.current = null;
    }, 180);
  }

  useEffect(() => {
    if (!menu && !colorPopover) return;
    function handleOutside(e: MouseEvent) {
      if (menu && !menuRef.current?.contains(e.target as Node)) setMenu(null);
      if (colorPopover && !colorRef.current?.contains(e.target as Node)) setColorPopover(null);
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenu(null);
        setColorPopover(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [menu, colorPopover]);

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const yesterdayKey = toLocalDateKey(addDays(today, -1));
  const tomorrowKey = toLocalDateKey(addDays(today, 1));

  // Unscheduled tasks matched into ordered `groups`
  const backlogGroups = useMemo(() => {
    const unscheduled = allPlans
      .filter((p) => p.kind === "task" && !p.dueAt && p.status !== "done")
      .sort(comparePlans);

    const defaultGroup =
      groups.find((g) => g.name === "Cần làm") ?? groups[0];

    return groups.map((g) => ({
      ...g,
      items: unscheduled.filter((p) => {
        if (p.tags[0] === g.name) return true;
        // Keep untagged backlog tasks attached to their home group even after reordering
        if (!p.tags[0] && g.id === defaultGroup?.id) return true;
        return false;
      }),
    }));
  }, [allPlans, groups]);

  useEffect(() => {
    if (!drag) return;
    const activeDrag = drag;

    function handlePointerMove(e: PointerEvent) {
      if (e.pointerId !== activeDrag.pointerId) return;
      const ordered = backlogGroups.filter((g) => g.id !== activeDrag.groupId);
      let nextTarget = ordered.length;
      for (let i = 0; i < ordered.length; i++) {
        const el = groupRefs.current[ordered[i].id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          nextTarget = i;
          break;
        }
      }
      setDrag((prev) =>
        prev
          ? {
              ...prev,
              x: e.clientX - prev.offsetX,
              y: e.clientY - prev.offsetY,
              targetIndex: nextTarget,
            }
          : null
      );
    }

    function handlePointerUp(e: PointerEvent) {
      if (e.pointerId !== activeDrag.pointerId) return;
      setDrag((current) => {
        if (current && current.targetIndex !== current.originIndex) {
          onReorderGroups(current.groupId, current.targetIndex);
        }
        return null;
      });
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [drag?.pointerId, drag?.groupId, backlogGroups, onReorderGroups]);

  function startGroupDrag(e: React.PointerEvent<HTMLSpanElement>, groupId: string, originIndex: number) {
    if (e.button !== 0 || editingGroupId) return;
    e.preventDefault();
    const container = groupRefs.current[groupId];
    if (!container) return;
    const rect = container.getBoundingClientRect();
    setMenu(null);
    setColorPopover(null);
    setDrag({
      groupId,
      pointerId: e.pointerId,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      originIndex,
      targetIndex: originIndex,
    });
  }

  const buckets = useMemo(() => {
    const now = new Date();
    const expanded = expandPlansForRange(
      allPlans,
      toLocalDateKey(addDays(now, -7)),
      toLocalDateKey(addDays(now, 30))
    );
    const keyToday = toLocalDateKey(now);
    const overdue: PlanItem[] = [];
    const todayItems: PlanItem[] = [];
    const important: PlanItem[] = [];
    const upcoming: PlanItem[] = [];
    const done: PlanItem[] = [];

    for (const p of expanded) {
      if (p.status === "done") {
        done.push(p);
        continue;
      }
      if (isPlanOverdue(p, now)) overdue.push(p);
      if (planOccursOnDateKey(p, keyToday)) todayItems.push(p);
      if (p.priority === 1 || p.priority === 2) important.push(p);
      const anchor = p.kind === "task" ? p.dueAt : p.startAt;
      if (anchor && toLocalDateKey(new Date(anchor)) > keyToday) upcoming.push(p);
    }
    return {
      overdue: overdue.sort(comparePlans),
      today: todayItems.sort(comparePlans),
      important: important.sort(comparePlans),
      upcoming: upcoming.sort(comparePlans),
      done: done.sort(comparePlans),
    };
  }, [allPlans]);

  function openActionMenu(
    e: React.MouseEvent<HTMLButtonElement>,
    plan: PlanItem,
    mode: "backlog" | "reminder"
  ) {
    e.stopPropagation();
    cancelCloseMenu();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 236;
    const estHeight = 250;
    const left =
      rect.right + 12 + menuWidth <= window.innerWidth
        ? rect.right + 12
        : Math.max(12, window.innerWidth - menuWidth - 12);
    const top = Math.min(rect.top, Math.max(12, window.innerHeight - estHeight - 16));
    setColorPopover(null);
    setMenu({ plan, mode, top, left, pickingDate: false });
  }

  function openColorPicker(e: React.MouseEvent<HTMLButtonElement>, groupId: string) {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popWidth = 176;
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popWidth - 12);
    const top = Math.min(rect.bottom + 8, window.innerHeight - 104);
    setMenu(null);
    setColorPopover((prev) => (prev?.groupId === groupId ? null : { groupId, top, left }));
  }

  function handleAddGroupSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    onCreateGroup(name);
    setNewGroupName("");
    setAddingGroup(false);
  }

  function startEditGroup(g: PlanGroup) {
    setEditingGroupId(g.id);
    setEditingGroupName(g.name);
  }

  function commitEditGroup(g: PlanGroup) {
    const trimmed = editingGroupName.trim();
    if (trimmed && trimmed !== g.name) {
      onRenameGroup(g.id, g.name, trimmed);
    }
    setEditingGroupId(null);
  }

  function renderReminderSection(
    key: string,
    label: string,
    dotClass: string,
    items: PlanItem[],
    quickAddDateKey?: string
  ) {
    const isOpen = expandedReminders[key] ?? true;
    return (
      <div key={key} className="group/rem space-y-1.5 rounded-2xl p-1 transition-all duration-200">
        <div className="flex items-center justify-between gap-1 px-1 py-0.5">
          {/* Expand / collapse chevron matching Kho công việc */}
          <button
            type="button"
            onClick={() =>
              setExpandedReminders((prev) => ({
                ...prev,
                [key]: !(prev[key] ?? true),
              }))
            }
            aria-expanded={isOpen}
            aria-label={isOpen ? `Thu gọn ${label}` : `Mở rộng ${label}`}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-white/60 hover:text-slate-900"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                isOpen ? "rotate-0" : "-rotate-90"
              }`}
            />
          </button>

          <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 ${dotClass}`} />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900">
            {label}{" "}
            <span className="font-medium text-slate-600">• {items.length}</span>
          </span>

          {quickAddDateKey !== undefined && (
            <button
              type="button"
              onClick={() => onQuickAdd(quickAddDateKey || undefined)}
              title={`Thêm vào ${label}`}
              aria-label={`Thêm vào ${label}`}
              className="inline-flex shrink-0 translate-y-0.5 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium text-slate-600 opacity-0 transition-all duration-150 hover:bg-white/60 hover:text-slate-900 group-hover/rem:translate-y-0 group-hover/rem:opacity-100 focus:opacity-100"
            >
              <Plus className="h-3 w-3 shrink-0" />
              <span className="hidden sm:inline">Thêm</span>
            </button>
          )}
        </div>

        {isOpen && items.length > 0 && (
          <div className="animate-rise-in space-y-1.5">
            {items.map((plan) => {
              const isDone = plan.status === "done";
              const isStarred = plan.priority === 1 || plan.priority === 2;
              const overdue = isPlanOverdue(plan);
              const meta = PRIORITY_META[plan.priority];
              const dateLabel = formatShortVN(plan.kind === "task" ? plan.dueAt : plan.startAt);
              return (
                <div
                  key={`${key}-${plan.id}`}
                  onClick={() => onEdit(plan)}
                  className={`flex cursor-pointer items-center gap-2 rounded-2xl border px-2.5 py-2 transition-all duration-150 hover:-translate-y-px hover:shadow-sm ${
                    overdue
                      ? "border-rose-500/35 border-l-[3px] border-l-rose-500 bg-rose-500/8"
                      : `border-white/60 bg-white/50 hover:bg-white/70 ${meta.borderClass}`
                  } ${isDone ? "opacity-65" : ""}`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleDone(plan);
                    }}
                    aria-label={isDone ? "Đánh dấu chưa xong" : "Đánh dấu xong"}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      isDone
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : overdue
                          ? "border-rose-500 bg-white/60 text-rose-600"
                          : `${meta.ringClass} bg-white/60`
                    }`}
                  >
                    {isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p
                        className={`min-w-0 truncate text-xs font-medium ${
                          isDone ? "text-slate-600 line-through" : "text-slate-900"
                        }`}
                      >
                        {plan.title}
                      </p>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-[1px] text-[9px] font-semibold leading-none ${
                          overdue
                            ? "border-rose-500/30 bg-rose-500/15 text-rose-700"
                            : meta.badgeClass
                        }`}
                      >
                        {meta.code}
                      </span>
                    </div>
                    {dateLabel && (
                      <p
                        className={`truncate text-[10px] ${
                          overdue ? "font-medium text-rose-700" : "text-slate-600"
                        }`}
                      >
                        {dateLabel}
                      </p>
                    )}
                  </div>

                  {!isDone && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleStar(plan);
                        }}
                        aria-label={isStarred ? "Bỏ quan trọng" : "Đánh dấu quan trọng"}
                        className="rounded-full p-1 text-slate-500 transition hover:bg-white/70 hover:text-amber-500"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            isStarred ? "fill-amber-400 text-amber-500" : ""
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => openActionMenu(e, plan, "reminder")}
                        onMouseEnter={(e) => openActionMenu(e, plan, "reminder")}
                        onMouseLeave={scheduleCloseMenu}
                        aria-label="Tùy chọn di chuyển"
                        className="rounded-full p-1 text-slate-600 transition hover:bg-white/70 hover:text-slate-900"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <aside className="glass-surface flex flex-col rounded-[26px] p-3.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        <div className="grid shrink-0 grid-cols-2 gap-1 rounded-full border border-white/60 bg-white/40 p-1">
          <button
            type="button"
            onClick={() => handleSelectTab("backlog")}
            className={`rounded-full py-1.5 text-xs font-semibold transition-colors duration-150 ${
              sidebarTab === "backlog"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55"
            }`}
          >
            Kho công việc
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab("reminder")}
            className={`rounded-full py-1.5 text-xs font-semibold transition-colors duration-150 ${
              sidebarTab === "reminder"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55"
            }`}
          >
            Reminder
          </button>
        </div>

        {sidebarTab === "backlog" ? (
          <div
            key="tab-backlog"
            className={`${animateTab ? "animate-rise-in " : ""}mt-3 flex min-h-0 flex-1 flex-col gap-3`}
          >
            {addingGroup ? (
              <form onSubmit={handleAddGroupSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Tên nhóm mới…"
                  autoFocus
                  className="min-w-0 flex-1 rounded-full border border-white/65 bg-white/60 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 outline-none"
                />
                <button
                  type="submit"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white"
                  aria-label="Lưu nhóm"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingGroup(false);
                    setNewGroupName("");
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-white/50"
                  aria-label="Hủy"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingGroup(true)}
                className="inline-flex w-fit items-center gap-1.5 px-1 text-xs font-medium text-slate-600 transition hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm nhóm</span>
              </button>
            )}

            <div className="space-y-3">
              {(() => {
                const others = drag
                  ? backlogGroups.filter((g) => g.id !== drag.groupId)
                  : backlogGroups;
                const draggedGroup = drag
                  ? backlogGroups.find((g) => g.id === drag.groupId) ?? null
                  : null;

                const rendered: React.ReactNode[] = [];
                for (let i = 0; i <= others.length; i++) {
                  if (drag && draggedGroup && i === drag.targetIndex) {
                    rendered.push(
                      <div
                        key="__drop-preview__"
                        style={{ height: Math.max(36, Math.min(drag.height, 140)) }}
                        className="rounded-2xl border-2 border-dashed border-sky-500/55 bg-sky-500/10 transition-all duration-150"
                      />
                    );
                  }
                  const group = others[i];
                  if (!group) continue;
                  const originalIdx = backlogGroups.findIndex((g) => g.id === group.id);
                  const isOpen = expandedGroups[group.id] ?? true;
                  const isEditing = editingGroupId === group.id;

                  rendered.push(
                    <div
                      key={group.id}
                      ref={(el) => {
                        groupRefs.current[group.id] = el;
                      }}
                      className="group/grp space-y-1.5 rounded-2xl p-1 transition-all duration-200"
                    >
                      <div className="flex items-center justify-between gap-1 px-1 py-0.5">
                        {/* Expand / collapse chevron */}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [group.id]: !(prev[group.id] ?? true),
                            }))
                          }
                          aria-expanded={isOpen}
                          aria-label={isOpen ? `Thu gọn ${group.name}` : `Mở rộng ${group.name}`}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-white/60 hover:text-slate-900"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-200 ${
                              isOpen ? "rotate-0" : "-rotate-90"
                            }`}
                          />
                        </button>

                        {/* Clickable color dot */}
                        <button
                          type="button"
                          onClick={(e) => openColorPicker(e, group.id)}
                          title="Đổi màu nhóm"
                          aria-label={`Đổi màu nhóm ${group.name}`}
                          className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 transition hover:scale-125 ${group.color}`}
                        />

                        {isEditing ? (
                          <div className="flex min-w-0 flex-1 items-center gap-1">
                            <input
                              type="text"
                              value={editingGroupName}
                              onChange={(e) => setEditingGroupName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitEditGroup(group);
                                } else if (e.key === "Escape") {
                                  setEditingGroupId(null);
                                }
                              }}
                              onBlur={() => commitEditGroup(group)}
                              autoFocus
                              className="min-w-0 flex-1 rounded-lg border border-white/70 bg-white/75 px-2 py-0.5 text-xs font-semibold text-slate-900 outline-none"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                onDeleteGroup(group.id, group.name);
                                setEditingGroupId(null);
                              }}
                              title={`Xóa nhóm ${group.name}`}
                              aria-label={`Xóa nhóm ${group.name}`}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-700 transition hover:bg-rose-500/25"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditGroup(group)}
                              title="Bấm để đổi tên hoặc xóa nhóm"
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            >
                              <span className="truncate text-xs font-semibold text-slate-900 hover:text-sky-800">
                                {group.name}
                              </span>
                              <span className="shrink-0 text-xs font-medium text-slate-600">
                                • {group.items.length}
                              </span>
                            </button>

                            <div className="flex shrink-0 items-center gap-1">
                              {/* Bottom-up hover "+ Thêm" right to the left of drag handle (no layout shift) */}
                              <button
                                type="button"
                                onClick={() => onQuickAdd("", group.name)}
                                title={`Thêm task vào ${group.name}`}
                                aria-label={`Thêm task vào ${group.name}`}
                                className="inline-flex shrink-0 translate-y-0.5 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium text-slate-600 opacity-0 transition-all duration-150 hover:bg-white/60 hover:text-slate-900 group-hover/grp:translate-y-0 group-hover/grp:opacity-100 focus:opacity-100"
                              >
                                <Plus className="h-3 w-3 shrink-0" />
                                <span className="hidden sm:inline">Thêm</span>
                              </button>

                              {/* Pointer drag handle */}
                              <span
                                title="Kéo để sắp xếp"
                                onPointerDown={(e) => startGroupDrag(e, group.id, originalIdx)}
                                className="cursor-grab touch-none rounded-full p-0.5 text-slate-500/75 transition hover:scale-110 hover:bg-white/60 hover:text-slate-900 active:scale-95 active:cursor-grabbing"
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      {isOpen && group.items.length > 0 && (
                        <div className="animate-rise-in space-y-1.5">
                          {group.items.map((plan) => {
                            const meta = PRIORITY_META[plan.priority];
                            return (
                              <div
                                key={plan.id}
                                onClick={() => onEdit(plan)}
                                className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-white/60 bg-white/50 px-3 py-2 transition-all duration-150 hover:-translate-y-px hover:bg-white/75 hover:shadow-sm ${meta.borderClass}`}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <span className="min-w-0 truncate text-xs font-medium text-slate-900">
                                    {plan.title}
                                  </span>
                                  <span
                                    className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-[1px] text-[9px] font-semibold leading-none ${meta.badgeClass}`}
                                  >
                                    {meta.code}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => openActionMenu(e, plan, "backlog")}
                                  onMouseEnter={(e) => openActionMenu(e, plan, "backlog")}
                                  onMouseLeave={scheduleCloseMenu}
                                  aria-label="Lên lịch hoặc tùy chọn"
                                  className="shrink-0 rounded-full p-1 text-slate-600 transition hover:bg-white/75 hover:text-slate-900"
                                >
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }
                return rendered;
              })()}
            </div>
          </div>
        ) : (
          <div
            key="tab-reminder"
            className={`${animateTab ? "animate-rise-in " : ""}mt-4 space-y-2.5`}
          >
            {renderReminderSection("overdue", "Quá hạn", "bg-rose-400", buckets.overdue, yesterdayKey)}
            {renderReminderSection("today", "Hôm nay", "bg-sky-600", buckets.today, todayKey)}
            {renderReminderSection("important", "Quan trọng", "bg-amber-400", buckets.important)}
            {renderReminderSection("upcoming", "Sắp tới", "bg-emerald-500", buckets.upcoming, tomorrowKey)}
            {renderReminderSection("done", "Đã hoàn thành", "bg-slate-400", buckets.done)}
          </div>
        )}
      </aside>

      {/* Floating dragged group ghost following cursor */}
      {drag && (() => {
        const dragged = backlogGroups.find((g) => g.id === drag.groupId);
        if (!dragged) return null;
        return (
          <div
            style={{
              position: "fixed",
              left: 0,
              top: 0,
              width: drag.width,
              transform: `translate3d(${drag.x}px, ${drag.y}px, 0) scale(1.03)`,
              pointerEvents: "none",
            }}
            className="glass-surface z-[60] space-y-1.5 rounded-2xl p-2 shadow-2xl ring-1 ring-white/80"
          >
            <div className="flex items-center gap-1.5 px-1">
              <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 ${dragged.color}`} />
              <span className="truncate text-xs font-semibold text-slate-900">{dragged.name}</span>
              <span className="text-xs font-medium text-slate-600">• {dragged.items.length}</span>
              <GripVertical className="ml-auto h-3.5 w-3.5 text-slate-700" />
            </div>
            {dragged.items.slice(0, 2).map((plan) => (
              <div
                key={plan.id}
                className="truncate rounded-xl border border-white/60 bg-white/55 px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                {plan.title}
              </div>
            ))}
            {dragged.items.length > 2 && (
              <p className="px-2 text-[10px] font-medium text-slate-600">
                +{dragged.items.length - 2} việc khác
              </p>
            )}
          </div>
        );
      })()}

      {/* Color picker popover */}
      {renderedColor && (
        <div
          ref={colorRef}
          style={{ top: renderedColor.top, left: renderedColor.left }}
          className={`glass-popover fixed z-50 w-[176px] rounded-2xl p-2.5 ${
            colorExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
          }`}
        >
          <p className="mb-2 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Chọn màu nhóm
          </p>
          <div className="grid grid-cols-4 gap-2">
            {GROUP_COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-label={c.label}
                title={c.label}
                onClick={() => {
                  onChangeGroupColor(renderedColor.groupId, c.key);
                  setColorPopover(null);
                }}
                className={`h-7 w-7 rounded-full ring-2 ring-white/80 transition hover:scale-110 ${c.key}`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Fixed-position floating action menu */}
      {renderedMenu && (
        <div
          ref={menuRef}
          style={{ top: renderedMenu.top, left: renderedMenu.left }}
          onMouseEnter={cancelCloseMenu}
          onMouseLeave={scheduleCloseMenu}
          className={`glass-popover fixed z-50 w-[236px] rounded-2xl p-1.5 ${
            menuExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
          }`}
        >
          {renderedMenu.pickingDate ? (
            <div className="p-1">
              <div className="mb-1 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-800">Chọn ngày</span>
                <button
                  type="button"
                  onClick={() => setMenu((prev) => (prev ? { ...prev, pickingDate: false } : null))}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Quay lại
                </button>
              </div>
              <GlassDatePicker
                value={
                  renderedMenu.plan.dueAt
                    ? toLocalDateKey(new Date(renderedMenu.plan.dueAt))
                    : renderedMenu.plan.startAt
                      ? toLocalDateKey(new Date(renderedMenu.plan.startAt))
                      : todayKey
                }
                onChange={(key) => {
                  const chosen = fromLocalDateKey(key);
                  if (!Number.isNaN(chosen.getTime())) {
                    onMoveToDate(renderedMenu.plan, key);
                  }
                  setMenu(null);
                }}
              />
            </div>
          ) : (
            <div className="space-y-0.5 text-xs font-medium text-slate-800">
              <button
                type="button"
                onClick={() => {
                  onMoveToDate(renderedMenu.plan, todayKey);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
              >
                <ArrowRight className="h-4 w-4 text-slate-600" />
                <span>
                  {renderedMenu.mode === "backlog" ? "Thêm vào lịch hôm nay" : "Chuyển sang hôm nay"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onMoveToDate(renderedMenu.plan, tomorrowKey);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
              >
                <History className="h-4 w-4 text-slate-600" />
                <span>Chuyển sang ngày mai</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setMenu((prev) => (prev ? { ...prev, pickingDate: true } : null))
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
              >
                <Calendar className="h-4 w-4 text-slate-600" />
                <span>Chuyển sang ngày khác</span>
              </button>

              {renderedMenu.mode === "reminder" && renderedMenu.plan.kind === "task" && (
                <button
                  type="button"
                  onClick={() => {
                    onMoveToDate(renderedMenu.plan, null);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                >
                  <Undo2 className="h-4 w-4 text-slate-600" />
                  <span>Chuyển về kho công việc</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-900/10" />

              <button
                type="button"
                onClick={() => {
                  onDelete(renderedMenu.plan);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-semibold text-rose-600 transition-all duration-150 hover:translate-x-0.5 hover:bg-rose-500/15"
              >
                <Trash2 className="h-4 w-4" />
                <span>{renderedMenu.mode === "backlog" ? "Xoá công việc" : "Xoá lời nhắc"}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
