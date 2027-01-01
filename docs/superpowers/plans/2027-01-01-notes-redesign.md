# Quick Note Redesign (Board & Library) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the Notes tab (`src/frontend/src/features/notes/`) into **Quick Note** with two switchable view modes (**Bảng nhóm** board and **Kho ghi chú** 3-pane library/editor), a **Hiển thị** view-mode popover, backend-synced `note_groups` (`/api/note-groups`), multi-select batch actions, and full `Liquid Glass UI` / `hover:` parity with **Plans**.

**Architecture:** Backend adds a `note_groups` table and `/api/note-groups` Fastify route module mirroring `plan_groups` (using `notes.tags[0]` as the primary group name and CTE queries for rename/delete sync). Frontend splits the monolithic `NotesView.tsx` into focused components (`NotesHeader`, `NotesDisplayPopover`, `NotesBoardView`, `NotesLibraryView`, `NoteEditorPane`, `NoteModal`, `NoteGroupMenu`) sharing `GROUP_COLORS`, `.glass-*` utilities, `AnimatedPanel`/`useAnimatedPresence`, `createPortal`, and `.plans-scroll`.

**Tech Stack:** Node.js, Fastify, TypeScript, PostgreSQL, Zod, Vitest, React 19, Tailwind CSS v4, Lucide React, Vite.

**Spec:** [`docs/superpowers/specs/2027-01-01-notes-redesign-design.md`](../specs/2027-01-01-notes-redesign-design.md)

## Global Constraints

- Follow [`docs/ui/design-guide.md`](../../ui/design-guide.md) strictly:
  - Reuse `.glass-chrome`, `.glass-surface`, `.glass-popover`, `.glass-control`, `.glass-pill-active`, `.glass-btn-primary`, `.glass-btn-coral`.
  - Never nest `backdrop-filter` / `.glass-surface` inside `.glass-surface` cards (use `bg-white/60 border-white/75` for inner cards).
  - Never use `hover:border-*` on clickable cards; keep original colors on hover using `transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]`.
  - `.glass-control` buttons: `transition-all duration-150 hover:-translate-y-px hover:shadow-md`.
  - Icon buttons: `transition-all duration-150 hover:scale-110 hover:shadow-sm`.
  - Menu items: `transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8` (destructive: `hover:bg-rose-500/15 hover:text-rose-700`).
  - Render all `position: fixed` popovers/menus via `createPortal(..., document.body)` when opened from inside `backdrop-filter` or `overflow-hidden` ancestors; hover-to-open menus keep `onClick` for touch/mobile and use a `180ms` leave close timer.
  - Scrollable columns use `.plans-scroll` with `md:pr-[18px]` on aligned headers/toolbars.
  - Animate mode switches via `.tab-enter` on the wrapper (never animate parent opacity/transform directly around `.glass-surface`).
- Keep 1 codebase in `src/frontend/src/` for Web, Android (Capacitor), and Desktop (Tauri); do not add browser-only APIs that break mobile/Tauri.
- Group color whitelist (shared between backend and frontend): `bg-sky-700`, `bg-indigo-500`, `bg-emerald-500`, `bg-amber-400`, `bg-orange-500`, `bg-rose-400`, `bg-pink-400`, `bg-slate-400`.
- Default 4 seeded groups when a user has no groups:
  1. `Ý tưởng` (`bg-slate-400`)
  2. `Cá nhân` (`bg-sky-700`)
  3. `Công việc` (`bg-emerald-500`)
  4. `Ghi chú họp` (`bg-amber-400`)
- Omit the circular `vu` avatar button from the Notes header (user profile/logout already live in `App.tsx`).

## File Structure

- Modify: `src/backend/src/db/schema.sql` — add `note_groups` table and `idx_note_groups_user_pos` index.
- Create: `src/backend/src/modules/notes/group-routes.ts` — Fastify routes for `/api/note-groups`.
- Create: `src/backend/src/modules/notes/note-groups.test.ts` — Vitest tests mirroring `group-routes.test.ts`.
- Modify: `src/backend/src/app.ts` — register `registerNoteGroupRoutes`.
- Modify: `src/frontend/src/lib/types.ts` — add `NoteGroup` and `NoteViewMode`.
- Modify: `src/frontend/src/app/App.tsx` — use `max-w-6xl` and hide default `<h1>` when `activeTab === "notes"`.
- Create: `src/frontend/src/features/notes/noteUtils.ts` — shared constants (`DEFAULT_NOTE_GROUPS`, `NOTE_GROUP_COLORS`, `UNGROUPED_KEY`), `sortNotes`, `parseExtraTags`, `getNoteGroupName`, `formatDate`, `mapNoteError`.
- Create: `src/frontend/src/features/notes/NoteGroupMenu.tsx` — portal menu for renaming, recoloring, and deleting a note group.
- Create: `src/frontend/src/features/notes/NotesDisplayPopover.tsx` — **Kiểu xem ghi chú** popover with segmented toggle and two wireframe previews.
- Create: `src/frontend/src/features/notes/NotesHeader.tsx` — **Quick Note** heading + toolbar adapted to `board` vs `library`.
- Create: `src/frontend/src/features/notes/NoteModal.tsx` — Liquid Glass modal for creating/editing a note in `board` mode or quick-creating.
- Create: `src/frontend/src/features/notes/NotesBoardView.tsx` — horizontal group columns, multi-select checkboxes, and floating bulk action bar.
- Create: `src/frontend/src/features/notes/NoteEditorPane.tsx` — inline editor with 600ms debounced autosave, save status indicator, group selector, extra tags, pin, and delete.
- Create: `src/frontend/src/features/notes/NotesLibraryView.tsx` — 3-pane desktop layout (with mobile drill-down navigation) and drag-and-drop group reordering.
- Modify: `src/frontend/src/features/notes/NotesView.tsx` — orchestrator tying state, API calls, seeding, `localStorage` mode persistence, and sub-components together.

---

### Task 1: Backend `note_groups` schema, routes, and tests

**Files:**
- Modify: `src/backend/src/db/schema.sql`
- Create: `src/backend/src/modules/notes/group-routes.ts`
- Modify: `src/backend/src/app.ts`
- Test: `src/backend/src/modules/notes/note-groups.test.ts`

**Interfaces:**
- Produces:
  - `GET /api/note-groups` → `{ groups: NoteGroup[] }`
  - `POST /api/note-groups` body `{ name: string, color?: GroupColor }` → `201 { group: NoteGroup }` | `409 { error: "DUPLICATE_NAME", message: string }`
  - `POST /api/note-groups/batch` body `{ groups: Array<{ name: string, color?: GroupColor }> }` → `200 { groups: NoteGroup[] }`
  - `PATCH /api/note-groups/reorder` body `{ ids: string[] }` → `200 { groups: NoteGroup[] }`
  - `PATCH /api/note-groups/:id` body `{ name?: string, color?: GroupColor }` → `200 { group: NoteGroup }` (syncs `notes.tags[1]` when `name` changes)
  - `DELETE /api/note-groups/:id` → `204` (removes group name from `notes.tags`)
  - Exported function `registerNoteGroupRoutes(app, db, requireAuth)`.

- [ ] **Step 1: Write the failing test**

Create `src/backend/src/modules/notes/note-groups.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { parseEnv } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { signAccessToken } from "../auth/tokens.js";

const env = parseEnv({
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
});

interface MockGroup {
  id: string;
  user_id: string;
  name: string;
  color: string;
  position: number;
  created_at: Date;
  updated_at: Date;
}

interface MockNote {
  id: string;
  user_id: string;
  tags: string[];
}

function createDb(): { db: DbClient; notes: MockNote[]; groups: MockGroup[] } {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const groups: MockGroup[] = [];
  const notes: MockNote[] = [
    { id: "n1", user_id: "u1", tags: ["Ý tưởng", "mobile"] },
    { id: "n2", user_id: "u1", tags: ["Ý tưởng"] },
    { id: "n3", user_id: "u2", tags: ["Ý tưởng"] },
  ];

  const db: DbClient = {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();

      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("select id, name, color, position, created_at, updated_at from note_groups where user_id = $1")) {
        const rows = groups
          .filter((g) => g.user_id === params[0])
          .sort((a, b) => a.position - b.position || a.created_at.getTime() - b.created_at.getTime());
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("select id, name, color, position, created_at, updated_at from note_groups where id = $1 and user_id = $2")) {
        const found = groups.filter((g) => g.id === params[0] && g.user_id === params[1]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("insert into note_groups (user_id, name, color, position) values")) {
        const userId = String(params[0]);
        const name = String(params[1]);
        const color = String(params[2]);
        if (groups.some((g) => g.user_id === userId && g.name === name)) {
          const err = new Error("duplicate") as Error & { code: string };
          err.code = "23505";
          throw err;
        }
        const maxPos = groups
          .filter((g) => g.user_id === userId)
          .reduce((m, g) => Math.max(m, g.position), -1);
        const now = new Date();
        const row: MockGroup = {
          id: `50000000-0000-0000-0000-${String(groups.length + 1).padStart(12, "0")}`,
          user_id: userId,
          name,
          color,
          position: maxPos + 1,
          created_at: now,
          updated_at: now,
        };
        groups.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }

      if (sql.startsWith("insert into note_groups (user_id, name, color, position) select")) {
        const userId = String(params[0]);
        const names = params[1] as string[];
        const colors = params[2] as string[];
        const positions = params[3] as number[];
        let inserted = 0;
        for (let i = 0; i < names.length; i++) {
          if (groups.some((g) => g.user_id === userId && g.name === names[i])) continue;
          const now = new Date();
          groups.push({
            id: `50000000-0000-0000-0000-${String(groups.length + 1).padStart(12, "0")}`,
            user_id: userId,
            name: names[i],
            color: colors[i],
            position: positions[i],
            created_at: now,
            updated_at: now,
          });
          inserted++;
        }
        return { rows: [] as T[], rowCount: inserted };
      }

      if (sql.startsWith("update note_groups as ng set position")) {
        const userId = String(params[0]);
        const ids = params[1] as string[];
        let updated = 0;
        ids.forEach((id, idx) => {
          const g = groups.find((item) => item.id === id && item.user_id === userId);
          if (g) {
            g.position = idx;
            g.updated_at = new Date();
            updated++;
          }
        });
        return { rows: [] as T[], rowCount: updated };
      }

      if (sql.startsWith("with renamed as")) {
        const nextName = String(params[0]);
        const nextColor = String(params[1]);
        const id = String(params[2]);
        const userId = String(params[3]);
        const oldName = String(params[4]);
        const target = groups.find((g) => g.id === id && g.user_id === userId);
        if (!target) return { rows: [] as T[], rowCount: 0 };
        if (
          nextName !== oldName &&
          groups.some((g) => g.user_id === userId && g.name === nextName && g.id !== id)
        ) {
          const err = new Error("duplicate") as Error & { code: string };
          err.code = "23505";
          throw err;
        }
        target.name = nextName;
        target.color = nextColor;
        target.updated_at = new Date();
        if (oldName !== nextName) {
          for (const n of notes) {
            if (n.user_id === userId && n.tags[0] === oldName) {
              n.tags = [nextName, ...n.tags.slice(1)];
            }
          }
        }
        return { rows: [target] as T[], rowCount: 1 };
      }

      if (sql.startsWith("with deleted as")) {
        const id = String(params[0]);
        const userId = String(params[1]);
        const idx = groups.findIndex((g) => g.id === id && g.user_id === userId);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        const [removed] = groups.splice(idx, 1);
        for (const n of notes) {
          if (n.user_id === userId) {
            n.tags = n.tags.filter((t) => t !== removed.name);
          }
        }
        return { rows: [{ id: removed.id }] as T[], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in mock DB: ${sql}`);
    },
  };

  return { db, notes, groups };
}

