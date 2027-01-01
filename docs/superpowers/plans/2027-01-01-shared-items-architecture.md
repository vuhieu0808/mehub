# Shared Items 3-Table Architecture (`items` + `notes` + `plans`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `notes` and `plans` onto a shared `items` base table (`items` 1–1 `notes`, `items` 1–N `plans`) with an idempotent transactional data migration, single-source-of-truth `title`/`body` updates, orphan `items` cleanup, backward-compatible API aliases, and full test + Docker verification.

**Architecture:** `items (id, user_id, title, body, created_at, updated_at)` stores shared content. `notes` uses `item_id` as PK/FK; `plans` keeps its own `id` PK and references `items(id)` via `item_id`. Both `/api/notes` and `/api/plans` JOIN `items` on reads, mutate `items` and the subtype table on writes, and delete orphaned `items` when no `notes` or `plans` reference them. `migrate.ts` upgrades legacy databases in a single transaction while keeping `notes.id` as `items.id`.

**Tech Stack:** Node.js, Fastify, TypeScript, PostgreSQL 16, Zod, Vitest, React 19, Vite.

**Spec:** [`docs/superpowers/specs/2027-01-01-shared-items-architecture-design.md`](../specs/2027-01-01-shared-items-architecture-design.md)

## Global Constraints

- Keep `note_groups` and `plan_groups` completely independent (unchanged).
- Keep API backward compatible:
  - `notes` responses return `{ id: item_id, itemId: item_id, title, content, tags, isPinned, createdAt, updatedAt }`.
  - `plans` responses return `{ id, itemId, noteId: itemId, kind, title, description: body || null, priority, status, allDay, startAt, endAt, dueAt, tags, createdAt, updatedAt }`.
  - `GET /api/plans` accepts both `?itemId=` and `?noteId=`.
  - `POST /api/plans` accepts both `itemId` and `noteId`.
- `items.title`: trimmed, `1..200` chars. `items.body`: max `100000` chars (shared by `notes.content` and `plans.description`).
- Migration MUST be idempotent and wrapped in `BEGIN`/`COMMIT` (with `ROLLBACK` on error).
- Orphan cleanup:
  - `DELETE /api/notes/:id` deletes the `notes` row; deletes `items` row ONLY if no `plans` row references `item_id`.
  - `DELETE /api/plans/:id` deletes the `plans` row; deletes `items` row ONLY if no `notes` row AND no other `plans` row references `item_id`.

## File Structure

- Modify: `src/backend/src/db/schema.sql` — replace `notes` and `plans` DDL with `items`, `notes (item_id PK/FK)`, and `plans (id PK, item_id FK)`.
- Modify: `src/backend/src/db/migrate.ts` — add idempotent transactional upgrade path from legacy schema (`notes.title` + `plans.note_id`) to 3-table schema.
- Modify: `src/backend/src/modules/notes/routes.ts` — JOIN `items`, create/update `items` + `notes`, orphan cleanup on delete.
- Modify: `src/backend/src/modules/plans/routes.ts` — JOIN `items`, allow linking existing `itemId`/`noteId` (with ownership check), update `items` + `plans`, orphan cleanup on delete, raise `description` max to `100000`.
- Create: `src/backend/src/modules/notes/shared-items.test.ts` — comprehensive Vitest tests for shared `items`, bidirectional updates, orphan cleanup, and cross-user isolation.
- Modify: `src/backend/src/modules/notes/notes-links.test.ts` — update mock DB to support `items` + `notes` JOIN/INSERT/DELETE.
- Modify: `src/backend/src/modules/plans/plans.test.ts` — update mock DB to support `items` + `plans` JOIN/INSERT/PATCH/DELETE.
- Modify: `src/frontend/src/lib/types.ts` — add `itemId?: string` to `NoteItem` and `PlanItem`.
- Modify: `src/frontend/src/features/notes/NotePlanActions.tsx` — pass `itemId` (`?itemId=` and `{ itemId }`) instead of `noteId`.

---

### Task 1: Schema & idempotent transactional migration

**Files:**
- Modify: `src/backend/src/db/schema.sql`
- Modify: `src/backend/src/db/migrate.ts`

