import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Loader2, Pin, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteGroupSelect } from "./NoteGroupSelect";
import { NotePlanActions } from "./NotePlanActions";
import { buildNoteTags, parseExtraTags } from "./noteUtils";

export interface NoteFormPayload {
  title: string;
  content: string;
  tags: string[];
  isPinned: boolean;
}

interface NoteModalProps {
  open: boolean;
  initialNote: NoteItem | null;
  defaultGroupName: string | null;
  groups: NoteGroup[];
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: NoteFormPayload) => Promise<void>;
  onDelete: (note: NoteItem) => Promise<void>;
}

export function NoteModal({
  open,
  initialNote,
  defaultGroupName,
  groups,
  saving,
  error,
  onClose,
  onSave,
  onDelete,
}: NoteModalProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [groupName, setGroupName] = useState<string>("");
  const [extraTagsInput, setExtraTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setConfirmDelete(false);
    if (initialNote) {
      const first = initialNote.tags[0];
      const matched = first && groups.some((g) => g.name === first) ? first : "";
      setTitle(initialNote.title);
      setContent(initialNote.content);
      setGroupName(matched);
      setExtraTagsInput(
        (matched ? initialNote.tags.slice(1) : initialNote.tags).join(", ")
      );
      setIsPinned(initialNote.isPinned);
    } else {
      setTitle("");
      setContent("");
      setGroupName(defaultGroupName ?? groups[0]?.name ?? "");
      setExtraTagsInput("");
      setIsPinned(false);
    }
  }, [open, initialNote, defaultGroupName, groups]);

  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, saving, onClose]);

  if (!shouldRender) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Vui lòng nhập tiêu đề ghi chú.");
      return;
    }
    const cleanGroup = groupName || null;
    const extraTags = parseExtraTags(extraTagsInput, cleanGroup);
    const tags = buildNoteTags(cleanGroup, extraTags);
    if (tags.length > 20) {
      setLocalError("Tối đa 20 thẻ cho mỗi ghi chú.");
      return;
    }
    setLocalError(null);
    await onSave({ title: trimmed, content, tags, isPinned });
  }

  const displayedError = localError || error;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className={`glass-popover w-full max-w-lg space-y-4 rounded-[28px] p-5 sm:p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            {initialNote ? "Chỉnh sửa ghi chú" : "Ghi chú mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          autoFocus
          type="text"
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tiêu đề ghi chú..."
          disabled={saving}
          className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder:text-slate-500"
        />

        <textarea
          rows={6}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Nhập nội dung ghi chú..."
          disabled={saving}
          className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-500"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <NoteGroupSelect
            value={groupName}
            groups={groups}
            onChange={setGroupName}
            disabled={saving}
            variant="field"
            ariaLabel="Chọn nhóm ghi chú"
          />

          <input
            type="text"
            value={extraTagsInput}
            onChange={(e) => setExtraTagsInput(e.target.value)}
            placeholder="Thẻ phụ (cách bởi dấu phẩy)"
            disabled={saving}
            className="glass-control rounded-2xl px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsPinned((p) => !p)}
            disabled={saving}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              isPinned
                ? "border border-rose-500/25 bg-rose-500/15 text-rose-700"
                : "glass-control text-slate-700"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>{isPinned ? "Đã ghim" : "Ghim lên đầu"}</span>
          </button>

          {initialNote &&
            (confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void onDelete(initialNote)}
                  className="glass-btn-coral rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  Xác nhận xóa
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(false)}
                  className="glass-control rounded-full px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/15 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa</span>
              </button>
            ))}
        </div>

        {displayedError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200/80 bg-rose-50/85 px-3.5 py-2 text-xs text-rose-700"
          >
            {displayedError}
          </div>
        )}

        {initialNote && (
          <div className="border-t border-slate-900/8 pt-3">
            <NotePlanActions
              noteId={initialNote.id}
              title={title}
              content={content}
              isPinned={isPinned}
              disabled={saving}
              onError={(msg) => setLocalError(msg)}
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{initialNote ? "Cập nhật" : "Lưu ghi chú"}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
