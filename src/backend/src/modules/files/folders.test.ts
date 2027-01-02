import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { parseEnv } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { signAccessToken } from "../auth/tokens.js";
import { DriveAuthError, type DriveClient } from "../drive/types.js";

const env = parseEnv({
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
  MAX_UPLOAD_BYTES: "1000",
});

interface MockFolder {
  id: string;
  user_id: string;
  parent_id: string | null;
  name: string;
  description: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

interface MockFile {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  size_bytes: number;
  drive_file_id: string | null;
  status: string;
}

function collectSubtreeIds(folders: MockFolder[], rootId: string, userId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.user_id === userId && f.parent_id && result.has(f.parent_id) && !result.has(f.id)) {
        result.add(f.id);
        changed = true;
      }
    }
  }
  return result;
}

function createFoldersDb(initialFiles: MockFile[] = []): {
  db: DbClient;
  folders: MockFolder[];
  files: MockFile[];
} {
  const users = new Map<string, any>([
    ["u1", { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true }],
    ["u2", { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true }],
  ]);
  const folders: MockFolder[] = [];
  const files: MockFile[] = [...initialFiles];
  let seq = 0;

  const db: DbClient = {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();

      if (sql.includes("from users where id = $1")) {
        const u = users.get(String(params[0]));
        return { rows: u ? ([u] as T[]) : [], rowCount: u ? 1 : 0 };
      }

      if (sql.startsWith("select id, parent_id, name from folders where user_id = $1 order by name asc")) {
        const rows = folders
          .filter((f) => f.user_id === params[0])
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((f) => ({ id: f.id, parent_id: f.parent_id, name: f.name }));
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("select id from folders where id = $1 and user_id = $2")) {
        const found = folders.find((f) => f.id === params[0] && f.user_id === params[1]);
        return { rows: found ? ([{ id: found.id }] as T[]) : [], rowCount: found ? 1 : 0 };
      }

      if (sql.startsWith("select id, parent_id, name, description, tags, created_at, updated_at from folders where id = $1 and user_id = $2")) {
        const found = folders.find((f) => f.id === params[0] && f.user_id === params[1]);
        return { rows: found ? ([found] as T[]) : [], rowCount: found ? 1 : 0 };
      }

      if (
        sql.startsWith("select id, parent_id, name, description, tags, created_at, updated_at from folders where user_id = $1") &&
        sql.includes("lower(name) = lower($3)")
      ) {
        const [userId, parentId, name] = params as [string, string | null, string];
        const found = folders.find(
          (f) =>
            f.user_id === userId &&
            (f.parent_id ?? null) === (parentId ?? null) &&
            f.name.toLowerCase() === name.toLowerCase()
        );
        return { rows: found ? ([found] as T[]) : [], rowCount: found ? 1 : 0 };
      }

      if (sql.startsWith("insert into folders")) {
        const [userId, parentId, name, description, tags] = params as [
          string,
          string | null,
          string,
          string | null,
          string[],
        ];
        const dup = folders.find(
          (f) =>
            f.user_id === userId &&
            (f.parent_id ?? null) === (parentId ?? null) &&
            f.name.toLowerCase() === name.toLowerCase()
        );
        if (dup) {
          const err = new Error("duplicate key") as Error & { code: string };
          err.code = "23505";
          throw err;
        }
        seq += 1;
        const now = new Date().toISOString();
        const row: MockFolder = {
          id: `10000000-0000-0000-0000-${String(seq).padStart(12, "0")}`,
          user_id: userId,
          parent_id: parentId ?? null,
          name,
          description: description ?? null,
          tags: tags ?? [],
          created_at: now,
          updated_at: now,
        };
        folders.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }

      if (sql.includes("with recursive subtree as") && sql.includes("folder_count")) {
        const [rootId, userId] = params as [string, string];
        const subtree = collectSubtreeIds(folders, rootId, userId);
        const readyFiles = files.filter(
          (f) => f.user_id === userId && f.status === "ready" && f.folder_id && subtree.has(f.folder_id)
        );
        const totalBytes = readyFiles.reduce((acc, f) => acc + f.size_bytes, 0);
        return {
          rows: [
            {
              folder_count: subtree.size - 1,
              file_count: readyFiles.length,
              total_bytes: totalBytes,
            },
          ] as T[],
          rowCount: 1,
        };
      }

      if (sql.includes("with recursive descendants as")) {
        const [rootId, userId, targetId] = params as [string, string, string];
        const subtree = collectSubtreeIds(folders, rootId, userId);
        const hit = subtree.has(targetId);
        return { rows: hit ? ([{ found: 1 }] as T[]) : [], rowCount: hit ? 1 : 0 };
      }

      if (sql.startsWith("update folders set")) {
        const userId = params[params.length - 1] as string;
        const id = params[params.length - 2] as string;
        const target = folders.find((f) => f.id === id && f.user_id === userId);
        if (!target) return { rows: [] as T[], rowCount: 0 };

        const setClause = sql.slice(sql.indexOf("set ") + 4, sql.indexOf(" where "));
        const assignments = setClause.split(",").map((s) => s.trim());

        let nextName = target.name;
        let nextParentId = target.parent_id;
        let nextDesc = target.description;
        let nextTags = target.tags;

        for (const a of assignments) {
          const match = a.match(/^([a-z_]+)\s*=\s*\$(\d+)$/);
          if (!match) continue;
          const col = match[1];
          const val = params[Number(match[2]) - 1];
          if (col === "name") nextName = val as string;
          if (col === "parent_id") nextParentId = (val as string | null) ?? null;
          if (col === "description") nextDesc = (val as string | null) ?? null;
          if (col === "tags") nextTags = val as string[];
        }

        const dup = folders.find(
          (f) =>
            f.id !== id &&
            f.user_id === userId &&
            (f.parent_id ?? null) === (nextParentId ?? null) &&
            f.name.toLowerCase() === nextName.toLowerCase()
        );
        if (dup) {
          const err = new Error("duplicate key") as Error & { code: string };
          err.code = "23505";
          throw err;
        }

        target.name = nextName;
        target.parent_id = nextParentId;
        target.description = nextDesc;
        target.tags = nextTags;
        target.updated_at = new Date().toISOString();
        return { rows: [target] as T[], rowCount: 1 };
      }

      if (sql.includes("with recursive subtree as") && sql.includes("select drive_file_id")) {
        const [rootId, userId] = params as [string, string];
        const subtree = collectSubtreeIds(folders, rootId, userId);
        const rows = files
          .filter(
            (f) =>
              f.user_id === userId &&
              f.folder_id &&
              subtree.has(f.folder_id) &&
              f.drive_file_id !== null
          )
          .map((f) => ({ drive_file_id: f.drive_file_id as string }));
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (sql.startsWith("delete from folders where id = $1 and user_id = $2")) {
        const [rootId, userId] = params as [string, string];
        const subtree = collectSubtreeIds(folders, rootId, userId);
        for (let i = folders.length - 1; i >= 0; i--) {
          if (folders[i].user_id === userId && subtree.has(folders[i].id)) {
            folders.splice(i, 1);
          }
        }
        for (let i = files.length - 1; i >= 0; i--) {
          if (files[i].user_id === userId && files[i].folder_id && subtree.has(files[i].folder_id!)) {
            files.splice(i, 1);
          }
        }
        return { rows: [] as T[], rowCount: 1 };
      }

      throw new Error(`Unhandled query: ${sql}`);
    },
  };

  return { db, folders, files };
}

