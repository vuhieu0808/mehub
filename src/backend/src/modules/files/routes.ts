import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import type { DriveClient } from "../drive/types.js";
import {
  handleDriveError,
  idParamSchema,
  mapFile,
  mapFolder,
  normalizeDescription,
  normalizeTags,
  tagsSchema,
  type FileRow,
  type FolderRow,
} from "./shared.js";

const initUploadSchema = z.object({
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(150).default("application/octet-stream"),
  sizeBytes: z.number().int().positive(),
  folderId: z.string().uuid().nullable().optional(),
  description: z.string().nullable().optional(),
  tags: tagsSchema,
});

const patchFileSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  tags: tagsSchema,
  folderId: z.string().uuid().nullable().optional(),
});

const completeSchema = z.object({
  driveFileId: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9_-]+$/),
});

const fileTypeSchema = z.enum([
  "all",
  "folder",
  "image",
  "video",
  "audio",
  "document",
  "archive",
  "other",
]);

const listFilesQuerySchema = z.object({
  folderId: z.string().uuid().optional(),
  q: z.string().optional(),
  type: fileTypeSchema.optional(),
  tag: z.string().optional(),
});

const IMAGE_MIME_SQL = "fi.mime_type ILIKE 'image/%'";
const VIDEO_MIME_SQL = "fi.mime_type ILIKE 'video/%'";
const AUDIO_MIME_SQL = "fi.mime_type ILIKE 'audio/%'";
const ARCHIVE_MIME_SQL =
  "(fi.mime_type ILIKE '%zip%' OR fi.mime_type ILIKE '%rar%' OR fi.mime_type ILIKE '%tar%' OR fi.mime_type ILIKE '%7z%' OR fi.mime_type ILIKE '%gzip%' OR fi.mime_type ILIKE '%compressed%')";
const DOCUMENT_MIME_SQL =
  "(fi.mime_type ILIKE 'text/%' OR fi.mime_type ILIKE '%pdf%' OR fi.mime_type ILIKE '%document%' OR fi.mime_type ILIKE '%sheet%' OR fi.mime_type ILIKE '%presentation%' OR fi.mime_type ILIKE '%json%' OR fi.mime_type ILIKE '%xml%' OR fi.mime_type ILIKE '%msword%' OR fi.mime_type ILIKE '%officedocument%')";

function buildMimeFilterSql(type: z.infer<typeof fileTypeSchema>): string | null {
  switch (type) {
    case "image":
      return IMAGE_MIME_SQL;
    case "video":
      return VIDEO_MIME_SQL;
    case "audio":
      return AUDIO_MIME_SQL;
    case "archive":
      return ARCHIVE_MIME_SQL;
    case "document":
      return DOCUMENT_MIME_SQL;
    case "other":
      return `NOT (${IMAGE_MIME_SQL} OR ${VIDEO_MIME_SQL} OR ${AUDIO_MIME_SQL} OR ${ARCHIVE_MIME_SQL} OR ${DOCUMENT_MIME_SQL})`;
    default:
      return null;
  }
}

const FOLDER_PATHS_CTE = `
WITH RECURSIVE folder_paths AS (
  SELECT id, name, parent_id, name::text AS path
  FROM folders
  WHERE user_id = $1 AND parent_id IS NULL
  UNION ALL
  SELECT f.id, f.name, f.parent_id, fp.path || ' / ' || f.name
  FROM folders f
  INNER JOIN folder_paths fp ON f.parent_id = fp.id
  WHERE f.user_id = $1
)`;

