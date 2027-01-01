import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Calendar, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type {
  RecurrenceEndType,
  RecurrenceFreq,
  RecurrenceMonthlyMode,
  RecurrenceRule,
} from "../../lib/types";
import { fromLocalDateKey, toLocalDateKey } from "./dateUtils";
import { formatShortDateLabel, GlassDatePicker, GlassSelect } from "./GlassPickers";
import { getWeekdayOccurrenceInMonth } from "./recurrence";

interface CustomRecurrenceModalProps {
  open: boolean;
  anchorDateKey: string;
  initialRule: RecurrenceRule | null;
  onClose: () => void;
  onApply: (rule: RecurrenceRule) => void;
}

const FREQ_OPTIONS: { value: RecurrenceFreq; label: string }[] = [
  { value: "daily", label: "ngày" },
  { value: "weekly", label: "tuần" },
  { value: "monthly", label: "tháng" },
  { value: "yearly", label: "năm" },
];

const WEEKDAY_BUTTONS: { value: number; label: string; ariaLabel: string }[] = [
  { value: 0, label: "CN", ariaLabel: "Chủ Nhật" },
  { value: 1, label: "T2", ariaLabel: "Thứ Hai" },
  { value: 2, label: "T3", ariaLabel: "Thứ Ba" },
  { value: 3, label: "T4", ariaLabel: "Thứ Tư" },
  { value: 4, label: "T5", ariaLabel: "Thứ Năm" },
  { value: 5, label: "T6", ariaLabel: "Thứ Sáu" },
  { value: 6, label: "T7", ariaLabel: "Thứ Bảy" },
];

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function addMonthsKey(dateKey: string, months: number): string {
  const base = fromLocalDateKey(dateKey);
  const targetMonth = base.getMonth() + months;
  const next = new Date(base.getFullYear(), targetMonth, base.getDate());
  const expectedMonth = ((targetMonth % 12) + 12) % 12;
  if (next.getMonth() !== expectedMonth) {
    next.setDate(0);
  }
  return toLocalDateKey(next);
}

