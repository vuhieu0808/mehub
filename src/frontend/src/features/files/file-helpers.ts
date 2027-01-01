import {
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
} from "lucide-react";
import { ApiError } from "../../lib/api";
import type { FileTypeFilter } from "../../lib/types";

export const FILE_TYPE_OPTIONS: { value: FileTypeFilter; label: string }[] = [
  { value: "all", label: "Tất cả loại" },
  { value: "folder", label: "Thư mục" },
  { value: "image", label: "Hình ảnh" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Âm thanh" },
  { value: "document", label: "Tài liệu" },
  { value: "archive", label: "Tệp nén" },
  { value: "other", label: "Khác" },
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function getFileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return ImageIcon;
  if (mimeType.startsWith("video/")) return Film;
  if (mimeType.startsWith("audio/")) return Music;
  if (
    mimeType.includes("zip") ||
    mimeType.includes("rar") ||
    mimeType.includes("tar") ||
    mimeType.includes("compressed")
  ) {
    return FileArchive;
  }
  if (
    mimeType.startsWith("text/") ||
    mimeType.includes("pdf") ||
    mimeType.includes("document") ||
    mimeType.includes("json")
  ) {
    return FileText;
  }
  return FileIcon;
}

export function mapFileError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === "DRIVE_AUTH_ERROR" || err.status === 502) {
      return "Lỗi xác thực Google Drive (refresh token không hợp lệ hoặc đã hết hạn).";
    }
    if (err.code === "DRIVE_QUOTA_EXCEEDED" || err.status === 507) {
      return "Dung lượng Google Drive đã đầy. Vui lòng giải phóng dung lượng trước khi tải lên.";
    }
    if (err.code === "FILE_TOO_LARGE" || err.status === 413) {
      return "Tệp vượt quá dung lượng tối đa cho phép.";
    }
    if (err.code === "INVALID_DRIVE_FILE" || err.code === "FOLDER_NOT_INITIALIZED") {
      return "Không thể xác minh tệp trên Google Drive. Vui lòng thử tải lên lại.";
    }
    if (err.code === "FOLDER_NAME_EXISTS") {
      return "Đã tồn tại thư mục cùng tên trong thư mục hiện tại.";
    }
    if (err.code === "FOLDER_NOT_FOUND") {
      return "Không tìm thấy thư mục hoặc thư mục đã bị xóa.";
    }
    if (err.code === "INVALID_MOVE_TARGET") {
      return "Không thể di chuyển thư mục vào chính nó hoặc thư mục con của nó.";
    }
    if (err.code === "NOT_FOUND" || err.status === 404) {
      return "Không tìm thấy tệp hoặc tệp đã bị xóa.";
    }
    if (err.code === "INVALID_INPUT") {
      return "Thông tin tệp không hợp lệ.";
    }
    if (err.code === "DOWNLOAD_FAILED") {
      return "Không thể tải xuống tệp. Vui lòng thử lại.";
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function uploadToDriveResumable(
  uploadUrl: string,
  file: File,
  mimeType: string,
  onProgress: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    xhr.setRequestHeader("Content-Type", mimeType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText || "{}") as { id?: string };
          if (!parsed.id) {
            reject(new Error("Google Drive không trả về mã tệp sau khi tải lên."));
            return;
          }
          onProgress(100);
          resolve(parsed.id);
        } catch {
          reject(new Error("Phản hồi từ Google Drive không hợp lệ."));
        }
        return;
      }

      const body = xhr.responseText || "";
      if (xhr.status === 507 || body.includes("storageQuotaExceeded")) {
        reject(new ApiError(507, "DRIVE_QUOTA_EXCEEDED"));
        return;
      }
      if (xhr.status === 401) {
        reject(new ApiError(502, "DRIVE_AUTH_ERROR"));
        return;
      }
      reject(new Error(`Tải tệp lên Google Drive thất bại (HTTP ${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new Error("Lỗi kết nối khi tải tệp trực tiếp lên Google Drive."));
    };

    xhr.onabort = () => {
      reject(new Error("Quá trình tải tệp đã bị hủy."));
    };

    xhr.send(file);
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim().slice(0, 50).trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= 20) break;
  }
  return result;
}

export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  let nextIndex = 0;

  async function runNext(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      await worker(items[currentIndex], currentIndex);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runNext()));
}
