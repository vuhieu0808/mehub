import type { PlanItem } from "../../lib/types";

export interface CalendarCell {
  date: Date;
  key: string;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface TimelineGroup {
  id: string;
  label: string;
  dateKey?: string;
  tone: "overdue" | "today" | "default" | "unscheduled" | "past";
  items: PlanItem[];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function fromLocalDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function buildMonthGrid(year: number, monthIndex: number, now = new Date()): CalendarCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Monday-first index (T2 = 0 ... CN = 6)
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - mondayOffset);
  const todayKey = toLocalDateKey(now);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = addDays(gridStart, i);
    const key = toLocalDateKey(date);
    cells.push({
      date,
      key,
      inCurrentMonth: date.getMonth() === monthIndex && date.getFullYear() === year,
      isToday: key === todayKey,
    });
  }
  return cells;
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  return `Tháng ${monthIndex + 1}, ${year}`;
}

export function formatDayHeading(date: Date): string {
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(date);
  const dayMonth = `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatPlanWhen(plan: PlanItem): string {
  if (plan.kind === "task") {
    if (!plan.dueAt) return "Chưa xếp lịch";
    const d = new Date(plan.dueAt);
    if (Number.isNaN(d.getTime())) return "";
    const datePart = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
    return plan.allDay ? `Cả ngày · ${datePart}` : `Hạn ${formatShortTime(plan.dueAt)} · ${datePart}`;
  }
  if (!plan.startAt) return "";
  const start = new Date(plan.startAt);
  if (Number.isNaN(start.getTime())) return "";
  const startDate = `${pad2(start.getDate())}/${pad2(start.getMonth() + 1)}`;
  if (plan.allDay) {
    if (plan.endAt) {
      const end = new Date(plan.endAt);
      if (!Number.isNaN(end.getTime())) {
        const endDate = `${pad2(end.getDate())}/${pad2(end.getMonth() + 1)}`;
        if (endDate !== startDate) return `Cả ngày · ${startDate} – ${endDate}`;
      }
    }
    return `Cả ngày · ${startDate}`;
  }
  const startTime = formatShortTime(plan.startAt);
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    if (!Number.isNaN(end.getTime())) {
      const endDate = `${pad2(end.getDate())}/${pad2(end.getMonth() + 1)}`;
      const endTime = formatShortTime(plan.endAt);
      if (endDate !== startDate) {
        return `${startTime} ${startDate} – ${endTime} ${endDate}`;
      }
      return `${startTime} – ${endTime}`;
    }
  }
  return startTime;
}

export function isPlanOverdue(plan: PlanItem, now = new Date()): boolean {
  if (plan.kind !== "task" || plan.status === "done" || !plan.dueAt) return false;
  const due = new Date(plan.dueAt);
  if (Number.isNaN(due.getTime())) return false;
  if (plan.allDay) {
    return now.getTime() > endOfLocalDay(due).getTime();
  }
  return now.getTime() > due.getTime();
}

export function planOccursOnDateKey(plan: PlanItem, dateKey: string): boolean {
  if (plan.kind === "task") {
    if (!plan.dueAt) return false;
    const due = new Date(plan.dueAt);
    if (Number.isNaN(due.getTime())) return false;
    return toLocalDateKey(due) === dateKey;
  }
  if (!plan.startAt) return false;
  const start = new Date(plan.startAt);
  if (Number.isNaN(start.getTime())) return false;
  const startKey = toLocalDateKey(start);
  let endKey = startKey;
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    if (!Number.isNaN(end.getTime())) {
      endKey = toLocalDateKey(end);
    }
  }
  return dateKey >= startKey && dateKey <= endKey;
}

export interface EventDaySpanInfo {
  dayIndex: number;
  totalDays: number;
  position: "start" | "middle" | "end";
}

const DAY_MS = 86_400_000;

export function getEventDaySpanInfo(plan: PlanItem, dateKey: string): EventDaySpanInfo | null {
  if (plan.kind !== "event" || !plan.startAt || !plan.endAt) return null;
  const start = new Date(plan.startAt);
  const end = new Date(plan.endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;

  const startKey = toLocalDateKey(start);
  const endKey = toLocalDateKey(end);
  if (endKey <= startKey || dateKey < startKey || dateKey > endKey) return null;

  const startMidnight = fromLocalDateKey(startKey).getTime();
  const endMidnight = fromLocalDateKey(endKey).getTime();
  const currentMidnight = fromLocalDateKey(dateKey).getTime();

  const totalDays = Math.round((endMidnight - startMidnight) / DAY_MS) + 1;
  const dayIndex = Math.round((currentMidnight - startMidnight) / DAY_MS) + 1;
  const position = dayIndex === 1 ? "start" : dayIndex === totalDays ? "end" : "middle";

  return { dayIndex, totalDays, position };
}

export function comparePlans(a: PlanItem, b: PlanItem): number {
  const doneDiff = Number(a.status === "done") - Number(b.status === "done");
  if (doneDiff !== 0) return doneDiff;
  if (a.priority !== b.priority) return a.priority - b.priority;
  const ta = a.kind === "task" ? a.dueAt : a.startAt;
  const tb = b.kind === "task" ? b.dueAt : b.startAt;
  if (ta && tb) {
    const diff = Date.parse(ta) - Date.parse(tb);
    if (diff !== 0) return diff;
  } else if (ta) {
    return -1;
  } else if (tb) {
    return 1;
  }
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

export function groupPlansForTimeline(plans: PlanItem[], now = new Date()): TimelineGroup[] {
  const todayStart = startOfLocalDay(now);
  const todayKey = toLocalDateKey(todayStart);
  const tomorrowKey = toLocalDateKey(addDays(todayStart, 1));
  const next7EndKey = toLocalDateKey(addDays(todayStart, 7));

  const overdue: PlanItem[] = [];
  const today: PlanItem[] = [];
  const tomorrow: PlanItem[] = [];
  const nextDaysMap = new Map<string, PlanItem[]>();
  const later: PlanItem[] = [];
  const unscheduled: PlanItem[] = [];
  const past: PlanItem[] = [];

  for (const plan of plans) {
    if (plan.kind === "task" && !plan.dueAt) {
      unscheduled.push(plan);
      continue;
    }
    if (isPlanOverdue(plan, now)) {
      overdue.push(plan);
      continue;
    }
    const anchorIso = plan.kind === "task" ? plan.dueAt : plan.startAt;
    if (!anchorIso) {
      unscheduled.push(plan);
      continue;
    }
    const anchorDate = new Date(anchorIso);
    if (Number.isNaN(anchorDate.getTime())) {
      unscheduled.push(plan);
      continue;
    }
    const key = toLocalDateKey(anchorDate);
    if (key === todayKey) {
      today.push(plan);
    } else if (key === tomorrowKey) {
      tomorrow.push(plan);
    } else if (key > tomorrowKey && key <= next7EndKey) {
      const bucket = nextDaysMap.get(key) ?? [];
      bucket.push(plan);
      nextDaysMap.set(key, bucket);
    } else if (key > next7EndKey) {
      later.push(plan);
    } else if (plan.kind === "event" && plan.endAt) {
      const endDate = new Date(plan.endAt);
      if (!Number.isNaN(endDate.getTime()) && toLocalDateKey(endDate) >= todayKey) {
        today.push(plan);
      } else {
        past.push(plan);
      }
    } else {
      past.push(plan);
    }
  }

  const groups: TimelineGroup[] = [];
  if (overdue.length > 0) {
    groups.push({ id: "overdue", label: "Quá hạn", tone: "overdue", items: overdue.sort(comparePlans) });
  }
  groups.push({
    id: "today",
    label: `Hôm nay · ${formatDayHeading(todayStart)}`,
    dateKey: todayKey,
    tone: "today",
    items: today.sort(comparePlans),
  });
  if (tomorrow.length > 0) {
    groups.push({
      id: "tomorrow",
      label: `Ngày mai · ${formatDayHeading(addDays(todayStart, 1))}`,
      dateKey: tomorrowKey,
      tone: "default",
      items: tomorrow.sort(comparePlans),
    });
  }
  for (const key of Array.from(nextDaysMap.keys()).sort()) {
    groups.push({
      id: `day-${key}`,
      label: formatDayHeading(fromLocalDateKey(key)),
      dateKey: key,
      tone: "default",
      items: (nextDaysMap.get(key) ?? []).sort(comparePlans),
    });
  }
  if (later.length > 0) {
    groups.push({ id: "later", label: "Sau đó", tone: "default", items: later.sort(comparePlans) });
  }
  if (unscheduled.length > 0) {
    groups.push({
      id: "unscheduled",
      label: "Chưa xếp lịch",
      tone: "unscheduled",
      items: unscheduled.sort(comparePlans),
    });
  }
  if (past.length > 0) {
    groups.push({
      id: "past",
      label: "Đã qua",
      tone: "past",
      items: past.sort(comparePlans),
    });
  }
  return groups;
}

export function toDatetimeLocalValue(iso: string | null, defaultDateKey?: string): string {
  const date = iso ? new Date(iso) : defaultDateKey ? fromLocalDateKey(defaultDateKey) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  if (!iso) {
    date.setHours(9, 0, 0, 0);
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function toDateOnlyValue(iso: string | null, defaultDateKey?: string): string {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return toLocalDateKey(d);
  }
  return defaultDateKey ?? toLocalDateKey(new Date());
}

export function fromDatetimeLocalValue(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function fromDateOnlyValue(value: string): string | null {
  if (!value.trim()) return null;
  const d = fromLocalDateKey(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function getWeekDays(dateKey: string, now = new Date()): CalendarCell[] {
  const anchor = fromLocalDateKey(dateKey);
  const mondayOffset = (anchor.getDay() + 6) % 7;
  const weekStart = addDays(anchor, -mondayOffset);
  const todayKey = toLocalDateKey(now);

  const days: CalendarCell[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const key = toLocalDateKey(date);
    days.push({
      date,
      key,
      inCurrentMonth: date.getMonth() === anchor.getMonth() && date.getFullYear() === anchor.getFullYear(),
      isToday: key === todayKey,
    });
  }
  return days;
}

export function formatWeekRangeLabel(days: CalendarCell[]): string {
  if (days.length === 0) return "";
  const first = days[0].date;
  const last = days[days.length - 1].date;
  return `${pad2(first.getDate())}/${pad2(first.getMonth() + 1)} – ${pad2(last.getDate())}/${pad2(last.getMonth() + 1)}`;
}

export function formatDayChipLabel(dateKey: string): string {
  const d = fromLocalDateKey(dateKey);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function formatTimezoneLabel(date = new Date()): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0 ? `GMT${sign}${hours}` : `GMT${sign}${hours}:${pad2(mins)}`;
}

export function isMultiDayEvent(plan: PlanItem): boolean {
  if (plan.kind !== "event" || !plan.startAt || !plan.endAt) return false;
  const start = new Date(plan.startAt);
  const end = new Date(plan.endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  return toLocalDateKey(end) > toLocalDateKey(start);
}
