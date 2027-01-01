import { describe, expect, it, vi } from "vitest";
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
  recurrence: Record<string, unknown> | null;
  excluded_dates: string[];
  series_id: string | null;
  original_date_key: string | null;
  created_at: Date;
  updated_at: Date;
}

function parseJsonOrNull(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return JSON.parse(value) as Record<string, unknown>;
  return value as Record<string, unknown>;
}

function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value : new Date(String(value));
}

function createDb(): DbClient {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const items: MockItem[] = [];
  const plans: MockPlan[] = [];
  let itemSeq = 0;
  let planSeq = 0;

  return {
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
        const hasPlan = plans.some((p) => p.item_id === itemId);
        if (hasPlan) return { rows: [] as T[], rowCount: 0 };
        const idx = items.findIndex((i) => i.id === itemId);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        items.splice(idx, 1);
        return { rows: [{ id: itemId }] as T[], rowCount: 1 };
      }
      if (sql.startsWith("insert into plans")) {
        planSeq += 1;
        const now = new Date();
        const isOverride = sql.includes("null, '{}', $11, $12");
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
          recurrence: isOverride ? null : parseJsonOrNull(params[10]),
          excluded_dates: [],
          series_id: isOverride ? String(params[10]) : null,
          original_date_key: isOverride ? String(params[11]) : null,
          created_at: now,
          updated_at: now,
        };
        plans.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (
        sql.includes(
          "from plans p join items i on i.id = p.item_id where p.user_id = $1 and p.series_id = $2 and p.original_date_key = $3"
        )
      ) {
        const plan = plans.find(
          (p) =>
            p.user_id === params[0] &&
            p.series_id === params[1] &&
            p.original_date_key === params[2]
        );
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

        const kindMatch = sql.match(/p\.kind = \$(\d+)/);
        if (kindMatch) {
          const kind = String(params[Number(kindMatch[1]) - 1]);
          rows = rows.filter((p) => p.kind === kind);
        }

        const priorityMatch = sql.match(/p\.priority = any\(\$(\d+)::smallint\[\]\)/);
        if (priorityMatch) {
          const list = params[Number(priorityMatch[1]) - 1] as number[];
          rows = rows.filter((p) => list.includes(p.priority));
        }

        if (sql.includes("p.status in ('todo', 'in_progress')")) {
          rows = rows.filter((p) => p.status === "todo" || p.status === "in_progress");
        } else {
          const statusMatch = sql.match(/p\.status = \$(\d+)/);
          if (statusMatch) {
            const status = String(params[Number(statusMatch[1]) - 1]);
            rows = rows.filter((p) => p.status === status);
          }
        }

        const tagMatch = sql.match(/\$(\d+) = any\(p\.tags\)/);
        if (tagMatch) {
          const tag = String(params[Number(tagMatch[1]) - 1]);
          rows = rows.filter((p) => p.tags.includes(tag));
        }

        const itemMatch = sql.match(/p\.item_id = \$(\d+)/);
        if (itemMatch) {
          const itemId = String(params[Number(itemMatch[1]) - 1]);
          rows = rows.filter((p) => p.item_id === itemId);
        }

        const qMatch = sql.match(/i\.title ilike \$(\d+)/);
        if (qMatch) {
          const pattern = String(params[Number(qMatch[1]) - 1]).slice(1, -1).toLowerCase();
          rows = rows.filter(
            (p) =>
              p.title.toLowerCase().includes(pattern) ||
              p.body.toLowerCase().includes(pattern)
          );
        }

        const bothRangeMatch = sql.match(
          /p\.kind = 'event' and p\.start_at <= \$(\d+) and coalesce\(p\.end_at, p\.start_at\) >= \$(\d+)/
        );
        const fromOnlyMatch =
          !bothRangeMatch &&
          sql.match(/p\.kind = 'event' and coalesce\(p\.end_at, p\.start_at\) >= \$(\d+)/);
        const toOnlyMatch =
          !bothRangeMatch && sql.match(/p\.kind = 'event' and p\.start_at <= \$(\d+)/);
        const includeOverdue = sql.includes(
          "p.status <> 'done' and p.due_at is not null and p.due_at <"
        );
        const includeUnscheduled = sql.includes("p.kind = 'task' and p.due_at is null");

        if (bothRangeMatch) {
          const toMs = Date.parse(String(params[Number(bothRangeMatch[1]) - 1]));
          const fromMs = Date.parse(String(params[Number(bothRangeMatch[2]) - 1]));
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              const s = p.start_at.getTime();
              const e = (p.end_at ?? p.start_at).getTime();
              return s <= toMs && e >= fromMs;
            }
            if (p.kind === "task") {
              if (p.due_at) {
                const d = p.due_at.getTime();
                if (d >= fromMs && d <= toMs) return true;
                if (includeOverdue && p.status !== "done" && d < fromMs) return true;
                return false;
              }
              return includeUnscheduled;
            }
            return false;
          });
        } else if (fromOnlyMatch) {
          const fromMs = Date.parse(String(params[Number(fromOnlyMatch[1]) - 1]));
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              return (p.end_at ?? p.start_at).getTime() >= fromMs;
            }
            if (p.kind === "task") {
              if (p.due_at) {
                const d = p.due_at.getTime();
                if (d >= fromMs) return true;
                if (includeOverdue && p.status !== "done" && d < fromMs) return true;
                return false;
              }
              return includeUnscheduled;
            }
            return false;
          });
        } else if (toOnlyMatch) {
          const toMs = Date.parse(String(params[Number(toOnlyMatch[1]) - 1]));
          const nowMs = Date.now();
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              return p.start_at.getTime() <= toMs;
            }
            if (p.kind === "task") {
              if (p.due_at) {
                const d = p.due_at.getTime();
                if (d <= toMs) return true;
                if (includeOverdue && p.status !== "done" && d < nowMs) return true;
                return false;
              }
              return includeUnscheduled;
            }
            return false;
          });
        } else if (sql.includes("(p.kind = 'event' or p.due_at is not null)")) {
          rows = rows.filter((p) => p.kind === "event" || p.due_at !== null);
        }

        rows = rows.sort((a, b) => {
          const doneDiff = Number(a.status === "done") - Number(b.status === "done");
          if (doneDiff !== 0) return doneDiff;
          if (a.priority !== b.priority) return a.priority - b.priority;
          const ta = a.due_at ?? a.start_at;
          const tb = b.due_at ?? b.start_at;
          if (ta && tb) return ta.getTime() - tb.getTime();
          if (ta) return -1;
          if (tb) return 1;
          return b.created_at.getTime() - a.created_at.getTime();
        });
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("update plans set recurrence = $1::jsonb, excluded_dates = $2")) {
        const plan = plans.find((p) => p.id === params[2] && p.user_id === params[3]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        plan.recurrence = parseJsonOrNull(params[0]);
        plan.excluded_dates = (params[1] as string[]) ?? [];
        plan.updated_at = new Date();
        return { rows: [plan] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update plans set excluded_dates = array_append")) {
        const dateKey = String(params[0]);
        const plan = plans.find((p) => p.id === params[1] && p.user_id === params[2]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        if (!plan.excluded_dates.includes(dateKey)) {
          plan.excluded_dates.push(dateKey);
          plan.updated_at = new Date();
        }
        return { rows: [plan] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update plans set")) {
        const plan = plans.find((p) => p.id === params[9] && p.user_id === params[10]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        plan.kind = params[0] as "task" | "event";
        plan.priority = Number(params[1]);
        plan.status = params[2] as "todo" | "in_progress" | "done";
        plan.all_day = Boolean(params[3]);
        plan.start_at = toDateOrNull(params[4]);
        plan.end_at = toDateOrNull(params[5]);
        plan.due_at = toDateOrNull(params[6]);
        plan.tags = (params[7] as string[]) ?? [];
        plan.recurrence = parseJsonOrNull(params[8]);
        plan.updated_at = new Date();
        return { rows: [plan] as T[], rowCount: 1 };
      }
      if (sql.startsWith("select item_id from plans where user_id = $1 and series_id = $2")) {
        const matched = plans
          .filter((p) => p.user_id === params[0] && p.series_id === params[1])
          .map((p) => ({ item_id: p.item_id }));
        return { rows: matched as T[], rowCount: matched.length };
      }
      if (
        sql.startsWith(
          "delete from plans where user_id = $1 and series_id = $2 and original_date_key = $3"
        )
      ) {
        const removed: Array<{ item_id: string }> = [];
        for (let i = plans.length - 1; i >= 0; i -= 1) {
          const p = plans[i];
          if (
            p.user_id === params[0] &&
            p.series_id === params[1] &&
            p.original_date_key === params[2]
          ) {
            removed.push({ item_id: p.item_id });
            plans.splice(i, 1);
          }
        }
        return { rows: removed as T[], rowCount: removed.length };
      }
      if (
        sql.startsWith(
          "delete from plans where user_id = $1 and series_id = $2 and original_date_key >= $3"
        )
      ) {
        const removed: Array<{ item_id: string }> = [];
        for (let i = plans.length - 1; i >= 0; i -= 1) {
          const p = plans[i];
          if (
            p.user_id === params[0] &&
            p.series_id === params[1] &&
            p.original_date_key !== null &&
            p.original_date_key >= String(params[2])
          ) {
            removed.push({ item_id: p.item_id });
            plans.splice(i, 1);
          }
        }
        return { rows: removed as T[], rowCount: removed.length };
      }
      if (sql.startsWith("delete from plans where id = $1 and user_id = $2")) {
        const idx = plans.findIndex((p) => p.id === params[0] && p.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        const [removed] = plans.splice(idx, 1);
        // Simulate ON DELETE CASCADE for child overrides
        for (let i = plans.length - 1; i >= 0; i -= 1) {
          if (plans[i].series_id === removed.id) {
            plans.splice(i, 1);
          }
        }
        return { rows: [{ item_id: removed.item_id }] as T[], rowCount: 1 };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

describe("plans routes", () => {
  it("validates event startAt, millisecond-accurate endAt >= startAt on POST/PATCH, and tags normalization", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const missingStart = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { kind: "event", title: "Meeting" },
    });
    expect(missingStart.statusCode).toBe(400);

    const reversedRange = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Meeting",
        startAt: "2026-12-31T10:00:00.000Z",
        endAt: "2026-12-31T09:00:00.000Z",
      },
    });
    expect(reversedRange.statusCode).toBe(400);

    const validEvent = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Workshop",
        startAt: "2026-12-31T10:00:00.500Z",
        endAt: "2026-12-31T11:00:00.000Z",
        tags: [" work ", "", "  "],
      },
    });
    expect(validEvent.statusCode).toBe(201);
    expect(validEvent.json().plan.tags).toEqual(["work"]);
    expect(validEvent.json().plan.startAt).toBe("2026-12-31T10:00:00.500Z");
    const eventId = validEvent.json().plan.id;

    const clearStartOnPatch = await app.inject({
      method: "PATCH",
      url: `/api/plans/${eventId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { startAt: null },
    });
    expect(clearStartOnPatch.statusCode).toBe(400);

    const sameSecondBeforeStart = await app.inject({
      method: "PATCH",
      url: `/api/plans/${eventId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { endAt: "2026-12-31T10:00:00.200Z" },
    });
    expect(sameSecondBeforeStart.statusCode).toBe(400);

    await app.close();
  });

  it("supports CRUD, partial PATCH preserving fields, sorting, and user isolation", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    const taskLow = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { kind: "task", title: "Low", priority: 4, dueAt: "2026-12-31T08:00:00.000Z" },
    });
    expect(taskLow.statusCode).toBe(201);

    const taskUrgent = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Urgent",
        priority: 1,
        allDay: true,
        dueAt: "2026-12-31T12:00:00.000Z",
        tags: [" work ", "", "  "],
      },
    });
    expect(taskUrgent.statusCode).toBe(201);
    expect(taskUrgent.json().plan.tags).toEqual(["work"]);
    const urgentId = taskUrgent.json().plan.id;

    const eventRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Standup",
        priority: 2,
        startAt: "2026-12-31T09:00:00.000Z",
        endAt: "2026-12-31T09:30:00.000Z",
      },
    });
    expect(eventRes.statusCode).toBe(201);

    const listA = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Urgent",
      "Standup",
      "Low",
    ]);

    const listB = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(listB.json().plans).toEqual([]);

    const patchB = await app.inject({
      method: "PATCH",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { status: "done" },
    });
    expect(patchB.statusCode).toBe(404);

    const patchA = await app.inject({
      method: "PATCH",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { status: "done" },
    });
    expect(patchA.statusCode).toBe(200);
    expect(patchA.json().plan).toMatchObject({
      status: "done",
      priority: 1,
      allDay: true,
      dueAt: "2026-12-31T12:00:00.000Z",
      tags: ["work"],
    });

    const sortedAfterDone = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(sortedAfterDone.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Standup",
      "Low",
      "Urgent",
    ]);

    const delB = await app.inject({
      method: "DELETE",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delB.statusCode).toBe(404);

    const delA = await app.inject({
      method: "DELETE",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delA.statusCode).toBe(204);

    await app.close();
  });

  it("filters by from/to range, includeOverdue, includeUnscheduled, priority, kind, status=active, tag, and q", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T12:00:00.000Z"));
    try {
      const app = await buildApp({ db: createDb(), env });
      const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const createItem = (payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: "/api/plans",
        headers: { authorization: `Bearer ${tokenA}` },
        payload,
      });

    await createItem({
      kind: "task",
      title: "Overdue Open",
      description: "Fix budget report",
      priority: 1,
      status: "todo",
      dueAt: "2026-12-20T09:00:00.000Z",
      tags: ["finance"],
    });
    await createItem({
      kind: "task",
      title: "Overdue Done",
      priority: 1,
      status: "done",
      dueAt: "2026-12-20T09:00:00.000Z",
      tags: ["finance"],
    });
    await createItem({
      kind: "task",
      title: "In Range P2",
      priority: 2,
      status: "in_progress",
      dueAt: "2026-12-26T10:00:00.000Z",
      tags: ["work"],
    });
    await createItem({
      kind: "task",
      title: "Out Of Range Future",
      priority: 1,
      dueAt: "2027-01-10T10:00:00.000Z",
    });
    await createItem({
      kind: "task",
      title: "Unscheduled P3",
      priority: 3,
      dueAt: null,
    });
    await createItem({
      kind: "event",
      title: "Multi-day Overlap Event",
      description: "Year-end sprint planning",
      priority: 2,
      startAt: "2026-12-23T08:00:00.000Z",
      endAt: "2026-12-27T18:00:00.000Z",
      tags: ["work"],
    });

    const defaultList = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(defaultList.statusCode).toBe(200);
    expect(defaultList.json().plans.map((p: { title: string }) => p.title)).not.toContain(
      "Unscheduled P3"
    );

    const withUnscheduled = await app.inject({
      method: "GET",
      url: "/api/plans?includeUnscheduled=true",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(withUnscheduled.statusCode).toBe(200);
    expect(withUnscheduled.json().plans.map((p: { title: string }) => p.title)).toContain(
      "Unscheduled P3"
    );

    const from = encodeURIComponent("2026-12-25T00:00:00.000Z");
    const to = encodeURIComponent("2026-12-31T23:59:59.000Z");

    const rangeOnly = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(rangeOnly.statusCode).toBe(200);
    expect(rangeOnly.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Multi-day Overlap Event",
      "In Range P2",
    ]);

    const rangeWithOverdueAndUnscheduled = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}&includeOverdue=true&includeUnscheduled=true`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(rangeWithOverdueAndUnscheduled.statusCode).toBe(200);
    expect(
      rangeWithOverdueAndUnscheduled.json().plans.map((p: { title: string }) => p.title)
    ).toEqual([
      "Overdue Open",
      "Multi-day Overlap Event",
      "In Range P2",
      "Unscheduled P3",
    ]);

    const priorityFiltered = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}&includeOverdue=true&includeUnscheduled=true&priority=1,2`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(priorityFiltered.statusCode).toBe(200);
    expect(priorityFiltered.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Overdue Open",
      "Multi-day Overlap Event",
      "In Range P2",
    ]);

    const toOnlyWithoutOverdue = await app.inject({
      method: "GET",
      url: `/api/plans?to=${encodeURIComponent("2026-12-21T00:00:00.000Z")}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(toOnlyWithoutOverdue.statusCode).toBe(200);
    expect(toOnlyWithoutOverdue.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Overdue Open",
      "Overdue Done",
    ]);

    const toOnlyWithOverdue = await app.inject({
      method: "GET",
      url: `/api/plans?to=${encodeURIComponent("2026-12-21T00:00:00.000Z")}&includeOverdue=true`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(toOnlyWithOverdue.statusCode).toBe(200);
    expect(toOnlyWithOverdue.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Overdue Open",
      "In Range P2",
      "Overdue Done",
    ]);

    const kindFilter = await app.inject({
      method: "GET",
      url: "/api/plans?kind=event",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(kindFilter.statusCode).toBe(200);
    expect(kindFilter.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Multi-day Overlap Event",
    ]);

    const activeStatusFilter = await app.inject({
      method: "GET",
      url: "/api/plans?status=active&tag=finance",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(activeStatusFilter.statusCode).toBe(200);
    expect(activeStatusFilter.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Overdue Open",
    ]);

    const searchFilter = await app.inject({
      method: "GET",
      url: "/api/plans?q=sprint&tag=work",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(searchFilter.statusCode).toBe(200);
    expect(searchFilter.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Multi-day Overlap Event",
    ]);

      await app.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects invalid priority query, invalid range query, and invalid UUID", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const badPriority = await app.inject({
      method: "GET",
      url: "/api/plans?priority=9",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badPriority.statusCode).toBe(400);

    const badPriorityList = await app.inject({
      method: "GET",
      url: "/api/plans?priority=1,5",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badPriorityList.statusCode).toBe(400);

    const badFromDate = await app.inject({
      method: "GET",
      url: "/api/plans?from=not-a-date",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badFromDate.statusCode).toBe(400);

    const badId = await app.inject({
      method: "DELETE",
      url: "/api/plans/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badId.statusCode).toBe(400);

    const badPatchId = await app.inject({
      method: "PATCH",
      url: "/api/plans/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { status: "done" },
    });
    expect(badPatchId.statusCode).toBe(400);

    await app.close();
  });

  it("supports creating recurring events/tasks and rejects recurrence on unscheduled tasks", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const badTask = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Unscheduled Recurring",
        dueAt: null,
        recurrence: { freq: "daily", interval: 1, endType: "never" },
      },
    });
    expect(badTask.statusCode).toBe(400);

    const eventRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Weekly Sync",
        startAt: "2027-01-04T09:00:00.000Z",
        endAt: "2027-01-04T10:00:00.000Z",
        recurrence: {
          freq: "weekly",
          interval: 1,
          byWeekdays: [3, 1, 1],
          endType: "after",
          endCount: 5,
        },
      },
    });
    expect(eventRes.statusCode).toBe(201);
    expect(eventRes.json().plan.recurrence).toEqual({
      freq: "weekly",
      interval: 1,
      byWeekdays: [1, 3],
      endType: "after",
      endCount: 5,
    });
    expect(eventRes.json().plan.excludedDates).toEqual([]);
    expect(eventRes.json().plan.seriesId).toBeNull();
    expect(eventRes.json().plan.originalDateKey).toBeNull();

    const taskRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Daily Review",
        dueAt: "2027-01-04T17:00:00.000Z",
        recurrence: { freq: "daily", interval: 1, endType: "never" },
      },
    });
    expect(taskRes.statusCode).toBe(201);
    expect(taskRes.json().plan.recurrence).toEqual({
      freq: "daily",
      interval: 1,
      endType: "never",
    });

    const list = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().plans).toHaveLength(2);
    expect(list.json().plans.find((p: { title: string }) => p.title === "Weekly Sync").recurrence).toEqual({
      freq: "weekly",
      interval: 1,
      byWeekdays: [1, 3],
      endType: "after",
      endCount: 5,
    });

    await app.close();
  });

  it("handles PATCH scopes: this creates override, following trims master and spawns new master", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const masterRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Standup",
        startAt: "2027-01-01T09:00:00.000Z",
        endAt: "2027-01-01T09:30:00.000Z",
        recurrence: { freq: "daily", interval: 1, endType: "never" },
      },
    });
    expect(masterRes.statusCode).toBe(201);
    const master = masterRes.json().plan;

    const patchThis = await app.inject({
      method: "PATCH",
      url: `/api/plans/${master.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        scope: "this",
        occurrenceDateKey: "2027-01-03",
        title: "Standup (Special)",
        startAt: "2027-01-03T11:00:00.000Z",
        endAt: "2027-01-03T11:30:00.000Z",
      },
    });
    expect(patchThis.statusCode).toBe(200);
    const override = patchThis.json().plan;
    expect(override.seriesId).toBe(master.id);
    expect(override.originalDateKey).toBe("2027-01-03");
    expect(override.title).toBe("Standup (Special)");
    expect(override.recurrence).toBeNull();
    expect(override.id).not.toBe(master.id);

    const patchFollowing = await app.inject({
      method: "PATCH",
      url: `/api/plans/${master.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        scope: "following",
        occurrenceDateKey: "2027-01-05",
        title: "Standup v2",
        startAt: "2027-01-05T10:00:00.000Z",
        endAt: "2027-01-05T10:30:00.000Z",
      },
    });
    expect(patchFollowing.statusCode).toBe(200);
    const newMaster = patchFollowing.json().plan;
    expect(newMaster.id).not.toBe(master.id);
    expect(newMaster.seriesId).toBeNull();
    expect(newMaster.title).toBe("Standup v2");
    expect(newMaster.recurrence).toEqual({ freq: "daily", interval: 1, endType: "never" });

    const list = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const plans = list.json().plans as Array<{
      id: string;
      title: string;
      seriesId: string | null;
      recurrence: { endType: string; endDate?: string } | null;
    }>;
    const oldMasterAfter = plans.find((p) => p.id === master.id)!;
    expect(oldMasterAfter.title).toBe("Standup");
    expect(oldMasterAfter.recurrence).toEqual({
      freq: "daily",
      interval: 1,
      endType: "on",
      endDate: "2027-01-04",
    });
    // Override before split date (2027-01-03 < 2027-01-05) stays intact
    expect(plans.some((p) => p.id === override.id)).toBe(true);

    await app.close();
  });

  it("handles DELETE scopes: this excludes date and removes override, following trims and removes future overrides, all cascades", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const masterRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Daily Class",
        startAt: "2027-01-01T08:00:00.000Z",
        endAt: "2027-01-01T09:00:00.000Z",
        recurrence: { freq: "daily", interval: 1, endType: "never" },
      },
    });
    const master = masterRes.json().plan;

    // Create two overrides: one on 2027-01-03, one on 2027-01-06
    const ov1 = (
      await app.inject({
        method: "PATCH",
        url: `/api/plans/${master.id}`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { scope: "this", occurrenceDateKey: "2027-01-03", title: "Class Ov1" },
      })
    ).json().plan;
    const ov2 = (
      await app.inject({
        method: "PATCH",
        url: `/api/plans/${master.id}`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { scope: "this", occurrenceDateKey: "2027-01-06", title: "Class Ov2" },
      })
    ).json().plan;
    const ovEarly = (
      await app.inject({
        method: "PATCH",
        url: `/api/plans/${master.id}`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { scope: "this", occurrenceDateKey: "2027-01-02", title: "Class Early" },
      })
    ).json().plan;

    // DELETE scope=this on 2027-01-03
    const delThis = await app.inject({
      method: "DELETE",
      url: `/api/plans/${master.id}?scope=this&occurrenceDateKey=2027-01-03`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delThis.statusCode).toBe(204);

    let plans = (
      await app.inject({
        method: "GET",
        url: "/api/plans",
        headers: { authorization: `Bearer ${tokenA}` },
      })
    ).json().plans as Array<{
      id: string;
      excludedDates: string[];
      recurrence: { endType: string; endDate?: string } | null;
    }>;
    expect(plans.find((p) => p.id === master.id)?.excludedDates).toContain("2027-01-03");
    expect(plans.some((p) => p.id === ov1.id)).toBe(false);
    expect(plans.some((p) => p.id === ov2.id)).toBe(true);

    // DELETE scope=following on 2027-01-05
    const delFollowing = await app.inject({
      method: "DELETE",
      url: `/api/plans/${master.id}?scope=following&occurrenceDateKey=2027-01-05`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delFollowing.statusCode).toBe(204);

    plans = (
      await app.inject({
        method: "GET",
        url: "/api/plans",
        headers: { authorization: `Bearer ${tokenA}` },
      })
    ).json().plans;
    expect(plans.find((p) => p.id === master.id)?.recurrence).toEqual({
      freq: "daily",
      interval: 1,
      endType: "on",
      endDate: "2027-01-04",
    });
    expect(plans.some((p) => p.id === ov2.id)).toBe(false);
    expect(plans.some((p) => p.id === ovEarly.id)).toBe(true);

    // DELETE scope=all cascades remaining overrides
    const delAll = await app.inject({
      method: "DELETE",
      url: `/api/plans/${master.id}?scope=all`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delAll.statusCode).toBe(204);

    plans = (
      await app.inject({
        method: "GET",
        url: "/api/plans",
        headers: { authorization: `Bearer ${tokenA}` },
      })
    ).json().plans;
    expect(plans).toHaveLength(0);

    await app.close();
  });
});