export function registerFileRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: Env,
  drive: DriveClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/files/tags", { preHandler: requireAuth }, async (request) => {
    const userId = request.authUser!.id;
    const res = await db.query<{ tag: string }>(
      `SELECT DISTINCT t AS tag
       FROM (
         SELECT unnest(tags) AS t FROM folders WHERE user_id = $1
         UNION
         SELECT unnest(tags) AS t FROM files WHERE user_id = $1 AND status = 'ready'
       ) sub
       WHERE btrim(t) <> ''
       ORDER BY LOWER(t) ASC, t ASC`,
      [userId]
    );
    return { tags: res.rows.map((r) => r.tag) };
  });

  app.get("/api/files", { preHandler: requireAuth }, async (request, reply) => {
    const queryParsed = listFilesQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }
    const query = queryParsed.data;
    const userId = request.authUser!.id;
    const q = query.q?.trim() ?? "";
    const tag = query.tag?.trim() ?? "";
    const type = query.type ?? "all";
    const isSearch = Boolean(q || tag || type !== "all");

    if (!isSearch) {
      let breadcrumbs: { id: string; name: string }[] = [];
      const targetFolderId = query.folderId ?? null;

      if (targetFolderId) {
        const existsRes = await db.query<{ id: string }>(
          `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
          [targetFolderId, userId]
        );
        if (!existsRes.rows[0]) {
          return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
        }
        const crumbsRes = await db.query<{ id: string; name: string }>(
          `WITH RECURSIVE ancestors AS (
             SELECT id, parent_id, name, 0 AS depth
             FROM folders
             WHERE id = $1 AND user_id = $2
             UNION ALL
             SELECT f.id, f.parent_id, f.name, a.depth + 1
             FROM folders f
             INNER JOIN ancestors a ON f.id = a.parent_id
             WHERE f.user_id = $2
           )
           SELECT id, name FROM ancestors ORDER BY depth DESC`,
          [targetFolderId, userId]
        );
        breadcrumbs = crumbsRes.rows;
      }

      const [foldersRes, filesRes] = await Promise.all([
        db.query<FolderRow>(
          `SELECT * FROM folders
           WHERE user_id = $1 AND parent_id IS NOT DISTINCT FROM $2
           ORDER BY LOWER(name) ASC`,
          [userId, targetFolderId]
        ),
        db.query<FileRow>(
          `SELECT * FROM files
           WHERE user_id = $1 AND status = 'ready' AND folder_id IS NOT DISTINCT FROM $2
           ORDER BY created_at DESC`,
          [userId, targetFolderId]
        ),
      ]);

      return {
        breadcrumbs,
        folders: foldersRes.rows.map(mapFolder),
        files: filesRes.rows.map(mapFile),
        isSearch: false,
      };
    }

    // Search mode
    let folders: ReturnType<typeof mapFolder>[] = [];
    if (type === "all" || type === "folder") {
      const fParams: unknown[] = [userId];
      const fConditions = ["f.user_id = $1"];
      if (q) {
        fParams.push(`%${q}%`);
        const idx = fParams.length;
        fConditions.push(
          `(f.name ILIKE $${idx} OR COALESCE(f.description, '') ILIKE $${idx} OR EXISTS (SELECT 1 FROM unnest(f.tags) t WHERE t ILIKE $${idx}))`
        );
      }
      if (tag) {
        fParams.push(tag);
        fConditions.push(`$${fParams.length} = ANY(f.tags)`);
      }
      const foldersRes = await db.query<FolderRow>(
        `${FOLDER_PATHS_CTE}
         SELECT f.*, COALESCE(fp.path, '') AS folder_path
         FROM folders f
         LEFT JOIN folder_paths fp ON fp.id = f.parent_id
         WHERE ${fConditions.join(" AND ")}
         ORDER BY LOWER(f.name) ASC`,
        fParams
      );
      folders = foldersRes.rows.map(mapFolder);
    }

    let files: ReturnType<typeof mapFile>[] = [];
    if (type !== "folder") {
      const fiParams: unknown[] = [userId];
      const fiConditions = ["fi.user_id = $1", "fi.status = 'ready'"];
      if (q) {
        fiParams.push(`%${q}%`);
        const idx = fiParams.length;
        fiConditions.push(
          `(fi.name ILIKE $${idx} OR COALESCE(fi.description, '') ILIKE $${idx} OR EXISTS (SELECT 1 FROM unnest(fi.tags) t WHERE t ILIKE $${idx}))`
        );
      }
      if (tag) {
        fiParams.push(tag);
        fiConditions.push(`$${fiParams.length} = ANY(fi.tags)`);
      }
      const mimeSql = buildMimeFilterSql(type);
      if (mimeSql) {
        fiConditions.push(mimeSql);
      }
      const filesRes = await db.query<FileRow>(
        `${FOLDER_PATHS_CTE}
         SELECT fi.*, COALESCE(fp.path, '') AS folder_path
         FROM files fi
         LEFT JOIN folder_paths fp ON fp.id = fi.folder_id
         WHERE ${fiConditions.join(" AND ")}
         ORDER BY fi.created_at DESC`,
        fiParams
      );
      files = filesRes.rows.map(mapFile);
    }

    return {
      breadcrumbs: [],
      folders,
      files,
      isSearch: true,
    };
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
    const targetFolderId = parsed.data.folderId ?? null;

    if (targetFolderId) {
      const folderCheck = await db.query<{ id: string }>(
        `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [targetFolderId, userId]
      );
      if (!folderCheck.rows[0]) {
        return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
      }
    }

    try {
      const userRes = await db.query<{ drive_folder_id: string | null }>(
        `SELECT drive_folder_id FROM users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      let driveFolderId = userRes.rows[0]?.drive_folder_id ?? null;
      if (!driveFolderId) {
        driveFolderId = await drive.ensureUserFolder(userId);
        await db.query(`UPDATE users SET drive_folder_id = $1 WHERE id = $2`, [
          driveFolderId,
          userId,
        ]);
      }

      const fileRes = await db.query<{ id: string }>(
        `INSERT INTO files (user_id, folder_id, name, description, tags, mime_type, size_bytes, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
         RETURNING id`,
        [
          userId,
          targetFolderId,
          parsed.data.name.trim(),
          normalizeDescription(parsed.data.description),
          normalizeTags(parsed.data.tags),
          parsed.data.mimeType,
          parsed.data.sizeBytes,
        ]
      );

      const uploadUrl = await drive.createResumableUploadUrl({
        folderId: driveFolderId,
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

  app.patch("/api/files/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const parsed = patchFileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const { id } = paramsParsed.data;
    const userId = request.authUser!.id;

    const existing = await db.query<FileRow>(
      `SELECT * FROM files WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!existing.rows[0]) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }

    if (parsed.data.folderId !== undefined && parsed.data.folderId !== null) {
      const folderCheck = await db.query<{ id: string }>(
        `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [parsed.data.folderId, userId]
      );
      if (!folderCheck.rows[0]) {
        return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
      }
    }

    const params: unknown[] = [id, userId];
    const sets: string[] = [];

    if (parsed.data.name !== undefined) {
      params.push(parsed.data.name.trim());
      sets.push(`name = $${params.length}`);
    }
    if (parsed.data.description !== undefined) {
      params.push(normalizeDescription(parsed.data.description));
      sets.push(`description = $${params.length}`);
    }
    if (parsed.data.tags !== undefined) {
      params.push(normalizeTags(parsed.data.tags));
      sets.push(`tags = $${params.length}`);
    }
    if (parsed.data.folderId !== undefined) {
      params.push(parsed.data.folderId);
      sets.push(`folder_id = $${params.length}`);
    }

    sets.push("updated_at = now()");

    const updated = await db.query<FileRow>(
      `UPDATE files SET ${sets.join(", ")} WHERE id = $1 AND user_id = $2 RETURNING *`,
      params
    );
    return { file: mapFile(updated.rows[0]) };
  });

  app.post("/api/files/:id/complete", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const parsed = completeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const userId = request.authUser!.id;

    const existing = await db.query<{ id: string; status: string }>(
      `SELECT id, status FROM files WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!existing.rows[0]) return reply.code(404).send({ error: "NOT_FOUND" });
    if (existing.rows[0].status !== "pending") {
      return reply.code(409).send({ error: "FILE_ALREADY_READY" });
    }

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
         WHERE id = $2 AND user_id = $3 AND status = 'pending'
         RETURNING *`,
        [parsed.data.driveFileId, id, userId]
      );
      if (!updated.rows[0]) {
        return reply.code(409).send({ error: "FILE_ALREADY_READY" });
      }
      return { file: mapFile(updated.rows[0]) };
    } catch (err: any) {
      if (err?.code === "23505") {
        return reply.code(409).send({ error: "DRIVE_FILE_ALREADY_LINKED" });
      }
      return handleDriveError(err, reply);
    }
  });

  app.get("/api/files/:id/download", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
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
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const existing = await db.query<{ drive_file_id: string | null }>(
      `SELECT drive_file_id FROM files WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, request.authUser!.id]
    );
    const row = existing.rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    if (row.drive_file_id) {
      try {
        await drive.deleteFile(row.drive_file_id);
      } catch (err) {
        return handleDriveError(err, reply);
      }
    }

    await db.query(`DELETE FROM files WHERE id = $1 AND user_id = $2`, [
      id,
      request.authUser!.id,
    ]);
    return reply.code(204).send();
  });
}
