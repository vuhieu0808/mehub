import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";

export interface FilterOption {
  value: string;
  label: string;
}

interface FileFilterSelectProps {
  value: string;
  options: FilterOption[];
  onChange: (nextValue: string) => void;
  ariaLabel: string;
  icon?: ReactNode;
  minMenuWidth?: number;
}

export function FileFilterSelect({
  value,
  options,
  onChange,
  ariaLabel,
  icon,
  minMenuWidth = 180,
}: FileFilterSelectProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  }>({
    top: 0,
    left: 0,
    width: minMenuWidth,
  });

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, minMenuWidth);
    const estHeight = Math.min(options.length * 36 + 12, 260);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= estHeight || rect.top < estHeight
        ? rect.bottom + 6
        : rect.top - estHeight - 6;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - width - 12)
    );
    setCoords({ top, left, width });
  }

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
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
  }, [open, options.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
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
        className="glass-control inline-flex h-[40px] max-w-[200px] items-center justify-between gap-2 rounded-full px-3.5 text-sm font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
      >
        <span className="flex min-w-0 items-center gap-2">
          {icon && <span className="shrink-0 text-slate-500">{icon}</span>}
          <span className="truncate">{selectedOption?.label ?? ""}</span>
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
              isExiting
                ? "animate-drop-out pointer-events-none"
                : "animate-rise-in"
            }`}
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 ${
                    active
                      ? "bg-slate-900/8 font-semibold text-slate-950"
                      : "text-slate-700"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                  {active && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