- [ ] **Step 1: Update `src/backend/src/db/schema.sql`**
  Replace the `notes` and `plans` tables (and remove the `ALTER TABLE plans ADD COLUMN note_id`) with the 3-table DDL from the spec: `items`, `notes (item_id PK/FK)`, and `plans (id PK, item_id FK)` with all indexes (`idx_items_user_id`, `idx_notes_user_id`, `idx_plans_user_id`, `idx_plans_item_id`, `idx_plans_user_start`, `idx_plans_user_due`). Keep `users`, `files`, `links`, `plan_groups`, and `note_groups` untouched.

- [ ] **Step 2: Update `src/backend/src/db/migrate.ts`**
  Wrap execution in `BEGIN` / `COMMIT` / `ROLLBACK`:
  - Check `information_schema.columns` for `table_schema = 'public' AND table_name = 'notes' AND column_name = 'title'`.
  - If present (legacy schema):
    1. Create `items` table + `idx_items_user_id`.
    2. Insert all legacy `notes` rows into `items (id, user_id, title, body, created_at, updated_at)` preserving `notes.id` (`ON CONFLICT (id) DO NOTHING`).
    3. `ALTER TABLE notes RENAME TO notes_legacy`, create new `notes (item_id PK/FK, user_id, tags, is_pinned, created_at, updated_at)`, copy rows from `notes_legacy`.
    4. Check if `plans` has column `note_id`; `ALTER TABLE plans RENAME TO plans_legacy`, create new `plans (id PK, item_id NOT NULL FK, ...)`.
    5. Loop or SQL-insert legacy plans:
       - If `note_id IS NOT NULL` AND `EXISTS (SELECT 1 FROM items WHERE id = plans_legacy.note_id)`: insert with `item_id = note_id`.
       - Otherwise: insert a new `items` row (`title`, `COALESCE(description, '')`) and insert into `plans` with that `item_id`.
    6. Drop `plans_legacy` and `notes_legacy`.
    7. Run `schema.sql` to ensure all tables/indexes exist.
  - If not present (fresh DB or already migrated): run `schema.sql` directly.

- [ ] **Step 3: Build backend to verify TypeScript**
  Run: `npm --prefix src/backend run build`
  Expected: Exit 0.

---

### Task 2: Rewrite `/api/notes` and `/api/plans` routes on shared `items`

**Files:**
- Modify: `src/backend/src/modules/notes/routes.ts`
- Modify: `src/backend/src/modules/plans/routes.ts`

- [ ] **Step 1: Update `src/backend/src/modules/notes/routes.ts`**
  - `GET /api/notes`: `SELECT n.item_id, n.tags, n.is_pinned, i.title, i.body, i.created_at, i.updated_at FROM notes n JOIN items i ON i.id = n.item_id WHERE n.user_id = $1 ... ORDER BY n.is_pinned DESC, i.updated_at DESC`.
  - `POST /api/notes`: insert into `items` returning `id`, then insert into `notes (item_id, user_id, tags, is_pinned)`. Return `{ note: mapNote(...) }` with `201`.
  - `PATCH /api/notes/:id`: check existence (`notes n JOIN items i`), update `items` (`title`, `body`, `updated_at = now()`) when provided, update `notes` (`tags`, `is_pinned`, `updated_at = now()`) when provided, return joined row.
  - `DELETE /api/notes/:id`: delete from `notes WHERE item_id = $1 AND user_id = $2 RETURNING item_id`; then delete orphan from `items WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM plans WHERE item_id = $1)`. Return `204`.

