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