function normalizeWeekdays(byWeekdays: number[] | undefined, fallbackWeekday: number): number[] {
  const valid = (byWeekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const unique = Array.from(new Set(valid)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [fallbackWeekday];
}

export function CustomRecurrenceModal({
  open,
  anchorDateKey,
  initialRule,
  onClose,
  onApply,
}: CustomRecurrenceModalProps) {
  const safeAnchorKey = anchorDateKey || toLocalDateKey(new Date());
  const anchorDate = useMemo(() => fromLocalDateKey(safeAnchorKey), [safeAnchorKey]);
  const anchorWeekday = anchorDate.getDay();
  const defaultEndDate = useMemo(() => addMonthsKey(safeAnchorKey, 3), [safeAnchorKey]);
  const { label: nthWeekdayLabel } = useMemo(
    () => getWeekdayOccurrenceInMonth(anchorDate),
    [anchorDate],
  );

  const [freq, setFreq] = useState<RecurrenceFreq>("weekly");
  const [intervalStr, setIntervalStr] = useState("1");
  const [byWeekdays, setByWeekdays] = useState<number[]>([anchorWeekday]);
  const [monthlyMode, setMonthlyMode] = useState<RecurrenceMonthlyMode>("dayOfMonth");
  const [endType, setEndType] = useState<RecurrenceEndType>("never");
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [endCountStr, setEndCountStr] = useState("13");
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialRule) {
      setFreq(initialRule.freq);
      setIntervalStr(String(Math.min(365, Math.max(1, Math.floor(initialRule.interval || 1)))));
      setByWeekdays(normalizeWeekdays(initialRule.byWeekdays, anchorWeekday));
      setMonthlyMode(initialRule.monthlyMode ?? "dayOfMonth");
      setEndType(initialRule.endType);
      setEndDate(initialRule.endDate || defaultEndDate);
      setEndCountStr(String(Math.min(999, Math.max(1, Math.floor(initialRule.endCount || 13)))));
    } else {
      setFreq("weekly");
      setIntervalStr("1");
      setByWeekdays([anchorWeekday]);
      setMonthlyMode("dayOfMonth");
      setEndType("never");
      setEndDate(defaultEndDate);
      setEndCountStr("13");
    }
    setShowEndDatePicker(false);
  }, [open, initialRule, anchorWeekday, defaultEndDate]);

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

  const isEndDateInvalid = endType === "on" && (!endDate || endDate < safeAnchorKey);

  function toggleWeekday(day: number) {
    setByWeekdays((prev) => {
      if (prev.includes(day)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isEndDateInvalid) return;

    const interval = clampInt(intervalStr, 1, 365, 1);
    const rule: RecurrenceRule = {
      freq,
      interval,
      endType,
    };

    if (freq === "weekly") {
      rule.byWeekdays = normalizeWeekdays(byWeekdays, anchorWeekday);
    } else if (freq === "monthly") {
      rule.monthlyMode = monthlyMode;
    }

    if (endType === "on") {
      rule.endDate = endDate;
    } else if (endType === "after") {
      rule.endCount = clampInt(endCountStr, 1, 999, 13);
    }

    onApply(rule);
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
        aria-label="Lặp lại tùy chỉnh"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className={`glass-popover w-full max-w-[400px] space-y-5 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Lặp lại tùy chỉnh
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/10 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Interval & Frequency */}
        <div>
          <label
            htmlFor="custom-recurrence-interval"
            className="mb-2 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Lặp lại mỗi
          </label>
          <div className="flex items-center gap-2.5">
            <input
              id="custom-recurrence-interval"
              type="number"
              min={1}
              max={365}
              inputMode="numeric"
              value={intervalStr}
              onChange={(e) => setIntervalStr(e.target.value)}
              onBlur={() => setIntervalStr(String(clampInt(intervalStr, 1, 365, 1)))}
              className="w-20 rounded-2xl border border-slate-900/12 bg-white/85 px-3 py-2 text-center text-sm font-semibold text-slate-900 outline-none transition hover:border-slate-900/20 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
            />
            <div className="min-w-[120px] flex-1">
              <GlassSelect value={freq} options={FREQ_OPTIONS} onChange={setFreq} />
            </div>
          </div>
        </div>

        {/* Weekly weekday toggles */}
        {freq === "weekly" && (
          <div>
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Lặp lại vào
            </p>
            <div className="flex items-center justify-between gap-1.5">
              {WEEKDAY_BUTTONS.map((btn) => {
                const selected = byWeekdays.includes(btn.value);
                return (
                  <button
                    key={btn.value}
                    type="button"
                    aria-label={btn.ariaLabel}
                    aria-pressed={selected}
                    onClick={() => toggleWeekday(btn.value)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold transition ${
                      selected
                        ? "bg-slate-900 text-white shadow-sm hover:bg-slate-800"
                        : "border border-slate-900/12 bg-white/75 text-slate-700 hover:bg-slate-900/10 hover:text-slate-950"
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Monthly mode radios */}
        {freq === "monthly" && (
          <div>
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Tùy chọn hằng tháng
            </p>
            <div className="space-y-1.5">
              {(
                [
                  {
                    value: "dayOfMonth" as const,
                    label: `Ngày ${anchorDate.getDate()} hằng tháng`,
                  },
                  {
                    value: "nthWeekday" as const,
                    label: `Hằng tháng vào ${nthWeekdayLabel}`,
                  },
                ] as const
              ).map((opt) => {
                const active = monthlyMode === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2 text-sm transition ${
                      active
                        ? "bg-slate-900/8 font-semibold text-slate-900"
                        : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
                    }`}
                  >
                    <input
                      type="radio"
                      name="monthlyMode"
                      value={opt.value}
                      checked={active}
                      onChange={() => setMonthlyMode(opt.value)}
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
          </div>
        )}

        {/* End condition */}
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Kết thúc
          </p>
          <div className="space-y-1.5">
            {/* Never */}
            <label
              className={`flex cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2 text-sm transition ${
                endType === "never"
                  ? "bg-slate-900/8 font-semibold text-slate-900"
                  : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
              }`}
            >
              <input
                type="radio"
                name="endType"
                value="never"
                checked={endType === "never"}
                onChange={() => {
                  setEndType("never");
                  setShowEndDatePicker(false);
                }}
                className="sr-only"
              />
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                  endType === "never"
                    ? "border-sky-600 bg-sky-600"
                    : "border-slate-400 bg-white/80"
                }`}
              >
                {endType === "never" && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              <span>Không bao giờ</span>
            </label>

            {/* On date */}
            <div>
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-1.5 transition ${
                  endType === "on"
                    ? "bg-slate-900/8 text-slate-900"
                    : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
                }`}
              >
                <label className="flex flex-1 cursor-pointer items-center gap-2.5 py-0.5 text-sm">
                  <input
                    type="radio"
                    name="endType"
                    value="on"
                    checked={endType === "on"}
                    onChange={() => setEndType("on")}
                    className="sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                      endType === "on"
                        ? "border-sky-600 bg-sky-600"
                        : "border-slate-400 bg-white/80"
                    }`}
                  >
                    {endType === "on" && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                  </span>
                  <span className={endType === "on" ? "font-semibold" : ""}>Vào ngày</span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setEndType("on");
                    setShowEndDatePicker((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white/80 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-900/10 hover:text-slate-950"
                >
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>{formatShortDateLabel(endDate)}</span>
                </button>
              </div>

              {endType === "on" && showEndDatePicker && (
                <GlassDatePicker
                  value={endDate}
                  onChange={(nextKey) => {
                    setEndDate(nextKey);
                    setShowEndDatePicker(false);
                  }}
                />
              )}
            </div>

            {/* After N occurrences */}
            <div
              className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-1.5 transition ${
                endType === "after"
                  ? "bg-slate-900/8 text-slate-900"
                  : "text-slate-700 hover:bg-slate-900/10 hover:text-slate-900"
              }`}
            >
              <label className="flex flex-1 cursor-pointer items-center gap-2.5 py-0.5 text-sm">
                <input
                  type="radio"
                  name="endType"
                  value="after"
                  checked={endType === "after"}
                  onChange={() => {
                    setEndType("after");
                    setShowEndDatePicker(false);
                  }}
                  className="sr-only"
                />
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                    endType === "after"
                      ? "border-sky-600 bg-sky-600"
                      : "border-slate-400 bg-white/80"
                  }`}
                >
                  {endType === "after" && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span className={endType === "after" ? "font-semibold" : ""}>Sau</span>
              </label>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999}
                  inputMode="numeric"
                  aria-label="Số lần lặp"
                  value={endCountStr}
                  onFocus={() => {
                    setEndType("after");
                    setShowEndDatePicker(false);
                  }}
                  onChange={(e) => {
                    setEndType("after");
                    setShowEndDatePicker(false);
                    setEndCountStr(e.target.value);
                  }}
                  onBlur={() => setEndCountStr(String(clampInt(endCountStr, 1, 999, 13)))}
                  className="w-16 rounded-xl border border-slate-900/12 bg-white/85 px-2 py-1 text-center text-xs font-semibold text-slate-900 outline-none transition hover:border-slate-900/20 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
                <span className="text-xs font-medium text-slate-600">lần</span>
              </div>
            </div>
          </div>
        </div>

        {isEndDateInvalid && (
          <p
            role="alert"
            className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            Ngày kết thúc phải sau hoặc bằng ngày bắt đầu ({formatShortDateLabel(safeAnchorKey)}).
          </p>
        )}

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
            disabled={isEndDateInvalid}
            className="glass-btn-primary rounded-full px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            Xong
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
