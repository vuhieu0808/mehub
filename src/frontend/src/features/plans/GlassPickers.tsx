import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { AnimatedPanel } from "../../components/Motion";
import { buildMonthGrid, formatMonthTitle, fromLocalDateKey, toLocalDateKey } from "./dateUtils";

interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface GlassSelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
}

export function GlassSelect<T extends string>({
  value,
  options,
  onChange,
  placeholder = "Chọn…",
}: GlassSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-2xl border border-white/65 bg-white/55 px-3.5 py-2 text-left text-sm font-medium text-slate-900 transition hover:border-slate-900/18 hover:bg-slate-900/6"
      >
        <span className="truncate">{current?.label ?? placeholder}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-500 transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatedPanel
        open={open}
        className="glass-popover absolute right-0 left-0 z-50 mt-1.5 max-h-56 overflow-y-auto rounded-2xl p-1.5"
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                active
                  ? "bg-slate-900 font-semibold text-white"
                  : "text-slate-800 hover:bg-slate-900/8 hover:text-slate-950"
              }`}
            >
              <span className="truncate">{opt.label}</span>
              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          );
        })}
      </AnimatedPanel>
    </div>
  );
}

const SHORT_WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface GlassDatePickerProps {
  value: string;
  onChange: (dateKey: string) => void;
}

export function GlassDatePicker({ value, onChange }: GlassDatePickerProps) {
  const initialDate = value ? fromLocalDateKey(value) : new Date();
  const [year, setYear] = useState(initialDate.getFullYear());
  const [monthIndex, setMonthIndex] = useState(initialDate.getMonth());

  useEffect(() => {
    if (!value) return;
    const d = fromLocalDateKey(value);
    if (!Number.isNaN(d.getTime())) {
      setYear(d.getFullYear());
      setMonthIndex(d.getMonth());
    }
  }, [value]);

  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);

  function prevMonth() {
    if (monthIndex === 0) {
      setYear((y) => y - 1);
      setMonthIndex(11);
    } else {
      setMonthIndex((m) => m - 1);
    }
  }

  function nextMonth() {
    if (monthIndex === 11) {
      setYear((y) => y + 1);
      setMonthIndex(0);
    } else {
      setMonthIndex((m) => m + 1);
    }
  }

  return (
    <div className="mt-2 rounded-2xl border border-white/65 bg-white/55 p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Tháng trước"
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="text-xs font-semibold text-slate-900">
          {formatMonthTitle(year, monthIndex)}
        </span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label="Tháng sau"
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold text-slate-500">
        {SHORT_WEEKDAYS.map((d) => (
          <div key={d} className="py-0.5">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((cell) => {
          const selected = cell.key === value;
          return (
            <button
              key={cell.key}
              type="button"
              onClick={() => onChange(cell.key)}
              className={`flex h-7 items-center justify-center rounded-full text-xs font-medium transition ${
                selected
                  ? "bg-slate-900 font-semibold text-white"
                  : cell.isToday
                    ? "bg-sky-500/20 font-semibold text-sky-900"
                    : cell.inCurrentMonth
                      ? "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                      : "text-slate-400 hover:bg-slate-900/8 hover:text-slate-700"
              }`}
            >
              {cell.date.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

interface GlassTimePickerProps {
  value: string;
  disabled?: boolean;
  placeholder?: string;
  onChange: (time: string) => void;
}

export function GlassTimePicker({
  value,
  disabled = false,
  placeholder = "Chọn giờ",
  onChange,
}: GlassTimePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const [selHour, selMin] = value && value.includes(":") ? value.split(":") : ["09", "00"];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-full border border-white/65 bg-white/55 px-3.5 py-2 text-xs font-medium text-slate-900 transition hover:border-slate-900/18 hover:bg-slate-900/6 disabled:opacity-40"
      >
        <span className={value ? "text-slate-900" : "text-slate-500"}>
          {value || placeholder}
        </span>
        {value ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Xóa giờ (chuyển sang cả ngày)"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.stopPropagation();
                onChange("");
              }
            }}
            className="rounded-full p-0.5 text-slate-500 hover:bg-slate-900/10 hover:text-slate-900"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        ) : (
          <Clock className="h-4 w-4 shrink-0 text-slate-500" />
        )}
      </button>

      <AnimatedPanel
        open={open && !disabled}
        className="glass-popover absolute right-0 z-50 mt-1.5 w-[184px] rounded-2xl p-2"
      >
        <div className="mb-1 grid grid-cols-2 gap-1.5">
          <p className="text-center text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Giờ
          </p>
          <p className="text-center text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Phút
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div className="max-h-44 overflow-y-auto pr-0.5">
            <div className="space-y-0.5">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => onChange(`${h}:${selMin}`)}
                  className={`w-full rounded-lg py-1 text-xs font-medium transition ${
                    selHour === h && value
                      ? "bg-slate-900 text-white"
                      : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                  }`}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-44 overflow-y-auto pr-0.5">
            <div className="space-y-0.5">
              {MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChange(`${selHour}:${m}`);
                    setOpen(false);
                  }}
                  className={`w-full rounded-lg py-1 text-xs font-medium transition ${
                    selMin === m && value
                      ? "bg-slate-900 text-white"
                      : "text-slate-800 hover:bg-slate-900/10 hover:text-slate-950"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-slate-900/10 pt-1.5">
          <button
            type="button"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-900/10 hover:text-slate-900"
          >
            Cả ngày
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            Xong
          </button>
        </div>
      </AnimatedPanel>
    </div>
  );
}

export function formatShortDateLabel(dateKey: string): string {
  if (!dateKey) return "Chọn ngày";
  const d = fromLocalDateKey(dateKey);
  if (Number.isNaN(d.getTime())) return dateKey;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export function getTodayKey(): string {
  return toLocalDateKey(new Date());
}
