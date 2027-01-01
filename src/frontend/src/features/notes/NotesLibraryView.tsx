import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, GripVertical, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteEditorPane } from "./NoteEditorPane";
import {
  NoteGroupColorPopover,
  type NoteColorPopoverState,
} from "./NoteGroupColorPopover";
import type { NoteFormPayload } from "./NoteModal";
import { formatNoteDate, getNoteGroupKey, UNGROUPED_KEY } from "./noteUtils";

interface GroupDragState {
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

interface NotesLibraryViewProps {
  groups: NoteGroup[];
  notes: NoteItem[];
  selectedGroupKey: string;
  selectedNoteId: string | null;
  onSelectGroup: (key: string) => void;
  onSelectNote: (noteId: string | null) => void;
  onOpenAddGroup: () => void;
  onRenameGroup: (groupId: string, oldName: string, newName: string) => void;
  onChangeGroupColor: (groupId: string, color: string) => void;
  onDeleteGroup: (groupId: string, name: string) => void;
  onReorderGroups: (fromId: string, toIndex: number) => void;
  onCreateNoteInGroup: (groupName: string | null) => void;
  onMoveNoteToGroup: (note: NoteItem, groupName: string | null) => void;
  onUpdateNote: (noteId: string, payload: NoteFormPayload) => Promise<boolean>;
  onDeleteNote: (note: NoteItem) => Promise<void>;
}

export function NotesLibraryView({
  groups,
  notes,
  selectedGroupKey,
  selectedNoteId,
  onSelectGroup,
  onSelectNote,
  onOpenAddGroup,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
  onReorderGroups,
  onCreateNoteInGroup,
  onMoveNoteToGroup,
  onUpdateNote,
  onDeleteNote,
}: NotesLibraryViewProps) {
  const [drag, setDrag] = useState<GroupDragState | null>(null);
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteGroupKey, setDragOverNoteGroupKey] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [colorPopover, setColorPopover] = useState<NoteColorPopoverState | null>(null);
  const [mobileStep, setMobileStep] = useState<"groups" | "list" | "editor">("list");