describe("note-groups routes", () => {
  it("requires authentication", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const res = await app.inject({ method: "GET", url: "/api/note-groups" });
    expect(res.statusCode).toBe(401);
  });

  it("supports create, duplicate rejection, color validation, and user isolation", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);
    const t2 = signAccessToken({ id: "u2", role: "member" }, env);

    const create1 = await app.inject({
      method: "POST",
      url: "/api/note-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Ý tưởng", color: "bg-slate-400" },
    });
    expect(create1.statusCode).toBe(201);
    expect(create1.json().group).toMatchObject({ name: "Ý tưởng", color: "bg-slate-400", position: 0 });

    const dup = await app.inject({
      method: "POST",
      url: "/api/note-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Ý tưởng", color: "bg-sky-700" },
    });
    expect(dup.statusCode).toBe(409);

    const badColor = await app.inject({
      method: "POST",
      url: "/api/note-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Sai màu", color: "bg-red-999" },
    });
    expect(badColor.statusCode).toBe(400);

    const u2List = await app.inject({
      method: "GET",
      url: "/api/note-groups",
      headers: { authorization: `Bearer ${t2}` },
    });
    expect(u2List.statusCode).toBe(200);
    expect(u2List.json().groups).toHaveLength(0);
  });

  it("batch seeds deduped groups preserving order and reorders them", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);

    const batch = await app.inject({
      method: "POST",
      url: "/api/note-groups/batch",
      headers: { authorization: `Bearer ${t1}` },
      payload: {
        groups: [
          { name: "Ý tưởng", color: "bg-slate-400" },
          { name: "Cá nhân", color: "bg-sky-700" },
          { name: "Cá nhân", color: "bg-rose-400" },
          { name: "Công việc", color: "bg-emerald-500" },
          { name: "Ghi chú họp", color: "bg-amber-400" },
        ],
      },
    });
    expect(batch.statusCode).toBe(200);
    const list = batch.json().groups as Array<{ id: string; name: string }>;
    expect(list.map((g) => g.name)).toEqual(["Ý tưởng", "Cá nhân", "Công việc", "Ghi chú họp"]);

    const reorder = await app.inject({
      method: "PATCH",
      url: "/api/note-groups/reorder",
      headers: { authorization: `Bearer ${t1}` },
      payload: { ids: [list[3].id, list[0].id, list[1].id, list[2].id] },
    });
    expect(reorder.statusCode).toBe(200);
    expect((reorder.json().groups as Array<{ name: string }>).map((g) => g.name)).toEqual([
      "Ghi chú họp",
      "Ý tưởng",
      "Cá nhân",
      "Công việc",
    ]);
  });

  it("renames a group syncing notes.tags[1] and deletes stripping tags", async () => {
    const { db, notes } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);
    const t2 = signAccessToken({ id: "u2", role: "member" }, env);

    const created = await app.inject({
      method: "POST",
      url: "/api/note-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Ý tưởng", color: "bg-slate-400" },
    });
    const id = created.json().group.id as string;

    const crossPatch = await app.inject({
      method: "PATCH",
      url: `/api/note-groups/${id}`,
      headers: { authorization: `Bearer ${t2}` },
      payload: { name: "Hacked" },
    });
    expect(crossPatch.statusCode).toBe(404);

    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/note-groups/${id}`,
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Sáng tạo", color: "bg-indigo-500" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().group).toMatchObject({ name: "Sáng tạo", color: "bg-indigo-500" });
    expect(notes.find((n) => n.id === "n1")?.tags).toEqual(["Sáng tạo", "mobile"]);
    expect(notes.find((n) => n.id === "n2")?.tags).toEqual(["Sáng tạo"]);
    expect(notes.find((n) => n.id === "n3")?.tags).toEqual(["Ý tưởng"]);

    const crossDel = await app.inject({
      method: "DELETE",
      url: `/api/note-groups/${id}`,
      headers: { authorization: `Bearer ${t2}` },
    });
    expect(crossDel.statusCode).toBe(404);

    const del = await app.inject({
      method: "DELETE",
      url: `/api/note-groups/${id}`,
      headers: { authorization: `Bearer ${t1}` },
    });
    expect(del.statusCode).toBe(204);
    expect(notes.find((n) => n.id === "n1")?.tags).toEqual(["mobile"]);
    expect(notes.find((n) => n.id === "n2")?.tags).toEqual([]);
    expect(notes.find((n) => n.id === "n3")?.tags).toEqual(["Ý tưởng"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix src/backend test -- src/modules/notes/note-groups.test.ts`
Expected: FAIL (404 on `/api/note-groups`).

- [ ] **Step 3: Add `note_groups` table to `schema.sql`, implement `group-routes.ts`, and register in `app.ts`**

Append to `src/backend/src/db/schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS note_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'bg-slate-400',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_note_groups_user_pos ON note_groups(user_id, position);
```

Create `src/backend/src/modules/notes/group-routes.ts`:

```ts
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const ALLOWED_GROUP_COLORS = [
  "bg-sky-700",
  "bg-indigo-500",
  "bg-emerald-500",
  "bg-amber-400",
  "bg-orange-500",
  "bg-rose-400",
  "bg-pink-400",
  "bg-slate-400",
] as const;

const groupNameSchema = z.string().trim().min(1).max(40);
const groupColorSchema = z.enum(ALLOWED_GROUP_COLORS);

const createGroupSchema = z.object({
  name: groupNameSchema,
  color: groupColorSchema.default("bg-slate-400"),
});

const batchGroupsSchema = z.object({
  groups: z
    .array(
      z.object({
        name: groupNameSchema,
        color: groupColorSchema.default("bg-slate-400"),
      })
    )
    .min(1)
    .max(50),
});

const patchGroupSchema = z
  .object({
    name: groupNameSchema.optional(),
    color: groupColorSchema.optional(),
  })
  .refine((d) => d.name !== undefined || d.color !== undefined, {
    message: "Cần ít nhất một trường để cập nhật.",
  });

const reorderGroupsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

interface NoteGroupRow {
  id: string;
  name: string;
  color: string;
  position: number;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapGroup(row: NoteGroupRow) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    position: row.position,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

async function listUserGroups(db: DbClient, userId: string) {
  const res = await db.query<NoteGroupRow>(
    `SELECT id, name, color, position, created_at, updated_at
     FROM note_groups
     WHERE user_id = $1
     ORDER BY position ASC, created_at ASC`,
    [userId]
  );
  return res.rows.map(mapGroup);
}

export function registerNoteGroupRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/note-groups", { preHandler: requireAuth }, async (request) => {
    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.post("/api/note-groups", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    try {
      const res = await db.query<NoteGroupRow>(
        `INSERT INTO note_groups (user_id, name, color, position)
         VALUES (
           $1,
           $2,
           $3,
           COALESCE((SELECT MAX(position) + 1 FROM note_groups WHERE user_id = $1), 0)
         )
         RETURNING id, name, color, position, created_at, updated_at`,
        [request.authUser!.id, parsed.data.name, parsed.data.color]
      );
      return reply.code(201).send({ group: mapGroup(res.rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.code(409).send({ error: "DUPLICATE_NAME", message: "Tên nhóm đã tồn tại." });
      }
      throw err;
    }
  });

  app.post("/api/note-groups/batch", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = batchGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const deduped: Array<{ name: string; color: string }> = [];
    const seen = new Set<string>();
    for (const g of parsed.data.groups) {
      if (seen.has(g.name)) continue;
      seen.add(g.name);
      deduped.push(g);
    }

    await db.query(
      `INSERT INTO note_groups (user_id, name, color, position)
       SELECT $1, g.name, g.color, g.position
       FROM unnest($2::text[], $3::text[], $4::int[]) AS g(name, color, position)
       ON CONFLICT (user_id, name) DO NOTHING`,
      [
        request.authUser!.id,
        deduped.map((g) => g.name),
        deduped.map((g) => g.color),
        deduped.map((_, i) => i),
      ]
    );

    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.patch("/api/note-groups/reorder", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = reorderGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    await db.query(
      `UPDATE note_groups AS ng
       SET position = ord.pos - 1, updated_at = now()
       FROM unnest($2::uuid[]) WITH ORDINALITY AS ord(id, pos)
       WHERE ng.id = ord.id AND ng.user_id = $1`,
      [request.authUser!.id, parsed.data.ids]
    );

    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.patch("/api/note-groups/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const parsed = patchGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const existingRes = await db.query<NoteGroupRow>(
      `SELECT id, name, color, position, created_at, updated_at
       FROM note_groups
       WHERE id = $1 AND user_id = $2`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    const current = existingRes.rows[0];
    if (!current) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }

    const nextName = parsed.data.name ?? current.name;
    const nextColor = parsed.data.color ?? current.color;

    try {
      const res = await db.query<NoteGroupRow>(
        `WITH renamed AS (
           UPDATE note_groups
           SET name = $1, color = $2, updated_at = now()
           WHERE id = $3 AND user_id = $4
           RETURNING id, name, color, position, created_at, updated_at
         ),
         updated_notes AS (
           UPDATE notes
           SET tags = CASE
             WHEN array_length(tags, 1) > 1 THEN ARRAY[$1]::text[] || tags[2:array_length(tags, 1)]
             ELSE ARRAY[$1]::text[]
           END,
           updated_at = now()
           WHERE user_id = $4 AND $5 <> $1 AND tags[1] = $5 AND EXISTS (SELECT 1 FROM renamed)
         )
         SELECT id, name, color, position, created_at, updated_at FROM renamed`,
        [nextName, nextColor, paramsParsed.data.id, request.authUser!.id, current.name]
      );
      return { group: mapGroup(res.rows[0]) };
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.code(409).send({ error: "DUPLICATE_NAME", message: "Tên nhóm đã tồn tại." });
      }
      throw err;
    }
  });

  app.delete("/api/note-groups/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const res = await db.query<{ id: string }>(
      `WITH deleted AS (
         DELETE FROM note_groups
         WHERE id = $1 AND user_id = $2
         RETURNING id, name
       ),
       updated_notes AS (
         UPDATE notes
         SET tags = array_remove(tags, (SELECT name FROM deleted)),
             updated_at = now()
         WHERE user_id = $2
           AND EXISTS (SELECT 1 FROM deleted)
           AND (SELECT name FROM deleted) = ANY(tags)
       )
       SELECT id FROM deleted`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    if (!res.rowCount) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    return reply.code(204).send();
  });
}
```

