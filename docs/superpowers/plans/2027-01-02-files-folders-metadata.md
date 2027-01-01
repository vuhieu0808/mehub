# Files Folders, Metadata & Global Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add hierarchical folders (`folders` table), metadata (`description`, `tags`), global PostgreSQL search (`pg_trgm` + GIN), folder upload (`webkitdirectory`), move with cycle detection, and recursive delete to the Files module while keeping Google Drive storage flat and download-only on demand.

**Architecture:** Two normalized PostgreSQL tables (`folders` + extended `files`) serve 100% of folder browsing, breadcrumbs, search, filtering, and move trees with zero Google Drive calls. Google Drive continues storing files flat inside `MeHub/<userId>/` and is called only for upload (`init-upload`/`complete`), single-file download, and deletion (with Drive-before-DB ordering on recursive folder delete). The frontend `FilesView` is split into focused Liquid Glass components with portals for all modals.

**Tech Stack:** TypeScript, Node.js, Fastify 5, Zod, PostgreSQL (`pg_trgm`, GIN, `WITH RECURSIVE`), Vitest, React 19, Vite 6, Tailwind CSS 4, Lucide Icons, Docker Compose.

**Spec:** [`docs/superpowers/specs/2027-01-02-files-folders-metadata-design.md`](../specs/2027-01-02-files-folders-metadata-design.md)

## Global Constraints

- **DB is the single source of truth for display:** Never call Google Drive during list, browse, search, tags, tree, or stats endpoints.
- **Flat Drive storage:** Every file stays inside `MeHub/<userId>/` (`users.drive_folder_id`).
- **Backward compatibility:** `POST /api/files/init-upload` without `folderId`/`description`/`tags` must keep working identically.
- **Tag normalization:** Trim, drop empty strings, deduplicate, max 20 tags per item, max 50 characters per tag.
- **Safe recursive delete:** Delete all collected `drive_file_id`s from Google Drive (concurrency 3, ignoring 404) **before** deleting the folder row in PostgreSQL. If Drive fails (e.g., `DriveAuthError`), stop and leave DB intact.
- **Folder upload resilience:** Skip 0-byte or failed files, continue uploading the remaining files (concurrency 2), and show a summary of successes and errors.
- **UI conventions (`docs/ui/design-guide.md`):** Use `glass-surface` / `glass-popover` / `glass-control` / `glass-btn-primary` / `glass-btn-coral`, render modals via `createPortal(..., document.body)` with `useAnimatedPresence`, avoid nested `backdrop-filter`, avoid `hover:bg-white/*` inside `.glass-popover` (use `hover:bg-slate-900/8`).
- **Docker rebuild (`AGENTS.md`):** After code changes, commit and run `cd src && docker compose up -d --build backend frontend` (and re-run migrations).

---

### Task 1: Database schema migration for `folders`, `files` metadata, and search indexes

**Files:**
- Modify: `src/backend/src/db/schema.sql`

**Interfaces:**
- Produces PostgreSQL extension `pg_trgm`, table `folders`, unique index `idx_folders_unique_name_per_parent`, columns `files.folder_id`, `files.description`, `files.tags`, and GIN trigram/array indexes.

- [ ] **Step 1: Update `src/backend/src/db/schema.sql`**

Add right after `CREATE EXTENSION IF NOT EXISTS pgcrypto;`:
```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

Add right after `CREATE INDEX IF NOT EXISTS idx_files_user_id ON files(user_id);`:
```sql
CREATE TABLE IF NOT EXISTS folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_unique_name_per_parent
  ON folders(user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(name));

