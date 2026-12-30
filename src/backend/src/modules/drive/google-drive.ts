import { Readable } from "node:stream";
import { DriveAuthError, DriveQuotaError, type DriveClient } from "./types.js";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleDriveConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  rootFolderId?: string;
}

export function createGoogleDriveClient(config: GoogleDriveConfig): DriveClient {
  let cachedToken: { value: string; expiresAt: number } | null = null;
  let cachedRootId = config.rootFolderId || "";

  async function getAccessToken(): Promise<string> {
    if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
      return cachedToken.value;
    }
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      if (text.includes("invalid_grant")) throw new DriveAuthError();
      throw new Error(`Failed to refresh Google token: ${res.status}`);
    }
    const data = (await res.json()) as { access_token: string; expires_in: number };
    cachedToken = {
      value: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return cachedToken.value;
  }

  async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await getAccessToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 401) throw new DriveAuthError(body);
      if (res.status === 403 && body.includes("storageQuotaExceeded")) {
        throw new DriveQuotaError(body);
      }
      throw new Error(`Google Drive API error ${res.status}: ${body}`);
    }
    return res;
  }

  async function findOrCreateFolder(name: string, parentId?: string): Promise<string> {
    const parentClause = parentId ? ` and '${parentId}' in parents` : "";
    const q = encodeURIComponent(
      `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`
    );
    const listRes = await driveFetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=1`);
    const listData = (await listRes.json()) as { files?: { id: string }[] };
    if (listData.files?.[0]?.id) return listData.files[0].id;

    const createRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: "application/vnd.google-apps.folder",
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const created = (await createRes.json()) as { id: string };
    return created.id;
  }

  return {
    async ensureUserFolder(userId: string) {
      if (!cachedRootId) {
        cachedRootId = await findOrCreateFolder("MeHub");
      }
      return findOrCreateFolder(userId, cachedRootId);
    },

    async createResumableUploadUrl({ folderId, name, mimeType, sizeBytes, origin }) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(sizeBytes),
      };
      if (origin) headers["Origin"] = origin;

      const res = await driveFetch(DRIVE_UPLOAD_API, {
        method: "POST",
        headers,
        body: JSON.stringify({ name, parents: [folderId] }),
      });
      const location = res.headers.get("location");
      if (!location) throw new Error("Google Drive did not return resumable upload URL");
      return location;
    },

    async verifyFileInFolder(driveFileId: string, folderId: string) {
      const encodedId = encodeURIComponent(driveFileId);
      const res = await driveFetch(`${DRIVE_API}/files/${encodedId}?fields=id,parents,trashed`);
      const data = (await res.json()) as { parents?: string[]; trashed?: boolean };
      return !data.trashed && Boolean(data.parents?.includes(folderId));
    },

    async downloadFile(driveFileId: string) {
      const encodedId = encodeURIComponent(driveFileId);
      const metaRes = await driveFetch(`${DRIVE_API}/files/${encodedId}?fields=mimeType`);
      const meta = (await metaRes.json()) as { mimeType?: string };
      const fileRes = await driveFetch(`${DRIVE_API}/files/${encodedId}?alt=media`);
      if (!fileRes.body) throw new Error("Empty Google Drive download stream");
      return {
        stream: Readable.fromWeb(fileRes.body as any),
        mimeType: meta.mimeType || "application/octet-stream",
      };
    },

    async deleteFile(driveFileId: string) {
      const encodedId = encodeURIComponent(driveFileId);
      const token = await getAccessToken();
      const res = await fetch(`${DRIVE_API}/files/${encodedId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok && res.status !== 404) {
        const body = await res.text();
        if (res.status === 401) throw new DriveAuthError(body);
        throw new Error(`Failed to delete Drive file: ${res.status} ${body}`);
      }
    },
  };
}
