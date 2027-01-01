import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import type { Archiver } from "archiver";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const require = createRequire(import.meta.url);
const createZipArchive = require("archiver") as (
  format: "zip",
  options?: { zlib?: { level?: number } }
) => Archiver;
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";
import type { DriveClient } from "../drive/types.js";
import {
  type FolderRow,
  handleDriveError,
  idParamSchema,
  mapFolder,
  normalizeDescription,
  normalizeTags,
  tagsSchema,
} from "./shared.js";

const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(255),
  parentId: z.string().uuid().nullable().optional(),
  description: z.string().nullable().optional(),
  tags: tagsSchema,
  onConflict: z.enum(["error", "reuse"]).default("error"),
});

const patchFolderSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  tags: tagsSchema,
  parentId: z.string().uuid().nullable().optional(),
});

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

async function deleteWithConcurrency(
  ids: string[],
  limit: number,
  worker: (id: string) => Promise<void>
): Promise<void> {
  if (ids.length === 0) return;
  let nextIndex = 0;
  let firstError: unknown = null;
  let hasError = false;

  const runners = Array.from({ length: Math.min(limit, ids.length) }, async () => {
    while (!hasError) {
      const idx = nextIndex++;
      if (idx >= ids.length) break;
      try {
        await worker(ids[idx]);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        break;
      }
    }
  });

  await Promise.all(runners);
  if (hasError) throw firstError;
}

