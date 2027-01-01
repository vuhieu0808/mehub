import { useMemo, useState } from "react";
import { ArrowLeft, Pin, Plus } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteEditorPane } from "./NoteEditorPane";
import { NoteGroupMenu } from "./NoteGroupMenu";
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
  onUpdateNote,
  onDeleteNote,
}: NotesLibraryViewProps) {
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [mobileStep, setMobileStep] = useState<"groups" | "list" | "editor">("list");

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
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-8.5rem)] lg:flex-row lg:items-stretch lg:overflow-hidden">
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

        <div className="plans-scroll flex-1 space-y-2 overflow-y-auto">
          {groups.map((g, idx) => {
            const active = selectedGroupKey === g.name;
            const count = counts.map.get(g.name) ?? 0;
            return (
              <div
                key={g.id}
                draggable
                onDragStart={() => setDraggingGroupId(g.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingGroupId && draggingGroupId !== g.id) {
                    onReorderGroups(draggingGroupId, idx);
                  }
                  setDraggingGroupId(null);
                }}
                onDragEnd={() => setDraggingGroupId(null)}
                onClick={() => {
                  onSelectGroup(g.name);
                  setMobileStep("list");
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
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
                }`}
              >
                <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-slate-900/12 ${g.color}`} />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900">
                  {g.name}
                </span>
                <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                  {count}
                </span>
                <NoteGroupMenu
                  group={g}
                  onRename={onRenameGroup}
                  onChangeColor={onChangeGroupColor}
                  onDelete={onDeleteGroup}
                />
              </div>
            );
          })}

          {counts.ungrouped > 0 && (
            <button
              type="button"
              onClick={() => {
                onSelectGroup(UNGROUPED_KEY);
                setMobileStep("list");
              }}
              className={`flex w-full items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                selectedGroupKey === UNGROUPED_KEY
                  ? "border-white/90 bg-white/85 shadow-sm"
                  : "border-white/65 bg-white/50"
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
            <span>thêm ghi chú</span>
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
                  onClick={() => {
                    onSelectNote(note.id);
                    setMobileStep("editor");
                  }}
                  className={`w-full rounded-2xl border p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                    active
                      ? "border-white/95 bg-white/85 shadow-sm"
                      : "border-white/75 bg-white/60"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {note.isPinned && <Pin className="h-3 w-3 shrink-0 text-rose-500" />}
                    <span className="truncate text-xs font-bold text-slate-900">
                      {note.title}
                    </span>
                  </div>
                  {note.content && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                      {note.content}
                    </p>
                  )}
                  <p className="mt-1.5 text-[10px] text-slate-400">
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
    </div>
  );
}
