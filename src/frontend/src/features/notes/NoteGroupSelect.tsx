import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup } from "../../lib/types";

interface NoteGroupSelectProps {
  value: string;
  groups: NoteGroup[];
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  variant?: "pill" | "field";
  ariaLabel: string;
}

export function NoteGroupSelect({
  value,
  groups,
  onChange,
  disabled = false,
  variant = "field",
  ariaLabel,
}: NoteGroupSelectProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 200,
  });

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const selectedGroup = value ? groups.find((g) => g.name === value) ?? null : null;
  const activeColor = selectedGroup?.color ?? "bg-slate-300";
  const activeLabel = selectedGroup?.name ?? "Chưa phân nhóm";

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 196);
    const estHeight = Math.min((groups.length + 1) * 34 + 16, 260);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= estHeight || rect.top < estHeight
        ? rect.bottom + 6
        : rect.top - estHeight - 6;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    setCoords({ top, left, width });
  }

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScrollOrResize() {
      updateCoords();
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, groups.length]);

  const triggerClass =
    variant === "pill"
      ? "glass-control inline-flex h-8 max-w-[180px] items-center gap-2 rounded-full px-3 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50"
      : "glass-control inline-flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            updateCoords();
            setOpen(true);
          }
        }}
        className={triggerClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/80 ${activeColor}`} />
          <span className="truncate">{activeLabel}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {shouldRender &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{ top: coords.top, left: coords.left, minWidth: coords.width }}
            className={`glass-popover fixed z-[110] max-h-64 overflow-y-auto rounded-2xl p-1.5 ${
              isExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            <button
              type="button"
              role="option"
              aria-selected={value === ""}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 ${
                value === "" ? "bg-slate-900/6 text-slate-900" : "text-slate-700"
              }`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-300 ring-1 ring-white/80" />
              <span className="min-w-0 flex-1 truncate">Chưa phân nhóm</span>
              {value === "" && <Check className="h-3.5 w-3.5 shrink-0 text-slate-900" />}
            </button>

            {groups.map((g) => {
              const selected = value === g.name;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(g.name);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 ${
                    selected ? "bg-slate-900/6 text-slate-900" : "text-slate-800"
                  }`}
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/80 ${g.color}`} />
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-slate-900" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
