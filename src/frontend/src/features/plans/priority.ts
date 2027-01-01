import type { PlanPriority } from "../../lib/types";

export interface PriorityMeta {
  value: PlanPriority;
  code: string;
  label: string;
  shortLabel: string;
  borderClass: string;
  dotClass: string;
  badgeClass: string;
  ringClass: string;
  chipClass: string;
  buttonActiveClass: string;
}

export const PRIORITY_META: Record<PlanPriority, PriorityMeta> = {
  1: {
    value: 1,
    code: "P1",
    label: "Khẩn cấp",
    shortLabel: "Khẩn",
    borderClass: "border-l-[3px] border-l-violet-500",
    dotClass: "bg-violet-500",
    badgeClass: "bg-violet-500/15 text-violet-700 border-violet-500/25",
    ringClass: "border-violet-500 text-violet-600",
    chipClass: "bg-violet-500/15 text-violet-900 border border-violet-500/20",
    buttonActiveClass: "bg-violet-500/20 text-violet-900 border-violet-500/50",
  },
  2: {
    value: 2,
    code: "P2",
    label: "Cao",
    shortLabel: "Cao",
    borderClass: "border-l-[3px] border-l-amber-500",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-800 border-amber-500/25",
    ringClass: "border-amber-500 text-amber-600",
    chipClass: "bg-amber-500/15 text-amber-900 border border-amber-500/20",
    buttonActiveClass: "bg-amber-500/20 text-amber-900 border-amber-500/50",
  },
  3: {
    value: 3,
    code: "P3",
    label: "Trung bình",
    shortLabel: "TB",
    borderClass: "border-l-[3px] border-l-sky-500",
    dotClass: "bg-sky-500",
    badgeClass: "bg-sky-500/15 text-sky-800 border-sky-500/25",
    ringClass: "border-sky-500 text-sky-600",
    chipClass: "bg-sky-500/15 text-sky-900 border border-sky-500/20",
    buttonActiveClass: "bg-sky-500/20 text-sky-900 border-sky-500/50",
  },
  4: {
    value: 4,
    code: "P4",
    label: "Thấp",
    shortLabel: "Thấp",
    borderClass: "border-l-[2px] border-l-slate-400",
    dotClass: "bg-slate-400",
    badgeClass: "bg-slate-500/12 text-slate-700 border-slate-400/25",
    ringClass: "border-slate-400 text-slate-600",
    chipClass: "bg-slate-500/12 text-slate-800 border border-slate-400/20",
    buttonActiveClass: "bg-slate-500/20 text-slate-900 border-slate-500/40",
  },
};

export const PRIORITY_LIST: PriorityMeta[] = [
  PRIORITY_META[1],
  PRIORITY_META[2],
  PRIORITY_META[3],
  PRIORITY_META[4],
];
