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

interface MockItem {
  id: string;
  user_id: unknown;
  title: string;
  body: string;
  created_at: Date;
  updated_at: Date;
}

interface MockNote {
  item_id: string;
  user_id: unknown;
  tags: string[];
  is_pinned: boolean;
  created_at: Date;
  updated_at: Date;
}

interface MockPlan {
  id: string;
  item_id: string;
  user_id: unknown;
  kind: "task" | "event";
  priority: number;
  status: "todo" | "in_progress" | "done";
  all_day: boolean;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
  tags: string[];
  created_at: Date;
  updated_at: Date;
}

function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value : new Date(String(value));
}

function createSharedDb() {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const items: MockItem[] = [];
  const notes: MockNote[] = [];
  const plans: MockPlan[] = [];
  let itemSeq = 0;
  let planSeq = 0;

  const db: DbClient = {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();

      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("insert into items")) {
        itemSeq += 1;
        const now = new Date();
        const row: MockItem = {
          id: `10000000-0000-0000-0000-${String(itemSeq).padStart(12, "0")}`,
          user_id: params[0],
          title: String(params[1]),
          body: String(params[2]),
          created_at: now,
          updated_at: now,
        };
        items.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }

      if (sql.includes("from items where id = $1 and user_id = $2")) {
        const found = items.filter((i) => i.id === params[0] && i.user_id === params[1]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("update items set title = coalesce")) {
        const item = items.find((i) => i.id === params[2] && i.user_id === params[3]);
        if (!item) return { rows: [] as T[], rowCount: 0 };
        if (params[0] !== null && params[0] !== undefined) item.title = String(params[0]);
        if (params[1] !== null && params[1] !== undefined) item.body = String(params[1]);
        item.updated_at = new Date();
        return { rows: [item] as T[], rowCount: 1 };
      }

      if (sql.startsWith("update items set title = $1")) {
        const item = items.find((i) => i.id === params[2] && i.user_id === params[3]);
        if (!item) return { rows: [] as T[], rowCount: 0 };
        item.title = String(params[0]);
        item.body = String(params[1]);
        item.updated_at = new Date();
        return { rows: [item] as T[], rowCount: 1 };
      }

      if (sql.startsWith("delete from items where id = $1")) {
        const itemId = String(params[0]);
        const hasNote = notes.some((n) => n.item_id === itemId);
        const hasPlan = plans.some((p) => p.item_id === itemId);
        const checkNotes = sql.includes("from notes where item_id = $1");
        const checkPlans = sql.includes("from plans where item_id = $1");
        if ((checkNotes && hasNote) || (checkPlans && hasPlan)) {
          return { rows: [] as T[], rowCount: 0 };
        }
        const idx = items.findIndex((i) => i.id === itemId);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        items.splice(idx, 1);
        return { rows: [{ id: itemId }] as T[], rowCount: 1 };
      }

      if (sql.startsWith("insert into notes")) {
        const now = new Date();
        const row: MockNote = {
          item_id: String(params[0]),
          user_id: params[1],
          tags: (params[2] as string[]) ?? [],
          is_pinned: Boolean(params[3]),
          created_at: now,
          updated_at: now,
        };
        notes.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }

      if (sql.includes("from notes n join items i on i.id = n.item_id where n.item_id = $1 and n.user_id = $2")) {
        const note = notes.find((n) => n.item_id === params[0] && n.user_id === params[1]);
        if (!note) return { rows: [] as T[], rowCount: 0 };
        const item = items.find((i) => i.id === note.item_id);
        if (!item) return { rows: [] as T[], rowCount: 0 };
        return {
          rows: [
            {
              item_id: note.item_id,
              tags: note.tags,
              is_pinned: note.is_pinned,
              title: item.title,
              body: item.body,
              created_at: item.created_at,
              updated_at: item.updated_at,
            },
          ] as T[],
          rowCount: 1,
        };
      }

      if (sql.includes("from notes n join items i on i.id = n.item_id where n.user_id = $1")) {
        let rows = notes
          .filter((n) => n.user_id === params[0])
          .map((n) => {
            const item = items.find((i) => i.id === n.item_id)!;
            return {
              item_id: n.item_id,
              tags: n.tags,
              is_pinned: n.is_pinned,
              title: item.title,
              body: item.body,
              created_at: item.created_at,
              updated_at: item.updated_at,
            };
          });
        let paramIdx = 1;
        if (sql.includes("ilike")) {
          const pattern = String(params[paramIdx++]).slice(1, -1).toLowerCase();
          rows = rows.filter(
            (r) =>
              r.title.toLowerCase().includes(pattern) || r.body.toLowerCase().includes(pattern)
          );
        }
        if (sql.includes("= any(n.tags)")) {
          const tag = String(params[paramIdx++]);
          rows = rows.filter((r) => r.tags.includes(tag));
        }
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("update notes set")) {
        const note = notes.find((n) => n.item_id === params[2] && n.user_id === params[3]);
        if (!note) return { rows: [] as T[], rowCount: 0 };
        if (params[0] !== null && params[0] !== undefined) note.tags = params[0] as string[];
        if (params[1] !== null && params[1] !== undefined) note.is_pinned = Boolean(params[1]);
        note.updated_at = new Date();
        return { rows: [note] as T[], rowCount: 1 };
      }

      if (sql.startsWith("delete from notes where item_id = $1 and user_id = $2")) {
        const idx = notes.findIndex((n) => n.item_id === params[0] && n.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        const [removed] = notes.splice(idx, 1);
        return { rows: [{ item_id: removed.item_id }] as T[], rowCount: 1 };
      }

      if (sql.startsWith("insert into plans")) {
        planSeq += 1;
        const now = new Date();
        const row: MockPlan = {
          id: `30000000-0000-0000-0000-${String(planSeq).padStart(12, "0")}`,
          user_id: params[0],
          item_id: String(params[1]),
          kind: params[2] as "task" | "event",
          priority: Number(params[3]),
          status: params[4] as "todo" | "in_progress" | "done",
          all_day: Boolean(params[5]),
          start_at: toDateOrNull(params[6]),
          end_at: toDateOrNull(params[7]),
          due_at: toDateOrNull(params[8]),
          tags: (params[9] as string[]) ?? [],
          created_at: now,
          updated_at: now,
        };
        plans.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }

      if (sql.includes("from plans p join items i on i.id = p.item_id where p.id = $1 and p.user_id = $2")) {
        const plan = plans.find((p) => p.id === params[0] && p.user_id === params[1]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        const item = items.find((i) => i.id === plan.item_id);
        if (!item) return { rows: [] as T[], rowCount: 0 };
        return {
          rows: [
            {
              ...plan,
              title: item.title,
              body: item.body,
              updated_at: item.updated_at,
            },
          ] as T[],
          rowCount: 1,
        };
      }

      if (sql.includes("from plans p join items i on i.id = p.item_id where p.user_id = $1")) {
        let rows = plans
          .filter((p) => p.user_id === params[0])
          .map((p) => {
            const item = items.find((i) => i.id === p.item_id)!;
            return {
              ...p,
              title: item.title,
              body: item.body,
              updated_at: item.updated_at,
            };
          });

        const itemMatch = sql.match(/p\.item_id = \$(\d+)/);
        if (itemMatch) {
          const itemId = String(params[Number(itemMatch[1]) - 1]);
          rows = rows.filter((r) => r.item_id === itemId);
        }

        if (sql.includes("(p.kind = 'event' or p.due_at is not null)")) {
          rows = rows.filter((r) => r.kind === "event" || r.due_at !== null);
        }

        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("update plans set")) {
        const plan = plans.find((p) => p.id === params[8] && p.user_id === params[9]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        plan.kind = params[0] as "task" | "event";
        plan.priority = Number(params[1]);
        plan.status = params[2] as "todo" | "in_progress" | "done";
        plan.all_day = Boolean(params[3]);
        plan.start_at = toDateOrNull(params[4]);
        plan.end_at = toDateOrNull(params[5]);
        plan.due_at = toDateOrNull(params[6]);
        plan.tags = (params[7] as string[]) ?? [];
        plan.updated_at = new Date();
        return { rows: [plan] as T[], rowCount: 1 };
      }

      if (sql.startsWith("delete from plans where id = $1 and user_id = $2")) {
        const idx = plans.findIndex((p) => p.id === params[0] && p.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        const [removed] = plans.splice(idx, 1);
        return { rows: [{ item_id: removed.item_id }] as T[], rowCount: 1 };
      }

      throw new Error(`Unhandled query: ${sql}`);
    },
  };

  return { db, items, notes, plans };
}

describe("shared items across notes and plans", () => {
  it("propagates edits bidirectionally, keeps shared item until last ref is deleted, and isolates users", async () => {
    const { db, items, notes, plans } = createSharedDb();
    const app = await buildApp({ db, env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    // 1. Create a note -> link 2 plans (backlog + today) with the same itemId
    const noteRes = await app.inject({
      method: "POST",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Initial Title", content: "Initial Body", tags: ["spec"] },
    });
    expect(noteRes.statusCode).toBe(201);
    const createdNote = noteRes.json().note;
    const itemId: string = createdNote.itemId;
    expect(createdNote.id).toBe(itemId);
    expect(items).toHaveLength(1);

    const backlogPlanRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Ignored title when linked",
        dueAt: null,
        itemId,
      },
    });
    expect(backlogPlanRes.statusCode).toBe(201);
    const backlogPlanId: string = backlogPlanRes.json().plan.id;
    expect(backlogPlanRes.json().plan.itemId).toBe(itemId);
    expect(backlogPlanRes.json().plan.title).toBe("Initial Title");
    expect(backlogPlanRes.json().plan.description).toBe("Initial Body");

    const todayPlanRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Ignored title too",
        dueAt: "2027-01-01T09:00:00.000Z",
        itemId,
      },
    });
    expect(todayPlanRes.statusCode).toBe(201);
    const todayPlanId: string = todayPlanRes.json().plan.id;
    expect(todayPlanRes.json().plan.itemId).toBe(itemId);
    expect(items).toHaveLength(1);

    // 6. Cross-user POST /api/plans with another user's itemId returns 404
    const crossUserRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenB}` },
      payload: {
        kind: "task",
        title: "Steal item",
        dueAt: null,
        itemId,
      },
    });
    expect(crossUserRes.statusCode).toBe(404);

    // PATCH /api/notes/:id -> both plans immediately return updated title & description
    const patchNoteRes = await app.inject({
      method: "PATCH",
      url: `/api/notes/${itemId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Edited From Note", content: "Body From Note" },
    });
    expect(patchNoteRes.statusCode).toBe(200);

    const plansAfterNoteEdit = await app.inject({
      method: "GET",
      url: `/api/plans?itemId=${itemId}&includeUnscheduled=true`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(plansAfterNoteEdit.statusCode).toBe(200);
    expect(plansAfterNoteEdit.json().plans).toHaveLength(2);
    for (const p of plansAfterNoteEdit.json().plans) {
      expect(p.title).toBe("Edited From Note");
      expect(p.description).toBe("Body From Note");
    }

    // 2. PATCH /api/plans/:id -> note and sibling plan immediately reflect updated title & content/description
    const patchPlanRes = await app.inject({
      method: "PATCH",
      url: `/api/plans/${todayPlanId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Edited From Plan", description: "Body From Plan" },
    });
    expect(patchPlanRes.statusCode).toBe(200);

    const notesAfterPlanEdit = await app.inject({
      method: "GET",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(notesAfterPlanEdit.json().notes).toHaveLength(1);
    expect(notesAfterPlanEdit.json().notes[0].title).toBe("Edited From Plan");
    expect(notesAfterPlanEdit.json().notes[0].content).toBe("Body From Plan");

    const plansAfterPlanEdit = await app.inject({
      method: "GET",
      url: `/api/plans?noteId=${itemId}&includeUnscheduled=true`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(plansAfterPlanEdit.json().plans).toHaveLength(2);
    for (const p of plansAfterPlanEdit.json().plans) {
      expect(p.title).toBe("Edited From Plan");
      expect(p.description).toBe("Body From Plan");
    }

    // 3. DELETE /api/plans/:id for 1 plan leaves note & sibling plan intact and keeps items row
    const delBacklogRes = await app.inject({
      method: "DELETE",
      url: `/api/plans/${backlogPlanId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delBacklogRes.statusCode).toBe(204);
    expect(plans).toHaveLength(1);
    expect(notes).toHaveLength(1);
    expect(items).toHaveLength(1);

    // 4. DELETE /api/notes/:id while a plan still exists keeps the plan & items row intact
    const delNoteRes = await app.inject({
      method: "DELETE",
      url: `/api/notes/${itemId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delNoteRes.statusCode).toBe(204);
    expect(notes).toHaveLength(0);
    expect(plans).toHaveLength(1);
    expect(items).toHaveLength(1);

    // 5. DELETE /api/plans/:id for the last remaining plan cleans up orphaned items row
    const delLastPlanRes = await app.inject({
      method: "DELETE",
      url: `/api/plans/${todayPlanId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delLastPlanRes.statusCode).toBe(204);
    expect(plans).toHaveLength(0);
    expect(notes).toHaveLength(0);
    expect(items).toHaveLength(0);

    await app.close();
  });
});
