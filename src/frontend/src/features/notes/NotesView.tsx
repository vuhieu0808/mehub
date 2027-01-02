import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import { apiFetch } from "../../lib/api";
import { loadTabState, saveTabState } from "../../lib/storage";
import type { NoteGroup, NoteItem, NoteViewMode } from "../../lib/types";
import { NoteModal, type NoteFormPayload } from "./NoteModal";
import { NotesBoardView } from "./NotesBoardView";
import { NotesHeader } from "./NotesHeader";
import { NotesLibraryView } from "./NotesLibraryView";
import {
  buildNoteTags,
  DEFAULT_NOTE_GROUPS,
  getNoteGroupKey,
  mapNoteError,
  NOTE_GROUP_COLORS,
  NOTE_VIEW_MODE_STORAGE_KEY,
  sortNotes,
  UNGROUPED_KEY,
} from "./noteUtils";

function loadInitialMode(): NoteViewMode {
  try {
    const saved = localStorage.getItem(NOTE_VIEW_MODE_STORAGE_KEY);
    if (saved === "board" || saved === "library") return saved;
  } catch {
    // ignore storage errors
  }
  return "board";
}

interface NotesTabState {
  searchQuery: string;
  selectedGroupKey: string;
  selectedNoteId: string | null;
  boardScrollLeft: number;
  libraryScrollTop: number;
}

const DEFAULT_NOTES_TAB_STATE: NotesTabState = {
  searchQuery: "",
  selectedGroupKey: "",
  selectedNoteId: null,
  boardScrollLeft: 0,
  libraryScrollTop: 0,
};

