import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { usePresenceValue } from "../../components/Motion";
import { NOTE_GROUP_COLORS } from "./noteUtils";

export interface NoteColorPopoverState {
  groupId: string;
  top: number;
  left: number;
}

interface NoteGroupColorPopoverProps {
  state: NoteColorPopoverState | null;
  onSelectColor: (groupId: string, color: string) => void;
  onClose: () => void;
}

export function NoteGroupColorPopover({
  state,
  onSelectColor,
  onClose,
}: NoteGroupColorPopoverProps) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const { value: rendered, isExiting } = usePresenceValue(state, 180);

  useEffect(() => {
    if (!state) return;
    function handleOutside(e: MouseEvent) {
      if (!popRef.current?.contains(e.target as Node)) onClose();
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [state, onClose]);

  if (!rendered) return null;

  return createPortal(
    <div
      ref={popRef}
      style={{ top: rendered.top, left: rendered.left }}
      className={`glass-popover fixed z-[100] w-[176px] rounded-2xl p-2.5 ${
        isExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
      }`}
    >
      <p className="mb-2 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
        Chọn màu nhóm
      </p>
      <div className="grid grid-cols-4 gap-2">
        {NOTE_GROUP_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-label={c.label}
            title={c.label}
            onClick={() => {
              onSelectColor(rendered.groupId, c.key);
              onClose();
            }}
            className={`h-7 w-7 rounded-full ring-2 ring-white/80 transition hover:scale-110 ${c.key}`}
          />
        ))}
      </div>
    </div>,
    document.body
  );
}
