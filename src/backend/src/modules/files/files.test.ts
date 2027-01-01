import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { buildApp } from "../../app.js";
import { parseEnv } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { signAccessToken } from "../auth/tokens.js";
import { DriveAuthError, DriveQuotaError, type DriveClient } from "../drive/types.js";

const env = parseEnv({
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
  MAX_UPLOAD_BYTES: "1000",
});

function matchesMimeType(mime: string, typeFilter: string): boolean {
  const m = mime.toLowerCase();
  const isImage = m.startsWith("image/");
  const isVideo = m.startsWith("video/");
  const isAudio = m.startsWith("audio/");
  const isArchive =
    m.includes("zip") ||
    m.includes("rar") ||
    m.includes("tar") ||
    m.includes("7z") ||
    m.includes("gzip") ||
    m.includes("compressed");
  const isDocument =
    m.startsWith("text/") ||
    m.includes("pdf") ||
    m.includes("document") ||
    m.includes("sheet") ||
    m.includes("presentation") ||
    m.includes("json") ||
    m.includes("xml") ||
    m.includes("msword") ||
    m.includes("officedocument");

  switch (typeFilter) {
    case "image":
      return isImage;
    case "video":
      return isVideo;
    case "audio":
      return isAudio;
    case "archive":
      return isArchive;
    case "document":
      return isDocument;
    case "other":
      return !(isImage || isVideo || isAudio || isArchive || isDocument);
    default:
      return true;
  }
}

