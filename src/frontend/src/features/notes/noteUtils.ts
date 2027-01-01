import { ApiError } from "../../lib/api";
import type { NoteGroup, NoteItem } from "../../lib/types";

export const NOTE_GROUP_COLORS = [
  { key: "bg-sky-700", label: "Xanh dương" },
  { key: "bg-indigo-500", label: "Chàm" },
  { key: "bg-emerald-500", label: "Ngọc lục bảo" },
  { key: "bg-amber-400", label: "Vàng" },
  { key: "bg-orange-500", label: "Cam" },
  { key: "bg-rose-400", label: "Hồng đỏ" },
  { key: "bg-pink-400", label: "Hồng phấn" },
  { key: "bg-slate-400", label: "Xám" },
] as const;

export const DEFAULT_NOTE_GROUPS: Array<{ name: string; color: string }> = [
  { name: "Ý tưởng", color: "bg-slate-400" },
  { name: "Cá nhân", color: "bg-sky-700" },
  { name: "Công việc", color: "bg-emerald-500" },
  { name: "Ghi chú họp", color: "bg-amber-400" },
];

export const UNGROUPED_KEY = "__ungrouped__";
export const NOTE_VIEW_MODE_STORAGE_KEY = "mehub_note_view_mode_v1";

export function sortNotes(items: NoteItem[]): NoteItem[] {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function parseExtraTags(input: string, groupName: string | null): string[] {
  const seen = new Set<string>();
  if (groupName) seen.add(groupName);
  const result: string[] = [];
  for (const part of input.split(",")) {
    const tag = part.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      result.push(tag);
    }
  }
  return result;
}

export function buildNoteTags(groupName: string | null, extraTags: string[]): string[] {
  const cleanGroup = groupName?.trim() || null;
  const seen = new Set<string>();
  const out: string[] = [];
  if (cleanGroup) {
    seen.add(cleanGroup);
    out.push(cleanGroup);
  }
  for (const raw of extraTags) {
    const tag = raw.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

export function getNoteGroupKey(note: NoteItem, groups: NoteGroup[]): string {
  const firstTag = note.tags[0];
  if (firstTag && groups.some((g) => g.name === firstTag)) {
    return firstTag;
  }
  return UNGROUPED_KEY;
}

export function formatNoteDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function mapNoteError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const msg = err.message && err.message !== err.code ? err.message : "";
    switch (err.code) {
      case "INVALID_INPUT":
        return msg || "Dữ liệu ghi chú không hợp lệ. Vui lòng kiểm tra lại.";
      case "NOT_FOUND":
        return "Không tìm thấy dữ liệu hoặc đã bị xóa.";
      case "DUPLICATE_NAME":
        return msg || "Tên nhóm đã tồn tại.";
      default:
        return msg || fallback;
    }
  }
  return fallback;
}
