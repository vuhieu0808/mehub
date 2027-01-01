import type { PlanItem, RecurrenceRule } from "../../lib/types";
import { addDays, fromLocalDateKey, toLocalDateKey } from "./dateUtils";

const MAX_ITERATIONS = 2000;

const pad2 = (n: number) => String(n).padStart(2, "0");

const WEEKDAY_NAMES: Record<number, string> = {
  0: "Chủ Nhật",
  1: "Thứ Hai",
  2: "Thứ Ba",
  3: "Thứ Tư",
  4: "Thứ Năm",
  5: "Thứ Sáu",
  6: "Thứ Bảy",
};

const WEEKDAY_SHORT: Record<number, string> = {
  0: "CN",
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
};

function formatDayMonth(date: Date): string {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
}

function formatDateKeyVN(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  if (!y || !m || !d) return dateKey;
  return `${d}/${m}/${y}`;
}

function normalizeWeekdays(byWeekdays: number[] | undefined, fallbackWeekday: number): number[] {
  const valid = (byWeekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const unique = Array.from(new Set(valid)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [fallbackWeekday];
}

function sameNumberArray(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function getNthWeekdayDate(year: number, monthIndex: number, weekday: number, nth: number): Date {
  if (nth >= 5) {
    const lastDay = getDaysInMonth(year, monthIndex);
    const lastDate = new Date(year, monthIndex, lastDay);
    const diff = (lastDate.getDay() - weekday + 7) % 7;
    return new Date(year, monthIndex, lastDay - diff);
  }
  const firstOfMonth = new Date(year, monthIndex, 1);
  const firstOffset = (weekday - firstOfMonth.getDay() + 7) % 7;
  const targetDay = 1 + firstOffset + (nth - 1) * 7;
  const lastDay = getDaysInMonth(year, monthIndex);
  if (targetDay > lastDay) {
    return new Date(year, monthIndex, targetDay - 7);
  }
  return new Date(year, monthIndex, targetDay);
}

function getPlanRangeKeys(plan: PlanItem): { startKey: string; endKey: string } | null {
  if (plan.kind === "task") {
    if (!plan.dueAt) return null;
    const due = new Date(plan.dueAt);
    if (Number.isNaN(due.getTime())) return null;
    const key = toLocalDateKey(due);
    return { startKey: key, endKey: key };
  }
  if (!plan.startAt) return null;
  const start = new Date(plan.startAt);
  if (Number.isNaN(start.getTime())) return null;
  const startKey = toLocalDateKey(start);
  let endKey = startKey;
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    if (!Number.isNaN(end.getTime())) {
      const candidateEndKey = toLocalDateKey(end);
      if (candidateEndKey >= startKey) endKey = candidateEndKey;
    }
  }
  return { startKey, endKey };
}

function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

export function getWeekdayOccurrenceInMonth(date: Date): {
  weekday: number;
  nth: number;
  label: string;
} {
  const weekday = date.getDay();
  const rawNth = Math.floor((date.getDate() - 1) / 7) + 1;
  const nth = rawNth >= 5 ? 5 : rawNth;
  const name = WEEKDAY_NAMES[weekday] ?? "Thứ Hai";

  let label: string;
  if (nth === 1) {
    label = `${name} đầu tiên`;
  } else if (nth === 5) {
    label = `${name} cuối cùng`;
  } else {
    label = `${name} thứ ${nth}`;
  }

  return { weekday, nth, label };
}

export interface RecurrencePreset {
  key: string;
  label: string;
  rule: RecurrenceRule | null;
}

export function getRecurrencePresets(dateKey: string): RecurrencePreset[] {
  const anchor = fromLocalDateKey(dateKey);
  const { weekday, label: nthWeekdayLabel } = getWeekdayOccurrenceInMonth(anchor);
  const weekdayName = WEEKDAY_NAMES[weekday] ?? "Thứ Hai";

  return [
    { key: "none", label: "Không lặp lại", rule: null },
    {
      key: "daily",
      label: "Hằng ngày",
      rule: { freq: "daily", interval: 1, endType: "never" },
    },
    {
      key: "weekly",
      label: `Hằng tuần vào ${weekdayName}`,
      rule: { freq: "weekly", interval: 1, byWeekdays: [weekday], endType: "never" },
    },
    {
      key: "monthly",
      label: `Hằng tháng vào ${nthWeekdayLabel}`,
      rule: { freq: "monthly", interval: 1, monthlyMode: "nthWeekday", endType: "never" },
    },
    {
      key: "yearly",
      label: `Hằng năm vào ngày ${formatDayMonth(anchor)}`,
      rule: { freq: "yearly", interval: 1, endType: "never" },
    },
    {
      key: "weekdays",
      label: "Mỗi ngày làm việc (T2–T6)",
      rule: { freq: "weekly", interval: 1, byWeekdays: [1, 2, 3, 4, 5], endType: "never" },
    },
  ];
}

export function formatRecurrenceSummary(
  rule: RecurrenceRule | null | undefined,
  anchorDateKey: string,
): string {
  if (!rule) return "Không lặp lại";

  const anchor = fromLocalDateKey(anchorDateKey);
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const anchorWeekday = anchor.getDay();
  const weekdays = normalizeWeekdays(rule.byWeekdays, anchorWeekday);

  if (interval === 1 && rule.endType === "never") {
    const presets = getRecurrencePresets(anchorDateKey);
    if (rule.freq === "daily") {
      return presets.find((p) => p.key === "daily")?.label ?? "Hằng ngày";
    }
    if (rule.freq === "weekly") {
      if (sameNumberArray(weekdays, [1, 2, 3, 4, 5])) {
        return presets.find((p) => p.key === "weekdays")?.label ?? "Mỗi ngày làm việc (T2–T6)";
      }
      if (sameNumberArray(weekdays, [anchorWeekday])) {
        return presets.find((p) => p.key === "weekly")?.label ?? `Hằng tuần vào ${WEEKDAY_NAMES[anchorWeekday]}`;
      }
    }
    if (rule.freq === "monthly" && rule.monthlyMode === "nthWeekday") {
      return presets.find((p) => p.key === "monthly")?.label ?? "Hằng tháng";
    }
    if (rule.freq === "yearly") {
      return presets.find((p) => p.key === "yearly")?.label ?? `Hằng năm vào ngày ${formatDayMonth(anchor)}`;
    }
  }

  let base: string;
  switch (rule.freq) {
    case "daily":
      base = interval === 1 ? "Mỗi ngày" : `Mỗi ${interval} ngày`;
      break;
    case "weekly": {
      if (interval === 1 && sameNumberArray(weekdays, [1, 2, 3, 4, 5])) {
        base = "Mỗi ngày làm việc (T2–T6)";
      } else {
        const prefix = interval === 1 ? "Mỗi tuần" : `Mỗi ${interval} tuần`;
        base = `${prefix} vào ${weekdays.map((d) => WEEKDAY_SHORT[d]).join(", ")}`;
      }
      break;
    }
    case "monthly": {
      const prefix = interval === 1 ? "Mỗi tháng" : `Mỗi ${interval} tháng`;
      if (rule.monthlyMode === "nthWeekday") {
        const { label } = getWeekdayOccurrenceInMonth(anchor);
        base = `${prefix} vào ${label}`;
      } else {
        base = `${prefix} vào ngày ${anchor.getDate()}`;
      }
      break;
    }
    case "yearly": {
      const prefix = interval === 1 ? "Mỗi năm" : `Mỗi ${interval} năm`;
      base = `${prefix} vào ngày ${formatDayMonth(anchor)}`;
      break;
    }
  }

  if (rule.endType === "on" && rule.endDate) {
    return `${base} · đến ${formatDateKeyVN(rule.endDate)}`;
  }
  if (rule.endType === "after" && rule.endCount) {
    return `${base} · ${rule.endCount} lần`;
  }
  return base;
}

export function isRecurringPlan(plan: PlanItem): boolean {
  return Boolean(plan.isRecurringInstance || plan.recurrence || plan.seriesId);
}

export function getRealPlanId(plan: PlanItem): string {
  return plan.masterId ?? plan.id;
}

export function expandPlansForRange(
  plans: PlanItem[],
  rangeStartKey: string,
  rangeEndKey: string,
): PlanItem[] {
  const overrides = new Map<string, PlanItem>();
  const masters: PlanItem[] = [];
  const mastersById = new Map<string, PlanItem>();
  const result: PlanItem[] = [];

  for (const plan of plans) {
    if (plan.seriesId != null && plan.originalDateKey != null) {
      overrides.set(`${plan.seriesId}:${plan.originalDateKey}`, plan);
    } else if (plan.recurrence != null && plan.seriesId == null) {
      masters.push(plan);
      mastersById.set(plan.id, plan);
    } else {
      result.push(plan);
    }
  }

  for (const master of masters) {
    const rule = master.recurrence;
    if (!rule) continue;

    const anchorIso = master.kind === "task" ? master.dueAt : master.startAt;
    if (!anchorIso) {
      result.push(master);
      continue;
    }

    const anchorStart = new Date(anchorIso);
    if (Number.isNaN(anchorStart.getTime())) {
      result.push(master);
      continue;
    }

    const anchorDateKey = toLocalDateKey(anchorStart);
    const anchorHours = anchorStart.getHours();
    const anchorMinutes = anchorStart.getMinutes();
    const anchorSeconds = anchorStart.getSeconds();
    const anchorMs = anchorStart.getMilliseconds();
    const anchorYear = anchorStart.getFullYear();
    const anchorMonth = anchorStart.getMonth();
    const anchorDay = anchorStart.getDate();
    const anchorWeekday = anchorStart.getDay();
    const anchorNth = Math.min(5, Math.floor((anchorDay - 1) / 7) + 1);

    let durationMs: number | null = null;
    if (master.kind === "event" && master.endAt) {
      const endDate = new Date(master.endAt);
      if (!Number.isNaN(endDate.getTime())) {
        durationMs = Math.max(0, endDate.getTime() - anchorStart.getTime());
      }
    }

    const interval = Math.max(1, Math.floor(rule.interval || 1));
    const excluded = new Set(master.excludedDates ?? []);
    const endDateKey = rule.endType === "on" && rule.endDate ? rule.endDate : null;
    const endCount = rule.endType === "after" && rule.endCount ? rule.endCount : null;

    let emittedTotal = 0;
    let iterations = 0;

    const emitIfVisible = (dateKey: string): boolean => {
      if (dateKey > rangeEndKey) return false;
      if (endDateKey && dateKey > endDateKey) return false;
      if (endCount != null && emittedTotal >= endCount) return false;

      emittedTotal += 1;

      if (excluded.has(dateKey)) return true;
      if (overrides.has(`${master.id}:${dateKey}`)) return true;

      const occStart = fromLocalDateKey(dateKey);
      occStart.setHours(anchorHours, anchorMinutes, anchorSeconds, anchorMs);

      const occEnd =
        master.kind === "event" && durationMs != null
          ? new Date(occStart.getTime() + durationMs)
          : occStart;
      const occEndKey = toLocalDateKey(occEnd);

      if (rangesOverlap(dateKey, occEndKey, rangeStartKey, rangeEndKey)) {
        const instance: PlanItem = {
          ...master,
          id: `${master.id}__${dateKey}`,
          masterId: master.id,
          occurrenceDateKey: dateKey,
          isRecurringInstance: true,
        };
        if (master.kind === "task") {
          instance.dueAt = occStart.toISOString();
        } else {
          instance.startAt = occStart.toISOString();
          instance.endAt = durationMs != null ? occEnd.toISOString() : null;
        }
        result.push(instance);
      }

      return true;
    };

    if (rule.freq === "daily") {
      let cur = fromLocalDateKey(anchorDateKey);
      while (iterations < MAX_ITERATIONS) {
        iterations += 1;
        const dateKey = toLocalDateKey(cur);
        if (!emitIfVisible(dateKey)) break;
        cur = addDays(cur, interval);
      }
    } else if (rule.freq === "weekly") {
      const weekdays = normalizeWeekdays(rule.byWeekdays, anchorWeekday);
      const weekStart = addDays(fromLocalDateKey(anchorDateKey), -anchorWeekday);
      let weekOffset = 0;
      let keepGoing = true;
      while (keepGoing && iterations < MAX_ITERATIONS) {
        const baseWeek = addDays(weekStart, weekOffset * 7);
        if (toLocalDateKey(baseWeek) > rangeEndKey) break;
        if (endDateKey && toLocalDateKey(baseWeek) > endDateKey) break;
        for (const wd of weekdays) {
          iterations += 1;
          if (iterations > MAX_ITERATIONS) {
            keepGoing = false;
            break;
          }
          const candidate = addDays(baseWeek, wd);
          const dateKey = toLocalDateKey(candidate);
          if (dateKey < anchorDateKey) continue;
          if (!emitIfVisible(dateKey)) {
            keepGoing = false;
            break;
          }
        }
        weekOffset += interval;
      }
    } else if (rule.freq === "monthly") {
      let monthOffset = 0;
      while (iterations < MAX_ITERATIONS) {
        iterations += 1;
        const totalMonths = anchorMonth + monthOffset;
        const targetYear = anchorYear + Math.floor(totalMonths / 12);
        const targetMonth = ((totalMonths % 12) + 12) % 12;

        const candidate =
          rule.monthlyMode === "nthWeekday"
            ? getNthWeekdayDate(targetYear, targetMonth, anchorWeekday, anchorNth)
            : new Date(targetYear, targetMonth, Math.min(anchorDay, getDaysInMonth(targetYear, targetMonth)));

        const dateKey = toLocalDateKey(candidate);
        if (dateKey >= anchorDateKey) {
          if (!emitIfVisible(dateKey)) break;
        }
        monthOffset += interval;
      }
    } else if (rule.freq === "yearly") {
      let yearOffset = 0;
      while (iterations < MAX_ITERATIONS) {
        iterations += 1;
        const targetYear = anchorYear + yearOffset;
        const day = Math.min(anchorDay, getDaysInMonth(targetYear, anchorMonth));
        const candidate = new Date(targetYear, anchorMonth, day);
        const dateKey = toLocalDateKey(candidate);
        if (!emitIfVisible(dateKey)) break;
        yearOffset += interval;
      }
    }
  }

  for (const override of overrides.values()) {
    const masterId = override.seriesId;
    const origKey = override.originalDateKey;
    if (!masterId || !origKey) continue;

    const master = mastersById.get(masterId);
    if (master?.excludedDates?.includes(origKey)) continue;

    const overrideRange = getPlanRangeKeys(override);
    if (!overrideRange) continue;

    if (rangesOverlap(overrideRange.startKey, overrideRange.endKey, rangeStartKey, rangeEndKey)) {
      result.push({
        ...override,
        masterId,
        occurrenceDateKey: origKey,
        isRecurringInstance: true,
      });
    }
  }

  return result;
}