function makeDrive(deleteFile = vi.fn().mockResolvedValue(undefined)): DriveClient {
  return {
    ensureUserFolder: vi.fn().mockResolvedValue("drive-root"),
    createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
    verifyFileInFolder: vi.fn().mockResolvedValue(true),
    downloadFile: vi.fn(),
    deleteFile,
  };
}

describe("folders API", () => {
  it("creates root and nested folders, and returns 404 for unknown parentId", async () => {
    const { db } = createFoldersDb();
    const app = await buildApp({ db, env, drive: makeDrive() });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const rootRes = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        name: "Projects",
        description: "  Work items  ",
        tags: [" Work ", "work", "", "2027"],
      },
    });
    expect(rootRes.statusCode).toBe(201);
    const rootFolder = rootRes.json().folder;
    expect(rootFolder.parentId).toBeNull();
    expect(rootFolder.description).toBe("Work items");
    expect(rootFolder.tags).toEqual(["Work", "2027"]);

    const childRes = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "Alpha", parentId: rootFolder.id },
    });
    expect(childRes.statusCode).toBe(201);
    expect(childRes.json().folder.parentId).toBe(rootFolder.id);

    const missingParent = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "Orphan", parentId: "99999999-9999-9999-9999-999999999999" },
    });
    expect(missingParent.statusCode).toBe(404);
    expect(missingParent.json().error).toBe("FOLDER_NOT_FOUND");

    await app.close();
  });

  it("handles duplicate name conflict with error (409) and reuse (200)", async () => {
    const { db } = createFoldersDb();
    const app = await buildApp({ db, env, drive: makeDrive() });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const created = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "Docs" },
    });
    expect(created.statusCode).toBe(201);
    const originalId = created.json().folder.id;

    const conflict = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "docs" },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toBe("FOLDER_NAME_EXISTS");

    const reused = await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "DOCS", onConflict: "reuse" },
    });
    expect(reused.statusCode).toBe(200);
    expect(reused.json().folder.id).toBe(originalId);

    await app.close();
  });

  it("returns only the authenticated user's folders in GET /api/folders/tree", async () => {
    const { db } = createFoldersDb();
    const app = await buildApp({ db, env, drive: makeDrive() });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "Zebra" },
    });
    await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "Alpha" },
    });
    await app.inject({
      method: "POST",
      url: "/api/folders",
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { name: "OtherUserFolder" },
    });

    const tree = await app.inject({
      method: "GET",
      url: "/api/folders/tree",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(tree.statusCode).toBe(200);
    expect(tree.json().folders.map((f: { name: string }) => f.name)).toEqual(["Alpha", "Zebra"]);

    await app.close();
  });

  it("computes recursive subtree stats excluding pending files and target folder itself", async () => {
    const { db, files } = createFoldersDb();
    const app = await buildApp({ db, env, drive: makeDrive() });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const root = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Root" },
      })
    ).json().folder;

    const child = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Child", parentId: root.id },
      })
    ).json().folder;

    const grandChild = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "GrandChild", parentId: child.id },
      })
    ).json().folder;

    files.push(
      { id: "f1", user_id: "u1", folder_id: root.id, name: "a.txt", size_bytes: 100, drive_file_id: "d1", status: "ready" },
      { id: "f2", user_id: "u1", folder_id: grandChild.id, name: "b.txt", size_bytes: 250, drive_file_id: "d2", status: "ready" },
      { id: "f3", user_id: "u1", folder_id: child.id, name: "c.txt", size_bytes: 999, drive_file_id: null, status: "pending" }
    );

    const stats = await app.inject({
      method: "GET",
      url: `/api/folders/${root.id}/stats`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(stats.statusCode).toBe(200);
    expect(stats.json()).toEqual({ folderCount: 2, fileCount: 2, totalBytes: 350 });

    await app.close();
  });

  it("supports PATCH rename, metadata update, valid move, and rejects self/descendant moves", async () => {
    const { db } = createFoldersDb();
    const app = await buildApp({ db, env, drive: makeDrive() });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const parent = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Parent" },
      })
    ).json().folder;

    const child = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Child", parentId: parent.id },
      })
    ).json().folder;

    const other = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Other" },
      })
    ).json().folder;

    const updated = await app.inject({
      method: "PATCH",
      url: `/api/folders/${child.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        name: "Renamed",
        description: "  Updated desc  ",
        tags: ["TagA", "taga", "TagB"],
        parentId: other.id,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().folder).toMatchObject({
      id: child.id,
      name: "Renamed",
      description: "Updated desc",
      tags: ["TagA", "TagB"],
      parentId: other.id,
    });

    const selfMove = await app.inject({
      method: "PATCH",
      url: `/api/folders/${parent.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { parentId: parent.id },
    });
    expect(selfMove.statusCode).toBe(400);
    expect(selfMove.json().error).toBe("INVALID_MOVE_TARGET");

    // Move other inside parent so child is now a descendant of parent
    await app.inject({
      method: "PATCH",
      url: `/api/folders/${other.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { parentId: parent.id },
    });

    const descendantMove = await app.inject({
      method: "PATCH",
      url: `/api/folders/${parent.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { parentId: child.id },
    });
    expect(descendantMove.statusCode).toBe(400);
    expect(descendantMove.json().error).toBe("INVALID_MOVE_TARGET");

    await app.close();
  });

  it("deletes Drive files in subtree before deleting DB rows, and preserves DB on Drive error", async () => {
    const { db, folders, files } = createFoldersDb();
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const app = await buildApp({ db, env, drive: makeDrive(deleteFile) });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const root = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Root" },
      })
    ).json().folder;

    const child = (
      await app.inject({
        method: "POST",
        url: "/api/folders",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: "Child", parentId: root.id },
      })
    ).json().folder;

    files.push(
      { id: "f1", user_id: "u1", folder_id: root.id, name: "a.txt", size_bytes: 10, drive_file_id: "drive-1", status: "ready" },
      { id: "f2", user_id: "u1", folder_id: child.id, name: "b.txt", size_bytes: 20, drive_file_id: "drive-2", status: "ready" },
      { id: "f3", user_id: "u1", folder_id: child.id, name: "c.txt", size_bytes: 30, drive_file_id: null, status: "pending" }
    );

    deleteFile.mockRejectedValueOnce(new DriveAuthError("Token expired"));
    const failRes = await app.inject({
      method: "DELETE",
      url: `/api/folders/${root.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(failRes.statusCode).toBe(502);
    expect(failRes.json().error).toBe("DRIVE_AUTH_ERROR");
    expect(folders).toHaveLength(2);
    expect(files).toHaveLength(3);

    deleteFile.mockReset().mockResolvedValue(undefined);
    const okRes = await app.inject({
      method: "DELETE",
      url: `/api/folders/${root.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(okRes.statusCode).toBe(204);
    expect(deleteFile).toHaveBeenCalledTimes(2);
    expect(deleteFile).toHaveBeenCalledWith("drive-1");
    expect(deleteFile).toHaveBeenCalledWith("drive-2");
    expect(folders).toHaveLength(0);
    expect(files).toHaveLength(0);

    await app.close();
  });
});
