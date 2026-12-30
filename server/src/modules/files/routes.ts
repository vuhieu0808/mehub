import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { DriveAuthError, DriveQuotaError, type DriveClient } from "../drive/types.js";

const initUploadSchema = z.object({
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(150).default("application/octet-stream"),
  sizeBytes: z.number().int().positive(),
});

const completeSchema = z.object({
  driveFileId: z.string().min(1).max(200),
});

interface FileRow {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: string | number;
  status: string;
  created_at: string;
  updated_at: string;
}

function mapFile(row: FileRow) {
  return {
    id: row.id,
    name: row.name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function handleDriveError(err: unknown, reply: FastifyReply) {
  if (err instanceof DriveAuthError) {
    return reply.code(502).send({ error: "DRIVE_AUTH_ERROR", message: err.message });
  }
  if (err instanceof DriveQuotaError) {
    return reply.code(507).send({ error: "DRIVE_QUOTA_EXCEEDED", message: err.message });
  }
  throw err;
}

export function registerFileRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: Env,
  drive: DriveClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/files", { preHandler: requireAuth }, async (request) => {
    const query = request.query as { q?: string };
    const params: unknown[] = [request.authUser!.id];
    const conditions = ["user_id = $1", "status = 'ready'"];

    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(`name ILIKE $${params.length}`);
    }

    const res = await db.query<FileRow>(
      `SELECT * FROM files WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC`,
      params
    );
    return { files: res.rows.map(mapFile) };
  });

  app.post("/api/files/init-upload", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = initUploadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    if (parsed.data.sizeBytes > env.MAX_UPLOAD_BYTES) {
      return reply.code(413).send({ error: "FILE_TOO_LARGE", maxBytes: env.MAX_UPLOAD_BYTES });
    }

    const userId = request.authUser!.id;
    try {
      const userRes = await db.query<{ drive_folder_id: string | null }>(
        `SELECT drive_folder_id FROM users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      let folderId = userRes.rows[0]?.drive_folder_id ?? null;
      if (!folderId) {
        folderId = await drive.ensureUserFolder(userId);
        await db.query(`UPDATE users SET drive_folder_id = $1 WHERE id = $2`, [
          folderId,
          userId,
        ]);
      }

      const fileRes = await db.query<{ id: string }>(
        `INSERT INTO files (user_id, name, mime_type, size_bytes, status)
         VALUES ($1, $2, $3, $4, 'pending')
         RETURNING id`,
        [userId, parsed.data.name.trim(), parsed.data.mimeType, parsed.data.sizeBytes]
      );

      const uploadUrl = await drive.createResumableUploadUrl({
        folderId,
        name: parsed.data.name.trim(),
        mimeType: parsed.data.mimeType,
        sizeBytes: parsed.data.sizeBytes,
        origin: request.headers.origin,
      });

      return reply.code(201).send({ fileId: fileRes.rows[0].id, uploadUrl });
    } catch (err) {
      return handleDriveError(err, reply);
    }
  });

  app.post("/api/files/:id/complete", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = completeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const userId = request.authUser!.id;

    const existing = await db.query<{ id: string }>(
      `SELECT id FROM files WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!existing.rows[0]) return reply.code(404).send({ error: "NOT_FOUND" });

    const userRes = await db.query<{ drive_folder_id: string | null }>(
      `SELECT drive_folder_id FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    const folderId = userRes.rows[0]?.drive_folder_id;
    if (!folderId) return reply.code(400).send({ error: "FOLDER_NOT_INITIALIZED" });

    try {
      const valid = await drive.verifyFileInFolder(parsed.data.driveFileId, folderId);
      if (!valid) return reply.code(400).send({ error: "INVALID_DRIVE_FILE" });

      const updated = await db.query<FileRow>(
        `UPDATE files SET drive_file_id = $1, status = 'ready', updated_at = now()
         WHERE id = $2 AND user_id = $3
         RETURNING *`,
        [parsed.data.driveFileId, id, userId]
      );
      return { file: mapFile(updated.rows[0]) };
    } catch (err) {
      return handleDriveError(err, reply);
    }
  });

  app.get("/api/files/:id/download", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await db.query<{
      drive_file_id: string | null;
      name: string;
      mime_type: string;
    }>(`SELECT drive_file_id, name, mime_type FROM files WHERE id = $1 AND user_id = $2 LIMIT 1`, [
      id,
      request.authUser!.id,
    ]);
    const file = res.rows[0];
    if (!file || !file.drive_file_id) return reply.code(404).send({ error: "NOT_FOUND" });

    try {
      const { stream, mimeType } = await drive.downloadFile(file.drive_file_id);
      reply.header("Content-Type", mimeType || file.mime_type);
      reply.header(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`
      );
      return reply.send(stream);
    } catch (err) {
      return handleDriveError(err, reply);
    }
  });

  app.delete("/api/files/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await db.query<{ drive_file_id: string | null }>(
      `DELETE FROM files WHERE id = $1 AND user_id = $2 RETURNING drive_file_id`,
      [id, request.authUser!.id]
    );
    const removed = res.rows[0];
    if (!removed) return reply.code(404).send({ error: "NOT_FOUND" });

    if (removed.drive_file_id) {
      try {
        await drive.deleteFile(removed.drive_file_id);
      } catch (err) {
        return handleDriveError(err, reply);
      }
    }
    return reply.code(204).send();
  });
}
