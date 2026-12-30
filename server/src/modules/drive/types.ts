import type { Readable } from "node:stream";

export class DriveAuthError extends Error {
  constructor(message = "Google Drive refresh token is invalid or expired") {
    super(message);
    this.name = "DriveAuthError";
  }
}

export class DriveQuotaError extends Error {
  constructor(message = "Google Drive storage quota exceeded") {
    super(message);
    this.name = "DriveQuotaError";
  }
}

export interface DriveClient {
  ensureUserFolder(userId: string): Promise<string>;
  createResumableUploadUrl(input: {
    folderId: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    origin?: string;
  }): Promise<string>;
  verifyFileInFolder(driveFileId: string, folderId: string): Promise<boolean>;
  downloadFile(driveFileId: string): Promise<{ stream: Readable; mimeType: string }>;
  deleteFile(driveFileId: string): Promise<void>;
}
