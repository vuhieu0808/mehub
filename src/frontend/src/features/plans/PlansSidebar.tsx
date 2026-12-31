import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Plus,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  addDays,
  comparePlans,
  fromLocalDateKey,
  isPlanOverdue,
  planOccursOnDateKey,
  toLocalDateKey,
} from "./dateUtils";
import { GlassDatePicker } from "./GlassPickers";

export type SidebarTab = "backlog" | "reminder";

interface PlansSidebarProps {
  sidebarTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  allPlans: PlanItem[];
  savedGroups: string[];
  onCreateGroup: (name: string) => void;
  onRemoveGroup: (name: string) => void;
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
  savedGroups,
  onCreateGroup,
  onRemoveGroup,
  onQuickAdd,
  onEdit,
  onToggleDone,
  onToggleStar,
  onMoveToDate,
  onDelete,
}: PlansSidebarProps) {
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [doneOpen, setDoneOpen] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    __default__: true,
  });
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    function handleOutside(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(null);
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [menu]);

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const tomorrowKey = toLocalDateKey(addDays(today, 1));

  // Unscheduled tasks grouped by first tag ("" -> "Cần làm")
  const backlogGroups = useMemo(() => {
    const unscheduled = allPlans
      .filter((p) => p.kind === "task" && !p.dueAt && p.status !== "done")
      .sort(comparePlans);

    const groupNames = new Set<string>(savedGroups);
    for (const p of unscheduled) {
      if (p.tags[0]) groupNames.add(p.tags[0]);
    }

    const result: Array<{
      id: string;
      label: string;
      groupTag: string | null;
      items: PlanItem[];
      canDelete: boolean;
    }> = [
      {
        id: "__default__",
        label: "Cần làm",
        groupTag: null,
        items: unscheduled.filter((p) => !p.tags[0]),
        canDelete: false,
      },
    ];

    for (const name of Array.from(groupNames).sort()) {
      const items = unscheduled.filter((p) => p.tags[0] === name);
      result.push({
        id: name,
        label: name,
        groupTag: name,
        items,
        canDelete: savedGroups.includes(name) && items.length === 0,
      });
    }
    return result;
  }, [allPlans, savedGroups]);

  // Reminder buckets
  const buckets = useMemo(() => {
    const now = new Date();
    const keyToday = toLocalDateKey(now);
    const overdue: PlanItem[] = [];
    const todayItems: PlanItem[] = [];
    const important: PlanItem[] = [];
    const upcoming: PlanItem[] = [];
    const done: PlanItem[] = [];

    for (const p of allPlans) {
      if (p.status === "done") {
        done.push(p);
        continue;
      }
      if (isPlanOverdue(p, now)) {
        overdue.push(p);
      }
      if (planOccursOnDateKey(p, keyToday)) {
        todayItems.push(p);
      }
      if (p.priority === 1 || p.priority === 2) {
        important.push(p);
      }
      const anchor = p.kind === "task" ? p.dueAt : p.startAt;
      if (anchor && toLocalDateKey(new Date(anchor)) > keyToday) {
        upcoming.push(p);
      }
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
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 236;
    const estHeight = 250;
    const left =
      rect.right + 12 + menuWidth <= window.innerWidth
        ? rect.right + 12
        : Math.max(12, window.innerWidth - menuWidth - 12);
    const top = Math.min(rect.top, Math.max(12, window.innerHeight - estHeight - 16));
    setMenu({ plan, mode, top, left, pickingDate: false });
  }

  function handleAddGroupSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    onCreateGroup(name);
    setExpandedGroups((prev) => ({ ...prev, [name]: true }));
    setNewGroupName("");
    setAddingGroup(false);
  }

  function toggleGroup(id: string) {
    setExpandedGroups((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  }

  function renderReminderSection(
    key: string,
    label: string,
    dotClass: string,
    items: PlanItem[],
    collapsible = false,
    isOpen = true,
    onToggleOpen?: () => void
  ) {
    return (
      <div key={key} className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 ${dotClass}`} />
            <span className="text-xs font-semibold text-slate-900">{label}</span>
            <span className="text-xs font-medium text-slate-600">• {items.length}</span>
          </div>
          {collapsible && (
            <button
              type="button"
              onClick={onToggleOpen}
              aria-label={isOpen ? "Thu gọn" : "Mở rộng"}
              className="rounded-full p-0.5 text-slate-500 hover:bg-white/50 hover:text-slate-900"
            >
              {isOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {isOpen && items.length > 0 && (
          <div className="space-y-1.5">
            {items.map((plan) => {
              const isDone = plan.status === "done";
              const isStarred = plan.priority === 1 || plan.priority === 2;
              const dateLabel = formatShortVN(plan.kind === "task" ? plan.dueAt : plan.startAt);
              return (
                <div
                  key={`${key}-${plan.id}`}
                  onClick={() => onEdit(plan)}
                  className={`flex cursor-pointer items-center gap-2 rounded-2xl border border-white/60 bg-white/50 px-2.5 py-2 transition hover:bg-white/70 ${
                    isDone ? "opacity-65" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleDone(plan);
                    }}
                    aria-label={isDone ? "Đánh dấu chưa xong" : "Đánh dấu xong"}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                      isDone
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-slate-500 bg-white/60 hover:border-slate-900"
                    }`}
                  >
                    {isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-xs font-medium ${
                        isDone ? "text-slate-600 line-through" : "text-slate-900"
                      }`}
                    >
                      {plan.title}
                    </p>
                    {dateLabel && (
                      <p className="truncate text-[10px] text-slate-600">{dateLabel}</p>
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
        {/* Top pill switch */}
        <div className="grid shrink-0 grid-cols-2 gap-1 rounded-full border border-white/60 bg-white/40 p-1">
          <button
            type="button"
            onClick={() => onChangeTab("backlog")}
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
            onClick={() => onChangeTab("reminder")}
            className={`rounded-full py-1.5 text-xs font-semibold transition ${
              sidebarTab === "reminder"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/40"
            }`}
          >
            Reminder
          </button>
        </div>

        {sidebarTab === "backlog" ? (
          <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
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
              {backlogGroups.map((group) => {
                const isOpen = expandedGroups[group.id] ?? true;
                return (
                  <div key={group.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1 px-1">
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 ${
                            group.id === "__default__" ? "bg-sky-700" : "bg-slate-400"
                          }`}
                        />
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {group.label}
                        </span>
                        <span className="shrink-0 text-xs font-medium text-slate-600">
                          • {group.items.length}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onQuickAdd("", group.groupTag)}
                          aria-label={`Thêm việc vào ${group.label}`}
                          className="rounded-full p-1 text-slate-500 transition hover:bg-white/60 hover:text-slate-900"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        {group.canDelete && (
                          <button
                            type="button"
                            onClick={() => onRemoveGroup(group.label)}
                            aria-label={`Xóa nhóm ${group.label}`}
                            className="rounded-full p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isOpen && group.items.length > 0 && (
                      <div className="space-y-1.5">
                        {group.items.map((plan) => (
                          <div
                            key={plan.id}
                            onClick={() => onEdit(plan)}
                            className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-white/60 bg-white/50 px-3 py-2 transition hover:bg-white/75"
                          >
                            <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-900">
                              {plan.title}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => openActionMenu(e, plan, "backlog")}
                              aria-label="Lên lịch hoặc tùy chọn"
                              className="shrink-0 rounded-full p-1 text-slate-600 transition hover:bg-white/75 hover:text-slate-900"
                            >
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {renderReminderSection("overdue", "Quá hạn", "bg-rose-400", buckets.overdue)}
            {renderReminderSection("today", "Hôm nay", "bg-sky-600", buckets.today)}
            {renderReminderSection("important", "Quan trọng", "bg-amber-400", buckets.important)}
            {renderReminderSection("upcoming", "Sắp tới", "bg-emerald-500", buckets.upcoming)}
            {renderReminderSection(
              "done",
              "Đã hoàn thành",
              "bg-slate-400",
              buckets.done,
              true,
              doneOpen,
              () => setDoneOpen((prev) => !prev)
            )}
          </div>
        )}
      </aside>

      {/* Fixed-position floating action menu (escapes sidebar overflow) */}
      {menu && (
        <div
          ref={menuRef}
          style={{ top: menu.top, left: menu.left }}
          className="glass-surface fixed z-50 w-[236px] rounded-2xl p-1.5 shadow-2xl"
        >
          {menu.pickingDate ? (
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
                  menu.plan.dueAt
                    ? toLocalDateKey(new Date(menu.plan.dueAt))
                    : menu.plan.startAt
                      ? toLocalDateKey(new Date(menu.plan.startAt))
                      : todayKey
                }
                onChange={(key) => {
                  const chosen = fromLocalDateKey(key);
                  if (!Number.isNaN(chosen.getTime())) {
                    onMoveToDate(menu.plan, key);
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
                  onMoveToDate(menu.plan, todayKey);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/70"
              >
                <ArrowRight className="h-4 w-4 text-slate-600" />
                <span>
                  {menu.mode === "backlog" ? "Thêm vào lịch hôm nay" : "Chuyển sang hôm nay"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onMoveToDate(menu.plan, tomorrowKey);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/70"
              >
                <History className="h-4 w-4 text-slate-600" />
                <span>Chuyển sang ngày mai</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setMenu((prev) => (prev ? { ...prev, pickingDate: true } : null))
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/70"
              >
                <Calendar className="h-4 w-4 text-slate-600" />
                <span>Chuyển sang ngày khác</span>
              </button>

              {menu.mode === "reminder" && menu.plan.kind === "task" && (
                <button
                  type="button"
                  onClick={() => {
                    onMoveToDate(menu.plan, null);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/70"
                >
                  <Undo2 className="h-4 w-4 text-slate-600" />
                  <span>Chuyển về kho công việc</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-900/10" />

              <button
                type="button"
                onClick={() => {
                  onDelete(menu.plan);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-semibold text-rose-600 transition hover:bg-rose-500/12"
              >
                <Trash2 className="h-4 w-4" />
                <span>{menu.mode === "backlog" ? "Xoá công việc" : "Xoá lời nhắc"}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