In `src/backend/src/app.ts`, import `registerNoteGroupRoutes` from `"./modules/notes/group-routes.js"` and call `registerNoteGroupRoutes(app, db, requireAuth);` right after `registerNoteRoutes(app, db, requireAuth);`.

- [ ] **Step 4: Run backend test suite**

Run: `npm --prefix src/backend test`
Expected: PASS (all tests including `note-groups.test.ts`).

- [ ] **Step 5: Commit**

```bash
git add src/backend/src/db/schema.sql src/backend/src/modules/notes/group-routes.ts src/backend/src/modules/notes/note-groups.test.ts src/backend/src/app.ts
git commit -m "feat(backend): add note_groups table and /api/note-groups routes"
```

---

### Task 2: Frontend types, layout shell (`App.tsx`), and `noteUtils.ts`

**Files:**
- Modify: `src/frontend/src/lib/types.ts`
- Modify: `src/frontend/src/app/App.tsx`
- Create: `src/frontend/src/features/notes/noteUtils.ts`

**Interfaces:**
- Produces:
  - `NoteGroup` and `NoteViewMode` in `src/frontend/src/lib/types.ts`.
  - `NOTE_GROUP_COLORS`, `DEFAULT_NOTE_GROUPS`, `UNGROUPED_KEY`, `NOTE_VIEW_MODE_STORAGE_KEY`, `sortNotes`, `parseExtraTags`, `buildNoteTags`, `getNoteGroupKey`, `formatNoteDate`, `mapNoteError` in `noteUtils.ts`.

- [ ] **Step 1: Add `NoteGroup` and `NoteViewMode` to `src/frontend/src/lib/types.ts`**

Append after `PlanGroup`:

```ts
export interface NoteGroup {
  id: string;
  name: string;
  color: string;
  position?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type NoteViewMode = "board" | "library";
```

- [ ] **Step 2: Update `src/frontend/src/app/App.tsx` for full-width Quick Note header**

Change the main container width & default `<h1>` condition from `activeTab === "plans"` to `activeTab === "plans" || activeTab === "notes"`:

```tsx
          <div
            key={activeTab}
            className={`mx-auto ${animateTab ? "tab-enter" : ""} ${
              activeTab === "plans" || activeTab === "notes" ? "max-w-6xl" : "max-w-4xl"
            }`}
          >
            {activeTab !== "plans" && activeTab !== "notes" && (
              <div className="mb-5">
                <h1 className="text-xl font-semibold text-slate-900">{currentTab.label}</h1>
              </div>
            )}
```

- [ ] **Step 3: Create `src/frontend/src/features/notes/noteUtils.ts`**

```ts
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
```

- [ ] **Step 4: Verify frontend typecheck**

Run: `npx --prefix src/frontend tsc --noEmit`
Expected: PASS (0 errors).

- [ ] **Step 5: Commit**

```bash
git add src/frontend/src/lib/types.ts src/frontend/src/app/App.tsx src/frontend/src/features/notes/noteUtils.ts
git commit -m "feat(notes): add NoteGroup types, full-width shell, and shared note utilities"
```

---

### Task 3: Header, `Hiển thị` Display Popover, and Portal `NoteGroupMenu`

**Files:**
- Create: `src/frontend/src/features/notes/NotesDisplayPopover.tsx`
- Create: `src/frontend/src/features/notes/NotesHeader.tsx`
- Create: `src/frontend/src/features/notes/NoteGroupMenu.tsx`

**Interfaces:**
- Consumes: `NoteGroup`, `NoteViewMode` from `types.ts`; `NOTE_GROUP_COLORS` from `noteUtils.ts`; `AnimatedPanel` from `components/Motion.tsx`.
- Produces:
  - `<NotesDisplayPopover open mode onChangeMode onClose />`
  - `<NotesHeader mode multiSelect searchQuery onChangeSearch onToggleMultiSelect onChangeMode onOpenAddGroup onOpenAddNote />`
  - `<NoteGroupMenu group onRename onChangeColor onDelete />` (renders trigger button + portal menu with 180ms hover-leave timer + click support).

- [ ] **Step 1: Create `src/frontend/src/features/notes/NotesDisplayPopover.tsx`**

Matches screenshot 2 (**Kiểu xem ghi chú**): `.glass-popover`, segmented toggle (`bg-slate-900 text-white` when active), 2 wireframe preview cards (*Đơn giản dễ nhìn* / *Sắp xếp gọn gàng hơn*).

```tsx
import { useEffect, useRef } from "react";
import { AnimatedPanel } from "../../components/Motion";
import type { NoteViewMode } from "../../lib/types";

interface NotesDisplayPopoverProps {
  open: boolean;
  mode: NoteViewMode;
  onChangeMode: (next: NoteViewMode) => void;
  onClose: () => void;
}

export function NotesDisplayPopover({
  open,
  mode,
  onChangeMode,
  onClose,
}: NotesDisplayPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-notes-display-trigger="true"]')) return;
        onClose();
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open, onClose]);

  return (
    <AnimatedPanel
      open={open}
      className="glass-popover absolute top-full right-0 z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-[24px] p-4 sm:w-[360px]"
    >
      <div ref={ref} className="space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-900">Kiểu xem ghi chú</h3>

        <div className="glass-chrome isolate transform-gpu grid grid-cols-2 gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => onChangeMode("board")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
              mode === "board"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            Bảng nhóm
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("library")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
              mode === "library"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-white/55 hover:text-slate-900"
            }`}
          >
            Kho ghi chú
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onChangeMode("board");
              onClose();
            }}
            className={`rounded-2xl border p-2.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
              mode === "board"
                ? "border-slate-900 bg-white/85 shadow-sm"
                : "border-white/75 bg-white/55"
            }`}
          >
            <div className="mb-2 flex h-20 items-start gap-1.5 rounded-xl bg-slate-900/5 p-2">
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-5 rounded-md bg-white/90 shadow-xs" />
                <div className="h-3 rounded-md bg-white/90 shadow-xs" />
                <div className="h-3 rounded-md bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded-md bg-white/90 shadow-xs" />
              </div>
            </div>
            <span className="text-xs font-medium text-slate-700">Đơn giản dễ nhìn</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeMode("library");
              onClose();
            }}
            className={`rounded-2xl border p-2.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
              mode === "library"
                ? "border-slate-900 bg-white/85 shadow-sm"
                : "border-white/75 bg-white/55"
            }`}
          >
            <div className="mb-2 flex h-20 items-stretch gap-1.5 rounded-xl bg-slate-900/5 p-2">
              <div className="flex w-7 flex-col gap-1 rounded-lg bg-slate-900/8 p-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-1.5 rounded bg-white/85" />
                <div className="h-1.5 rounded bg-white/85" />
                <div className="h-1.5 rounded bg-white/85" />
              </div>
              <div className="flex w-9 flex-col gap-1">
                <div className="h-2 rounded-full bg-slate-900" />
                <div className="h-4 rounded bg-white/90 shadow-xs" />
                <div className="h-4 rounded bg-white/90 shadow-xs" />
              </div>
              <div className="flex flex-1 flex-col gap-1.5 rounded-lg bg-white/90 p-1.5 shadow-xs">
                <div className="h-2.5 w-3/4 rounded-full bg-slate-900" />
                <div className="h-1.5 rounded-full bg-slate-300" />
                <div className="h-1.5 w-5/6 rounded-full bg-slate-300" />
              </div>
            </div>
            <span className="text-xs font-medium text-slate-700">Sắp xếp gọn gàng hơn</span>
          </button>
        </div>
      </div>
    </AnimatedPanel>
  );
}
```

- [ ] **Step 2: Create `src/frontend/src/features/notes/NotesHeader.tsx`**

Matches screenshots 1 & 3 (no avatar button).

```tsx
import { useState } from "react";
import { CheckSquare, Eye, Plus, Search, X } from "lucide-react";
import type { NoteViewMode } from "../../lib/types";
import { NotesDisplayPopover } from "./NotesDisplayPopover";

interface NotesHeaderProps {
  mode: NoteViewMode;
  multiSelect: boolean;
  searchQuery: string;
  onChangeSearch: (value: string) => void;
  onToggleMultiSelect: () => void;
  onChangeMode: (next: NoteViewMode) => void;
  onOpenAddGroup: () => void;
  onOpenAddNote: () => void;
}