export function NotesView() {
  const initialStateRef = useRef<NotesTabState | null>(null);
  if (initialStateRef.current === null) {
    const raw = loadTabState<NotesTabState>("notes", DEFAULT_NOTES_TAB_STATE);
    initialStateRef.current = {
      searchQuery: typeof raw.searchQuery === "string" ? raw.searchQuery : "",
      selectedGroupKey: typeof raw.selectedGroupKey === "string" ? raw.selectedGroupKey : "",
      selectedNoteId:
        typeof raw.selectedNoteId === "string" && raw.selectedNoteId.trim()
          ? raw.selectedNoteId
          : null,
      boardScrollLeft:
        typeof raw.boardScrollLeft === "number" && Number.isFinite(raw.boardScrollLeft)
          ? Math.max(0, raw.boardScrollLeft)
          : 0,
      libraryScrollTop:
        typeof raw.libraryScrollTop === "number" && Number.isFinite(raw.libraryScrollTop)
          ? Math.max(0, raw.libraryScrollTop)
          : 0,
    };
  }
  const initialState = initialStateRef.current;
  const notesRootRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [groups, setGroups] = useState<NoteGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [mode, setMode] = useState<NoteViewMode>(loadInitialMode);
  const [animateMode, setAnimateMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState(initialState.searchQuery);

  const [selectedGroupKey, setSelectedGroupKey] = useState<string>(initialState.selectedGroupKey);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(initialState.selectedNoteId);
  const modeRef = useRef<NoteViewMode>(mode);
  modeRef.current = mode;

  useEffect(() => {
    saveTabState<NotesTabState>("notes", {
      searchQuery,
      selectedGroupKey,
      selectedNoteId,
    });
  }, [searchQuery, selectedGroupKey, selectedNoteId]);

  useEffect(() => {
    const persistScroll = () => {
      const root = notesRootRef.current;
      if (!root) return;
      if (modeRef.current === "board") {
        const el = root.querySelector(".plans-scroll.overflow-x-auto");
        if (el) {
          saveTabState<NotesTabState>("notes", {
            boardScrollLeft: Math.max(0, el.scrollLeft),
          });
        }
      } else {
        const el = root.querySelector(".plans-scroll.overflow-y-auto");
        if (el) {
          saveTabState<NotesTabState>("notes", {
            libraryScrollTop: Math.max(0, el.scrollTop),
          });
        }
      }
    };
    window.addEventListener("beforeunload", persistScroll);
    return () => {
      window.removeEventListener("beforeunload", persistScroll);
      persistScroll();
    };
  }, []);

  useEffect(() => {
    if (loading || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const saved = initialStateRef.current;
    if (!saved) return;
    const raf = window.requestAnimationFrame(() => {
      const root = notesRootRef.current;
      if (!root) return;
      if (modeRef.current === "board" && saved.boardScrollLeft > 0) {
        const el = root.querySelector(".plans-scroll.overflow-x-auto");
        if (el) el.scrollLeft = saved.boardScrollLeft;
      } else if (modeRef.current === "library" && saved.libraryScrollTop > 0) {
        const el = root.querySelector(".plans-scroll.overflow-y-auto");
        if (el) el.scrollTop = saved.libraryScrollTop;
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading]);

  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteItem | null>(null);
  const [modalDefaultGroup, setModalDefaultGroup] = useState<string | null>(null);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [addGroupOpen, setAddGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupColor, setNewGroupColor] = useState<string>(NOTE_GROUP_COLORS[0].key);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [addGroupError, setAddGroupError] = useState<string | null>(null);
  const { shouldRender: renderAddGroup, isExiting: addGroupExiting } = useAnimatedPresence(
    addGroupOpen,
    180
  );

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [notesRes, groupsRes] = await Promise.all([
        apiFetch<{ notes: NoteItem[] }>("/api/notes", { signal }),
        apiFetch<{ groups: NoteGroup[] }>("/api/note-groups", { signal }),
      ]);
      if (signal?.aborted) return;

      let resolvedGroups = groupsRes.groups;
      if (resolvedGroups.length === 0) {
        const seeded = await apiFetch<{ groups: NoteGroup[] }>("/api/note-groups/batch", {
          method: "POST",
          body: JSON.stringify({ groups: DEFAULT_NOTE_GROUPS }),
          signal,
        });
        if (signal?.aborted) return;
        resolvedGroups = seeded.groups;
      }

      setNotes(sortNotes(notesRes.notes));
      setGroups(resolvedGroups);
      setSelectedNoteId((prev) =>
        prev && notesRes.notes.some((n) => n.id === prev) ? prev : null
      );
      setSelectedGroupKey((prev) => {
        if (prev && (prev === UNGROUPED_KEY || resolvedGroups.some((g) => g.name === prev))) {
          return prev;
        }
        return resolvedGroups[0]?.name ?? UNGROUPED_KEY;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(mapNoteError(err, "Không thể tải danh sách ghi chú."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  function handleChangeMode(next: NoteViewMode) {
    if (next === mode) return;
    setAnimateMode(true);
    setMode(next);
    setMultiSelect(false);
    setSelectedIds(new Set());
    try {
      localStorage.setItem(NOTE_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => {
      const hay = `${n.title} ${n.content} ${n.tags.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [notes, searchQuery]);

  async function handleCreateGroup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      setAddGroupError("Vui lòng nhập tên nhóm.");
      return;
    }
    setCreatingGroup(true);
    setAddGroupError(null);
    try {
      const res = await apiFetch<{ group: NoteGroup }>("/api/note-groups", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, color: newGroupColor }),
      });
      setGroups((prev) => [...prev, res.group]);
      setSelectedGroupKey(res.group.name);
      setNewGroupName("");
      setAddGroupOpen(false);
    } catch (err) {
      setAddGroupError(mapNoteError(err, "Không thể tạo nhóm mới."));
    } finally {
      setCreatingGroup(false);
    }
  }

  async function handleRenameGroup(groupId: string, oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const prevGroups = groups;
    const prevNotes = notes;
    setActionError(null);
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)));
    setNotes((prev) =>
      prev.map((n) =>
        n.tags[0] === oldName ? { ...n, tags: [trimmed, ...n.tags.slice(1)] } : n
      )
    );
    if (selectedGroupKey === oldName) setSelectedGroupKey(trimmed);

    try {
      const res = await apiFetch<{ group: NoteGroup }>(`/api/note-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setGroups(prevGroups);
      setNotes(prevNotes);
      if (selectedGroupKey === trimmed) setSelectedGroupKey(oldName);
      setActionError(mapNoteError(err, "Không thể đổi tên nhóm."));
    }
  }

  async function handleChangeGroupColor(groupId: string, color: string) {
    const prevGroups = groups;
    setActionError(null);
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, color } : g)));
    try {
      const res = await apiFetch<{ group: NoteGroup }>(`/api/note-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ color }),
      });
      setGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setGroups(prevGroups);
      setActionError(mapNoteError(err, "Không thể đổi màu nhóm."));
    }
  }

  async function handleDeleteGroup(groupId: string, name: string) {
    const prevGroups = groups;
    const prevNotes = notes;
    const remaining = groups.filter((g) => g.id !== groupId);
    setActionError(null);
    setGroups(remaining);
    setNotes((prev) =>
      prev.map((n) => (n.tags.includes(name) ? { ...n, tags: n.tags.filter((t) => t !== name) } : n))
    );
    if (selectedGroupKey === name) {
      setSelectedGroupKey(remaining[0]?.name ?? UNGROUPED_KEY);
    }

    try {
      await apiFetch<void>(`/api/note-groups/${groupId}`, { method: "DELETE" });
    } catch (err) {
      setGroups(prevGroups);
      setNotes(prevNotes);
      setActionError(mapNoteError(err, "Không thể xóa nhóm."));
    }
  }

  async function handleReorderGroups(fromId: string, toIndex: number) {
    const fromIdx = groups.findIndex((g) => g.id === fromId);
    if (fromIdx === -1 || fromIdx === toIndex) return;
    const prevGroups = groups;
    const next = [...groups];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, moved);
    setGroups(next);
    try {
      const res = await apiFetch<{ groups: NoteGroup[] }>("/api/note-groups/reorder", {
        method: "PATCH",
        body: JSON.stringify({ ids: next.map((g) => g.id) }),
      });
      setGroups(res.groups);
    } catch (err) {
      setGroups(prevGroups);
      setActionError(mapNoteError(err, "Không thể lưu thứ tự nhóm."));
    }
  }

  function openCreateModal(groupName: string | null) {
    setEditingNote(null);
    setModalDefaultGroup(groupName);
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(note: NoteItem) {
    setEditingNote(note);
    setModalDefaultGroup(null);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleModalSave(payload: NoteFormPayload) {
    setModalSaving(true);
    setModalError(null);
    try {
      if (editingNote) {
        const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${editingNote.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setNotes((prev) =>
          sortNotes(prev.map((n) => (n.id === res.note.id ? res.note : n)))
        );
      } else {
        const res = await apiFetch<{ note: NoteItem }>("/api/notes", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotes((prev) => sortNotes([res.note, ...prev]));
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(mapNoteError(err, "Không thể lưu ghi chú."));
    } finally {
      setModalSaving(false);
    }
  }

  async function handleInlineCreate(groupName: string | null) {
    setActionError(null);
    try {
      const res = await apiFetch<{ note: NoteItem }>("/api/notes", {
        method: "POST",
        body: JSON.stringify({
          title: "Ghi chú mới",
          content: "",
          tags: groupName ? [groupName] : [],
          isPinned: false,
        }),
      });
      setNotes((prev) => sortNotes([res.note, ...prev]));
      setSelectedGroupKey(groupName ?? UNGROUPED_KEY);
      setSelectedNoteId(res.note.id);
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể tạo ghi chú mới."));
    }
  }

  async function handleInlineUpdate(noteId: string, payload: NoteFormPayload): Promise<boolean> {
    try {
      const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${noteId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setNotes((prev) =>
        sortNotes(prev.map((n) => (n.id === noteId ? res.note : n)))
      );
      return true;
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể lưu thay đổi ghi chú."));
      return false;
    }
  }

  async function handleDeleteNote(note: NoteItem) {
    setActionError(null);
    try {
      await apiFetch<void>(`/api/notes/${note.id}`, { method: "DELETE" });
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      if (selectedNoteId === note.id) setSelectedNoteId(null);
      if (editingNote?.id === note.id) setModalOpen(false);
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể xóa ghi chú."));
    }
  }

  async function handleMoveNoteToGroup(note: NoteItem, groupName: string | null) {
    const currentGroup = getNoteGroupKey(note, groups);
    const extra = currentGroup === UNGROUPED_KEY ? note.tags : note.tags.slice(1);
    const nextTags = buildNoteTags(groupName, extra);
    const prevNotes = notes;
    setActionError(null);
    setNotes((prev) =>
      sortNotes(prev.map((n) => (n.id === note.id ? { ...n, tags: nextTags } : n)))
    );
    try {
      const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ tags: nextTags }),
      });
      setNotes((prev) => sortNotes(prev.map((n) => (n.id === note.id ? res.note : n))));
    } catch (err) {
      setNotes(prevNotes);
      setActionError(mapNoteError(err, "Không thể di chuyển ghi chú sang nhóm khác."));
    }
  }

  function handleToggleSelect(noteId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  }

  async function handleBulkPin(pin: boolean) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) =>
        apiFetch<{ note: NoteItem }>(`/api/notes/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ isPinned: pin }),
        })
      )
    );
    const updatedMap = new Map<string, NoteItem>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") updatedMap.set(ids[idx], r.value.note);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => sortNotes(prev.map((n) => updatedMap.get(n.id) ?? n)));
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể cập nhật ghim cho ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  async function handleBulkMoveGroup(groupName: string | null) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) => {
        const current = notes.find((n) => n.id === id);
        if (!current) return Promise.reject(new Error("Missing note"));
        const currentGroup = getNoteGroupKey(current, groups);
        const extra = currentGroup === UNGROUPED_KEY ? current.tags : current.tags.slice(1);
        const tags = buildNoteTags(groupName, extra);
        return apiFetch<{ note: NoteItem }>(`/api/notes/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ tags }),
        });
      })
    );
    const updatedMap = new Map<string, NoteItem>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") updatedMap.set(ids[idx], r.value.note);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => sortNotes(prev.map((n) => updatedMap.get(n.id) ?? n)));
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể chuyển nhóm cho ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  async function handleBulkDelete() {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) => apiFetch<void>(`/api/notes/${id}`, { method: "DELETE" }))
    );
    const deletedIds = new Set<string>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") deletedIds.add(ids[idx]);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => prev.filter((n) => !deletedIds.has(n.id)));
    if (selectedNoteId && deletedIds.has(selectedNoteId)) setSelectedNoteId(null);
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể xóa ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  return (
    <div
      ref={notesRootRef}
      className="flex flex-col gap-4 lg:h-[calc(100dvh-4rem)] lg:overflow-hidden"
    >
      <div className="shrink-0">
        <NotesHeader
        mode={mode}
        multiSelect={multiSelect}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        onToggleMultiSelect={() => {
          setMultiSelect((prev) => !prev);
          setSelectedIds(new Set());
        }}
        onChangeMode={handleChangeMode}
        onOpenAddGroup={() => {
          setNewGroupName("");
          setAddGroupError(null);
          setAddGroupOpen(true);
        }}
        onOpenAddNote={() => openCreateModal(groups[0]?.name ?? null)}
      />
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/85 px-4 py-2 text-xs font-medium text-rose-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-full p-0.5 hover:bg-rose-100/80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass-surface flex items-center justify-center gap-2 rounded-[28px] py-16 text-sm text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Đang tải ghi chú…</span>
        </div>
      ) : error ? (
        <div className="glass-surface rounded-[28px] p-8 text-center">
          <p className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="glass-btn-primary mt-3 rounded-full px-4 py-2 text-xs font-semibold"
          >
            Thử lại
          </button>
        </div>
      ) : mode === "board" ? (
        <div
          key="mode-board"
          className={`${animateMode ? "tab-enter " : ""}flex min-h-0 flex-1 flex-col`}
        >
          <NotesBoardView
            groups={groups}
            notes={filteredNotes}
            multiSelect={multiSelect}
            selectedIds={selectedIds}
            bulkBusy={bulkBusy}
            onToggleSelect={handleToggleSelect}
            onClearSelection={() => {
              setSelectedIds(new Set());
              setMultiSelect(false);
            }}
            onBulkPin={(pin) => void handleBulkPin(pin)}
            onBulkMoveGroup={(name) => void handleBulkMoveGroup(name)}
            onBulkDelete={() => void handleBulkDelete()}
            onCreateNoteInGroup={openCreateModal}
            onEditNote={openEditModal}
            onRenameGroup={(id, oldName, next) => void handleRenameGroup(id, oldName, next)}
            onChangeGroupColor={(id, color) => void handleChangeGroupColor(id, color)}
            onDeleteGroup={(id, name) => void handleDeleteGroup(id, name)}
            onReorderGroups={(fromId, toIdx) => void handleReorderGroups(fromId, toIdx)}
            onMoveNoteToGroup={(note, groupName) => void handleMoveNoteToGroup(note, groupName)}
          />
        </div>
      ) : (
        <div
          key="mode-library"
          className={`${animateMode ? "tab-enter " : ""}flex min-h-0 flex-1 flex-col`}
        >
          <NotesLibraryView
            groups={groups}
            notes={filteredNotes}
            selectedGroupKey={selectedGroupKey}
            selectedNoteId={selectedNoteId}
            onSelectGroup={setSelectedGroupKey}
            onSelectNote={setSelectedNoteId}
            onOpenAddGroup={() => {
              setNewGroupName("");
              setAddGroupError(null);
              setAddGroupOpen(true);
            }}
            onRenameGroup={(id, oldName, next) => void handleRenameGroup(id, oldName, next)}
            onChangeGroupColor={(id, color) => void handleChangeGroupColor(id, color)}
            onDeleteGroup={(id, name) => void handleDeleteGroup(id, name)}
            onReorderGroups={(fromId, toIdx) => void handleReorderGroups(fromId, toIdx)}
            onCreateNoteInGroup={(name) => void handleInlineCreate(name)}
            onMoveNoteToGroup={(note, groupName) => void handleMoveNoteToGroup(note, groupName)}
            onUpdateNote={handleInlineUpdate}
            onDeleteNote={handleDeleteNote}
          />
        </div>
      )}

      {/* Note create/edit modal (board mode) */}
      <NoteModal
        open={modalOpen}
        initialNote={editingNote}
        defaultGroupName={modalDefaultGroup}
        groups={groups}
        saving={modalSaving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleModalSave}
        onDelete={handleDeleteNote}
      />

      {/* Add group modal */}
      {renderAddGroup &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
              addGroupExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
            }`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !creatingGroup) setAddGroupOpen(false);
            }}
          >
            <form
              onSubmit={(e) => void handleCreateGroup(e)}
              className={`glass-popover w-full max-w-sm space-y-4 rounded-[28px] p-5 ${
                addGroupExiting ? "animate-drop-out" : "animate-rise-in"
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">Thêm nhóm ghi chú</h2>
                <button
                  type="button"
                  onClick={() => setAddGroupOpen(false)}
                  disabled={creatingGroup}
                  aria-label="Đóng"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <input
                autoFocus
                type="text"
                maxLength={40}
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Tên nhóm (vd: Ý tưởng, Học tập...)"
                className="glass-control w-full rounded-2xl px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-500"
              />

              <div>
                <p className="mb-2 text-xs font-medium text-slate-600">Màu chấm tròn</p>
                <div className="flex flex-wrap gap-2">
                  {NOTE_GROUP_COLORS.map((c) => {
                    const active = newGroupColor === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        title={c.label}
                        aria-label={`Màu ${c.label}`}
                        onClick={() => setNewGroupColor(c.key)}
                        className={`h-6 w-6 rounded-full ${c.key} transition-all duration-150 hover:scale-110 hover:shadow-sm ${
                          active ? "ring-2 ring-slate-900 ring-offset-2" : ""
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {addGroupError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {addGroupError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={creatingGroup}
                  onClick={() => setAddGroupOpen(false)}
                  className="glass-control rounded-full px-4 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup}
                  className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {creatingGroup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Tạo nhóm</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
