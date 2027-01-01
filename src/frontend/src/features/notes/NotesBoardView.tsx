import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FolderInput, GripVertical, Loader2, Pin, Plus, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup, NoteItem } from "../../lib/types";
import {
  NoteGroupColorPopover,
  type NoteColorPopoverState,
} from "./NoteGroupColorPopover";
import { formatNoteDate, getNoteGroupKey, UNGROUPED_KEY } from "./noteUtils";

interface ColDragState {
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

interface NotesBoardViewProps {
  groups: NoteGroup[];
  notes: NoteItem[];
  multiSelect: boolean;
  selectedIds: Set<string>;
  bulkBusy: boolean;
  onToggleSelect: (noteId: string) => void;
  onClearSelection: () => void;
  onBulkPin: (pin: boolean) => void;
  onBulkMoveGroup: (groupName: string | null) => void;
  onBulkDelete: () => void;
  onCreateNoteInGroup: (groupName: string | null) => void;
  onEditNote: (note: NoteItem) => void;
  onRenameGroup: (groupId: string, oldName: string, newName: string) => void;
  onChangeGroupColor: (groupId: string, color: string) => void;
  onDeleteGroup: (groupId: string, name: string) => void;
  onReorderGroups: (fromId: string, toIndex: number) => void;
  onMoveNoteToGroup: (note: NoteItem, groupName: string | null) => void;
}

export function NotesBoardView({
  groups,
  notes,
  multiSelect,
  selectedIds,
  bulkBusy,
  onToggleSelect,
  onClearSelection,
  onBulkPin,
  onBulkMoveGroup,
  onBulkDelete,
  onCreateNoteInGroup,
  onEditNote,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
  onReorderGroups,
  onMoveNoteToGroup,
}: NotesBoardViewProps) {
  const moveBtnRef = useRef<HTMLButtonElement | null>(null);
  const moveMenuRef = useRef<HTMLDivElement | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveCoords, setMoveCoords] = useState({ bottom: 0, left: 0 });
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [colorPopover, setColorPopover] = useState<NoteColorPopoverState | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [colDrag, setColDrag] = useState<ColDragState | null>(null);
  const colRefs = useRef<Record<string, HTMLElement | null>>({});
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteColKey, setDragOverNoteColKey] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, NoteItem[]>();
    for (const g of groups) map.set(g.name, []);
    const ungrouped: NoteItem[] = [];

    for (const note of notes) {
      const key = getNoteGroupKey(note, groups);
      if (key === UNGROUPED_KEY) {
        ungrouped.push(note);
      } else {
        map.get(key)?.push(note);
      }
    }
    return { map, ungrouped };
  }, [groups, notes]);

  const showBulkBar = multiSelect && selectedIds.size > 0;
  const { shouldRender: renderBulkBar, isExiting: bulkExiting } = useAnimatedPresence(
    showBulkBar,
    180
  );

  useEffect(() => {
    if (!showBulkBar) {
      setMoveOpen(false);
      setConfirmBulkDelete(false);
    }
  }, [showBulkBar]);

  useEffect(() => {
    if (!moveOpen) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (moveBtnRef.current?.contains(target) || moveMenuRef.current?.contains(target)) return;
      setMoveOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMoveOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [moveOpen]);

  const selectedNotes = useMemo(
    () => notes.filter((n) => selectedIds.has(n.id)),
    [notes, selectedIds]
  );
  const allSelectedPinned = selectedNotes.length > 0 && selectedNotes.every((n) => n.isPinned);

  const columns: Array<{ key: string; name: string; color: string; group: NoteGroup | null; items: NoteItem[] }> = [
    ...groups.map((g) => ({
      key: g.id,
      name: g.name,
      color: g.color,
      group: g,
      items: grouped.map.get(g.name) ?? [],
    })),
    ...(grouped.ungrouped.length > 0
      ? [
          {
            key: UNGROUPED_KEY,
            name: "Chưa phân nhóm",
            color: "bg-slate-300",
            group: null,
            items: grouped.ungrouped,
          },
        ]
      : []),
  ];

  function openMoveMenu() {
    const rect = moveBtnRef.current?.getBoundingClientRect();
    if (rect) {
      setMoveCoords({
        bottom: window.innerHeight - rect.top + 8,
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 208)),
      });
    }
    setMoveOpen((prev) => !prev);
  }

  useEffect(() => {
    if (!colDrag) return;
    const activeDrag = colDrag;

    function handlePointerMove(e: PointerEvent) {
      if (e.pointerId !== activeDrag.pointerId) return;
      const ordered = groups.filter((g) => g.id !== activeDrag.groupId);
      let nextTarget = ordered.length;
      for (let i = 0; i < ordered.length; i++) {
        const el = colRefs.current[ordered[i].id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) {
          nextTarget = i;
          break;
        }
      }
      setColDrag((prev) =>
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
      setColDrag((current) => {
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
  }, [colDrag?.pointerId, colDrag?.groupId, groups, onReorderGroups]);

  function startColDrag(
    e: React.PointerEvent<HTMLSpanElement>,
    groupId: string,
    originIndex: number
  ) {
    if (e.button !== 0 || editingGroupId) return;
    e.preventDefault();
    e.stopPropagation();
    const section = colRefs.current[groupId];
    if (!section) return;
    const rect = section.getBoundingClientRect();
    setColorPopover(null);
    setDraggingNoteId(null);
    setColDrag({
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

  function startEditGroup(group: NoteGroup) {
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

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="plans-scroll flex min-h-0 flex-1 items-stretch gap-3.5 overflow-x-auto overflow-y-hidden pt-1 pb-2 pr-1">
        {(() => {
          const groupColumns = columns.filter((c) => c.group !== null);
          const ungroupedColumn = columns.find((c) => c.group === null) ?? null;
          const others = colDrag
            ? groupColumns.filter((c) => c.group!.id !== colDrag.groupId)
            : groupColumns;

          const renderColumn = (col: (typeof columns)[number]) => {
            const isEditing = col.group ? editingGroupId === col.group.id : false;
            const isDropNoteTarget = Boolean(draggingNoteId) && dragOverNoteColKey === col.key;
            const colGroupName = col.group ? col.group.name : null;
            const originalIdx = col.group
              ? groups.findIndex((g) => g.id === col.group!.id)
              : -1;

            return (
          <section
            key={col.key}
            ref={(el) => {
              if (col.group) colRefs.current[col.group.id] = el;
            }}
            onDragOver={(e) => {
              if (!draggingNoteId) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverNoteColKey !== col.key) setDragOverNoteColKey(col.key);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              if (draggingNoteId && dragOverNoteColKey === col.key) setDragOverNoteColKey(null);
            }}
            onDrop={(e) => {
              if (!draggingNoteId) return;
              e.preventDefault();
              const draggedNote = notes.find((n) => n.id === draggingNoteId);
              if (draggedNote) {
                const currentKey = getNoteGroupKey(draggedNote, groups);
                const targetKey = col.group ? col.group.name : UNGROUPED_KEY;
                if (currentKey !== targetKey) {
                  onMoveNoteToGroup(draggedNote, colGroupName);
                }
              }
              setDraggingNoteId(null);
              setDragOverNoteColKey(null);
            }}
            className={`group/col flex h-full min-h-0 w-[264px] shrink-0 flex-col gap-2.5 rounded-[24px] transition-all duration-150 ${
              isDropNoteTarget ? "bg-white/20 ring-2 ring-dashed ring-sky-500/60" : ""
            }`}
          >
            {/* Pinned group column header pill */}
            <div className="glass-surface flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2">
              {col.group ? (
                <button
                  type="button"
                  onClick={(e) => openColorPicker(e, col.group!.id)}
                  title="Đổi màu nhóm"
                  aria-label={`Đổi màu nhóm ${col.name}`}
                  className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 transition hover:scale-125 ${col.color}`}
                />
              ) : (
                <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-slate-900/12 ${col.color}`} />
              )}

              {col.group && isEditing ? (
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <input
                    type="text"
                    maxLength={40}
                    value={editingGroupName}
                    onChange={(e) => setEditingGroupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitEditGroup(col.group!);
                      } else if (e.key === "Escape") {
                        setEditingGroupId(null);
                      }
                    }}
                    onBlur={() => commitEditGroup(col.group!)}
                    autoFocus
                    className="min-w-0 flex-1 rounded-lg border border-white/70 bg-white/80 px-2 py-0.5 text-xs font-bold text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onDeleteGroup(col.group!.id, col.group!.name);
                      setEditingGroupId(null);
                    }}
                    title={`Xóa nhóm ${col.name}`}
                    aria-label={`Xóa nhóm ${col.name}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-700 transition hover:scale-110 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  {col.group ? (
                    <button
                      type="button"
                      onClick={() => startEditGroup(col.group!)}
                      title="Bấm để đổi tên hoặc xóa nhóm"
                      className="min-w-0 flex-1 truncate text-left text-xs font-bold text-slate-900 transition hover:text-sky-800"
                    >
                      {col.name}
                    </button>
                  ) : (
                    <h2 className="min-w-0 flex-1 truncate text-xs font-bold text-slate-900">
                      {col.name}
                    </h2>
                  )}

                  <span className="shrink-0 rounded-full bg-slate-900/6 px-2 py-0.5 text-[11px] font-semibold text-slate-600 group-hover/col:hidden group-focus-within/col:hidden">
                    {col.items.length}
                  </span>

                  <button
                    type="button"
                    onClick={() => onCreateNoteInGroup(col.group ? col.group.name : null)}
                    title={`Thêm ghi chú vào ${col.name}`}
                    aria-label={`Thêm ghi chú vào ${col.name}`}
                    className="hidden shrink-0 animate-rise-in items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-slate-700 transition hover:bg-white/75 hover:text-slate-900 group-hover/col:inline-flex group-focus-within/col:inline-flex"
                  >
                    <Plus className="h-3 w-3 shrink-0" />
                    <span>Thêm note</span>
                  </button>

                  {col.group && (
                    <span
                      onPointerDown={(e) => startColDrag(e, col.group!.id, originalIdx)}
                      title="Kéo để sắp xếp cột nhóm"
                      aria-label={`Di chuyển nhóm ${col.name}`}
                      className="shrink-0 cursor-grab touch-none rounded-full p-0.5 text-slate-500/75 transition hover:scale-110 hover:bg-white/60 hover:text-slate-900 active:scale-95 active:cursor-grabbing"
                    >
                      <GripVertical className="h-3.5 w-3.5" />
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Vertically scrollable cards list */}
            <div className="plans-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pt-0.5 pr-1 pb-2">
              {col.items.map((note) => {
                const selected = selectedIds.has(note.id);
                return (
                  <article
                    key={note.id}
                    draggable={!multiSelect}
                    onDragStart={(e) => {
                      if (multiSelect) return;
                      e.stopPropagation();
                      setColorPopover(null);
                      setDraggingNoteId(note.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("application/x-mehub-note", note.id);
                    }}
                    onDragEnd={() => {
                      setDraggingNoteId(null);
                      setDragOverNoteColKey(null);
                    }}
                    role="button"
                    tabIndex={0}
                    onClick={() => (multiSelect ? onToggleSelect(note.id) : onEditNote(note))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (multiSelect) onToggleSelect(note.id);
                        else onEditNote(note);
                      }
                    }}
                    className={`glass-surface rounded-[20px] p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                      multiSelect ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                    } ${selected ? "ring-2 ring-slate-900/80" : ""} ${
                      draggingNoteId === note.id ? "opacity-50" : ""
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {multiSelect && (
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition ${
                            selected
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-400 bg-white/70"
                          }`}
                        >
                          {selected && <Check className="h-3 w-3" />}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {note.isPinned && (
                            <Pin className="h-3 w-3 shrink-0 text-rose-500" />
                          )}
                          <h3 className="truncate text-sm font-semibold text-slate-900">
                            {note.title}
                          </h3>
                        </div>

                        {note.content && (
                          <p className="mt-1 line-clamp-3 break-words text-xs leading-relaxed text-slate-700">
                            {note.content}
                          </p>
                        )}

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-600">
                            {formatNoteDate(note.updatedAt)}
                          </span>
                          {note.tags.length > 1 && (
                            <span className="truncate text-[11px] font-medium text-slate-600">
                              #{note.tags[1]}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}

              <button
                type="button"
                onClick={() => onCreateNoteInGroup(col.group ? col.group.name : null)}
                className="glass-control inline-flex w-fit items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ghi chú</span>
              </button>
            </div>
          </section>
            );
          };

          const rendered: React.ReactNode[] = [];
          for (let i = 0; i <= others.length; i++) {
            if (colDrag && i === colDrag.targetIndex) {
              rendered.push(
                <div
                  key="__col-drop-preview__"
                  style={{ height: Math.max(96, Math.min(colDrag.height, 420)) }}
                  className="w-[264px] shrink-0 rounded-[24px] border-2 border-dashed border-sky-500/55 bg-sky-500/10 transition-all duration-150"
                />
              );
            }
            const col = others[i];
            if (col) rendered.push(renderColumn(col));
          }
          if (ungroupedColumn) rendered.push(renderColumn(ungroupedColumn));
          return rendered;
        })()}
      </div>

      <NoteGroupColorPopover
        state={colorPopover}
        onSelectColor={onChangeGroupColor}
        onClose={() => setColorPopover(null)}
      />

      {colDrag &&
        (() => {
          const draggedCol = columns.find((c) => c.group?.id === colDrag.groupId);
          if (!draggedCol) return null;
          return createPortal(
            <div
              style={{
                position: "fixed",
                left: 0,
                top: 0,
                width: colDrag.width,
                transform: `translate3d(${colDrag.x}px, ${colDrag.y}px, 0) scale(1.03)`,
                pointerEvents: "none",
              }}
              className="glass-surface z-[120] space-y-2 rounded-[24px] p-2.5 shadow-2xl ring-1 ring-white/80"
            >
              <div className="flex items-center gap-2 px-1 py-0.5">
                <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 ${draggedCol.color}`} />
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-900">
                  {draggedCol.name}
                </span>
                <span className="shrink-0 rounded-full bg-slate-900/6 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  {draggedCol.items.length}
                </span>
                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-700" />
              </div>
              {draggedCol.items.slice(0, 2).map((n) => (
                <div
                  key={n.id}
                  className="truncate rounded-2xl border border-white/65 bg-white/65 px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  {n.title}
                </div>
              ))}
              {draggedCol.items.length > 2 && (
                <p className="px-2 text-[10px] font-medium text-slate-600">
                  +{draggedCol.items.length - 2} ghi chú khác
                </p>
              )}
            </div>,
            document.body
          );
        })()}

      {/* Floating bulk action bar */}
      {renderBulkBar &&
        createPortal(
          <div
            className={`glass-chrome fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full px-4 py-2 md:bottom-6 ${
              bulkExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            <span className="text-xs font-bold text-slate-900">
              Đã chọn {selectedIds.size}
            </span>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => onBulkPin(!allSelectedPinned)}
              className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50"
            >
              <Pin className="h-3.5 w-3.5" />
              <span>{allSelectedPinned ? "Bỏ ghim" : "Ghim"}</span>
            </button>

            <button
              ref={moveBtnRef}
              type="button"
              disabled={bulkBusy}
              onClick={openMoveMenu}
              className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50"
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span>Chuyển nhóm</span>
            </button>

            {confirmBulkDelete ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    onBulkDelete();
                    setConfirmBulkDelete(false);
                  }}
                  className="glass-btn-coral inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-60"
                >
                  {bulkBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>Xác nhận xóa</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(false)}
                  className="glass-control rounded-full px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/15 hover:text-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa</span>
              </button>
            )}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                setMoveOpen(false);
                setConfirmBulkDelete(false);
                onClearSelection();
              }}
              aria-label="Hủy chọn"
              className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>,
          document.body
        )}

      {/* Move-group popover portaled separately to avoid transformed/blurred containing block */}
      {moveOpen &&
        showBulkBar &&
        createPortal(
          <div
            ref={moveMenuRef}
            style={{ bottom: moveCoords.bottom, left: moveCoords.left }}
            className="glass-popover fixed z-[100] w-48 rounded-2xl p-1.5 animate-rise-in"
          >
            <button
              type="button"
              onClick={() => {
                onBulkMoveGroup(null);
                setMoveOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
              <span>Chưa phân nhóm</span>
            </button>
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  onBulkMoveGroup(g.name);
                  setMoveOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
              >
                <span className={`h-2.5 w-2.5 rounded-full ${g.color}`} />
                <span className="truncate">{g.name}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