CREATE INDEX IF NOT EXISTS idx_folders_user_parent ON folders(user_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_folders_name_trgm ON folders USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_folders_desc_trgm ON folders USING GIN (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_folders_tags ON folders USING GIN (tags);

ALTER TABLE files
  ADD COLUMN IF NOT EXISTS folder_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_files_user_folder ON files(user_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_files_name_trgm ON files USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_files_desc_trgm ON files USING GIN (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_files_tags ON files USING GIN (tags);
```

- [ ] **Step 2: Commit schema**

```bash
git add src/backend/src/db/schema.sql
git commit -m "feat(db): add folders table, files metadata columns, and pg_trgm search indexes"
```

---

### Task 2: Shared helpers & Folder CRUD API (`folder-routes.ts`)

**Files:**
- Create: `src/backend/src/modules/files/shared.ts`
- Create: `src/backend/src/modules/files/folder-routes.ts`
- Modify: `src/backend/src/app.ts:1-46`
- Create: `src/backend/src/modules/files/folders.test.ts`

**Interfaces:**
- Produces from `shared.ts`:
  - `tagsSchema` (Zod schema validating string array, max 20 items, max 50 chars each)
  - `normalizeTags(tags?: string[]): string[]`
  - `normalizeDescription(desc?: string | null): string | null`
  - `handleDriveError(err: unknown, reply: FastifyReply)`
  - `FolderRow`, `mapFolder(row: FolderRow)`
  - `FileRow`, `mapFile(row: FileRow)`
- Produces from `folder-routes.ts`:
  - `registerFolderRoutes(app, db, drive, requireAuth)` implementing:
    - `GET /api/folders/tree` → `{ folders: { id, parentId, name }[] }`
    - `POST /api/folders` → `201 { folder }` or `200 { folder }` (when `onConflict: "reuse"`) or `409 FOLDER_NAME_EXISTS` or `404 FOLDER_NOT_FOUND`
    - `GET /api/folders/:id/stats` → `{ folderCount, fileCount, totalBytes }`
    - `PATCH /api/folders/:id` → `{ folder }` or `400 INVALID_MOVE_TARGET` or `409 FOLDER_NAME_EXISTS`
    - `DELETE /api/folders/:id` → `204` or `502 DRIVE_AUTH_ERROR` (preserving DB when Drive fails)

- [ ] **Step 1: Create `src/backend/src/modules/files/shared.ts`**

```ts
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { DriveAuthError, DriveQuotaError } from "../drive/types.js";

export const tagsSchema = z.array(z.string().trim().max(50)).max(20).optional();

export function normalizeTags(tags?: string[]): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed.slice(0, 50));
    if (result.length >= 20) break;
  }
  return result;
}

export function normalizeDescription(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  description: string | null;
  tags: string[] | null;
  folder_path?: string | null;
  created_at: string;
  updated_at: string;
}

export function mapFolder(row: FolderRow) {
  return {
    id: row.id,
    parentId: row.parent_id ?? null,
    name: row.name,
    description: row.description ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    ...(row.folder_path !== undefined ? { folderPath: row.folder_path ?? "" } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface FileRow {
  id: string;
  folder_id?: string | null;
  name: string;
  description?: string | null;
  tags?: string[] | null;
  folder_path?: string | null;
  mime_type: string;
  size_bytes: string | number;
  status: string;
  created_at: string;
  updated_at: string;
}

export function mapFile(row: FileRow) {
  return {
    id: row.id,
    folderId: row.folder_id ?? null,
    name: row.name,
    description: row.description ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    ...(row.folder_path !== undefined ? { folderPath: row.folder_path ?? "" } : {}),
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function handleDriveError(err: unknown, reply: FastifyReply) {
  if (err instanceof DriveAuthError) {
    return reply.code(502).send({ error: "DRIVE_AUTH_ERROR", message: err.message });
  }
  if (err instanceof DriveQuotaError) {
    return reply.code(507).send({ error: "DRIVE_QUOTA_EXCEEDED", message: err.message });
  }
  throw err;
}
```

- [ ] **Step 2: Create `src/backend/src/modules/files/folder-routes.ts`**

Implement `registerFolderRoutes` with Zod validation, `WITH RECURSIVE` for cycle detection, subtree stats, and recursive Drive-first deletion (concurrency 3). Use exact error codes: `INVALID_ID`, `INVALID_INPUT`, `FOLDER_NOT_FOUND`, `FOLDER_NAME_EXISTS`, `INVALID_MOVE_TARGET`.

- [ ] **Step 3: Register `registerFolderRoutes` in `src/backend/src/app.ts`**

Inside `if (drive) { ... }`, call `registerFolderRoutes(app, db, drive, requireAuth);`. (Actually register it outside `if (drive)`? No, `DELETE /api/folders/:id` needs `drive` so keeping it inside `if (drive)` matches `registerFileRoutes`.)

- [ ] **Step 4: Write `src/backend/src/modules/files/folders.test.ts`**

Cover:
- Creating folder at root & nested; rejecting unknown `parentId` (`404 FOLDER_NOT_FOUND`)
- Duplicate name in same parent (`409 FOLDER_NAME_EXISTS`) vs `onConflict: "reuse"` (`200`)
- `GET /api/folders/tree`
- `PATCH /api/folders/:id`: rename, update description/tags, valid move, self-move (`400 INVALID_MOVE_TARGET`), move into descendant (`400 INVALID_MOVE_TARGET`)
- `GET /api/folders/:id/stats`
- `DELETE /api/folders/:id`: deletes collected Drive IDs first, then deletes DB row; on `DriveAuthError`, returns `502` and preserves DB rows.

- [ ] **Step 5: Run backend tests**

Run: `cd src/backend && npm test`
Expected: PASS (all existing + new folder tests pass).

- [ ] **Step 6: Commit Task 2**

```bash
git add src/backend/src/modules/files/shared.ts src/backend/src/modules/files/folder-routes.ts src/backend/src/app.ts src/backend/src/modules/files/folders.test.ts
git commit -m "feat(files-api): add folders CRUD, tree, stats, cycle-safe move, and recursive delete"
```

---

### Task 3: Extend `files/routes.ts` for folder browse, global search, tags, and file editing

**Files:**
- Modify: `src/backend/src/modules/files/routes.ts`
- Modify: `src/backend/src/modules/files/files.test.ts`

**Interfaces:**
- Consumes `shared.ts` helpers (`tagsSchema`, `normalizeTags`, `normalizeDescription`, `handleDriveError`, `mapFolder`, `mapFile`).
- Updates:
  - `GET /api/files?folderId=&q=&type=&tag=` → `{ breadcrumbs, folders, files, isSearch }`
  - `GET /api/files/tags` → `{ tags: string[] }`
  - `POST /api/files/init-upload` — adds optional `folderId`, `description`, `tags` (backward-compatible)
  - `PATCH /api/files/:id` — updates `{ name?, description?, tags?, folderId? }` → `{ file }`

- [ ] **Step 1: Update `src/backend/src/modules/files/routes.ts`**

- Reuse `shared.ts`.
- Add `GET /api/files/tags` (register before `/api/files/:id` routes).
- Upgrade `GET /api/files` with:
  - Zod query schema: `folderId` (optional UUID), `q` (optional string), `type` (enum `all | folder | image | video | audio | document | archive | other`), `tag` (optional string).
  - Helper `buildFolderPaths(db, userId)` or SQL `WITH RECURSIVE` CTE returning `id, path` for user's folders when `isSearch` is true. (Computing `folderPath` via a single `WITH RECURSIVE` query in PostgreSQL is concise, fast, and guarantees exact ordering.)
  - Browse mode (`!q && !tag && (!type || type === "all")`): query `breadcrumbs` (if `folderId` provided; return `404 FOLDER_NOT_FOUND` if folder doesn't belong to user), `folders` where `parent_id IS NOT DISTINCT FROM $folderId`, `files` where `folder_id IS NOT DISTINCT FROM $folderId AND status = 'ready'`.
  - Search mode: query matching `folders` and/or `files` across the entire tree, applying `q` (name/description/tags ILIKE), `tag` (`$tag = ANY(tags)`), and `type` (MIME group filter for files; folders only if `type === 'folder'`). Attach `folderPath` to each returned folder/file.
- Update `POST /api/files/init-upload` to accept optional `folderId`, `description`, `tags`; verify `folderId` ownership if provided.
- Add `PATCH /api/files/:id` to edit `name`, `description`, `tags`, `folderId` (verify target `folderId` ownership if non-null).

- [ ] **Step 2: Update `src/backend/src/modules/files/files.test.ts`**

Keep all existing assertions passing (backward compatibility) and add tests for:
- `GET /api/files` returning `{ breadcrumbs, folders, files, isSearch: false }`
- Global search by `q` (name, description, tag), `tag`, and `type`, verifying `isSearch: true` and `folderPath`
- `GET /api/files/tags`
- `POST /api/files/init-upload` with `folderId`, `description`, `tags` (and `404` on unknown `folderId`)
- `PATCH /api/files/:id` (rename, description, tags, move to another folder or root)

- [ ] **Step 3: Run backend tests & build**

Run: `cd src/backend && npm test && npm run build`
Expected: PASS and clean TypeScript build.

- [ ] **Step 4: Commit Task 3**

```bash
git add src/backend/src/modules/files/routes.ts src/backend/src/modules/files/files.test.ts
git commit -m "feat(files-api): add folder browse, global search, tags endpoint, and file PATCH"
```

---

### Task 4: Frontend types, shared helpers, and `UploadProgressPanel`

**Files:**
- Modify: `src/frontend/src/lib/types.ts`
- Create: `src/frontend/src/features/files/file-helpers.ts`
- Create: `src/frontend/src/features/files/UploadProgressPanel.tsx`

**Interfaces:**
- Produces in `src/frontend/src/lib/types.ts`:
  - Updated `FileItem` (`folderId`, `description`, `tags`, `folderPath?`)
  - `FolderItem`, `BreadcrumbItem`, `FolderTreeNode`, `FolderStats`, `FileTypeFilter`
- Produces in `file-helpers.ts`:
  - `formatBytes`, `formatDate`, `getFileIcon`, `mapFileError`, `uploadToDriveResumable`, `triggerBlobDownload`, `parseTagsInput`, `runWithConcurrency`
  - `FILE_TYPE_OPTIONS`
- Produces in `UploadProgressPanel.tsx`:
  - `UploadProgressState`, `UploadSummaryState`, `UploadProgressPanel`

- [ ] **Step 1: Extend `src/frontend/src/lib/types.ts`**

Add `FolderItem`, `BreadcrumbItem`, `FolderTreeNode`, `FolderStats`, `FileTypeFilter` and extend `FileItem` with `folderId`, `description`, `tags`, `folderPath?`.

- [ ] **Step 2: Create `src/frontend/src/features/files/file-helpers.ts`**

Extract the formatting, icon selection, error mapping (including `FOLDER_NAME_EXISTS`, `FOLDER_NOT_FOUND`, `INVALID_MOVE_TARGET`), resumable upload, blob download helpers from the current `FilesView.tsx`, plus `parseTagsInput(text: string): string[]` and `runWithConcurrency<T>(items, limit, worker)`.

- [ ] **Step 3: Create `src/frontend/src/features/files/UploadProgressPanel.tsx`**

Render:
- Active progress card (overall `completed / total`, current file name, percentage progress bar).
- Completion summary card when there are failed/skipped files (e.g., *"Đã tải lên 18/20 tệp • 2 lỗi"*, expandable or scrollable list of errors, dismiss button).

- [ ] **Step 4: Commit Task 4**

```bash
git add src/frontend/src/lib/types.ts src/frontend/src/features/files/file-helpers.ts src/frontend/src/features/files/UploadProgressPanel.tsx
git commit -m "feat(files-ui): add folder/file types, helpers, and UploadProgressPanel"
```

---

### Task 5: Frontend modals (`FolderModal`, `FileEditModal`, `MoveModal`, `DeleteConfirmModal`)

**Files:**
- Create: `src/frontend/src/features/files/FolderModal.tsx`
- Create: `src/frontend/src/features/files/FileEditModal.tsx`
- Create: `src/frontend/src/features/files/MoveModal.tsx`
- Create: `src/frontend/src/features/files/DeleteConfirmModal.tsx`

**Interfaces:**
- All modals render through `createPortal(..., document.body)` using `useAnimatedPresence` from `src/frontend/src/components/Motion.tsx` and follow `.glass-popover` rules from `docs/ui/design-guide.md`.
- `FolderModal`: `{ open, mode: "create" | "edit", initialFolder?, onClose, onSubmit: (data: { name, description, tags }) => Promise<void> }`
- `FileEditModal`: `{ open, file: FileItem | null, onClose, onSubmit: (data: { name, description, tags }) => Promise<void> }`
- `MoveModal`: `{ open, itemKind: "folder" | "file", itemName: string, currentParentId: string | null, excludeFolderId?: string | null, tree: FolderTreeNode[], loading?: boolean, onClose, onMove: (targetFolderId: string | null) => Promise<void> }`
- `DeleteConfirmModal`: `{ open, itemKind: "folder" | "file", itemName: string, stats?: FolderStats | null, loadingStats?: boolean, deleting?: boolean, onClose, onConfirm: () => Promise<void> }`

- [ ] **Step 1: Check `src/frontend/src/components/Motion.tsx` export signature**

Read `Motion.tsx` to verify exact `useAnimatedPresence` signature.

- [ ] **Step 2: Create `FolderModal.tsx`, `FileEditModal.tsx`, `MoveModal.tsx`, `DeleteConfirmModal.tsx`**

Use clean accessible markup (`role="dialog"`, `aria-modal="true"`, Escape to close, inline error banner on API error, `hover:bg-slate-900/8` for buttons inside `.glass-popover`).

- [ ] **Step 3: Commit Task 5**

```bash
git add src/frontend/src/features/files/FolderModal.tsx src/frontend/src/features/files/FileEditModal.tsx src/frontend/src/features/files/MoveModal.tsx src/frontend/src/features/files/DeleteConfirmModal.tsx
git commit -m "feat(files-ui): add FolderModal, FileEditModal, MoveModal, and DeleteConfirmModal"
```

---

### Task 6: Rewrite `FilesView.tsx`, verify build, and rebuild Docker containers

**Files:**
- Modify: `src/frontend/src/features/files/FilesView.tsx`

- [ ] **Step 1: Implement updated `FilesView.tsx`**

Integrate:
- Toolbar: global search input (debounce 250ms), type filter select (`Tất cả`, `Thư mục`, `Hình ảnh`, `Video`, `Âm thanh`, `Tài liệu`, `Nén`, `Khác`), tag filter chips/dropdown (loaded from `GET /api/files/tags`), buttons **Tạo thư mục**, **Tải tệp**, **Tải thư mục** (`<input webkitdirectory multiple />`).
- Breadcrumb navigation (`Tệp tin / ...`) when in browse mode; search banner ("Kết quả tìm kiếm toàn bộ thư mục" + clear filter button) when in search mode.
- Folder cards first (click to open folder, show `description`, `tags`, `folderPath` in search mode; actions: Sửa, Di chuyển, Xóa).
- File cards second (show icon, `name`, `description`, `tags`, `folderPath` in search mode, size & date; actions: Tải xuống, Sửa, Di chuyển, Xóa).
- Folder upload orchestration:
  - Skip 0-byte files into error list.
  - Extract unique relative directory paths, sort shallow-to-deep, create/reuse via `POST /api/folders` with `onConflict: "reuse"`.
  - Track failed directories so files under them are marked failed without crashing the batch.
  - Upload valid files using `runWithConcurrency(items, 2, ...)` via `init-upload` → resumable PUT → `complete`.
  - Update `UploadProgressPanel` live and refresh current folder + tags when done.
- Single/multi file upload (`<input type="file" multiple />`) using the same batch uploader.

- [ ] **Step 2: Run frontend typecheck + production build**

Run: `cd src/frontend && npm run build`
Expected: `tsc` and `vite build` succeed with 0 errors.

- [ ] **Step 3: Run backend tests + build**

Run: `cd src/backend && npm test && npm run build`
Expected: All tests pass, clean build.

- [ ] **Step 4: Commit frontend changes**

```bash
git add src/frontend/src/features/files/FilesView.tsx
git commit -m "feat(files-ui): integrate folders, breadcrumbs, global search, folder upload, edit, and move"
```

- [ ] **Step 5: Rebuild and restart Docker containers + run DB migration**

Per `AGENTS.md`:
Run: `cd src && docker compose up -d --build backend frontend`
Verify backend health (`GET http://localhost:3001/api/health`) and check that migration ran cleanly in backend logs.
