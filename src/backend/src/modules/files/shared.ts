import type { FastifyReply } from "fastify";
import { z } from "zod";
import { DriveAuthError, DriveQuotaError } from "../drive/types.js";

export const idParamSchema = z.object({
  id: z.string().uuid(),
});

export const tagsSchema = z.array(z.string().trim().max(50)).max(20).optional();

export function normalizeTags(tags?: string[]): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim().slice(0, 50);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= 20) break;
  }
  return result;
}

export function normalizeDescription(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

export interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  description: string | null;
  tags: string[] | null;
  folder_path?: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export function mapFolder(row: FolderRow) {
  return {
    id: row.id,
    parentId: row.parent_id ?? null,
    name: row.name,
    description: row.description ?? null,
    tags: row.tags ?? [],
    ...(row.folder_path !== undefined ? { folderPath: row.folder_path } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export interface FileRow {
  id: string;
  folder_id?: string | null;
  name: string;
  description?: string | null;
  tags?: string[] | null;
  folder_path?: string | null;
  mime_type: string;
  size_bytes: string | number;
  status: string;
  created_at: string | Date;
  updated_at: string | Date;
}

export function mapFile(row: FileRow) {
  return {
    id: row.id,
    folderId: row.folder_id ?? null,
    name: row.name,
    description: row.description ?? null,
    tags: row.tags ?? [],
    ...(row.folder_path !== undefined ? { folderPath: row.folder_path } : {}),
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    status: row.status,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function handleDriveError(err: unknown, reply: FastifyReply) {
  if (err instanceof DriveAuthError) {
    return reply.code(502).send({ error: "DRIVE_AUTH_ERROR", message: err.message });
  }
  if (err instanceof DriveQuotaError) {
    return reply.code(507).send({ error: "DRIVE_QUOTA_EXCEEDED", message: err.message });
  }
  throw err;
}
