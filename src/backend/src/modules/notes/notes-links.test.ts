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

interface MockNote {
  id: string;
  user_id: unknown;
  title: string;
  content: string;
  tags: string[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

interface MockLink {
  id: string;
  user_id: unknown;
  url: string;
  title: string;
  description: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

function createDb(): DbClient {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const notes: MockNote[] = [];
  const links: MockLink[] = [];

  return {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();
      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.startsWith("insert into notes")) {
        const id = `10000000-0000-0000-0000-${String(notes.length + 1).padStart(12, "0")}`;
        const row: MockNote = {
          id,
          user_id: params[0],
          title: String(params[1]),
          content: String(params[2]),
          tags: (params[3] as string[]) ?? [],
          is_pinned: Boolean(params[4]),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        notes.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.includes("from notes where user_id = $1")) {
        let rows = notes.filter((n) => n.user_id === params[0]);
        let paramIdx = 1;
        if (sql.includes("ilike")) {
          const pattern = String(params[paramIdx++]).slice(1, -1).toLowerCase();
          rows = rows.filter(
            (n) =>
              n.title.toLowerCase().includes(pattern) ||
              n.content.toLowerCase().includes(pattern)
          );
        }
        if (sql.includes("= any(tags)")) {
          const tag = String(params[paramIdx++]);
          rows = rows.filter((n) => n.tags.includes(tag));
        }
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("update notes set")) {
        const id = params[4];
        const userId = params[5];
        const note = notes.find((n) => n.id === id && n.user_id === userId);
        if (!note) return { rows: [] as T[], rowCount: 0 };
        if (params[0] !== null) note.title = String(params[0]);
        if (params[1] !== null) note.content = String(params[1]);
        if (params[2] !== null) note.tags = params[2] as string[];
        if (params[3] !== null) note.is_pinned = Boolean(params[3]);
        note.updated_at = new Date().toISOString();
        return { rows: [note] as T[], rowCount: 1 };
      }
      if (sql.startsWith("delete from notes where id = $1 and user_id = $2")) {
        const idx = notes.findIndex((n) => n.id === params[0] && n.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        notes.splice(idx, 1);
        return { rows: [{ id: params[0] }] as T[], rowCount: 1 };
      }
      if (sql.startsWith("insert into links")) {
        const id = `20000000-0000-0000-0000-${String(links.length + 1).padStart(12, "0")}`;
        const row: MockLink = {
          id,
          user_id: params[0],
          url: String(params[1]),
          title: String(params[2]),
          description: params[3] !== null ? String(params[3]) : null,
          tags: (params[4] as string[]) ?? [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        links.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.includes("from links where user_id = $1")) {
        let rows = links.filter((l) => l.user_id === params[0]);
        let paramIdx = 1;
        if (sql.includes("ilike")) {
          const pattern = String(params[paramIdx++]).slice(1, -1).toLowerCase();
          rows = rows.filter(
            (l) =>
              l.title.toLowerCase().includes(pattern) ||
              l.url.toLowerCase().includes(pattern) ||
              (l.description ?? "").toLowerCase().includes(pattern)
          );
        }
        if (sql.includes("= any(tags)")) {
          const tag = String(params[paramIdx++]);
          rows = rows.filter((l) => l.tags.includes(tag));
        }
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("update links set")) {
        const id = params[4];
        const userId = params[5];
        const link = links.find((l) => l.id === id && l.user_id === userId);
        if (!link) return { rows: [] as T[], rowCount: 0 };
        if (params[0] !== null) link.url = String(params[0]);
        if (params[1] !== null) link.title = String(params[1]);
        if (params[2] !== null) link.description = String(params[2]);
        if (params[3] !== null) link.tags = params[3] as string[];
        link.updated_at = new Date().toISOString();
        return { rows: [link] as T[], rowCount: 1 };
      }
      if (sql.startsWith("delete from links where id = $1 and user_id = $2")) {
        const idx = links.findIndex((l) => l.id === params[0] && l.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        links.splice(idx, 1);
        return { rows: [{ id: params[0] }] as T[], rowCount: 1 };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

describe("notes & links isolation", () => {
  it("isolates notes between users and rejects non-http links", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    const created = await app.inject({
      method: "POST",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Secret", content: "Hello", tags: ["personal"] },
    });
    expect(created.statusCode).toBe(201);
    const noteId = created.json().note.id;

    const listB = await app.inject({
      method: "GET",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(listB.json().notes).toEqual([]);

    const delB = await app.inject({
      method: "DELETE",
      url: `/api/notes/${noteId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delB.statusCode).toBe(404);

    const patchB = await app.inject({
      method: "PATCH",
      url: `/api/notes/${noteId}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { title: "Hacked" },
    });
    expect(patchB.statusCode).toBe(404);

    const badLink = await app.inject({
      method: "POST",
      url: "/api/links",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { url: "javascript:alert(1)", title: "Bad" },
    });
    expect(badLink.statusCode).toBe(400);

    const goodLink = await app.inject({
      method: "POST",
      url: "/api/links",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { url: "https://example.com", title: "Example", tags: ["docs"] },
    });
    expect(goodLink.statusCode).toBe(201);
    const linkId = goodLink.json().link.id;

    const listLinksB = await app.inject({
      method: "GET",
      url: "/api/links",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(listLinksB.json().links).toEqual([]);

    const patchLinkB = await app.inject({
      method: "PATCH",
      url: `/api/links/${linkId}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { title: "Hacked" },
    });
    expect(patchLinkB.statusCode).toBe(404);

    const delLinkB = await app.inject({
      method: "DELETE",
      url: `/api/links/${linkId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delLinkB.statusCode).toBe(404);

    await app.close();
  });

  it("supports search (?q=), tag (?tag=), patch, and delete for owner", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const n1 = await app.inject({
      method: "POST",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Grocery List", content: "Milk and eggs", tags: ["home"] },
    });
    const n2 = await app.inject({
      method: "POST",
      url: "/api/notes",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Work Plan", content: "Ship MVP", tags: ["work"] },
    });
    expect(n1.statusCode).toBe(201);
    expect(n2.statusCode).toBe(201);

    const byQuery = await app.inject({
      method: "GET",
      url: "/api/notes?q=eggs",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byQuery.json().notes).toHaveLength(1);
    expect(byQuery.json().notes[0].title).toBe("Grocery List");

    const byTag = await app.inject({
      method: "GET",
      url: "/api/notes?tag=work",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byTag.json().notes).toHaveLength(1);
    expect(byTag.json().notes[0].title).toBe("Work Plan");

    const patchedNote = await app.inject({
      method: "PATCH",
      url: `/api/notes/${n1.json().note.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { isPinned: true, title: "Updated Grocery" },
    });
    expect(patchedNote.statusCode).toBe(200);
    expect(patchedNote.json().note.isPinned).toBe(true);
    expect(patchedNote.json().note.title).toBe("Updated Grocery");

    const delNote = await app.inject({
      method: "DELETE",
      url: `/api/notes/${n1.json().note.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delNote.statusCode).toBe(204);

    const l1 = await app.inject({
      method: "POST",
      url: "/api/links",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        url: "http://localhost:5173",
        title: "Local Dev",
        description: "Vite server",
        tags: ["dev"],
      },
    });
    expect(l1.statusCode).toBe(201);

    const linksByQuery = await app.inject({
      method: "GET",
      url: "/api/links?q=vite&tag=dev",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(linksByQuery.json().links).toHaveLength(1);

    const badPatchLink = await app.inject({
      method: "PATCH",
      url: `/api/links/${l1.json().link.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { url: "ftp://example.com" },
    });
    expect(badPatchLink.statusCode).toBe(400);

    const patchedLink = await app.inject({
      method: "PATCH",
      url: `/api/links/${l1.json().link.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Vite Dev" },
    });
    expect(patchedLink.statusCode).toBe(200);
    expect(patchedLink.json().link.title).toBe("Vite Dev");

    const delLink = await app.inject({
      method: "DELETE",
      url: `/api/links/${l1.json().link.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delLink.statusCode).toBe(204);

    const upperLink = await app.inject({
      method: "POST",
      url: "/api/links",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { url: "HTTPS://example.com", title: "Uppercase Scheme" },
    });
    expect(upperLink.statusCode).toBe(201);

    const badNoteId = await app.inject({
      method: "PATCH",
      url: "/api/notes/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Bad ID" },
    });
    expect(badNoteId.statusCode).toBe(400);
    expect(badNoteId.json().error).toBe("INVALID_ID");

    const badLinkQuery = await app.inject({
      method: "GET",
      url: "/api/links?q=a&q=b",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badLinkQuery.statusCode).toBe(400);
    expect(badLinkQuery.json().error).toBe("INVALID_QUERY");

    await app.close();
  });
});
