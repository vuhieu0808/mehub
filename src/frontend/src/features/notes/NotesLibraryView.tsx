import { useMemo, useState } from "react";
import { ArrowLeft, GripVertical, Pin, Plus, Trash2 } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteEditorPane } from "./NoteEditorPane";
import {
  NoteGroupColorPopover,
  type NoteColorPopoverState,
} from "./NoteGroupColorPopover";
import type { NoteFormPayload } from "./NoteModal";
import { formatNoteDate, getNoteGroupKey, UNGROUPED_KEY } from "./noteUtils";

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
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteGroupKey, setDragOverNoteGroupKey] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [colorPopover, setColorPopover] = useState<NoteColorPopoverState | null>(null);
  const [mobileStep, setMobileStep] = useState<"groups" | "list" | "editor">("list");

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
          {groups.map((g, idx) => {
            const active = selectedGroupKey === g.name;
            const count = counts.map.get(g.name) ?? 0;
            const isEditing = editingGroupId === g.id;
            const isDropGroupTarget = dragOverGroupId === g.id && draggingGroupId !== g.id;
            const isDropNoteTarget = Boolean(draggingNoteId) && dragOverNoteGroupKey === g.name;
            return (
              <div
                key={g.id}
                onDragOver={(e) => {
                  if (draggingNoteId) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverNoteGroupKey !== g.name) setDragOverNoteGroupKey(g.name);
                    return;
                  }
                  if (!draggingGroupId) return;
                  e.preventDefault();
                  if (dragOverGroupId !== g.id) setDragOverGroupId(g.id);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  if (draggingNoteId && dragOverNoteGroupKey === g.name) {
                    setDragOverNoteGroupKey(null);
                  }
                  if (dragOverGroupId === g.id) setDragOverGroupId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggingNoteId) {
                    const draggedNote = notes.find((n) => n.id === draggingNoteId);
                    if (draggedNote && getNoteGroupKey(draggedNote, groups) !== g.name) {
                      onMoveNoteToGroup(draggedNote, g.name);
                    }
                    setDraggingNoteId(null);
                    setDragOverNoteGroupKey(null);
                    return;
                  }
                  if (draggingGroupId && draggingGroupId !== g.id) {
                    onReorderGroups(draggingGroupId, idx);
                  }
                  setDraggingGroupId(null);
                  setDragOverGroupId(null);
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
                className={`flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                  active
                    ? "border-white/90 bg-white/85 shadow-sm"
                    : "border-white/65 bg-white/50"
                } ${
                  isDropGroupTarget || isDropNoteTarget
                    ? "ring-2 ring-dashed ring-sky-500/60"
                    : ""
                } ${draggingGroupId === g.id ? "opacity-55" : ""}`}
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
                    <button
                      type="button"
                      onClick={(e) => startEditGroup(e, g)}
                      title="Bấm để đổi tên hoặc xóa nhóm"
                      className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-slate-900 transition hover:text-sky-800"
                    >
                      {g.name}
                    </button>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                      {count}
                    </span>
                    <span
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setColorPopover(null);
                        setDraggingNoteId(null);
                        setDraggingGroupId(g.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("application/x-mehub-group", g.id);
                      }}
                      onDragEnd={() => {
                        setDraggingGroupId(null);
                        setDragOverGroupId(null);
                      }}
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
          })}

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
                    setDraggingGroupId(null);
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
    </div>
  );
}
