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

interface MockPlan {
  id: string;
  user_id: string;
  tags: string[];
}

function createDb(): { db: DbClient; plans: MockPlan[]; groups: MockGroup[] } {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const groups: MockGroup[] = [];
  const plans: MockPlan[] = [
    { id: "p1", user_id: "u1", tags: ["Cần làm", "urgent"] },
    { id: "p2", user_id: "u1", tags: ["Cần làm"] },
    { id: "p3", user_id: "u2", tags: ["Cần làm"] },
  ];

  const db: DbClient = {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();

      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("select id, name, color, position, created_at, updated_at from plan_groups where user_id = $1")) {
        const rows = groups
          .filter((g) => g.user_id === params[0])
          .sort((a, b) => a.position - b.position || a.created_at.getTime() - b.created_at.getTime());
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("select id, name, color, position, created_at, updated_at from plan_groups where id = $1 and user_id = $2")) {
        const found = groups.filter((g) => g.id === params[0] && g.user_id === params[1]);
        return { rows: found as T[], rowCount: found.length };
      }

      if (sql.startsWith("insert into plan_groups (user_id, name, color, position) values")) {
        const userId = String(params[0]);
        const name = String(params[1]);
        const color = String(params[2]);
        if (groups.some((g) => g.user_id === userId && g.name === name)) {
          const err = new Error("duplicate") as Error & { code: string };
          err.code = "23505";
          throw err;
        }
        const userGroups = groups.filter((g) => g.user_id === userId);
        const maxPos = userGroups.reduce((m, g) => Math.max(m, g.position), -1);
        const now = new Date();
        const row: MockGroup = {
          id: `40000000-0000-0000-0000-${String(groups.length + 1).padStart(12, "0")}`,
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

      if (sql.startsWith("insert into plan_groups (user_id, name, color, position) select")) {
        const userId = String(params[0]);
        const names = params[1] as string[];
        const colors = params[2] as string[];
        const positions = params[3] as number[];
        let inserted = 0;
        for (let i = 0; i < names.length; i++) {
          if (groups.some((g) => g.user_id === userId && g.name === names[i])) continue;
          const now = new Date();
          groups.push({
            id: `40000000-0000-0000-0000-${String(groups.length + 1).padStart(12, "0")}`,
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

      if (sql.startsWith("update plan_groups as pg set position")) {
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
          for (const p of plans) {
            if (p.user_id === userId && p.tags[0] === oldName) {
              p.tags = [nextName, ...p.tags.slice(1)];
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
        for (const p of plans) {
          if (p.user_id === userId) {
            p.tags = p.tags.filter((t) => t !== removed.name);
          }
        }
        return { rows: [{ id: removed.id }] as T[], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in mock DB: ${sql}`);
    },
  };

  return { db, plans, groups };
}

describe("plan-groups routes", () => {
  it("requires authentication", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const res = await app.inject({ method: "GET", url: "/api/plan-groups" });
    expect(res.statusCode).toBe(401);
  });

  it("supports create, duplicate rejection, and user isolation", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);
    const t2 = signAccessToken({ id: "u2", role: "member" }, env);

    const create1 = await app.inject({
      method: "POST",
      url: "/api/plan-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Cần làm", color: "bg-sky-700" },
    });
    expect(create1.statusCode).toBe(201);
    expect(create1.json().group).toMatchObject({ name: "Cần làm", color: "bg-sky-700", position: 0 });

    const dup = await app.inject({
      method: "POST",
      url: "/api/plan-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Cần làm", color: "bg-slate-400" },
    });
    expect(dup.statusCode).toBe(409);

    const badColor = await app.inject({
      method: "POST",
      url: "/api/plan-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Invalid", color: "bg-red-999" },
    });
    expect(badColor.statusCode).toBe(400);

    const u2List = await app.inject({
      method: "GET",
      url: "/api/plan-groups",
      headers: { authorization: `Bearer ${t2}` },
    });
    expect(u2List.statusCode).toBe(200);
    expect(u2List.json().groups).toHaveLength(0);
  });

  it("batch imports deduped groups preserving order and reorders them", async () => {
    const { db } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);

    const batch = await app.inject({
      method: "POST",
      url: "/api/plan-groups/batch",
      headers: { authorization: `Bearer ${t1}` },
      payload: {
        groups: [
          { name: "Cần làm", color: "bg-sky-700" },
          { name: "okeeee", color: "bg-slate-400" },
          { name: "okeeee", color: "bg-rose-400" },
          { name: "vuhieu", color: "bg-emerald-500" },
        ],
      },
    });
    expect(batch.statusCode).toBe(200);
    const list = batch.json().groups as Array<{ id: string; name: string; position: number }>;
    expect(list.map((g) => g.name)).toEqual(["Cần làm", "okeeee", "vuhieu"]);

    const reorder = await app.inject({
      method: "PATCH",
      url: "/api/plan-groups/reorder",
      headers: { authorization: `Bearer ${t1}` },
      payload: { ids: [list[2].id, list[0].id, list[1].id] },
    });
    expect(reorder.statusCode).toBe(200);
    expect((reorder.json().groups as Array<{ name: string }>).map((g) => g.name)).toEqual([
      "vuhieu",
      "Cần làm",
      "okeeee",
    ]);
  });

  it("renames a group and syncs plans.tags[1], and deletes while stripping tags", async () => {
    const { db, plans } = createDb();
    const app = await buildApp({ db, env });
    const t1 = signAccessToken({ id: "u1", role: "member" }, env);
    const t2 = signAccessToken({ id: "u2", role: "member" }, env);

    const created = await app.inject({
      method: "POST",
      url: "/api/plan-groups",
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Cần làm", color: "bg-sky-700" },
    });
    const id = created.json().group.id as string;

    // Cross-user patch rejected
    const crossPatch = await app.inject({
      method: "PATCH",
      url: `/api/plan-groups/${id}`,
      headers: { authorization: `Bearer ${t2}` },
      payload: { name: "Hacked" },
    });
    expect(crossPatch.statusCode).toBe(404);

    // Rename syncs u1 plans only
    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/plan-groups/${id}`,
      headers: { authorization: `Bearer ${t1}` },
      payload: { name: "Đang xử lý", color: "bg-indigo-500" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().group).toMatchObject({ name: "Đang xử lý", color: "bg-indigo-500" });
    expect(plans.find((p) => p.id === "p1")?.tags).toEqual(["Đang xử lý", "urgent"]);
    expect(plans.find((p) => p.id === "p2")?.tags).toEqual(["Đang xử lý"]);
    expect(plans.find((p) => p.id === "p3")?.tags).toEqual(["Cần làm"]);

    // Cross-user delete rejected
    const crossDel = await app.inject({
      method: "DELETE",
      url: `/api/plan-groups/${id}`,
      headers: { authorization: `Bearer ${t2}` },
    });
    expect(crossDel.statusCode).toBe(404);

    // Delete removes tag from u1 plans only
    const del = await app.inject({
      method: "DELETE",
      url: `/api/plan-groups/${id}`,
      headers: { authorization: `Bearer ${t1}` },
    });
    expect(del.statusCode).toBe(204);
    expect(plans.find((p) => p.id === "p1")?.tags).toEqual(["urgent"]);
    expect(plans.find((p) => p.id === "p2")?.tags).toEqual([]);
    expect(plans.find((p) => p.id === "p3")?.tags).toEqual(["Cần làm"]);
  });
});
