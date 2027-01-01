import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { LinkItem } from "../../lib/types";

export interface LinkFormPayload {
  url: string;
  title: string;
  description: string;
  tags: string[];
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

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

interface LinkModalProps {
  open: boolean;
  initialLink: LinkItem | null;
  saving: boolean;
  deleting?: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: LinkFormPayload) => Promise<void>;
  onDelete?: (link: LinkItem) => Promise<void>;
}

export function LinkModal({
  open,
  initialLink,
  saving,
  deleting = false,
  error,
  onClose,
  onSave,
  onDelete,
}: LinkModalProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const busy = saving || deleting;

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setConfirmDelete(false);
    if (initialLink) {
      setUrl(initialLink.url);
      setTitle(initialLink.title);
      setDescription(initialLink.description ?? "");
      setTagsInput(initialLink.tags.join(", "));
    } else {
      setUrl("");
      setTitle("");
      setDescription("");
      setTagsInput("");
    }
  }, [open, initialLink]);

  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, busy, onClose]);

  if (!shouldRender) return null;

function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) || /^javascript:/i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedUrl = normalizeUrl(url);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (!normalizedUrl || !isValidHttpUrl(normalizedUrl)) {
      setLocalError("Vui lòng nhập URL hợp lệ (ví dụ: example.com hoặc https://example.com).");
      return;
    }
    if (normalizedUrl !== url.trim()) {
      setUrl(normalizedUrl);
    }
    if (!trimmedTitle) {
      setLocalError("Vui lòng nhập tiêu đề liên kết.");
      return;
    }
    if (trimmedTitle.length > 200) {
      setLocalError("Tiêu đề tối đa 200 ký tự.");
      return;
    }
    if (trimmedDescription.length > 1000) {
      setLocalError("Mô tả tối đa 1000 ký tự.");
      return;
    }

    const tags = parseTags(tagsInput);
    if (tags.length > 20) {
      setLocalError("Tối đa 20 thẻ cho mỗi liên kết.");
      return;
    }
    if (tags.some((tag) => tag.length > 40)) {
      setLocalError("Mỗi thẻ tối đa 40 ký tự.");
      return;
    }

    setLocalError(null);
    await onSave({
      url: normalizedUrl,
      title: trimmedTitle,
      description: trimmedDescription,
      tags,
    });
  }

  const displayedError = localError || error;
  const isEditing = Boolean(initialLink);

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? "Chỉnh sửa liên kết" : "Lưu liên kết mới"}
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className={`glass-popover w-full max-w-[540px] space-y-5 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        {/* Header: bold inline title + close */}
        <div className="flex items-start gap-3">
          <input
            id="link-title"
            autoFocus
            type="text"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nhập tiêu đề liên kết…"
            aria-label="Tiêu đề liên kết"
            disabled={saving}
            className="min-w-0 flex-1 bg-transparent text-2xl font-bold tracking-tight text-slate-900 placeholder:text-slate-400 outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Đóng biểu mẫu"
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div>
          <label
            htmlFor="link-url"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Địa chỉ URL
          </label>
          <input
            id="link-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/tai-lieu"
            disabled={saving}
            className="glass-control w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="link-description"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Mô tả (tùy chọn)
          </label>
          <textarea
            id="link-description"
            rows={5}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú ngắn gọn về đường dẫn này…"
            disabled={saving}
            className="glass-control w-full rounded-2xl px-4 py-3 text-sm [overflow-wrap:anywhere] text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="link-tags"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Thẻ (phân cách bằng dấu phẩy)
          </label>
          <input
            id="link-tags"
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="tài liệu, công cụ, đọc sau"
            disabled={saving}
            className="glass-control w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
        </div>

        {displayedError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {displayedError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            {initialLink &&
              onDelete &&
              (confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDelete(initialLink)}
                    className="glass-btn-coral inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                  >
                    {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>Xác nhận xóa</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                    className="glass-control rounded-full px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/15 hover:text-rose-700 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa</span>
                </button>
              ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy}
              className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isEditing ? "Lưu thay đổi" : "Lưu liên kết"}</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
