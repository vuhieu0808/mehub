import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { RecurrenceScope } from "../../lib/types";

interface RecurringScopeModalProps {
  open: boolean;
  action: "edit" | "delete" | "move";
  title?: string;
  onClose: () => void;
  onConfirm: (scope: RecurrenceScope) => void;
}

const ACTION_TITLES: Record<RecurringScopeModalProps["action"], string> = {
  edit: "Chỉnh sửa mục lặp lại",
  delete: "Xóa mục lặp lại",
  move: "Di chuyển mục lặp lại",
};

const SCOPE_OPTIONS: { value: RecurrenceScope; label: string }[] = [
  { value: "this", label: "Chỉ buổi này" },
  { value: "following", label: "Buổi này và các buổi sau" },
  { value: "all", label: "Tất cả các buổi" },
];

export function RecurringScopeModal({
  open,
  action,
  title,
  onClose,
  onConfirm,
}: RecurringScopeModalProps) {
  const [scope, setScope] = useState<RecurrenceScope>("this");

  useEffect(() => {
    if (!open) return;
    setScope("this");
  }, [open, action]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose]);

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);
  if (!shouldRender) return null;

  const heading = ACTION_TITLES[action];
  const isDelete = action === "delete";

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onConfirm(scope);
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out" : "animate-fade-in"
      }`}
      onClick={onClose}
    >
      <form
        noValidate
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className={`glass-popover w-full max-w-[400px] space-y-5 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-slate-900">{heading}</h2>
            {title && (
              <p className="mt-1 truncate text-xs font-medium text-slate-600">{title}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/10 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope options */}
        <div className="space-y-1.5">
          {SCOPE_OPTIONS.map((opt) => {
            const active = scope === opt.value;
            return (
              <label
                key={opt.value}
                className={`flex cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition ${
                  active
                    ? "bg-slate-900/8 font-semibold text-slate-900"
                    : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
                }`}
              >
                <input
                  type="radio"
                  name="recurrenceScope"
                  value={opt.value}
                  checked={active}
                  onChange={() => setScope(opt.value)}
                  className="sr-only"
                />
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                    active ? "border-sky-600 bg-sky-600" : "border-slate-400 bg-white/80"
                  }`}
                >
                  {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="submit"
            className={`${isDelete ? "glass-btn-coral" : "glass-btn-primary"} rounded-full px-5 py-2 text-xs font-semibold`}
          >
            {isDelete ? "Xóa" : "Xác nhận"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
