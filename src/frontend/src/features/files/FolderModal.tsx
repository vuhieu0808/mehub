import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { FolderPlus, FolderPen, Loader2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { FolderItem } from "../../lib/types";
import { mapFileError, parseTagsInput } from "./file-helpers";

export interface FolderFormData {
  name: string;
  description: string | null;
  tags: string[];
}

export function FolderModal({
  open,
  mode,
  initialFolder = null,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: "create" | "edit";
  initialFolder?: FolderItem | null;
  onClose: () => void;
  onSubmit: (data: FolderFormData) => Promise<void>;
}) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTags = useMemo(() => parseTagsInput(tagsInput), [tagsInput]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    if (mode === "edit" && initialFolder) {
      setName(initialFolder.name);
      setDescription(initialFolder.description ?? "");
      setTagsInput(initialFolder.tags.join(", "));
    } else {
      setName("");
      setDescription("");
      setTagsInput("");
    }
  }, [open, mode, initialFolder]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, submitting, onClose]);

  if (!shouldRender) return null;

  const isEdit = mode === "edit";
  const Icon = isEdit ? FolderPen : FolderPlus;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Vui lòng nhập tên thư mục.");
      return;
    }

    const trimmedDescription = description.trim();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        description: trimmedDescription ? trimmedDescription : null,
        tags: parseTagsInput(tagsInput),
      });
    } catch (err) {
      setError(
        mapFileError(
          err,
          isEdit ? "Không thể cập nhật thư mục." : "Không thể tạo thư mục."
        )
      );
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? "Chỉnh sửa thư mục" : "Tạo thư mục mới"}
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
        className={`glass-popover w-full max-w-[500px] space-y-4 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-700">
              <Icon className="h-4.5 w-4.5" />
            </span>
            <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {isEdit ? "Chỉnh sửa thư mục" : "Tạo thư mục mới"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng hộp thoại"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div>
          <label
            htmlFor="folder-modal-name"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Tên thư mục
          </label>
          <input
            id="folder-modal-name"
            autoFocus
            type="text"
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ví dụ: Tài liệu học tập"
            disabled={submitting}
            className="glass-control w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="folder-modal-description"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Mô tả (tùy chọn)
          </label>
          <textarea
            id="folder-modal-description"
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ghi chú ngắn về nội dung thư mục…"
            disabled={submitting}
            className="glass-control w-full rounded-2xl px-4 py-2.5 text-sm [overflow-wrap:anywhere] text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="folder-modal-tags"
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Nhãn / Tags (phân cách bằng dấu phẩy)
          </label>
          <input
            id="folder-modal-tags"
            type="text"
            value={tagsInput}
            onChange={(event) => setTagsInput(event.target.value)}
            placeholder="học tập, đồ án, 2027"
            disabled={submitting}
            className="glass-control w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
          />
          {parsedTags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {parsedTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded-full border border-sky-500/20 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-800"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-900/8 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isEdit ? "Lưu thay đổi" : "Tạo thư mục"}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