function createFilesDb(initialFolders: any[] = []): DbClient {
  const users = new Map<string, any>([
    ["u1", { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true, drive_folder_id: null }],
    ["u2", { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true, drive_folder_id: "folder-u2" }],
  ]);
  const folders: any[] = initialFolders.map((f) => ({
    description: null,
    tags: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...f,
  }));
  const files: any[] = [];

  function computeFolderPath(userId: string, folderId: string | null): string {
    if (!folderId) return "";
    const parts: string[] = [];
    let current = folders.find((f) => f.id === folderId && f.user_id === userId);
    while (current) {
      parts.unshift(current.name);
      current = current.parent_id
        ? folders.find((f) => f.id === current.parent_id && f.user_id === userId)
        : undefined;
    }
    return parts.join(" / ");
  }

  function detectTypeFilter(sql: string): string {
    if (sql.includes("not (fi.mime_type ilike 'image/%'")) return "other";
    if (sql.includes("fi.mime_type ilike 'image/%'")) return "image";
    if (sql.includes("fi.mime_type ilike 'video/%'")) return "video";
    if (sql.includes("fi.mime_type ilike 'audio/%'")) return "audio";
    if (sql.includes("fi.mime_type ilike '%zip%'")) return "archive";
    if (sql.includes("fi.mime_type ilike 'text/%'")) return "document";
    return "all";
  }

  function matchesSearch(
    item: { name: string; description: string | null; tags: string[] },
    pattern: string
  ): boolean {
    const needle = pattern.replace(/^%|%$/g, "").toLowerCase();
    return (
      item.name.toLowerCase().includes(needle) ||
      (item.description ?? "").toLowerCase().includes(needle) ||
      item.tags.some((t) => t.toLowerCase().includes(needle))
    );
  }

  return {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();
      if (sql.includes("from users where id = $1")) {
        const u = users.get(String(params[0]));
        return { rows: u ? ([u] as T[]) : [], rowCount: u ? 1 : 0 };
      }
      if (sql.startsWith("update users set drive_folder_id = $1 where id = $2")) {
        const u = users.get(String(params[1]));
        if (u) u.drive_folder_id = params[0];
        return { rows: [] as T[], rowCount: u ? 1 : 0 };
      }
      if (sql.startsWith("select t as tag")) {
        const userId = params[0];
        const tagSet = new Set<string>();
        for (const f of folders) {
          if (f.user_id === userId) {
            for (const t of f.tags ?? []) {
              if (String(t).trim()) tagSet.add(t);
            }
          }
        }
        for (const fi of files) {
          if (fi.user_id === userId && fi.status === "ready") {
            for (const t of fi.tags ?? []) {
              if (String(t).trim()) tagSet.add(t);
            }
          }
        }
        const sorted = Array.from(tagSet).sort((a, b) => {
          const cmp = a.toLowerCase().localeCompare(b.toLowerCase());
          return cmp !== 0 ? cmp : a.localeCompare(b);
        });
        return { rows: sorted.map((tag) => ({ tag })) as T[], rowCount: sorted.length };
      }
      if (sql.startsWith("select id from folders where id = $1 and user_id = $2")) {
        const row = folders.find((f) => f.id === params[0] && f.user_id === params[1]);
        return { rows: row ? ([{ id: row.id }] as T[]) : [], rowCount: row ? 1 : 0 };
      }
      if (sql.startsWith("with recursive ancestors as")) {
        const folderId = String(params[0]);
        const userId = String(params[1]);
        const crumbs: { id: string; name: string }[] = [];
        let current = folders.find((f) => f.id === folderId && f.user_id === userId);
        while (current) {
          crumbs.unshift({ id: current.id, name: current.name });
          current = current.parent_id
            ? folders.find((f) => f.id === current.parent_id && f.user_id === userId)
            : undefined;
        }
        return { rows: crumbs as T[], rowCount: crumbs.length };
      }
      if (sql.startsWith("with recursive folder_paths as") && sql.includes("from folders f left join folder_paths")) {
        const userId = String(params[0]);
        let rows = folders.filter((f) => f.user_id === userId);
        if (sql.includes("f.name ilike")) {
          const pattern = String(params[1]);
          rows = rows.filter((f) => matchesSearch(f, pattern));
        }
        if (sql.includes("= any(f.tags)")) {
          const tagIdx = sql.includes("f.name ilike") ? 2 : 1;
          const tag = String(params[tagIdx]);
          rows = rows.filter((f) => (f.tags ?? []).includes(tag));
        }
        const mapped = rows
          .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
          .map((f) => ({ ...f, folder_path: computeFolderPath(userId, f.parent_id) }));
        return { rows: mapped as T[], rowCount: mapped.length };
      }
      if (sql.startsWith("with recursive folder_paths as") && sql.includes("from files fi left join folder_paths")) {
        const userId = String(params[0]);
        let rows = files.filter((fi) => fi.user_id === userId && fi.status === "ready");
        if (sql.includes("fi.name ilike")) {
          const pattern = String(params[1]);
          rows = rows.filter((fi) => matchesSearch(fi, pattern));
        }
        if (sql.includes("= any(fi.tags)")) {
          const tagIdx = sql.includes("fi.name ilike") ? 2 : 1;
          const tag = String(params[tagIdx]);
          rows = rows.filter((fi) => (fi.tags ?? []).includes(tag));
        }
        const typeFilter = detectTypeFilter(sql);
        if (typeFilter !== "all") {
          rows = rows.filter((fi) => matchesMimeType(fi.mime_type, typeFilter));
        }
        const mapped = rows.map((fi) => ({
          ...fi,
          folder_path: computeFolderPath(userId, fi.folder_id),
        }));
        return { rows: mapped as T[], rowCount: mapped.length };
      }
      if (sql.startsWith("select * from folders where user_id = $1 and parent_id is not distinct from $2")) {
        const userId = String(params[0]);
        const parentId = (params[1] as string | null) ?? null;
        const rows = folders
          .filter((f) => f.user_id === userId && (f.parent_id ?? null) === parentId)
          .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("insert into files")) {
        const id = `00000000-0000-0000-0000-${String(files.length + 1).padStart(12, "0")}`;
        const row = {
          id,
          user_id: params[0],
          folder_id: params[1] ?? null,
          name: params[2],
          description: params[3] ?? null,
          tags: params[4] ?? [],
          mime_type: params[5],
          size_bytes: params[6],
          drive_file_id: null,
          status: "pending",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        files.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.includes("from files where id = $1 and user_id = $2")) {
        const row = files.find((f) => f.id === params[0] && f.user_id === params[1]);
        return { rows: row ? ([row] as T[]) : [], rowCount: row ? 1 : 0 };
      }
      if (sql.startsWith("update files set drive_file_id = $1, status = 'ready'")) {
        const row = files.find(
          (f) => f.id === params[1] && f.user_id === params[2] && f.status === "pending"
        );
        if (!row) return { rows: [] as T[], rowCount: 0 };
        row.drive_file_id = params[0];
        row.status = "ready";
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update files set ") && sql.includes("where id = $1 and user_id = $2 returning *")) {
        const row = files.find((f) => f.id === params[0] && f.user_id === params[1]);
        if (!row) return { rows: [] as T[], rowCount: 0 };
        const setClause = sql.slice("update files set ".length, sql.indexOf(" where id = $1"));
        for (const part of setClause.split(",")) {
          const trimmed = part.trim();
          const match = trimmed.match(/^([a-z_]+)\s*=\s*\$(\d+)$/);
          if (match) {
            const col = match[1];
            const idx = Number(match[2]) - 1;
            row[col] = params[idx];
          }
        }
        row.updated_at = new Date().toISOString();
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.includes("from files where user_id = $1 and status = 'ready' and folder_id is not distinct from $2")) {
        const userId = String(params[0]);
        const folderId = (params[1] as string | null) ?? null;
        const rows = files.filter(
          (f) => f.user_id === userId && f.status === "ready" && (f.folder_id ?? null) === folderId
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.includes("from files where user_id = $1 and status = 'ready'")) {
        const rows = files.filter((f) => f.user_id === params[0] && f.status === "ready");
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("delete from files where id = $1 and user_id = $2")) {
        const idx = files.findIndex((f) => f.id === params[0] && f.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        const [removed] = files.splice(idx, 1);
        return { rows: [removed] as T[], rowCount: 1 };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

describe("files API", () => {
  it("runs init-upload -> complete -> list -> download -> delete and enforces ownership", async () => {
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn().mockResolvedValue({
        stream: Readable.from(["hello"]),
        mimeType: "text/plain",
      }),
      deleteFile: vi.fn().mockResolvedValue(undefined),
    };

    const app = await buildApp({ db: createFilesDb(), env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    const init = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "doc.txt", mimeType: "text/plain", sizeBytes: 5 },
    });
    expect(init.statusCode).toBe(201);
    const { fileId, uploadUrl } = init.json();
    expect(uploadUrl).toBe("https://drive.example/upload");
    expect(drive.ensureUserFolder).toHaveBeenCalledWith("u1");

    const beforeComplete = await app.inject({
      method: "GET",
      url: "/api/files",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(beforeComplete.json().files).toEqual([]);

    const done = await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "gdrive-123" },
    });
    expect(done.statusCode).toBe(200);
    expect(done.json().file.status).toBe("ready");
    expect(drive.verifyFileInFolder).toHaveBeenCalledWith("gdrive-123", "folder-u1");

    const downloadB = await app.inject({
      method: "GET",
      url: `/api/files/${fileId}/download`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(downloadB.statusCode).toBe(404);

    const downloadA = await app.inject({
      method: "GET",
      url: `/api/files/${fileId}/download`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(downloadA.statusCode).toBe(200);
    expect(downloadA.body).toBe("hello");

    const delA = await app.inject({
      method: "DELETE",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delA.statusCode).toBe(204);
    expect(drive.deleteFile).toHaveBeenCalledWith("gdrive-123");

    await app.close();
  });

  it("rejects complete when driveFileId is not inside user's folder", async () => {
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(false),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const app = await buildApp({ db: createFilesDb(), env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const init = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "doc.txt", mimeType: "text/plain", sizeBytes: 5 },
    });
    const { fileId } = init.json();

    const done = await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "other-file" },
    });
    expect(done.statusCode).toBe(400);
    expect(done.json().error).toBe("INVALID_DRIVE_FILE");

    const list = await app.inject({
      method: "GET",
      url: "/api/files",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(list.json().files).toEqual([]);

    await app.close();
  });

  it("maps DriveQuotaError to 507 and DriveAuthError to 502", async () => {
    const quotaDrive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockRejectedValue(new DriveQuotaError("Quota full")),
      verifyFileInFolder: vi.fn(),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const appQuota = await buildApp({ db: createFilesDb(), env, drive: quotaDrive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const quotaRes = await appQuota.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "big.bin", mimeType: "application/octet-stream", sizeBytes: 10 },
    });
    expect(quotaRes.statusCode).toBe(507);
    expect(quotaRes.json().error).toBe("DRIVE_QUOTA_EXCEEDED");
    await appQuota.close();

    const authDrive: DriveClient = {
      ensureUserFolder: vi.fn().mockRejectedValue(new DriveAuthError("Token expired")),
      createResumableUploadUrl: vi.fn(),
      verifyFileInFolder: vi.fn(),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const appAuth = await buildApp({ db: createFilesDb(), env, drive: authDrive });
    const authRes = await appAuth.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "big.bin", mimeType: "application/octet-stream", sizeBytes: 10 },
    });
    expect(authRes.statusCode).toBe(502);
    expect(authRes.json().error).toBe("DRIVE_AUTH_ERROR");
    await appAuth.close();
  });

  it("rejects invalid driveFileId, duplicate complete, non-UUID :id, and preserves row on delete failure", async () => {
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn(),
      deleteFile: vi.fn().mockRejectedValue(new DriveAuthError("Token expired")),
    };
    const app = await buildApp({ db: createFilesDb(), env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const badId = await app.inject({
      method: "DELETE",
      url: "/api/files/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badId.statusCode).toBe(400);
    expect(badId.json().error).toBe("INVALID_ID");

    const badQuery = await app.inject({
      method: "GET",
      url: "/api/files?q=a&q=b",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badQuery.statusCode).toBe(400);
    expect(badQuery.json().error).toBe("INVALID_QUERY");

    const init = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "doc.txt", mimeType: "text/plain", sizeBytes: 5 },
    });
    const { fileId } = init.json();

    const traversal = await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "../other" },
    });
    expect(traversal.statusCode).toBe(400);

    const firstComplete = await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "valid_id-123" },
    });
    expect(firstComplete.statusCode).toBe(200);

    const secondComplete = await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "valid_id-456" },
    });
    expect(secondComplete.statusCode).toBe(409);
    expect(secondComplete.json().error).toBe("FILE_ALREADY_READY");

    const delFail = await app.inject({
      method: "DELETE",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delFail.statusCode).toBe(502);

    const stillThere = await app.inject({
      method: "GET",
      url: "/api/files",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(stillThere.json().files).toHaveLength(1);
    expect(stillThere.json().files[0].id).toBe(fileId);

    await app.close();
  });

  it("supports browse mode with breadcrumbs, 404 on invalid/other user's folderId", async () => {
    const rootFolderId = "10000000-0000-0000-0000-000000000001";
    const childFolderId = "10000000-0000-0000-0000-000000000002";
    const otherUserFolderId = "10000000-0000-0000-0000-000000000003";
    const missingFolderId = "10000000-0000-0000-0000-000000000099";

    const db = createFilesDb([
      { id: rootFolderId, user_id: "u1", parent_id: null, name: "Học tập", description: "Tài liệu môn học", tags: ["study"] },
      { id: childFolderId, user_id: "u1", parent_id: rootFolderId, name: "Toán", description: null, tags: ["math"] },
      { id: otherUserFolderId, user_id: "u2", parent_id: null, name: "Secret", description: null, tags: ["private"] },
    ]);
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const app = await buildApp({ db, env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    // Upload a file to root and a file to childFolder
    const initRoot = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "root.txt", mimeType: "text/plain", sizeBytes: 10 },
    });
    await app.inject({
      method: "POST",
      url: `/api/files/${initRoot.json().fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "g-root" },
    });

    const initChild = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        name: "algebra.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        folderId: childFolderId,
        description: "Đề cương đại số",
        tags: ["Math", "Exam", "math"],
      },
    });
    expect(initChild.statusCode).toBe(201);
    await app.inject({
      method: "POST",
      url: `/api/files/${initChild.json().fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "g-child" },
    });

    // Browse root
    const browseRoot = await app.inject({
      method: "GET",
      url: "/api/files",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(browseRoot.statusCode).toBe(200);
    expect(browseRoot.json().isSearch).toBe(false);
    expect(browseRoot.json().breadcrumbs).toEqual([]);
    expect(browseRoot.json().folders.map((f: any) => f.id)).toEqual([rootFolderId]);
    expect(browseRoot.json().files.map((f: any) => f.name)).toEqual(["root.txt"]);

    // Browse nested child folder
    const browseChild = await app.inject({
      method: "GET",
      url: `/api/files?folderId=${childFolderId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(browseChild.statusCode).toBe(200);
    expect(browseChild.json().isSearch).toBe(false);
    expect(browseChild.json().breadcrumbs).toEqual([
      { id: rootFolderId, name: "Học tập" },
      { id: childFolderId, name: "Toán" },
    ]);
    expect(browseChild.json().folders).toEqual([]);
    expect(browseChild.json().files).toHaveLength(1);
    expect(browseChild.json().files[0].name).toBe("algebra.pdf");
    expect(browseChild.json().files[0].tags).toEqual(["Math", "Exam"]);

    // Missing folderId -> 404
    const browseMissing = await app.inject({
      method: "GET",
      url: `/api/files?folderId=${missingFolderId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(browseMissing.statusCode).toBe(404);
    expect(browseMissing.json().error).toBe("FOLDER_NOT_FOUND");

    // Other user's folderId -> 404
    const browseOther = await app.inject({
      method: "GET",
      url: `/api/files?folderId=${otherUserFolderId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(browseOther.statusCode).toBe(404);
    expect(browseOther.json().error).toBe("FOLDER_NOT_FOUND");

    await app.close();
  });

  it("supports global search by q (name, description, tags), tag, and type with folderPath", async () => {
    const studyId = "20000000-0000-0000-0000-000000000001";
    const mathId = "20000000-0000-0000-0000-000000000002";

    const db = createFilesDb([
      { id: studyId, user_id: "u1", parent_id: null, name: "Học tập", description: "Thư mục chung", tags: ["school"] },
      { id: mathId, user_id: "u1", parent_id: studyId, name: "Toán", description: "Giải tích nâng cao", tags: ["calculus"] },
    ]);
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const app = await buildApp({ db, env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const createReadyFile = async (payload: any, driveFileId: string) => {
      const init = await app.inject({
        method: "POST",
        url: "/api/files/init-upload",
        headers: { authorization: `Bearer ${tokenA}` },
        payload,
      });
      await app.inject({
        method: "POST",
        url: `/api/files/${init.json().fileId}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { driveFileId },
      });
    };

    await createReadyFile(
      {
        name: "photo.png",
        mimeType: "image/png",
        sizeBytes: 50,
        folderId: mathId,
        description: "Chụp bảng",
        tags: ["board", "school"],
      },
      "g-img"
    );
    await createReadyFile(
      {
        name: "notes.pdf",
        mimeType: "application/pdf",
        sizeBytes: 80,
        folderId: studyId,
        description: "Tóm tắt",
        tags: ["summary"],
      },
      "g-doc"
    );
    await createReadyFile(
      {
        name: "backup.zip",
        mimeType: "application/zip",
        sizeBytes: 200,
        description: "Lưu trữ",
        tags: ["archive"],
      },
      "g-zip"
    );

    // Search by name
    const byName = await app.inject({
      method: "GET",
      url: "/api/files?q=photo",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byName.statusCode).toBe(200);
    expect(byName.json().isSearch).toBe(true);
    expect(byName.json().breadcrumbs).toEqual([]);
    expect(byName.json().folders).toEqual([]);
    expect(byName.json().files).toHaveLength(1);
    expect(byName.json().files[0].name).toBe("photo.png");
    expect(byName.json().files[0].folderPath).toBe("Học tập / Toán");

    // Search by description (matches both folder and file if applicable)
    const byDesc = await app.inject({
      method: "GET",
      url: `/api/files?q=${encodeURIComponent("Giải tích")}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byDesc.json().isSearch).toBe(true);
    expect(byDesc.json().folders).toHaveLength(1);
    expect(byDesc.json().folders[0].name).toBe("Toán");
    expect(byDesc.json().folders[0].folderPath).toBe("Học tập");

    // Search by q matching a tag
    const byQTag = await app.inject({
      method: "GET",
      url: "/api/files?q=summary",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byQTag.json().files).toHaveLength(1);
    expect(byQTag.json().files[0].name).toBe("notes.pdf");
    expect(byQTag.json().files[0].folderPath).toBe("Học tập");

    // Search by exact tag across folders and files
    const byTag = await app.inject({
      method: "GET",
      url: "/api/files?tag=school",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byTag.json().isSearch).toBe(true);
    expect(byTag.json().folders.map((f: any) => f.name)).toEqual(["Học tập"]);
    expect(byTag.json().files.map((f: any) => f.name)).toEqual(["photo.png"]);

    // Search by type=folder
    const byFolderType = await app.inject({
      method: "GET",
      url: "/api/files?type=folder",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byFolderType.json().isSearch).toBe(true);
    expect(byFolderType.json().files).toEqual([]);
    expect(byFolderType.json().folders).toHaveLength(2);

    // Search by type=image
    const byImageType = await app.inject({
      method: "GET",
      url: "/api/files?type=image",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byImageType.json().isSearch).toBe(true);
    expect(byImageType.json().folders).toEqual([]);
    expect(byImageType.json().files.map((f: any) => f.name)).toEqual(["photo.png"]);

    // Search by type=archive
    const byArchiveType = await app.inject({
      method: "GET",
      url: "/api/files?type=archive",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(byArchiveType.json().files.map((f: any) => f.name)).toEqual(["backup.zip"]);
    expect(byArchiveType.json().files[0].folderPath).toBe("");

    await app.close();
  });

  it("returns distinct sorted tags from folders and ready files without calling Drive", async () => {
    const db = createFilesDb([
      { id: "30000000-0000-0000-0000-000000000001", user_id: "u1", parent_id: null, name: "A", tags: ["zeta", "alpha"] },
      { id: "30000000-0000-0000-0000-000000000002", user_id: "u2", parent_id: null, name: "B", tags: ["other-user"] },
    ]);
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const app = await buildApp({ db, env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    // Pending file tag should not appear
    const pendingInit = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "p.txt", mimeType: "text/plain", sizeBytes: 5, tags: ["pending-tag"] },
    });
    expect(pendingInit.statusCode).toBe(201);

    // Ready file tag should appear
    const readyInit = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "r.txt", mimeType: "text/plain", sizeBytes: 5, tags: ["beta", "alpha"] },
    });
    await app.inject({
      method: "POST",
      url: `/api/files/${readyInit.json().fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "g-ready" },
    });

    vi.clearAllMocks();
    const tagsRes = await app.inject({
      method: "GET",
      url: "/api/files/tags",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(tagsRes.statusCode).toBe(200);
    expect(tagsRes.json()).toEqual({ tags: ["alpha", "beta", "zeta"] });
    expect(drive.ensureUserFolder).not.toHaveBeenCalled();
    expect(drive.createResumableUploadUrl).not.toHaveBeenCalled();
    expect(drive.verifyFileInFolder).not.toHaveBeenCalled();
    expect(drive.downloadFile).not.toHaveBeenCalled();
    expect(drive.deleteFile).not.toHaveBeenCalled();

    await app.close();
  });

  it("rejects init-upload on unknown folderId and supports PATCH /api/files/:id", async () => {
    const folderId = "40000000-0000-0000-0000-000000000001";
    const missingFolderId = "40000000-0000-0000-0000-000000000099";
    const db = createFilesDb([
      { id: folderId, user_id: "u1", parent_id: null, name: "Work", tags: [] },
    ]);
    const drive: DriveClient = {
      ensureUserFolder: vi.fn().mockResolvedValue("folder-u1"),
      createResumableUploadUrl: vi.fn().mockResolvedValue("https://drive.example/upload"),
      verifyFileInFolder: vi.fn().mockResolvedValue(true),
      downloadFile: vi.fn(),
      deleteFile: vi.fn(),
    };
    const app = await buildApp({ db, env, drive });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    // init-upload with unknown folderId -> 404
    const badInit = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "x.txt", mimeType: "text/plain", sizeBytes: 5, folderId: missingFolderId },
    });
    expect(badInit.statusCode).toBe(404);
    expect(badInit.json().error).toBe("FOLDER_NOT_FOUND");

    // init-upload valid
    const init = await app.inject({
      method: "POST",
      url: "/api/files/init-upload",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "old.txt", mimeType: "text/plain", sizeBytes: 5 },
    });
    const { fileId } = init.json();
    await app.inject({
      method: "POST",
      url: `/api/files/${fileId}/complete`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { driveFileId: "g-patch" },
    });

    // PATCH by other user -> 404
    const patchOther = await app.inject({
      method: "PATCH",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { name: "hacked.txt" },
    });
    expect(patchOther.statusCode).toBe(404);
    expect(patchOther.json().error).toBe("NOT_FOUND");

    // PATCH whitespace-only name -> 400
    const patchBlankName = await app.inject({
      method: "PATCH",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: "   " },
    });
    expect(patchBlankName.statusCode).toBe(400);
    expect(patchBlankName.json().error).toBe("INVALID_INPUT");

    // PATCH to missing folder -> 404
    const patchBadFolder = await app.inject({
      method: "PATCH",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { folderId: missingFolderId },
    });
    expect(patchBadFolder.statusCode).toBe(404);
    expect(patchBadFolder.json().error).toBe("FOLDER_NOT_FOUND");

    // PATCH name, description, tags, and move into folderId
    const patchMoveIn = await app.inject({
      method: "PATCH",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        name: "renamed.txt",
        description: "  New desc  ",
        tags: ["tag1", "Tag1", "tag2"],
        folderId,
      },
    });
    expect(patchMoveIn.statusCode).toBe(200);
    expect(patchMoveIn.json().file).toMatchObject({
      id: fileId,
      name: "renamed.txt",
      description: "New desc",
      tags: ["tag1", "tag2"],
      folderId,
    });

    // PATCH move back to root (folderId: null) and clear description
    const patchRoot = await app.inject({
      method: "PATCH",
      url: `/api/files/${fileId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { folderId: null, description: "   " },
    });
    expect(patchRoot.statusCode).toBe(200);
    expect(patchRoot.json().file).toMatchObject({
      id: fileId,
      name: "renamed.txt",
      description: null,
      folderId: null,
    });

    await app.close();
  });
});
