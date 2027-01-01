import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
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
  error: string | null;
  onClose: () => void;
  onSave: (payload: LinkFormPayload) => Promise<void>;
}

export function LinkModal({
  open,
  initialLink,
  saving,
  error,
  onClose,
  onSave,
}: LinkModalProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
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
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, saving, onClose]);

  if (!shouldRender) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (!trimmedUrl || !isValidHttpUrl(trimmedUrl)) {
      setLocalError("Vui lòng nhập URL hợp lệ bắt đầu bằng http:// hoặc https://.");
      return;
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
      url: trimmedUrl,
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
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? "Chỉnh sửa liên kết" : "Lưu liên kết mới"}
        onSubmit={(e) => void handleSubmit(e)}
        className={`glass-popover w-full max-w-lg space-y-4 rounded-[28px] p-5 sm:p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            {isEditing ? "Chỉnh sửa liên kết" : "Lưu liên kết mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng biểu mẫu"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="link-url"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Địa chỉ URL
            </label>
            <input
              id="link-url"
              autoFocus
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/tai-lieu"
              disabled={saving}
              className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="link-title"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Tiêu đề
            </label>
            <input
              id="link-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Tài liệu tham khảo"
              disabled={saving}
              className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="link-description"
            className="mb-1.5 block text-sm font-medium text-slate-700"
          >
            Mô tả (tùy chọn)
          </label>
          <textarea
            id="link-description"
            rows={2}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú ngắn gọn về đường dẫn này…"
            disabled={saving}
            className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="link-tags"
            className="mb-1.5 block text-sm font-medium text-slate-700"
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
            className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
          />
        </div>

        {displayedError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200/80 bg-rose-50/85 px-3.5 py-2 text-xs text-rose-700"
          >
            {displayedError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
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
            <span>{isEditing ? "Cập nhật" : "Lưu liên kết"}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