  useEffect(() => {
    if (!drag) return;
    const activeDrag = drag;

    function handlePointerMove(e: PointerEvent) {
      if (e.pointerId !== activeDrag.pointerId) return;
      const ordered = groups.filter((g) => g.id !== activeDrag.groupId);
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
  }, [drag?.pointerId, drag?.groupId, groups, onReorderGroups]);

  function startGroupDrag(
    e: React.PointerEvent<HTMLSpanElement>,
    groupId: string,
    originIndex: number
  ) {
    if (e.button !== 0 || editingGroupId) return;
    e.preventDefault();
    e.stopPropagation();
    const container = groupRefs.current[groupId];
    if (!container) return;
    const rect = container.getBoundingClientRect();
    setColorPopover(null);
    setDraggingNoteId(null);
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

  function openColorPicker(e: React.MouseEvent<HTMLButtonElement>, groupId: string) {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popWidth = 176;
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popWidth - 12);
    const top = Math.min(rect.bottom + 8, window.innerHeight - 110);
    setColorPopover((prev) => (prev?.groupId === groupId ? null : { groupId, top, left }));
  }

  function startEditGroup(e: React.MouseEvent<HTMLButtonElement>, group: NoteGroup) {
    e.stopPropagation();
    onSelectGroup(group.name);
    setColorPopover(null);
    setEditingGroupId(group.id);
    setEditingGroupName(group.name);
  }

  function commitEditGroup(group: NoteGroup) {
    const trimmed = editingGroupName.trim();
    if (trimmed && trimmed !== group.name) {
      onRenameGroup(group.id, group.name, trimmed);
    }
    setEditingGroupId(null);
  }

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    let ungrouped = 0;
    for (const note of notes) {
      const key = getNoteGroupKey(note, groups);
      if (key === UNGROUPED_KEY) ungrouped++;
      else map.set(key, (map.get(key) ?? 0) + 1);
    }
    return { map, ungrouped };
  }, [groups, notes]);

  const activeNotes = useMemo(
    () => notes.filter((n) => getNoteGroupKey(n, groups) === selectedGroupKey),
    [notes, groups, selectedGroupKey]
  );

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId]
  );

  const activeGroupLabel =
    selectedGroupKey === UNGROUPED_KEY ? "Chưa phân nhóm" : selectedGroupKey;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:items-stretch lg:overflow-hidden">
      {/* Left pane: Note groups */}
      <aside
        className={`glass-surface flex w-full shrink-0 flex-col rounded-[28px] p-4 lg:w-[232px] lg:min-h-0 ${
          mobileStep !== "groups" ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900">Nhóm ghi chú</h2>
          <button
            type="button"
            onClick={onOpenAddGroup}
            className="glass-control inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
          >
            <Plus className="h-3 w-3" />
            <span>Thêm nhóm</span>
          </button>
        </div>

        <div className="-mr-1.5 flex-1 space-y-2 overflow-y-auto pr-1.5">
          {(() => {
            const others = drag ? groups.filter((g) => g.id !== drag.groupId) : groups;
            const draggedGroup = drag
              ? groups.find((g) => g.id === drag.groupId) ?? null
              : null;

            const rendered: React.ReactNode[] = [];
            for (let i = 0; i <= others.length; i++) {
              if (drag && draggedGroup && i === drag.targetIndex) {
                rendered.push(
                  <div
                    key="__drop-preview__"
                    style={{ height: Math.max(40, drag.height) }}
                    className="rounded-2xl border-2 border-dashed border-sky-500/55 bg-sky-500/10 transition-all duration-150"
                  />
                );
              }
              const g = others[i];
              if (!g) continue;
              const originalIdx = groups.findIndex((item) => item.id === g.id);
              const active = selectedGroupKey === g.name;
              const count = counts.map.get(g.name) ?? 0;
              const isEditing = editingGroupId === g.id;
              const isDropNoteTarget = Boolean(draggingNoteId) && dragOverNoteGroupKey === g.name;

              rendered.push(
                <div
                  key={g.id}
                  ref={(el) => {
                    groupRefs.current[g.id] = el;
                  }}
                  onDragOver={(e) => {
                    if (!draggingNoteId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverNoteGroupKey !== g.name) setDragOverNoteGroupKey(g.name);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    if (draggingNoteId && dragOverNoteGroupKey === g.name) {
                      setDragOverNoteGroupKey(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!draggingNoteId) return;
                    e.preventDefault();
                    const draggedNote = notes.find((n) => n.id === draggingNoteId);
                    if (draggedNote && getNoteGroupKey(draggedNote, groups) !== g.name) {
                      onMoveNoteToGroup(draggedNote, g.name);
                    }
                    setDraggingNoteId(null);
                    setDragOverNoteGroupKey(null);
                  }}
                  onClick={() => {
                    if (isEditing) return;
                    onSelectGroup(g.name);
                    setMobileStep("list");
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (isEditing) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectGroup(g.name);
                      setMobileStep("list");
                    }
                  }}
                  className={`group/grp flex cursor-pointer items-center gap-1.5 rounded-2xl border px-3 py-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                    active
                      ? "border-white/90 bg-white/85 shadow-sm"
                      : "border-white/65 bg-white/50"
                  } ${isDropNoteTarget ? "ring-2 ring-dashed ring-sky-500/60" : ""}`}
                >
                  <button
                    type="button"
                    onClick={(e) => openColorPicker(e, g.id)}
                    title="Đổi màu nhóm"
                    aria-label={`Đổi màu nhóm ${g.name}`}
                    className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 transition hover:scale-125 ${g.color}`}
                  />

                  {isEditing ? (
                    <div
                      className="flex min-w-0 flex-1 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        maxLength={40}
                        value={editingGroupName}
                        onChange={(e) => setEditingGroupName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitEditGroup(g);
                          } else if (e.key === "Escape") {
                            setEditingGroupId(null);
                          }
                        }}
                        onBlur={() => commitEditGroup(g)}
                        autoFocus
                        className="min-w-0 flex-1 rounded-lg border border-white/70 bg-white/85 px-2 py-0.5 text-xs font-semibold text-slate-900 outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onDeleteGroup(g.id, g.name);
                          setEditingGroupId(null);
                        }}
                        title={`Xóa nhóm ${g.name}`}
                        aria-label={`Xóa nhóm ${g.name}`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-700 transition hover:scale-110 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-slate-900">
                        {g.name}
                      </span>

                      <span className="shrink-0 text-[11px] font-semibold text-slate-500 group-hover/grp:hidden group-focus-within/grp:hidden">
                        {count}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => startEditGroup(e, g)}
                        title="Đổi tên hoặc xóa nhóm"
                        aria-label={`Đổi tên nhóm ${g.name}`}
                        className="hidden h-5 w-5 shrink-0 animate-rise-in items-center justify-center rounded-full text-slate-500 transition hover:scale-110 hover:bg-slate-900/10 hover:text-slate-900 group-hover/grp:inline-flex group-focus-within/grp:inline-flex"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>

                      <span
                        onPointerDown={(e) => startGroupDrag(e, g.id, originalIdx)}
                        title="Kéo để sắp xếp nhóm"
                        aria-label={`Di chuyển nhóm ${g.name}`}
                        onClick={(e) => e.stopPropagation()}
                        className="shrink-0 cursor-grab touch-none rounded-full p-0.5 text-slate-500/75 transition hover:scale-110 hover:bg-white/60 hover:text-slate-900 active:scale-95 active:cursor-grabbing"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                    </>
                  )}
                </div>
              );
            }
            return rendered;
          })()}

          {counts.ungrouped > 0 && (
            <button
              type="button"
              onDragOver={(e) => {
                if (!draggingNoteId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dragOverNoteGroupKey !== UNGROUPED_KEY) {
                  setDragOverNoteGroupKey(UNGROUPED_KEY);
                }
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                if (dragOverNoteGroupKey === UNGROUPED_KEY) setDragOverNoteGroupKey(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (!draggingNoteId) return;
                const draggedNote = notes.find((n) => n.id === draggingNoteId);
                if (draggedNote && getNoteGroupKey(draggedNote, groups) !== UNGROUPED_KEY) {
                  onMoveNoteToGroup(draggedNote, null);
                }
                setDraggingNoteId(null);
                setDragOverNoteGroupKey(null);
              }}
              onClick={() => {
                onSelectGroup(UNGROUPED_KEY);
                setMobileStep("list");
              }}
              className={`flex w-full items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                selectedGroupKey === UNGROUPED_KEY
                  ? "border-white/90 bg-white/85 shadow-sm"
                  : "border-white/65 bg-white/50"
              } ${
                Boolean(draggingNoteId) && dragOverNoteGroupKey === UNGROUPED_KEY
                  ? "ring-2 ring-dashed ring-sky-500/60"
                  : ""
              }`}
            >
              <span className="h-3 w-3 shrink-0 rounded-full bg-slate-300" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700">
                Chưa phân nhóm
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                {counts.ungrouped}
              </span>
            </button>
          )}
        </div>
      </aside>

      {/* Middle pane: Notes list for selected group */}
      <section
        className={`flex w-full shrink-0 flex-col lg:w-[248px] lg:min-h-0 ${
          mobileStep !== "list" ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-900/12 pb-2.5 md:pr-[18px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMobileStep("groups")}
              aria-label="Chọn nhóm"
              className="glass-control inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-700 lg:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <h2 className="truncate text-sm font-bold text-slate-900">{activeGroupLabel}</h2>
          </div>

          <button
            type="button"
            onClick={() => {
              onCreateNoteInGroup(
                selectedGroupKey === UNGROUPED_KEY ? null : selectedGroupKey
              );
              setMobileStep("editor");
            }}
            className="glass-control inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
          >
            <Plus className="h-3 w-3" />
            <span>Thêm ghi chú</span>
          </button>
        </div>

        <div className="plans-scroll flex-1 space-y-2 overflow-y-auto pb-2">
          {activeNotes.length === 0 ? (
            <p className="px-1 py-6 text-center text-xs text-slate-500">
              Chưa có ghi chú trong nhóm này.
            </p>
          ) : (
            activeNotes.map((note) => {
              const active = note.id === selectedNoteId;
              return (
                <button
                  key={note.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setColorPopover(null);
                    setDraggingNoteId(note.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-mehub-note", note.id);
                  }}
                  onDragEnd={() => {
                    setDraggingNoteId(null);
                    setDragOverNoteGroupKey(null);
                  }}
                  onClick={() => {
                    onSelectNote(note.id);
                    setMobileStep("editor");
                  }}
                  className={`glass-surface w-full cursor-grab rounded-2xl p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] active:cursor-grabbing ${
                    active ? "ring-2 ring-slate-900/20" : ""
                  } ${draggingNoteId === note.id ? "opacity-50" : ""}`}
                >
                  <div className="flex items-center gap-1.5">
                    {note.isPinned && <Pin className="h-3 w-3 shrink-0 text-rose-500" />}
                    <span className="truncate text-xs font-bold text-slate-900">
                      {note.title}
                    </span>
                  </div>
                  {note.content && (
                    <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-slate-700">
                      {note.content}
                    </p>
                  )}
                  <p className="mt-1.5 text-[10px] font-medium text-slate-600">
                    {formatNoteDate(note.updatedAt)}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right pane: Inline editor */}
      <div
        className={`min-w-0 flex-1 lg:min-h-0 ${
          mobileStep !== "editor" ? "hidden lg:block" : "block"
        }`}
      >
        <NoteEditorPane
          note={selectedNote}
          groups={groups}
          onUpdateNote={onUpdateNote}
          onDeleteNote={async (n) => {
            await onDeleteNote(n);
            setMobileStep("list");
          }}
          onBackMobile={() => setMobileStep("list")}
        />
      </div>

      <NoteGroupColorPopover
        state={colorPopover}
        onSelectColor={onChangeGroupColor}
        onClose={() => setColorPopover(null)}
      />

      {drag &&
        (() => {
          const dragged = groups.find((g) => g.id === drag.groupId);
          if (!dragged) return null;
          const count = counts.map.get(dragged.name) ?? 0;
          return createPortal(
            <div
              style={{
                position: "fixed",
                left: 0,
                top: 0,
                width: drag.width,
                transform: `translate3d(${drag.x}px, ${drag.y}px, 0) scale(1.03)`,
                pointerEvents: "none",
              }}
              className="glass-surface z-[120] flex items-center gap-2 rounded-2xl px-3 py-2.5 shadow-2xl ring-1 ring-white/80"
            >
              <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 ${dragged.color}`} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900">
                {dragged.name}
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-slate-500">{count}</span>
              <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-700" />
            </div>,
            document.body
          );
        })()}
    </div>
  );
}
