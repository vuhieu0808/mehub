export interface User {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "member";
}

export interface FileItem {
  id: string;
  folderId: string | null;
  name: string;
  description: string | null;
  tags: string[];
  folderPath?: string;
  mimeType: string;
  sizeBytes: number;
  status: "pending" | "ready";
  createdAt: string;
  updatedAt: string;
}

export interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  tags: string[];
  folderPath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BreadcrumbItem {
  id: string;
  name: string;
}

export interface FolderTreeNode {
  id: string;
  parentId: string | null;
  name: string;
}

export interface FolderStats {
  folderCount: number;
  fileCount: number;
  totalBytes: number;
}

export type FileTypeFilter =
  | "all"
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "document"
  | "archive"
  | "other";

export interface NoteItem {
  id: string;
  itemId?: string;
  title: string;
  content: string;
  tags: string[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LinkItem {
  id: string;
  url: string;
  title: string;
  description: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type PlanKind = "task" | "event";
export type PlanPriority = 1 | 2 | 3 | 4;
export type PlanStatus = "todo" | "in_progress" | "done";

export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";
export type RecurrenceMonthlyMode = "dayOfMonth" | "nthWeekday";
export type RecurrenceEndType = "never" | "on" | "after";
export type RecurrenceScope = "this" | "following" | "all";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  byWeekdays?: number[];
  monthlyMode?: RecurrenceMonthlyMode;
  endType: RecurrenceEndType;
  endDate?: string;
  endCount?: number;
}

export interface PlanItem {
  id: string;
  itemId?: string;
  kind: PlanKind;
  title: string;
  description: string | null;
  priority: PlanPriority;
  status: PlanStatus;
  allDay: boolean;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  tags: string[];
  noteId?: string | null;
  recurrence?: RecurrenceRule | null;
  excludedDates?: string[];
  seriesId?: string | null;
  originalDateKey?: string | null;
  isRecurringInstance?: boolean;
  masterId?: string;
  occurrenceDateKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanGroup {
  id: string;
  name: string;
  color: string;
  position?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface NoteGroup {
  id: string;
  name: string;
  color: string;
  position?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type NoteViewMode = "board" | "library";