- [ ] **Step 2: Update `src/backend/src/modules/plans/routes.ts`**
  - Raise `description` max length to `100000`.
  - Add `itemId: z.string().uuid().nullable().optional()` alongside `noteId` in `createPlanSchema` and `listPlansQuerySchema`.
  - `GET /api/plans`: `SELECT p.id, p.item_id, p.kind, p.priority, p.status, p.all_day, p.start_at, p.end_at, p.due_at, p.tags, p.created_at, i.title, i.body, i.updated_at FROM plans p JOIN items i ON i.id = p.item_id WHERE p.user_id = $1 ...`. Filter `p.item_id = $N` when `query.itemId ?? query.noteId` is present. Filter `?q=` on `i.title` / `i.body`.
  - `POST /api/plans`: resolve `linkedItemId = parsed.data.itemId ?? parsed.data.noteId ?? null`.
    - If `linkedItemId`: verify `SELECT id, title, body, updated_at FROM items WHERE id = $1 AND user_id = $2` (return `404` if not found); insert into `plans` using `linkedItemId`.
    - Else: insert into `items (user_id, title, body)`, then insert into `plans`.
  - `PATCH /api/plans/:id`: load existing joined row; if `title` or `description` provided, update `items` (`title`, `body`, `updated_at = now()`); update `plans` fields (`kind`, `priority`, `status`, `all_day`, `start_at`, `end_at`, `due_at`, `tags`, `updated_at = now()`). Return joined row.
  - `DELETE /api/plans/:id`: delete from `plans WHERE id = $1 AND user_id = $2 RETURNING item_id`; then delete orphan from `items WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM notes WHERE item_id = $1) AND NOT EXISTS (SELECT 1 FROM plans WHERE item_id = $1)`. Return `204`.

- [ ] **Step 3: Build backend**
  Run: `npm --prefix src/backend run build`
  Expected: Exit 0.

---

### Task 3: Update existing tests & add `shared-items.test.ts`

**Files:**
- Create: `src/backend/src/modules/notes/shared-items.test.ts`
- Modify: `src/backend/src/modules/notes/notes-links.test.ts`
- Modify: `src/backend/src/modules/plans/plans.test.ts`

- [ ] **Step 1: Create `src/backend/src/modules/notes/shared-items.test.ts`**
  Using an in-memory mock DB with `items[]`, `notes[]`, `plans[]`:
  - Test creating a note, linking 2 plans (backlog + today) with the same `itemId`, updating `title`/`content` via `PATCH /api/notes/:id` → both plans reflect the new title & description immediately.
  - Test updating `title`/`description` via `PATCH /api/plans/:id` → note and sibling plan reflect the new title & content immediately.
  - Test deleting 1 plan leaves note & sibling plan intact and keeps `items` row.
  - Test deleting the note while a plan still exists keeps the plan & `items` row intact.
  - Test deleting the last remaining plan cleans up the orphaned `items` row.
  - Test cross-user `POST /api/plans` with another user's `itemId` returns `404`.

- [ ] **Step 2: Update `notes-links.test.ts` and `plans.test.ts` mock DBs**
  Adapt their SQL matchers to handle `items`, `notes`, and `plans` JOIN/INSERT/UPDATE/DELETE statements.

- [ ] **Step 3: Run full backend test suite**
  Run: `npm --prefix src/backend test`
  Expected: ALL tests pass (including `shared-items.test.ts`).

---

### Task 4: Frontend `itemId` wiring & full Docker migration verification

**Files:**
- Modify: `src/frontend/src/lib/types.ts`
- Modify: `src/frontend/src/features/notes/NotePlanActions.tsx`

- [ ] **Step 1: Add `itemId?: string` to `NoteItem` and `PlanItem` in `src/frontend/src/lib/types.ts`**
- [ ] **Step 2: Update `NotePlanActions.tsx`** to send `?itemId=` on `GET /api/plans` and `{ itemId: noteId }` on `POST /api/plans`.
- [ ] **Step 3: Verify counts in `mehub-db-1`, typecheck/build frontend, rebuild both containers**
  - Snapshot counts of `notes` and `plans` in `mehub-db-1` before rebuilding.
  - Run `npx --prefix src/frontend tsc -p src/frontend/tsconfig.json --noEmit && npm --prefix src/frontend run build`.
  - Run `docker compose -f src/docker-compose.yml up -d --build`.
  - Check `backend` logs for `Migration completed.` and verify counts of `items`, `notes`, `plans` and `\d items`, `\d notes`, `\d plans` in `mehub-db-1`.
- [ ] **Step 4: Commit all changes cleanly**
