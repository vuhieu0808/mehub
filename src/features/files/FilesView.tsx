import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Music,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ApiError, apiDownloadBlob, apiFetch } from "../../lib/api";
import type { FileItem } from "../../lib/types";

function formatBytes(bytes: number): string {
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

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getFileIcon(mimeType: string) {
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

function mapFileError(err: unknown, fallback: string): string {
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

function uploadToDriveResumable(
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

function triggerBlobDownload(blob: Blob, filename: string) {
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

export function FilesView() {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");

  const [uploading, setUploading] = useState(false);
  const [uploadFileName, setUploadFileName] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<string>("");
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchFiles = useCallback(async (query: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const path = query
        ? `/api/files?q=${encodeURIComponent(query)}`
        : "/api/files";
      const data = await apiFetch<{ files: FileItem[] }>(path, { signal });
      setFiles(data.files);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(mapFileError(err, "Không thể tải danh sách tệp tin."));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchFiles(activeQuery, controller.signal);
    return () => controller.abort();
  }, [activeQuery, fetchFiles]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setActionError(null);

    if (file.size <= 0) {
      setActionError("Không thể tải lên tệp trống (0 byte).");
      return;
    }

    const mimeType = file.type || "application/octet-stream";

    setUploading(true);
    setUploadFileName(file.name);
    setUploadProgress(0);
    setUploadStage("Đang khởi tạo phiên tải lên…");

    try {
      const initRes = await apiFetch<{ fileId: string; uploadUrl: string }>(
        "/api/files/init-upload",
        {
          method: "POST",
          body: JSON.stringify({
            name: file.name,
            mimeType,
            sizeBytes: file.size,
          }),
        }
      );

      setUploadStage("Đang tải tệp lên Google Drive…");
      const driveFileId = await uploadToDriveResumable(
        initRes.uploadUrl,
        file,
        mimeType,
        setUploadProgress
      );

      setUploadStage("Đang xác nhận tệp…");
      const completeRes = await apiFetch<{ file: FileItem }>(
        `/api/files/${initRes.fileId}/complete`,
        {
          method: "POST",
          body: JSON.stringify({ driveFileId }),
        }
      );

      const matchesQuery =
        !activeQuery ||
        completeRes.file.name.toLowerCase().includes(activeQuery.toLowerCase());
      if (matchesQuery) {
        setFiles((prev) => [
          completeRes.file,
          ...prev.filter((item) => item.id !== completeRes.file.id),
        ]);
      }
    } catch (err) {
      setActionError(mapFileError(err, "Tải tệp lên thất bại. Vui lòng thử lại."));
    } finally {
      setUploading(false);
      setUploadFileName(null);
      setUploadStage("");
      setUploadProgress(0);
    }
  }

  async function handleDownload(file: FileItem) {
    setDownloadingId(file.id);
    setActionError(null);
    try {
      const blob = await apiDownloadBlob(`/api/files/${file.id}/download`);
      triggerBlobDownload(blob, file.name);
    } catch (err) {
      setActionError(mapFileError(err, `Không thể tải xuống "${file.name}".`));
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDelete(fileId: string) {
    setDeletingId(fileId);
    setActionError(null);
    try {
      await apiFetch<void>(`/api/files/${fileId}`, { method: "DELETE" });
      setFiles((prev) => prev.filter((item) => item.id !== fileId));
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(mapFileError(err, "Không thể xóa tệp tin."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm tệp tin theo tên…"
            aria-label="Tìm kiếm tệp tin"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setActiveQuery("");
              }}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileSelect}
          disabled={uploading}
          className="hidden"
          aria-label="Chọn tệp để tải lên"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:opacity-60"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          <span>{uploading ? "Đang tải lên…" : "Tải tệp lên"}</span>
        </button>
      </div>

      {/* Upload progress card */}
      {uploading && uploadFileName && (
        <div
          aria-live="polite"
          className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">
                {uploadFileName}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{uploadStage}</p>
            </div>
            <span className="shrink-0 text-sm font-semibold text-indigo-600">
              {uploadProgress}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={uploadProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100"
          >
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-md p-1 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Loading / Error / Empty / List states */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white py-14">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
          <p className="text-sm text-slate-500">Đang tải danh sách tệp tin…</p>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
          <p className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => void fetchFiles(activeQuery)}
            className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Thử lại
          </button>
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <FolderOpen className="h-5 w-5" />
          </div>
          {activeQuery ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Không tìm thấy tệp tin phù hợp
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setActiveQuery("");
                }}
                className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Xóa tìm kiếm
              </button>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Chưa có tệp tin nào
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Tải tệp lên để lưu trữ an toàn và đồng bộ trên Google Drive.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Upload className="h-4 w-4" />
                <span>Tải tệp đầu tiên</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {files.map((file) => {
            const Icon = getFileIcon(file.mimeType);
            const isDownloading = downloadingId === file.id;
            const isDeleting = deletingId === file.id;
            const isConfirmingDelete = confirmDeleteId === file.id;

            return (
              <article
                key={file.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-slate-900">
                      {file.name}
                    </h3>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span aria-hidden="true">•</span>
                      <span>Tải lên ngày {formatDate(file.createdAt)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDownload(file)}
                    disabled={isDownloading || isDeleting}
                    aria-label={`Tải xuống ${file.name}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {isDownloading ? "Đang tải…" : "Tải xuống"}
                    </span>
                  </button>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDelete(file.id)}
                        disabled={isDeleting}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Xác nhận</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={isDeleting}
                        className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(file.id)}
                      disabled={isDeleting || isDownloading}
                      aria-label={`Xóa tệp ${file.name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Xóa</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
