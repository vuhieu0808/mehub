import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import type { NoteItem } from "../../lib/types";

function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(",")) {
    const tag = part.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
    }
  }
  return Array.from(seen);
}

function sortNotes(items: NoteItem[]): NoteItem[] {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function mapNoteError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "INVALID_INPUT":
        return "Dữ liệu ghi chú không hợp lệ. Vui lòng kiểm tra lại.";
      case "NOT_FOUND":
        return "Không tìm thấy ghi chú hoặc ghi chú đã bị xóa.";
      default:
        return err.message || fallback;
    }
  }
  return fallback;
}

export function NotesView() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [togglingPinId, setTogglingPinId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchNotes = useCallback(async (query: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const path = query
        ? `/api/notes?q=${encodeURIComponent(query)}`
        : "/api/notes";
      const data = await apiFetch<{ notes: NoteItem[] }>(path, { signal });
      setNotes(sortNotes(data.notes));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(mapNoteError(err, "Không thể tải danh sách ghi chú."));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchNotes(activeQuery, controller.signal);
    return () => controller.abort();
  }, [activeQuery, fetchNotes]);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const note of notes) {
      for (const tag of note.tags) {
        tagSet.add(tag);
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, "vi"));
  }, [notes]);

  useEffect(() => {
    if (selectedTag && !availableTags.includes(selectedTag)) {
      setSelectedTag(null);
    }
  }, [availableTags, selectedTag]);

  const displayedNotes = useMemo(() => {
    if (!selectedTag) return notes;
    return notes.filter((note) => note.tags.includes(selectedTag));
  }, [notes, selectedTag]);

  function openCreateForm() {
    setEditingId(null);
    setTitle("");
    setContent("");
    setTagsInput("");
    setIsPinned(false);
    setFormError(null);
    setIsFormOpen(true);
  }

  function openEditForm(note: NoteItem) {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setTagsInput(note.tags.join(", "));
    setIsPinned(note.isPinned);
    setFormError(null);
    setIsFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setIsFormOpen(false);
    setEditingId(null);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Vui lòng nhập tiêu đề ghi chú.");
      return;
    }
    if (trimmedTitle.length > 200) {
      setFormError("Tiêu đề tối đa 200 ký tự.");
      return;
    }

    const tags = parseTags(tagsInput);
    if (tags.length > 20) {
      setFormError("Tối đa 20 thẻ cho mỗi ghi chú.");
      return;
    }
    if (tags.some((tag) => tag.length > 40)) {
      setFormError("Mỗi thẻ tối đa 40 ký tự.");
      return;
    }

    setSaving(true);
    setFormError(null);
    setActionError(null);

    try {
      const payload = {
        title: trimmedTitle,
        content,
        tags,
        isPinned,
      };

      if (editingId) {
        const data = await apiFetch<{ note: NoteItem }>(`/api/notes/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setNotes((prev) =>
          sortNotes(prev.map((item) => (item.id === editingId ? data.note : item)))
        );
      } else {
        const data = await apiFetch<{ note: NoteItem }>("/api/notes", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotes((prev) => sortNotes([data.note, ...prev]));
      }

      setIsFormOpen(false);
      setEditingId(null);
      setTitle("");
      setContent("");
      setTagsInput("");
      setIsPinned(false);
    } catch (err) {
      setFormError(mapNoteError(err, "Không thể lưu ghi chú. Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePin(note: NoteItem) {
    setTogglingPinId(note.id);
    setActionError(null);
    try {
      const data = await apiFetch<{ note: NoteItem }>(`/api/notes/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isPinned: !note.isPinned }),
      });
      setNotes((prev) =>
        sortNotes(prev.map((item) => (item.id === note.id ? data.note : item)))
      );
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể cập nhật trạng thái ghim."));
    } finally {
      setTogglingPinId(null);
    }
  }

  async function handleDelete(noteId: string) {
    setDeletingId(noteId);
    setActionError(null);
    try {
      await apiFetch<void>(`/api/notes/${noteId}`, { method: "DELETE" });
      setNotes((prev) => prev.filter((item) => item.id !== noteId));
      setConfirmDeleteId(null);
      if (editingId === noteId) {
        setIsFormOpen(false);
        setEditingId(null);
      }
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể xóa ghi chú."));
    } finally {
      setDeletingId(null);
    }
  }

  function clearFilters() {
    setSearchInput("");
    setActiveQuery("");
    setSelectedTag(null);
  }

  const hasFilters = Boolean(activeQuery || selectedTag);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm ghi chú theo tiêu đề hoặc nội dung…"
            aria-label="Tìm kiếm ghi chú"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setActiveQuery("");
              }}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          <span>Ghi chú mới</span>
        </button>
      </div>

      {/* Tag filter chips */}
      {availableTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Lọc theo thẻ">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <Tag className="h-3.5 w-3.5" />
            Thẻ:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              selectedTag === null
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            Tất cả
          </button>
          {availableTags.map((tag) => {
            const active = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(active ? null : tag)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Create / Edit form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId ? "Chỉnh sửa ghi chú" : "Tạo ghi chú mới"}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              aria-label="Đóng biểu mẫu"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <label
              htmlFor="note-title"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Tiêu đề
            </label>
            <input
              id="note-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Ý tưởng dự án tuần tới"
              disabled={saving}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="note-content"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Nội dung (văn bản / Markdown)
            </label>
            <textarea
              id="note-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Nhập nội dung ghi chú hoặc Markdown..."
              disabled={saving}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
            <div>
              <label
                htmlFor="note-tags"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Thẻ (phân cách bằng dấu phẩy)
              </label>
              <input
                id="note-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="học tập, công việc, ý tưởng"
                disabled={saving}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-700 select-none">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                disabled={saving}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Ghim ghi chú lên đầu</span>
            </label>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{editingId ? "Cập nhật" : "Lưu ghi chú"}</span>
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-md p-1 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Loading / Error / Empty / List states */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white py-14">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
          <p className="text-sm text-slate-500">Đang tải danh sách ghi chú…</p>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
          <p className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => void fetchNotes(activeQuery)}
            className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Thử lại
          </button>
        </div>
      ) : displayedNotes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <StickyNote className="h-5 w-5" />
          </div>
          {hasFilters ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Không tìm thấy ghi chú phù hợp
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Thử đổi từ khóa tìm kiếm hoặc bỏ chọn thẻ đang lọc.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Xóa bộ lọc
              </button>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Chưa có ghi chú nào
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Lưu nhanh ý tưởng, đoạn mã hoặc ghi chép cá nhân tại đây.
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                <span>Tạo ghi chú đầu tiên</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {displayedNotes.map((note) => {
            const isToggling = togglingPinId === note.id;
            const isDeleting = deletingId === note.id;
            const isConfirmingDelete = confirmDeleteId === note.id;

            return (
              <article
                key={note.id}
                className={`rounded-2xl border bg-white p-5 transition ${
                  note.isPinned
                    ? "border-indigo-200 ring-1 ring-indigo-100"
                    : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {note.isPinned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                          <Pin className="h-3 w-3" />
                          Đã ghim
                        </span>
                      )}
                      <h3 className="truncate text-base font-semibold text-slate-900">
                        {note.title}
                      </h3>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Cập nhật: {formatDate(note.updatedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(note)}
                      disabled={isToggling || isDeleting}
                      title={note.isPinned ? "Bỏ ghim" : "Ghim ghi chú"}
                      aria-label={note.isPinned ? "Bỏ ghim ghi chú" : "Ghim ghi chú"}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        note.isPinned
                          ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                          : "border-slate-200 text-slate-600 hover:bg-slate-100"
                      } disabled:opacity-50`}
                    >
                      {isToggling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : note.isPinned ? (
                        <PinOff className="h-3.5 w-3.5" />
                      ) : (
                        <Pin className="h-3.5 w-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {note.isPinned ? "Bỏ ghim" : "Ghim"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditForm(note)}
                      disabled={isDeleting}
                      aria-label={`Sửa ghi chú ${note.title}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Sửa</span>
                    </button>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(note.id)}
                          disabled={isDeleting}
                          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>Xác nhận</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(note.id)}
                        disabled={isDeleting}
                        aria-label={`Xóa ghi chú ${note.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Xóa</span>
                      </button>
                    )}
                  </div>
                </div>

                {note.content && (
                  <pre className="mt-3 max-h-56 overflow-y-auto rounded-xl bg-slate-50 p-3 font-sans text-sm whitespace-pre-wrap break-words text-slate-700">
                    {note.content}
                  </pre>
                )}

                {note.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {note.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setSelectedTag((prev) => (prev === tag ? null : tag))
                        }
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                          selectedTag === tag
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