export function NotesHeader({
  mode,
  multiSelect,
  searchQuery,
  onChangeSearch,
  onToggleMultiSelect,
  onChangeMode,
  onOpenAddGroup,
  onOpenAddNote,
}: NotesHeaderProps) {
  const [displayOpen, setDisplayOpen] = useState(false);

  return (
    <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <h1 className="shrink-0 text-2xl font-bold leading-8 tracking-tight text-slate-900">
        Quick Note
      </h1>

      <div className="flex flex-wrap items-center gap-2">
        {mode === "board" && (
          <button
            type="button"
            onClick={onToggleMultiSelect}
            aria-pressed={multiSelect}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              multiSelect
                ? "bg-slate-900 text-white shadow-sm"
                : "glass-control text-slate-800"
            }`}
          >
            {multiSelect && <CheckSquare className="h-3.5 w-3.5" />}
            <span>Chọn nhiều</span>
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            data-notes-display-trigger="true"
            onClick={() => setDisplayOpen((prev) => !prev)}
            aria-expanded={displayOpen}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              displayOpen ? "glass-pill-active" : "glass-control text-slate-800"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Hiển thị</span>
          </button>

          <NotesDisplayPopover
            open={displayOpen}
            mode={mode}
            onChangeMode={onChangeMode}
            onClose={() => setDisplayOpen(false)}
          />
        </div>

        <div className="relative min-w-[180px] flex-1 sm:w-52 sm:flex-none">
          <Search className="pointer-events-none absolute top-1/2 left-3 z-10 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Tìm ghi chú..."
            aria-label="Tìm ghi chú"
            className="glass-control h-9 w-full rounded-full pr-8 pl-8.5 text-xs text-slate-900 placeholder:text-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearch("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-0.5 text-slate-500 transition-all duration-150 hover:scale-110 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {mode === "board" && (
          <>
            <button
              type="button"
              onClick={onOpenAddGroup}
              className="glass-control inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm nhóm</span>
            </button>

            <button
              type="button"
              onClick={onOpenAddNote}
              className="glass-control inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-semibold text-slate-900 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm ghi chú</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
```

- [ ] **Step 3: Create `src/frontend/src/features/notes/NoteGroupMenu.tsx`**

Portal menu following `design-guide.md`: hover open + `onClick` for mobile, `180ms` leave timer, `createPortal(..., document.body)`, inline rename, 8 color dots, delete confirmation.

```tsx
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup } from "../../lib/types";
import { NOTE_GROUP_COLORS } from "./noteUtils";

interface NoteGroupMenuProps {
  group: NoteGroup;
  onRename: (groupId: string, oldName: string, newName: string) => void;
  onChangeColor: (groupId: string, color: string) => void;
  onDelete: (groupId: string, name: string) => void;
}

export function NoteGroupMenu({
  group,
  onRename,
  onChangeColor,
  onDelete,
}: NoteGroupMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const leaveTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(group.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  function clearLeaveTimer() {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 224;
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 240);
    setCoords({ top, left });
  }

  function openMenu() {
    clearLeaveTimer();
    updateCoords();
    setOpen(true);
  }

  function scheduleClose() {
    if (renaming || confirmDelete) return;
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 180);
  }

  useEffect(() => () => clearLeaveTimer(), []);

  useEffect(() => {
    setDraftName(group.name);
  }, [group.name]);

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setRenaming(false);
      setConfirmDelete(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setRenaming(false);
        setConfirmDelete(false);
      }
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  function submitRename() {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== group.name) {
      onRename(group.id, group.name, trimmed);
    }
    setRenaming(false);
    setOpen(false);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={openMenu}
        onMouseLeave={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        aria-label={`Tùy chọn nhóm ${group.name}`}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm"
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {shouldRender &&
        createPortal(
          <div
            ref={menuRef}
            onMouseEnter={clearLeaveTimer}
            onMouseLeave={scheduleClose}
            style={{ top: coords.top, left: coords.left }}
            className={`glass-popover fixed z-[100] w-56 rounded-2xl p-2 ${
              isExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            {renaming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitRename();
                }}
                className="flex items-center gap-1.5 p-1"
              >
                <input
                  autoFocus
                  type="text"
                  maxLength={40}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="glass-control min-w-0 flex-1 rounded-xl px-2.5 py-1 text-xs text-slate-900"
                />
                <button
                  type="submit"
                  aria-label="Lưu tên nhóm"
                  className="glass-btn-primary flex h-7 w-7 shrink-0 items-center justify-center rounded-xl"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(group.name);
                  setRenaming(true);
                  setConfirmDelete(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:shadow-sm"
              >
                <Pencil className="h-3.5 w-3.5 text-slate-500" />
                <span>Đổi tên nhóm</span>
              </button>
            )}

            <div className="my-1.5 border-t border-slate-900/8 px-2 pt-2">
              <p className="mb-1.5 text-[11px] font-medium text-slate-500">Màu chấm</p>
              <div className="flex flex-wrap gap-1.5">
                {NOTE_GROUP_COLORS.map((c) => {
                  const active = group.color === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      title={c.label}
                      aria-label={`Chọn màu ${c.label}`}
                      onClick={() => onChangeColor(group.id, c.key)}
                      className={`flex h-5 w-5 items-center justify-center rounded-full ${c.key} transition-all duration-150 hover:scale-110 hover:shadow-sm ${
                        active ? "ring-2 ring-slate-900 ring-offset-1" : ""
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="mt-1.5 border-t border-slate-900/8 pt-1.5">
              {confirmDelete ? (
                <div className="flex items-center gap-1.5 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(group.id, group.name);
                      setOpen(false);
                      setConfirmDelete(false);
                    }}
                    className="glass-btn-coral flex-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                  >
                    Xóa nhóm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="glass-control rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition-all duration-150 hover:translate-x-0.5 hover:bg-rose-500/15 hover:text-rose-700 hover:shadow-sm"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa nhóm</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
```

- [ ] **Step 4: Verify frontend typecheck**

Run: `npx --prefix src/frontend tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/frontend/src/features/notes/NotesDisplayPopover.tsx src/frontend/src/features/notes/NotesHeader.tsx src/frontend/src/features/notes/NoteGroupMenu.tsx
git commit -m "feat(notes): add Quick Note header, display mode popover, and portal group menu"
```

---

### Task 4: `NoteModal` and `NotesBoardView` (Board mode + multi-select bulk bar)

**Files:**
- Create: `src/frontend/src/features/notes/NoteModal.tsx`
- Create: `src/frontend/src/features/notes/NotesBoardView.tsx`

**Interfaces:**
- Consumes: `NoteGroup`, `NoteItem` from `types.ts`; `buildNoteTags`, `formatNoteDate`, `getNoteGroupKey`, `parseExtraTags`, `UNGROUPED_KEY` from `noteUtils.ts`; `NoteGroupMenu`.
- Produces:
  - `NoteFormPayload`: `{ title: string; content: string; tags: string[]; isPinned: boolean }`
  - `<NoteModal open initialNote defaultGroupName groups saving error onClose onSave onDelete />`
  - `<NotesBoardView groups notes multiSelect selectedIds onToggleSelect onClearSelection onBulkPin onBulkMoveGroup onBulkDelete onCreateNoteInGroup onEditNote onRenameGroup onChangeGroupColor onDeleteGroup />`

- [ ] **Step 1: Create `src/frontend/src/features/notes/NoteModal.tsx`**

```tsx
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Pin, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { buildNoteTags, parseExtraTags } from "./noteUtils";

export interface NoteFormPayload {
  title: string;
  content: string;
  tags: string[];
  isPinned: boolean;
}

interface NoteModalProps {
  open: boolean;
  initialNote: NoteItem | null;
  defaultGroupName: string | null;
  groups: NoteGroup[];
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: NoteFormPayload) => Promise<void>;
  onDelete: (note: NoteItem) => Promise<void>;
}

export function NoteModal({
  open,
  initialNote,
  defaultGroupName,
  groups,
  saving,
  error,
  onClose,
  onSave,
  onDelete,
}: NoteModalProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [groupName, setGroupName] = useState<string>("");
  const [extraTagsInput, setExtraTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setConfirmDelete(false);
    if (initialNote) {
      const first = initialNote.tags[0];
      const matched = first && groups.some((g) => g.name === first) ? first : "";
      setTitle(initialNote.title);
      setContent(initialNote.content);
      setGroupName(matched);
      setExtraTagsInput(
        (matched ? initialNote.tags.slice(1) : initialNote.tags).join(", ")
      );
      setIsPinned(initialNote.isPinned);
    } else {
      setTitle("");
      setContent("");
      setGroupName(defaultGroupName ?? groups[0]?.name ?? "");
      setExtraTagsInput("");
      setIsPinned(false);
    }
  }, [open, initialNote, defaultGroupName, groups]);

  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, saving, onClose]);

  if (!shouldRender) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Vui lòng nhập tiêu đề ghi chú.");
      return;
    }
    const cleanGroup = groupName || null;
    const extraTags = parseExtraTags(extraTagsInput, cleanGroup);
    const tags = buildNoteTags(cleanGroup, extraTags);
    if (tags.length > 20) {
      setLocalError("Tối đa 20 thẻ cho mỗi ghi chú.");
      return;
    }
    setLocalError(null);
    await onSave({ title: trimmed, content, tags, isPinned });
  }

  const displayedError = localError || error;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className={`glass-popover w-full max-w-lg space-y-4 rounded-[28px] p-5 sm:p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            {initialNote ? "Chỉnh sửa ghi chú" : "Ghi chú mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          autoFocus
          type="text"
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tiêu đề ghi chú..."
          disabled={saving}
          className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder:text-slate-500"
        />

        <textarea
          rows={6}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Nhập nội dung ghi chú..."
          disabled={saving}
          className="glass-control w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-500"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <select
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            disabled={saving}
            aria-label="Chọn nhóm ghi chú"
            className="glass-control rounded-2xl px-3.5 py-2 text-xs font-medium text-slate-800"
          >
            <option value="">Chưa phân nhóm</option>
            {groups.map((g) => (
              <option key={g.id} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={extraTagsInput}
            onChange={(e) => setExtraTagsInput(e.target.value)}
            placeholder="Thẻ phụ (cách bởi dấu phẩy)"
            disabled={saving}
            className="glass-control rounded-2xl px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsPinned((p) => !p)}
            disabled={saving}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-150 hover:-translate-y-px hover:shadow-md ${
              isPinned
                ? "bg-rose-500/15 text-rose-700 border border-rose-500/25"
                : "glass-control text-slate-700"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>{isPinned ? "Đã ghim" : "Ghim lên đầu"}</span>
          </button>

          {initialNote &&
            (confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void onDelete(initialNote)}
                  className="glass-btn-coral rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  Xác nhận xóa
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(false)}
                  className="glass-control rounded-full px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/15 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa</span>
              </button>
            ))}
        </div>

        {displayedError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200/80 bg-rose-50/85 px-3.5 py-2 text-xs text-rose-700"
          >
            {displayedError}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{initialNote ? "Cập nhật" : "Lưu ghi chú"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
```

- [ ] **Step 2: Create `src/frontend/src/features/notes/NotesBoardView.tsx`**

Matches screenshot 1 (4 columns with pill headers, dot, count, `+ Ghi chú` pill below each column) + multi-select floating `.glass-chrome` bulk bar.

```tsx
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FolderInput, Loader2, Pin, Plus, Trash2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteGroupMenu } from "./NoteGroupMenu";
import { formatNoteDate, getNoteGroupKey, UNGROUPED_KEY } from "./noteUtils";

interface NotesBoardViewProps {
  groups: NoteGroup[];
  notes: NoteItem[];
  multiSelect: boolean;
  selectedIds: Set<string>;
  bulkBusy: boolean;
  onToggleSelect: (noteId: string) => void;
  onClearSelection: () => void;
  onBulkPin: (pin: boolean) => void;
  onBulkMoveGroup: (groupName: string | null) => void;
  onBulkDelete: () => void;
  onCreateNoteInGroup: (groupName: string | null) => void;
  onEditNote: (note: NoteItem) => void;
  onRenameGroup: (groupId: string, oldName: string, newName: string) => void;
  onChangeGroupColor: (groupId: string, color: string) => void;
  onDeleteGroup: (groupId: string, name: string) => void;
}

export function NotesBoardView({
  groups,
  notes,
  multiSelect,
  selectedIds,
  bulkBusy,
  onToggleSelect,
  onClearSelection,
  onBulkPin,
  onBulkMoveGroup,
  onBulkDelete,
  onCreateNoteInGroup,
  onEditNote,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
}: NotesBoardViewProps) {
  const moveBtnRef = useRef<HTMLButtonElement | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveCoords, setMoveCoords] = useState({ bottom: 0, left: 0 });
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, NoteItem[]>();
    for (const g of groups) map.set(g.name, []);
    const ungrouped: NoteItem[] = [];

    for (const note of notes) {
      const key = getNoteGroupKey(note, groups);
      if (key === UNGROUPED_KEY) {
        ungrouped.push(note);
      } else {
        map.get(key)?.push(note);
      }
    }
    return { map, ungrouped };
  }, [groups, notes]);

  const showBulkBar = multiSelect && selectedIds.size > 0;
  const { shouldRender: renderBulkBar, isExiting: bulkExiting } = useAnimatedPresence(
    showBulkBar,
    180
  );

  const selectedNotes = useMemo(
    () => notes.filter((n) => selectedIds.has(n.id)),
    [notes, selectedIds]
  );
  const allSelectedPinned = selectedNotes.length > 0 && selectedNotes.every((n) => n.isPinned);

  const columns: Array<{ key: string; name: string; color: string; group: NoteGroup | null; items: NoteItem[] }> = [
    ...groups.map((g) => ({
      key: g.id,
      name: g.name,
      color: g.color,
      group: g,
      items: grouped.map.get(g.name) ?? [],
    })),
    ...(grouped.ungrouped.length > 0
      ? [
          {
            key: UNGROUPED_KEY,
            name: "Chưa phân nhóm",
            color: "bg-slate-300",
            group: null,
            items: grouped.ungrouped,
          },
        ]
      : []),
  ];

  function openMoveMenu() {
    const rect = moveBtnRef.current?.getBoundingClientRect();
    if (rect) {
      setMoveCoords({
        bottom: window.innerHeight - rect.top + 8,
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 208)),
      });
    }
    setMoveOpen((prev) => !prev);
  }

  return (
    <div className="relative">
      <div className="plans-scroll flex gap-3.5 overflow-x-auto pb-6 lg:grid lg:grid-cols-4 lg:overflow-x-visible">
        {columns.map((col) => (
          <section
            key={col.key}
            className="flex w-[264px] shrink-0 flex-col gap-2.5 lg:w-auto lg:min-w-0"
          >
            {/* Group column header pill */}
            <div className="glass-surface flex items-center gap-2 rounded-full px-3.5 py-2">
              <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-slate-900/12 ${col.color}`} />
              <h2 className="min-w-0 flex-1 truncate text-xs font-bold text-slate-900">
                {col.name}
              </h2>
              <span className="shrink-0 rounded-full bg-slate-900/6 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {col.items.length}
              </span>
              {col.group && (
                <NoteGroupMenu
                  group={col.group}
                  onRename={onRenameGroup}
                  onChangeColor={onChangeGroupColor}
                  onDelete={onDeleteGroup}
                />
              )}
            </div>

            {/* Cards */}
            <div className="flex flex-col gap-2.5">
              {col.items.map((note) => {
                const selected = selectedIds.has(note.id);
                return (
                  <article
                    key={note.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => (multiSelect ? onToggleSelect(note.id) : onEditNote(note))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (multiSelect) onToggleSelect(note.id);
                        else onEditNote(note);
                      }
                    }}
                    className={`glass-surface cursor-pointer rounded-[20px] p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                      selected ? "ring-2 ring-slate-900/80" : ""
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {multiSelect && (
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition ${
                            selected
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-400 bg-white/70"
                          }`}
                        >
                          {selected && <Check className="h-3 w-3" />}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {note.isPinned && (
                            <Pin className="h-3 w-3 shrink-0 text-rose-500" />
                          )}
                          <h3 className="truncate text-sm font-semibold text-slate-900">
                            {note.title}
                          </h3>
                        </div>

                        {note.content && (
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-600">
                            {note.content}
                          </p>
                        )}

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">
                            {formatNoteDate(note.updatedAt)}
                          </span>
                          {note.tags.length > 1 && (
                            <span className="truncate text-[11px] font-medium text-slate-500">
                              #{note.tags[1]}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}

              <button
                type="button"
                onClick={() => onCreateNoteInGroup(col.group ? col.group.name : null)}
                className="glass-control inline-flex w-fit items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ghi chú</span>
              </button>
            </div>
          </section>
        ))}
      </div>

      {/* Floating bulk action bar */}
      {renderBulkBar &&
        createPortal(
          <div
            className={`glass-chrome fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full px-4 py-2 md:bottom-6 ${
              bulkExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            <span className="text-xs font-bold text-slate-900">
              Đã chọn {selectedIds.size}
            </span>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => onBulkPin(!allSelectedPinned)}
              className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50"
            >
              <Pin className="h-3.5 w-3.5" />
              <span>{allSelectedPinned ? "Bỏ ghim" : "Ghim"}</span>
            </button>

            <button
              ref={moveBtnRef}
              type="button"
              disabled={bulkBusy}
              onClick={openMoveMenu}
              className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-50"
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span>Chuyển nhóm</span>
            </button>

            {confirmBulkDelete ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    onBulkDelete();
                    setConfirmBulkDelete(false);
                  }}
                  className="glass-btn-coral inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-60"
                >
                  {bulkBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>Xác nhận xóa</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(false)}
                  className="glass-control rounded-full px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/15 hover:text-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa</span>
              </button>
            )}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                setMoveOpen(false);
                setConfirmBulkDelete(false);
                onClearSelection();
              }}
              aria-label="Hủy chọn"
              className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>

            {moveOpen && (
              <div
                style={{ bottom: moveCoords.bottom, left: moveCoords.left }}
                className="glass-popover fixed z-[100] w-48 rounded-2xl p-1.5 animate-rise-in"
              >
                <button
                  type="button"
                  onClick={() => {
                    onBulkMoveGroup(null);
                    setMoveOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                  <span>Chưa phân nhóm</span>
                </button>
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      onBulkMoveGroup(g.name);
                      setMoveOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8"
                  >
                    <span className={`h-2.5 w-2.5 rounded-full ${g.color}`} />
                    <span className="truncate">{g.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
```

- [ ] **Step 3: Verify frontend typecheck**

Run: `npx --prefix src/frontend tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/notes/NoteModal.tsx src/frontend/src/features/notes/NotesBoardView.tsx
git commit -m "feat(notes): add NoteModal and NotesBoardView with multi-select bulk actions"
```

---

### Task 5: `NoteEditorPane` (600ms autosave) and `NotesLibraryView` (3-pane + drag reorder)

**Files:**
- Create: `src/frontend/src/features/notes/NoteEditorPane.tsx`
- Create: `src/frontend/src/features/notes/NotesLibraryView.tsx`

**Interfaces:**
- Consumes: `NoteGroup`, `NoteItem` from `types.ts`; `NoteFormPayload` from `NoteModal.tsx`; `NoteGroupMenu`; `buildNoteTags`, `formatNoteDate`, `getNoteGroupKey`, `parseExtraTags`, `UNGROUPED_KEY` from `noteUtils.ts`.
- Produces:
  - `<NoteEditorPane note groups onUpdateNote onDeleteNote onBackMobile />`
  - `<NotesLibraryView groups notes selectedGroupKey selectedNoteId onSelectGroup onSelectNote onOpenAddGroup onRenameGroup onChangeGroupColor onDeleteGroup onReorderGroups onCreateNoteInGroup onUpdateNote onDeleteNote />`

- [ ] **Step 1: Create `src/frontend/src/features/notes/NoteEditorPane.tsx`**

```tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Loader2, Pin, Save, Trash2 } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import type { NoteFormPayload } from "./NoteModal";
import { buildNoteTags, parseExtraTags } from "./noteUtils";

interface NoteEditorPaneProps {
  note: NoteItem | null;
  groups: NoteGroup[];
  onUpdateNote: (noteId: string, payload: NoteFormPayload) => Promise<boolean>;
  onDeleteNote: (note: NoteItem) => Promise<void>;
  onBackMobile?: () => void;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export function NoteEditorPane({
  note,
  groups,
  onUpdateNote,
  onDeleteNote,
  onBackMobile,
}: NoteEditorPaneProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [groupName, setGroupName] = useState("");
  const [extraTagsInput, setExtraTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const activeNoteIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const requestSeqRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearTimer();
    setConfirmDelete(false);
    setValidationMsg(null);
    setSaveState("idle");

    if (!note) {
      activeNoteIdRef.current = null;
      return;
    }
    if (activeNoteIdRef.current === note.id) return;
    activeNoteIdRef.current = note.id;
    const first = note.tags[0];
    const matched = first && groups.some((g) => g.name === first) ? first : "";
    setTitle(note.title);
    setContent(note.content);
    setGroupName(matched);
    setExtraTagsInput((matched ? note.tags.slice(1) : note.tags).join(", "));
    setIsPinned(note.isPinned);
  }, [note, groups, clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const persistNow = useCallback(
    async (
      targetId: string,
      nextTitle: string,
      nextContent: string,
      nextGroup: string,
      nextExtraTags: string,
      nextPinned: boolean
    ) => {
      const trimmed = nextTitle.trim();
      if (!trimmed) {
        setValidationMsg("Tiêu đề không được để trống.");
        setSaveState("dirty");
        return;
      }
      setValidationMsg(null);
      const seq = ++requestSeqRef.current;
      setSaveState("saving");
      const cleanGroup = nextGroup || null;
      const tags = buildNoteTags(cleanGroup, parseExtraTags(nextExtraTags, cleanGroup));
      const ok = await onUpdateNote(targetId, {
        title: trimmed,
        content: nextContent,
        tags,
        isPinned: nextPinned,
      });
      if (seq !== requestSeqRef.current || activeNoteIdRef.current !== targetId) return;
      setSaveState(ok ? "saved" : "error");
    },
    [onUpdateNote]
  );

  function scheduleSave(
    nextTitle: string,
    nextContent: string,
    nextGroup: string,
    nextExtraTags: string,
    nextPinned: boolean
  ) {
    if (!note) return;
    const targetId = note.id;
    setSaveState("dirty");
    clearTimer();
    saveTimerRef.current = window.setTimeout(() => {
      void persistNow(targetId, nextTitle, nextContent, nextGroup, nextExtraTags, nextPinned);
    }, 600);
  }

  if (!note) {
    return (
      <div className="glass-surface flex h-full min-h-[320px] items-center justify-center rounded-[28px] p-8 text-center">
        <p className="text-sm text-slate-500">
          Chọn một ghi chú ở cột giữa hoặc nhấn <strong>+ thêm ghi chú</strong> để bắt đầu.
        </p>
      </div>
    );
  }

  return (
    <div className="glass-surface flex h-full min-h-[420px] flex-col rounded-[28px] p-4 sm:p-6">
      {/* Top bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/8 pb-3">
        <div className="flex items-center gap-2">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Quay lại danh sách"
              className="glass-control inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-700 lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <select
            value={groupName}
            onChange={(e) => {
              const next = e.target.value;
              setGroupName(next);
              clearTimer();
              void persistNow(note.id, title, content, next, extraTagsInput, isPinned);
            }}
            aria-label="Chuyển nhóm ghi chú"
            className="glass-control h-8 rounded-full px-3 text-xs font-semibold text-slate-800"
          >
            <option value="">Chưa phân nhóm</option>
            {groups.map((g) => (
              <option key={g.id} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>

          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            {saveState === "saving" && (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang lưu…
              </>
            )}
            {saveState === "saved" && (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                Đã lưu
              </>
            )}
            {saveState === "dirty" && "Chưa lưu"}
            {saveState === "error" && (
              <span className="text-rose-600">Lưu thất bại</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !isPinned;
              setIsPinned(next);
              clearTimer();
              void persistNow(note.id, title, content, groupName, extraTagsInput, next);
            }}
            aria-label={isPinned ? "Bỏ ghim" : "Ghim ghi chú"}
            className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-all duration-150 hover:scale-105 hover:shadow-sm ${
              isPinned
                ? "border border-rose-500/25 bg-rose-500/15 text-rose-700"
                : "glass-control text-slate-700"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              clearTimer();
              void persistNow(note.id, title, content, groupName, extraTagsInput, isPinned);
            }}
            className="glass-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu</span>
          </button>

          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void onDeleteNote(note)}
                className="glass-btn-coral h-8 rounded-full px-3 text-xs font-semibold"
              >
                Xóa
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="glass-control h-8 rounded-full px-2.5 text-xs font-medium text-slate-700"
              >
                Hủy
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Xóa ghi chú"
              className="flex h-8 w-8 items-center justify-center rounded-full text-rose-600 transition-all duration-150 hover:scale-110 hover:bg-rose-500/15 hover:text-rose-700 hover:shadow-sm"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {validationMsg && (
        <p className="mb-2 text-xs font-medium text-rose-600">{validationMsg}</p>
      )}

      <input
        type="text"
        maxLength={200}
        value={title}
        onChange={(e) => {
          const next = e.target.value;
          setTitle(next);
          scheduleSave(next, content, groupName, extraTagsInput, isPinned);
        }}
        placeholder="Tiêu đề ghi chú..."
        className="w-full bg-transparent text-xl font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
      />

      <textarea
        value={content}
        onChange={(e) => {
          const next = e.target.value;
          setContent(next);
          scheduleSave(title, next, groupName, extraTagsInput, isPinned);
        }}
        placeholder="Viết nội dung ghi chú tại đây..."
        className="plans-scroll mt-3 min-h-[220px] flex-1 resize-none bg-transparent text-sm leading-relaxed text-slate-700 placeholder:text-slate-400 focus:outline-none"
      />

      <div className="mt-3 border-t border-slate-900/8 pt-3">
        <input
          type="text"
          value={extraTagsInput}
          onChange={(e) => {
            const next = e.target.value;
            setExtraTagsInput(next);
            scheduleSave(title, content, groupName, next, isPinned);
          }}
          placeholder="Thẻ phụ (cách nhau bằng dấu phẩy)..."
          className="glass-control w-full rounded-full px-3.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400"
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `src/frontend/src/features/notes/NotesLibraryView.tsx`**

Matches screenshot 3 (left glass groups pane, middle notes list pane with thin horizontal divider and `.plans-scroll`, right glass editor pane) + mobile drill-down navigation + drag-and-drop reorder.

```tsx
import { useMemo, useState } from "react";
import { ArrowLeft, Pin, Plus } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteEditorPane } from "./NoteEditorPane";
import { NoteGroupMenu } from "./NoteGroupMenu";
import type { NoteFormPayload } from "./NoteModal";
import { formatNoteDate, getNoteGroupKey, UNGROUPED_KEY } from "./noteUtils";

interface NotesLibraryViewProps {
  groups: NoteGroup[];
  notes: NoteItem[];
  selectedGroupKey: string;
  selectedNoteId: string | null;
  onSelectGroup: (key: string) => void;
  onSelectNote: (noteId: string | null) => void;
  onOpenAddGroup: () => void;
  onRenameGroup: (groupId: string, oldName: string, newName: string) => void;
  onChangeGroupColor: (groupId: string, color: string) => void;
  onDeleteGroup: (groupId: string, name: string) => void;
  onReorderGroups: (fromId: string, toIndex: number) => void;
  onCreateNoteInGroup: (groupName: string | null) => void;
  onUpdateNote: (noteId: string, payload: NoteFormPayload) => Promise<boolean>;
  onDeleteNote: (note: NoteItem) => Promise<void>;
}

export function NotesLibraryView({
  groups,
  notes,
  selectedGroupKey,
  selectedNoteId,
  onSelectGroup,
  onSelectNote,
  onOpenAddGroup,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
  onReorderGroups,
  onCreateNoteInGroup,
  onUpdateNote,
  onDeleteNote,
}: NotesLibraryViewProps) {
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [mobileStep, setMobileStep] = useState<"groups" | "list" | "editor">("list");

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    let ungrouped = 0;
    for (const note of notes) {
      const key = getNoteGroupKey(note, groups);
      if (key === UNGROUPED_KEY) ungrouped++;
      else map.set(key, (map.get(key) ?? 0) + 1);
    }
    return { map, ungrouped };
  }, [groups, notes]);

  const activeNotes = useMemo(
    () => notes.filter((n) => getNoteGroupKey(n, groups) === selectedGroupKey),
    [notes, groups, selectedGroupKey]
  );

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId]
  );

  const activeGroupLabel =
    selectedGroupKey === UNGROUPED_KEY ? "Chưa phân nhóm" : selectedGroupKey;

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-8.5rem)] lg:flex-row lg:items-stretch lg:overflow-hidden">
      {/* Left pane: Note groups */}
      <aside
        className={`glass-surface flex w-full shrink-0 flex-col rounded-[28px] p-4 lg:w-[232px] lg:min-h-0 ${
          mobileStep !== "groups" ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900">Nhóm ghi chú</h2>
          <button
            type="button"
            onClick={onOpenAddGroup}
            className="glass-control inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
          >
            <Plus className="h-3 w-3" />
            <span>Thêm nhóm</span>
          </button>
        </div>

        <div className="plans-scroll flex-1 space-y-2 overflow-y-auto">
          {groups.map((g, idx) => {
            const active = selectedGroupKey === g.name;
            const count = counts.map.get(g.name) ?? 0;
            return (
              <div
                key={g.id}
                draggable
                onDragStart={() => setDraggingGroupId(g.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingGroupId && draggingGroupId !== g.id) {
                    onReorderGroups(draggingGroupId, idx);
                  }
                  setDraggingGroupId(null);
                }}
                onDragEnd={() => setDraggingGroupId(null)}
                onClick={() => {
                  onSelectGroup(g.name);
                  setMobileStep("list");
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectGroup(g.name);
                    setMobileStep("list");
                  }
                }}
                className={`flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                  active
                    ? "border-white/90 bg-white/85 shadow-sm"
                    : "border-white/65 bg-white/50"
                }`}
              >
                <span className={`h-3 w-3 shrink-0 rounded-full ring-2 ring-slate-900/12 ${g.color}`} />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900">
                  {g.name}
                </span>
                <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                  {count}
                </span>
                <NoteGroupMenu
                  group={g}
                  onRename={onRenameGroup}
                  onChangeColor={onChangeGroupColor}
                  onDelete={onDeleteGroup}
                />
              </div>
            );
          })}

          {counts.ungrouped > 0 && (
            <button
              type="button"
              onClick={() => {
                onSelectGroup(UNGROUPED_KEY);
                setMobileStep("list");
              }}
              className={`flex w-full items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                selectedGroupKey === UNGROUPED_KEY
                  ? "border-white/90 bg-white/85 shadow-sm"
                  : "border-white/65 bg-white/50"
              }`}
            >
              <span className="h-3 w-3 shrink-0 rounded-full bg-slate-300" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700">
                Chưa phân nhóm
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                {counts.ungrouped}
              </span>
            </button>
          )}
        </div>
      </aside>

      {/* Middle pane: Notes list for selected group */}
      <section
        className={`flex w-full shrink-0 flex-col lg:w-[248px] lg:min-h-0 ${
          mobileStep !== "list" ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-900/12 pb-2.5 md:pr-[18px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMobileStep("groups")}
              aria-label="Chọn nhóm"
              className="glass-control inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-700 lg:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <h2 className="truncate text-sm font-bold text-slate-900">{activeGroupLabel}</h2>
          </div>

          <button
            type="button"
            onClick={() => {
              onCreateNoteInGroup(
                selectedGroupKey === UNGROUPED_KEY ? null : selectedGroupKey
              );
              setMobileStep("editor");
            }}
            className="glass-control inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
          >
            <Plus className="h-3 w-3" />
            <span>thêm ghi chú</span>
          </button>
        </div>

        <div className="plans-scroll flex-1 space-y-2 overflow-y-auto pb-2">
          {activeNotes.length === 0 ? (
            <p className="px-1 py-6 text-center text-xs text-slate-500">
              Chưa có ghi chú trong nhóm này.
            </p>
          ) : (
            activeNotes.map((note) => {
              const active = note.id === selectedNoteId;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    onSelectNote(note.id);
                    setMobileStep("editor");
                  }}
                  className={`w-full rounded-2xl border p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)] ${
                    active
                      ? "border-white/95 bg-white/85 shadow-sm"
                      : "border-white/75 bg-white/60"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {note.isPinned && <Pin className="h-3 w-3 shrink-0 text-rose-500" />}
                    <span className="truncate text-xs font-bold text-slate-900">
                      {note.title}
                    </span>
                  </div>
                  {note.content && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                      {note.content}
                    </p>
                  )}
                  <p className="mt-1.5 text-[10px] text-slate-400">
                    {formatNoteDate(note.updatedAt)}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right pane: Inline editor */}
      <div
        className={`min-w-0 flex-1 lg:min-h-0 ${
          mobileStep !== "editor" ? "hidden lg:block" : "block"
        }`}
      >
        <NoteEditorPane
          note={selectedNote}
          groups={groups}
          onUpdateNote={onUpdateNote}
          onDeleteNote={async (n) => {
            await onDeleteNote(n);
            setMobileStep("list");
          }}
          onBackMobile={() => setMobileStep("list")}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify frontend typecheck**

Run: `npx --prefix src/frontend tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/notes/NoteEditorPane.tsx src/frontend/src/features/notes/NotesLibraryView.tsx
git commit -m "feat(notes): add NoteEditorPane with autosave and 3-pane NotesLibraryView"
```

---

### Task 6: Rewrite `NotesView.tsx` orchestrator and run full verification

**Files:**
- Modify: `src/frontend/src/features/notes/NotesView.tsx`

**Interfaces:**
- Consumes: all components from Tasks 2–5 (`noteUtils.ts`, `NotesHeader`, `NotesBoardView`, `NotesLibraryView`, `NoteModal`).
- Produces: exported `NotesView` used by `App.tsx`.

- [ ] **Step 1: Replace `src/frontend/src/features/notes/NotesView.tsx`**

Include:
- Parallel fetch of `/api/notes` and `/api/note-groups`; auto-seed `DEFAULT_NOTE_GROUPS` via `POST /api/note-groups/batch` if empty.
- Persisted `viewMode` in `localStorage` (`NOTE_VIEW_MODE_STORAGE_KEY`), `.tab-enter` animation applied only after the first user-triggered mode switch.
- Client-side filtered notes matching `searchQuery` against title/content/tags.
- Inline modal for creating a new group (`+ Thêm nhóm`) with name + 8 color dot picker.
- `NoteModal` for creating/editing notes in `board` mode; in `library` mode, clicking `+ thêm ghi chú` creates a new note via `POST /api/notes` (with default title `"Ghi chú mới"`) and focuses it in `NoteEditorPane`.
- Multi-select bulk handlers (`handleBulkPin`, `handleBulkMoveGroup`, `handleBulkDelete`) using `Promise.allSettled` so failed IDs remain selected with an error banner.

```tsx
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import { apiFetch } from "../../lib/api";
import type { NoteGroup, NoteItem, NoteViewMode } from "../../lib/types";
import { NoteModal, type NoteFormPayload } from "./NoteModal";
import { NotesBoardView } from "./NotesBoardView";
import { NotesHeader } from "./NotesHeader";
import { NotesLibraryView } from "./NotesLibraryView";
import {
  buildNoteTags,
  DEFAULT_NOTE_GROUPS,
  getNoteGroupKey,
  mapNoteError,
  NOTE_GROUP_COLORS,
  NOTE_VIEW_MODE_STORAGE_KEY,
  sortNotes,
  UNGROUPED_KEY,
} from "./noteUtils";

function loadInitialMode(): NoteViewMode {
  try {
    const saved = localStorage.getItem(NOTE_VIEW_MODE_STORAGE_KEY);
    if (saved === "board" || saved === "library") return saved;
  } catch {
    // ignore storage errors
  }
  return "board";
}

export function NotesView() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [groups, setGroups] = useState<NoteGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [mode, setMode] = useState<NoteViewMode>(loadInitialMode);
  const [animateMode, setAnimateMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedGroupKey, setSelectedGroupKey] = useState<string>("");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteItem | null>(null);
  const [modalDefaultGroup, setModalDefaultGroup] = useState<string | null>(null);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [addGroupOpen, setAddGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupColor, setNewGroupColor] = useState<string>(NOTE_GROUP_COLORS[0].key);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [addGroupError, setAddGroupError] = useState<string | null>(null);
  const { shouldRender: renderAddGroup, isExiting: addGroupExiting } = useAnimatedPresence(
    addGroupOpen,
    180
  );

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [notesRes, groupsRes] = await Promise.all([
        apiFetch<{ notes: NoteItem[] }>("/api/notes", { signal }),
        apiFetch<{ groups: NoteGroup[] }>("/api/note-groups", { signal }),
      ]);
      if (signal?.aborted) return;

      let resolvedGroups = groupsRes.groups;
      if (resolvedGroups.length === 0) {
        const seeded = await apiFetch<{ groups: NoteGroup[] }>("/api/note-groups/batch", {
          method: "POST",
          body: JSON.stringify({ groups: DEFAULT_NOTE_GROUPS }),
          signal,
        });
        if (signal?.aborted) return;
        resolvedGroups = seeded.groups;
      }

      setNotes(sortNotes(notesRes.notes));
      setGroups(resolvedGroups);
      setSelectedGroupKey((prev) => {
        if (prev && (prev === UNGROUPED_KEY || resolvedGroups.some((g) => g.name === prev))) {
          return prev;
        }
        return resolvedGroups[0]?.name ?? UNGROUPED_KEY;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(mapNoteError(err, "Không thể tải danh sách ghi chú."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  function handleChangeMode(next: NoteViewMode) {
    if (next === mode) return;
    setAnimateMode(true);
    setMode(next);
    setMultiSelect(false);
    setSelectedIds(new Set());
    try {
      localStorage.setItem(NOTE_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => {
      const hay = `${n.title} ${n.content} ${n.tags.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [notes, searchQuery]);

  async function handleCreateGroup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      setAddGroupError("Vui lòng nhập tên nhóm.");
      return;
    }
    setCreatingGroup(true);
    setAddGroupError(null);
    try {
      const res = await apiFetch<{ group: NoteGroup }>("/api/note-groups", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, color: newGroupColor }),
      });
      setGroups((prev) => [...prev, res.group]);
      setSelectedGroupKey(res.group.name);
      setNewGroupName("");
      setAddGroupOpen(false);
    } catch (err) {
      setAddGroupError(mapNoteError(err, "Không thể tạo nhóm mới."));
    } finally {
      setCreatingGroup(false);
    }
  }

  async function handleRenameGroup(groupId: string, oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const prevGroups = groups;
    const prevNotes = notes;
    setActionError(null);
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)));
    setNotes((prev) =>
      prev.map((n) =>
        n.tags[0] === oldName ? { ...n, tags: [trimmed, ...n.tags.slice(1)] } : n
      )
    );
    if (selectedGroupKey === oldName) setSelectedGroupKey(trimmed);

    try {
      const res = await apiFetch<{ group: NoteGroup }>(`/api/note-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setGroups(prevGroups);
      setNotes(prevNotes);
      if (selectedGroupKey === trimmed) setSelectedGroupKey(oldName);
      setActionError(mapNoteError(err, "Không thể đổi tên nhóm."));
    }
  }

  async function handleChangeGroupColor(groupId: string, color: string) {
    const prevGroups = groups;
    setActionError(null);
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, color } : g)));
    try {
      const res = await apiFetch<{ group: NoteGroup }>(`/api/note-groups/${groupId}`, {
        method: "PATCH",
        body: JSON.stringify({ color }),
      });
      setGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
    } catch (err) {
      setGroups(prevGroups);
      setActionError(mapNoteError(err, "Không thể đổi màu nhóm."));
    }
  }

  async function handleDeleteGroup(groupId: string, name: string) {
    const prevGroups = groups;
    const prevNotes = notes;
    const remaining = groups.filter((g) => g.id !== groupId);
    setActionError(null);
    setGroups(remaining);
    setNotes((prev) =>
      prev.map((n) => (n.tags.includes(name) ? { ...n, tags: n.tags.filter((t) => t !== name) } : n))
    );
    if (selectedGroupKey === name) {
      setSelectedGroupKey(remaining[0]?.name ?? UNGROUPED_KEY);
    }

    try {
      await apiFetch<void>(`/api/note-groups/${groupId}`, { method: "DELETE" });
    } catch (err) {
      setGroups(prevGroups);
      setNotes(prevNotes);
      setActionError(mapNoteError(err, "Không thể xóa nhóm."));
    }
  }

  async function handleReorderGroups(fromId: string, toIndex: number) {
    const fromIdx = groups.findIndex((g) => g.id === fromId);
    if (fromIdx === -1 || fromIdx === toIndex) return;
    const prevGroups = groups;
    const next = [...groups];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, moved);
    setGroups(next);
    try {
      const res = await apiFetch<{ groups: NoteGroup[] }>("/api/note-groups/reorder", {
        method: "PATCH",
        body: JSON.stringify({ ids: next.map((g) => g.id) }),
      });
      setGroups(res.groups);
    } catch (err) {
      setGroups(prevGroups);
      setActionError(mapNoteError(err, "Không thể lưu thứ tự nhóm."));
    }
  }

  function openCreateModal(groupName: string | null) {
    setEditingNote(null);
    setModalDefaultGroup(groupName);
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(note: NoteItem) {
    setEditingNote(note);
    setModalDefaultGroup(null);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleModalSave(payload: NoteFormPayload) {
    setModalSaving(true);
    setModalError(null);
    try {
      if (editingNote) {
        const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${editingNote.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setNotes((prev) =>
          sortNotes(prev.map((n) => (n.id === res.note.id ? res.note : n)))
        );
      } else {
        const res = await apiFetch<{ note: NoteItem }>("/api/notes", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotes((prev) => sortNotes([res.note, ...prev]));
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(mapNoteError(err, "Không thể lưu ghi chú."));
    } finally {
      setModalSaving(false);
    }
  }

  async function handleInlineCreate(groupName: string | null) {
    setActionError(null);
    try {
      const res = await apiFetch<{ note: NoteItem }>("/api/notes", {
        method: "POST",
        body: JSON.stringify({
          title: "Ghi chú mới",
          content: "",
          tags: groupName ? [groupName] : [],
          isPinned: false,
        }),
      });
      setNotes((prev) => sortNotes([res.note, ...prev]));
      setSelectedGroupKey(groupName ?? UNGROUPED_KEY);
      setSelectedNoteId(res.note.id);
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể tạo ghi chú mới."));
    }
  }

  async function handleInlineUpdate(noteId: string, payload: NoteFormPayload): Promise<boolean> {
    try {
      const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${noteId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setNotes((prev) =>
        sortNotes(prev.map((n) => (n.id === noteId ? res.note : n)))
      );
      return true;
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể lưu thay đổi ghi chú."));
      return false;
    }
  }

  async function handleDeleteNote(note: NoteItem) {
    setActionError(null);
    try {
      await apiFetch<void>(`/api/notes/${note.id}`, { method: "DELETE" });
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      if (selectedNoteId === note.id) setSelectedNoteId(null);
      if (editingNote?.id === note.id) setModalOpen(false);
    } catch (err) {
      setActionError(mapNoteError(err, "Không thể xóa ghi chú."));
    }
  }

  function handleToggleSelect(noteId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  }

  async function handleBulkPin(pin: boolean) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) =>
        apiFetch<{ note: NoteItem }>(`/api/notes/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ isPinned: pin }),
        })
      )
    );
    const updatedMap = new Map<string, NoteItem>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") updatedMap.set(ids[idx], r.value.note);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => sortNotes(prev.map((n) => updatedMap.get(n.id) ?? n)));
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể cập nhật ghim cho ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  async function handleBulkMoveGroup(groupName: string | null) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) => {
        const current = notes.find((n) => n.id === id);
        if (!current) return Promise.reject(new Error("Missing note"));
        const currentGroup = getNoteGroupKey(current, groups);
        const extra = currentGroup === UNGROUPED_KEY ? current.tags : current.tags.slice(1);
        const tags = buildNoteTags(groupName, extra);
        return apiFetch<{ note: NoteItem }>(`/api/notes/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ tags }),
        });
      })
    );
    const updatedMap = new Map<string, NoteItem>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") updatedMap.set(ids[idx], r.value.note);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => sortNotes(prev.map((n) => updatedMap.get(n.id) ?? n)));
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể chuyển nhóm cho ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  async function handleBulkDelete() {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    setActionError(null);
    const results = await Promise.allSettled(
      ids.map((id) => apiFetch<void>(`/api/notes/${id}`, { method: "DELETE" }))
    );
    const deletedIds = new Set<string>();
    const failedIds = new Set<string>();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") deletedIds.add(ids[idx]);
      else failedIds.add(ids[idx]);
    });
    setNotes((prev) => prev.filter((n) => !deletedIds.has(n.id)));
    if (selectedNoteId && deletedIds.has(selectedNoteId)) setSelectedNoteId(null);
    setSelectedIds(failedIds);
    if (failedIds.size > 0) {
      setActionError(`Không thể xóa ${failedIds.size} ghi chú.`);
    } else {
      setMultiSelect(false);
    }
    setBulkBusy(false);
  }

  return (
    <div className="space-y-4">
      <NotesHeader
        mode={mode}
        multiSelect={multiSelect}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        onToggleMultiSelect={() => {
          setMultiSelect((prev) => !prev);
          setSelectedIds(new Set());
        }}
        onChangeMode={handleChangeMode}
        onOpenAddGroup={() => {
          setNewGroupName("");
          setAddGroupError(null);
          setAddGroupOpen(true);
        }}
        onOpenAddNote={() => openCreateModal(groups[0]?.name ?? null)}
      />

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/85 px-4 py-2 text-xs font-medium text-rose-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-full p-0.5 hover:bg-rose-100/80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass-surface flex items-center justify-center gap-2 rounded-[28px] py-16 text-sm text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Đang tải ghi chú…</span>
        </div>
      ) : error ? (
        <div className="glass-surface rounded-[28px] p-8 text-center">
          <p className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="glass-btn-primary mt-3 rounded-full px-4 py-2 text-xs font-semibold"
          >
            Thử lại
          </button>
        </div>
      ) : mode === "board" ? (
        <div key="mode-board" className={animateMode ? "tab-enter" : undefined}>
          <NotesBoardView
            groups={groups}
            notes={filteredNotes}
            multiSelect={multiSelect}
            selectedIds={selectedIds}
            bulkBusy={bulkBusy}
            onToggleSelect={handleToggleSelect}
            onClearSelection={() => {
              setSelectedIds(new Set());
              setMultiSelect(false);
            }}
            onBulkPin={(pin) => void handleBulkPin(pin)}
            onBulkMoveGroup={(name) => void handleBulkMoveGroup(name)}
            onBulkDelete={() => void handleBulkDelete()}
            onCreateNoteInGroup={openCreateModal}
            onEditNote={openEditModal}
            onRenameGroup={(id, oldName, next) => void handleRenameGroup(id, oldName, next)}
            onChangeGroupColor={(id, color) => void handleChangeGroupColor(id, color)}
            onDeleteGroup={(id, name) => void handleDeleteGroup(id, name)}
          />
        </div>
      ) : (
        <div key="mode-library" className={animateMode ? "tab-enter" : undefined}>
          <NotesLibraryView
            groups={groups}
            notes={filteredNotes}
            selectedGroupKey={selectedGroupKey}
            selectedNoteId={selectedNoteId}
            onSelectGroup={setSelectedGroupKey}
            onSelectNote={setSelectedNoteId}
            onOpenAddGroup={() => {
              setNewGroupName("");
              setAddGroupError(null);
              setAddGroupOpen(true);
            }}
            onRenameGroup={(id, oldName, next) => void handleRenameGroup(id, oldName, next)}
            onChangeGroupColor={(id, color) => void handleChangeGroupColor(id, color)}
            onDeleteGroup={(id, name) => void handleDeleteGroup(id, name)}
            onReorderGroups={(fromId, toIdx) => void handleReorderGroups(fromId, toIdx)}
            onCreateNoteInGroup={(name) => void handleInlineCreate(name)}
            onUpdateNote={handleInlineUpdate}
            onDeleteNote={handleDeleteNote}
          />
        </div>
      )}

      {/* Note create/edit modal (board mode) */}
      <NoteModal
        open={modalOpen}
        initialNote={editingNote}
        defaultGroupName={modalDefaultGroup}
        groups={groups}
        saving={modalSaving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleModalSave}
        onDelete={handleDeleteNote}
      />

      {/* Add group modal */}
      {renderAddGroup && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
            addGroupExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
          }`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !creatingGroup) setAddGroupOpen(false);
          }}
        >
          <form
            onSubmit={(e) => void handleCreateGroup(e)}
            className={`glass-popover w-full max-w-sm space-y-4 rounded-[28px] p-5 ${
              addGroupExiting ? "animate-drop-out" : "animate-rise-in"
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Thêm nhóm ghi chú</h2>
              <button
                type="button"
                onClick={() => setAddGroupOpen(false)}
                disabled={creatingGroup}
                aria-label="Đóng"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              autoFocus
              type="text"
              maxLength={40}
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Tên nhóm (vd: Ý tưởng, Học tập...)"
              className="glass-control w-full rounded-2xl px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />

            <div>
              <p className="mb-2 text-xs font-medium text-slate-600">Màu chấm tròn</p>
              <div className="flex flex-wrap gap-2">
                {NOTE_GROUP_COLORS.map((c) => {
                  const active = newGroupColor === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      title={c.label}
                      aria-label={`Màu ${c.label}`}
                      onClick={() => setNewGroupColor(c.key)}
                      className={`h-6 w-6 rounded-full ${c.key} transition-all duration-150 hover:scale-110 hover:shadow-sm ${
                        active ? "ring-2 ring-slate-900 ring-offset-2" : ""
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {addGroupError && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {addGroupError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={creatingGroup}
                onClick={() => setAddGroupOpen(false)}
                className="glass-control rounded-full px-4 py-1.5 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creatingGroup}
                className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                {creatingGroup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Tạo nhóm</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Run full backend tests and frontend production build**

Run: `npm --prefix src/backend test && npm --prefix src/frontend run build`
Expected: Both PASS cleanly.

- [ ] **Step 3: Commit**

```bash
git add src/frontend/src/features/notes/NotesView.tsx
git commit -m "feat(notes): wire Quick Note board and library views with note groups"
```
