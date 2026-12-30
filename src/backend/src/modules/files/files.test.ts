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

function createFilesDb(): DbClient {
  const users = new Map<string, any>([
    ["u1", { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true, drive_folder_id: null }],
    ["u2", { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true, drive_folder_id: "folder-u2" }],
  ]);
  const files: any[] = [];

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
      if (sql.startsWith("insert into files")) {
        const id = `00000000-0000-0000-0000-${String(files.length + 1).padStart(12, "0")}`;
        const row = {
          id,
          user_id: params[0],
          name: params[1],
          mime_type: params[2],
          size_bytes: params[3],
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
});