export function registerFolderRoutes(
  app: FastifyInstance,
  db: DbClient,
  drive: DriveClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/folders/tree", { preHandler: requireAuth }, async (request) => {
    const res = await db.query<{ id: string; parent_id: string | null; name: string }>(
      `SELECT id, parent_id, name
       FROM folders
       WHERE user_id = $1
       ORDER BY name ASC`,
      [request.authUser!.id]
    );
    return {
      folders: res.rows.map((row) => ({
        id: row.id,
        parentId: row.parent_id ?? null,
        name: row.name,
      })),
    };
  });

  app.post("/api/folders", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createFolderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const userId = request.authUser!.id;
    const { name, onConflict } = parsed.data;
    const parentId = parsed.data.parentId ?? null;
    const description = normalizeDescription(parsed.data.description);
    const tags = normalizeTags(parsed.data.tags);

    if (parentId !== null) {
      const parentRes = await db.query<{ id: string }>(
        `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [parentId, userId]
      );
      if (!parentRes.rows[0]) {
        return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
      }
    }

    const existingRes = await db.query<FolderRow>(
      `SELECT id, parent_id, name, description, tags, created_at, updated_at
       FROM folders
       WHERE user_id = $1
         AND parent_id IS NOT DISTINCT FROM $2
         AND LOWER(name) = LOWER($3)
       LIMIT 1`,
      [userId, parentId, name]
    );

    if (existingRes.rows[0]) {
      if (onConflict === "reuse") {
        return reply.code(200).send({ folder: mapFolder(existingRes.rows[0]) });
      }
      return reply.code(409).send({ error: "FOLDER_NAME_EXISTS" });
    }

    try {
      const insertRes = await db.query<FolderRow>(
        `INSERT INTO folders (user_id, parent_id, name, description, tags)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, parent_id, name, description, tags, created_at, updated_at`,
        [userId, parentId, name, description, tags]
      );
      return reply.code(201).send({ folder: mapFolder(insertRes.rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        if (onConflict === "reuse") {
          const retryRes = await db.query<FolderRow>(
            `SELECT id, parent_id, name, description, tags, created_at, updated_at
             FROM folders
             WHERE user_id = $1
               AND parent_id IS NOT DISTINCT FROM $2
               AND LOWER(name) = LOWER($3)
             LIMIT 1`,
            [userId, parentId, name]
          );
          if (retryRes.rows[0]) {
            return reply.code(200).send({ folder: mapFolder(retryRes.rows[0]) });
          }
        }
        return reply.code(409).send({ error: "FOLDER_NAME_EXISTS" });
      }
      throw err;
    }
  });

  app.get("/api/folders/:id/stats", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const userId = request.authUser!.id;

    const existsRes = await db.query<{ id: string }>(
      `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!existsRes.rows[0]) {
      return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
    }

    const statsRes = await db.query<{
      folder_count: string | number;
      file_count: string | number;
      total_bytes: string | number;
    }>(
      `WITH RECURSIVE subtree AS (
         SELECT id FROM folders WHERE id = $1 AND user_id = $2
         UNION ALL
         SELECT f.id FROM folders f
         JOIN subtree s ON f.parent_id = s.id
         WHERE f.user_id = $2
       )
       SELECT
         (SELECT COUNT(*)::int FROM subtree WHERE id <> $1) AS folder_count,
         (SELECT COUNT(*)::int FROM files WHERE user_id = $2 AND status = 'ready' AND folder_id IN (SELECT id FROM subtree)) AS file_count,
         (SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM files WHERE user_id = $2 AND status = 'ready' AND folder_id IN (SELECT id FROM subtree)) AS total_bytes`,
      [id, userId]
    );

    const row = statsRes.rows[0];
    return {
      folderCount: Number(row?.folder_count ?? 0),
      fileCount: Number(row?.file_count ?? 0),
      totalBytes: Number(row?.total_bytes ?? 0),
    };
  });

  app.get("/api/folders/:id/download", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const userId = request.authUser!.id;

    const rootRes = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    const rootFolder = rootRes.rows[0];
    if (!rootFolder) {
      return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
    }

    const sanitizeSegment = (segment: string) => segment.replace(/[\\/]+/g, "_").trim() || "unnamed";

    const subtreeRes = await db.query<{ id: string; parent_id: string | null; name: string }>(
      `WITH RECURSIVE subtree AS (
         SELECT id, parent_id, name
         FROM folders
         WHERE id = $1 AND user_id = $2
         UNION ALL
         SELECT f.id, f.parent_id, f.name
         FROM folders f
         JOIN subtree s ON f.parent_id = s.id
         WHERE f.user_id = $2
       )
       SELECT id, parent_id, name FROM subtree`,
      [id, userId]
    );

    const folderMap = new Map<string, { parentId: string | null; name: string }>();
    for (const row of subtreeRes.rows) {
      folderMap.set(row.id, { parentId: row.parent_id ?? null, name: sanitizeSegment(row.name) });
    }

    const folderPathCache = new Map<string, string>();
    const resolveZipFolderPath = (folderId: string): string => {
      const cached = folderPathCache.get(folderId);
      if (cached !== undefined) return cached;
      const node = folderMap.get(folderId);
      if (!node) return sanitizeSegment(rootFolder.name);
      if (folderId === id || !node.parentId || !folderMap.has(node.parentId)) {
        folderPathCache.set(folderId, node.name);
        return node.name;
      }
      const parentPath = resolveZipFolderPath(node.parentId);
      const fullPath = `${parentPath}/${node.name}`;
      folderPathCache.set(folderId, fullPath);
      return fullPath;
    };

    const filesRes = await db.query<{
      folder_id: string;
      name: string;
      drive_file_id: string;
    }>(
      `WITH RECURSIVE subtree AS (
         SELECT id FROM folders WHERE id = $1 AND user_id = $2
         UNION ALL
         SELECT f.id FROM folders f
         JOIN subtree s ON f.parent_id = s.id
         WHERE f.user_id = $2
       )
       SELECT folder_id, name, drive_file_id
       FROM files
       WHERE user_id = $2
         AND status = 'ready'
         AND drive_file_id IS NOT NULL
         AND folder_id IN (SELECT id FROM subtree)`,
      [id, userId]
    );

    // Pre-fetch folder paths and track folders containing files so empty dirs are also added.
    const nonEmptyFolderIds = new Set<string>();
    const entries = filesRes.rows.map((file) => {
      nonEmptyFolderIds.add(file.folder_id);
      const dirPath = resolveZipFolderPath(file.folder_id);
      return {
        driveFileId: file.drive_file_id,
        zipPath: `${dirPath}/${sanitizeSegment(file.name)}`,
      };
    });

    const archive = createZipArchive("zip", { zlib: { level: 6 } });
    const output = new PassThrough();
    archive.pipe(output);

    const zipName = `${sanitizeSegment(rootFolder.name)}.zip`;
    reply.header("Content-Type", "application/zip");
    reply.header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`);

    // Stream files asynchronously into the archive while Fastify streams `output` to the client.
    void (async () => {
      try {
        // Ensure root and any empty subfolders exist inside the zip.
        for (const folderId of folderMap.keys()) {
          if (folderId === id || !nonEmptyFolderIds.has(folderId)) {
            archive.append(Buffer.alloc(0), { name: `${resolveZipFolderPath(folderId)}/` });
          }
        }
        for (const entry of entries) {
          const { stream } = await drive.downloadFile(entry.driveFileId);
          archive.append(stream, { name: entry.zipPath });
        }
        await archive.finalize();
      } catch (err) {
        archive.abort();
        output.destroy(err instanceof Error ? err : new Error(String(err)));
      }
    })();

    return reply.send(output);
  });

  app.patch("/api/folders/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const parsed = patchFolderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const { id } = paramsParsed.data;
    const userId = request.authUser!.id;

    const existingRes = await db.query<FolderRow>(
      `SELECT id, parent_id, name, description, tags, created_at, updated_at
       FROM folders
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [id, userId]
    );
    if (!existingRes.rows[0]) {
      return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
    }

    const { name, description, tags, parentId } = parsed.data;
    if (parentId !== undefined && parentId !== null) {
      if (parentId === id) {
        return reply.code(400).send({ error: "INVALID_MOVE_TARGET" });
      }
      const targetRes = await db.query<{ id: string }>(
        `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [parentId, userId]
      );
      if (!targetRes.rows[0]) {
        return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
      }
      const descRes = await db.query<{ found: number }>(
        `WITH RECURSIVE descendants AS (
           SELECT id FROM folders WHERE id = $1 AND user_id = $2
           UNION ALL
           SELECT f.id FROM folders f
           JOIN descendants d ON f.parent_id = d.id
           WHERE f.user_id = $2
         )
         SELECT 1 AS found FROM descendants WHERE id = $3 LIMIT 1`,
        [id, userId, parentId]
      );
      if (descRes.rows[0]) {
        return reply.code(400).send({ error: "INVALID_MOVE_TARGET" });
      }
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (name !== undefined) {
      params.push(name);
      sets.push(`name = $${params.length}`);
    }
    if (description !== undefined) {
      params.push(normalizeDescription(description));
      sets.push(`description = $${params.length}`);
    }
    if (tags !== undefined) {
      params.push(normalizeTags(tags));
      sets.push(`tags = $${params.length}`);
    }
    if (parentId !== undefined) {
      params.push(parentId);
      sets.push(`parent_id = $${params.length}`);
    }

    sets.push("updated_at = now()");
    params.push(id, userId);

    try {
      const updatedRes = await db.query<FolderRow>(
        `UPDATE folders
         SET ${sets.join(", ")}
         WHERE id = $${params.length - 1} AND user_id = $${params.length}
         RETURNING id, parent_id, name, description, tags, created_at, updated_at`,
        params
      );
      return reply.code(200).send({ folder: mapFolder(updatedRes.rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.code(409).send({ error: "FOLDER_NAME_EXISTS" });
      }
      throw err;
    }
  });

  app.delete("/api/folders/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const userId = request.authUser!.id;

    const existingRes = await db.query<{ id: string }>(
      `SELECT id FROM folders WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!existingRes.rows[0]) {
      return reply.code(404).send({ error: "FOLDER_NOT_FOUND" });
    }

    const filesRes = await db.query<{ drive_file_id: string }>(
      `WITH RECURSIVE subtree AS (
         SELECT id FROM folders WHERE id = $1 AND user_id = $2
         UNION ALL
         SELECT f.id FROM folders f
         JOIN subtree s ON f.parent_id = s.id
         WHERE f.user_id = $2
       )
       SELECT drive_file_id
       FROM files
       WHERE user_id = $2
         AND folder_id IN (SELECT id FROM subtree)
         AND drive_file_id IS NOT NULL`,
      [id, userId]
    );

    const driveIds = filesRes.rows.map((r) => r.drive_file_id);
    try {
      await deleteWithConcurrency(driveIds, 3, (driveFileId) => drive.deleteFile(driveFileId));
    } catch (err) {
      return handleDriveError(err, reply);
    }

    await db.query(`DELETE FROM folders WHERE id = $1 AND user_id = $2`, [id, userId]);
    return reply.code(204).send();
  });
}
