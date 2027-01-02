import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  Download,
  Filter,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderUp,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ApiError, apiDownloadBlob, apiFetch } from "../../lib/api";
import { loadTabState, saveTabState } from "../../lib/storage";
import type {
  BreadcrumbItem,
  FileItem,
  FileTypeFilter,
  FolderItem,
  FolderStats,
  FolderTreeNode,
} from "../../lib/types";
import { DeleteConfirmModal } from "./DeleteConfirmModal";
import { FileBreadcrumbs, type FileViewMode } from "./FileBreadcrumbs";
import { FileEditModal, type FileEditFormData } from "./FileEditModal";
import { FileFilterSelect } from "./FileFilterSelect";
import { FolderModal, type FolderFormData } from "./FolderModal";
import { ItemActionMenu } from "./ItemActionMenu";
import { MoveModal } from "./MoveModal";
import {
  TransferToast,
  type DownloadTaskItem,
} from "./TransferToast";
import type {
  UploadProgressState,
  UploadSummaryError,
  UploadSummaryState,
} from "./UploadProgressPanel";
import {
  FILE_TYPE_OPTIONS,
  formatBytes,
  formatDate,
  getFileIcon,
  mapFileError,
  runWithConcurrency,
  triggerBlobDownload,
  uploadToDriveResumable,
} from "./file-helpers";

interface ListFilesResponse {
  breadcrumbs: BreadcrumbItem[];
  folders: FolderItem[];
  files: FileItem[];
  isSearch: boolean;
}

type MoveTarget =
  | {
      kind: "folder";
      item: FolderItem;
    }
  | {
      kind: "file";
      item: FileItem;
    };

type DeleteTarget =
  | {
      kind: "folder";
      item: FolderItem;
    }
  | {
      kind: "file";
      item: FileItem;
    };

const UPLOAD_CONCURRENCY = 2;
const DRAG_MIME = "application/x-mehub-file-item";
const VIEW_MODE_STORAGE_KEY = "mehub_files_view_mode";

interface FilesTabState {
  currentFolderId: string | null;
  searchInput: string;
  typeFilter: FileTypeFilter;
  tagFilter: string;
  scrollTop: number;
}

const DEFAULT_FILES_TAB_STATE: FilesTabState = {
  currentFolderId: null,
  searchInput: "",
  typeFilter: "all",
  tagFilter: "",
  scrollTop: 0,
};

const VALID_FILE_TYPES: ReadonlySet<string> = new Set(
  FILE_TYPE_OPTIONS.map((opt) => opt.value)
);

function loadInitialViewMode(): FileViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return saved === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

interface DraggedItemPayload {
  kind: "folder" | "file";
  id: string;
  currentParentId: string | null;
}

export function FilesView() {
  const initialStateRef = useRef<FilesTabState | null>(null);
  if (initialStateRef.current === null) {
    const raw = loadTabState<FilesTabState>("files", DEFAULT_FILES_TAB_STATE);
    initialStateRef.current = {
      currentFolderId:
        typeof raw.currentFolderId === "string" && raw.currentFolderId.trim()
          ? raw.currentFolderId
          : null,
      searchInput: typeof raw.searchInput === "string" ? raw.searchInput : "",
      typeFilter: VALID_FILE_TYPES.has(raw.typeFilter) ? raw.typeFilter : "all",
      tagFilter: typeof raw.tagFilter === "string" ? raw.tagFilter : "",
      scrollTop:
        typeof raw.scrollTop === "number" && Number.isFinite(raw.scrollTop)
          ? Math.max(0, raw.scrollTop)
          : 0,
    };
  }
  const initialState = initialStateRef.current;

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(
    initialState.currentFolderId
  );
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [isSearch, setIsSearch] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState(initialState.searchInput);
  const [activeQuery, setActiveQuery] = useState(() =>
    initialState.searchInput.trim()
  );
  const [typeFilter, setTypeFilter] = useState<FileTypeFilter>(
    initialState.typeFilter
  );
  const [tagFilter, setTagFilter] = useState(initialState.tagFilter);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);

  useEffect(() => {
    saveTabState<FilesTabState>("files", {
      currentFolderId,
      searchInput,
      typeFilter,
      tagFilter,
    });
  }, [currentFolderId, searchInput, typeFilter, tagFilter]);

  useEffect(() => {
    const persistScroll = () => {
      const el = scrollContainerRef.current;
      if (!el) return;
      saveTabState<FilesTabState>("files", { scrollTop: Math.max(0, el.scrollTop) });
    };
    window.addEventListener("beforeunload", persistScroll);
    return () => {
      window.removeEventListener("beforeunload", persistScroll);
      persistScroll();
    };
  }, []);

  useEffect(() => {
    if (loading || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const savedTop = initialStateRef.current?.scrollTop ?? 0;
    if (savedTop <= 0) return;
    const raf = window.requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = savedTop;
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading]);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null);
  const [uploadSummary, setUploadSummary] = useState<UploadSummaryState | null>(
    null
  );

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingFolderId, setDownloadingFolderId] = useState<string | null>(null);
  const [downloadTasks, setDownloadTasks] = useState<DownloadTaskItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<{
    kind: "folder" | "file";
    id: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<FileViewMode>(loadInitialViewMode);

  function handleViewModeChange(next: FileViewMode) {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota errors
    }
  }

  // Folder create/edit modal state
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderModalMode, setFolderModalMode] = useState<"create" | "edit">(
    "create"
  );
  const [editingFolder, setEditingFolder] = useState<FolderItem | null>(null);

  // File edit modal state
  const [editingFile, setEditingFile] = useState<FileItem | null>(null);

  // Move modal state
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [moveTree, setMoveTree] = useState<FolderTreeNode[]>([]);
  const [moveTreeLoading, setMoveTreeLoading] = useState(false);

  // Delete confirm modal state
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteStats, setDeleteStats] = useState<FolderStats | null>(null);
  const [deleteStatsLoading, setDeleteStatsLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Drag-and-drop move state
  const [draggedItem, setDraggedItem] = useState<DraggedItemPayload | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Set webkitdirectory / directory attributes via ref for TS compatibility.
  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!selectedItem) return;
    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest("[data-file-card]") ||
        target.closest("[role='dialog']") ||
        target.closest("[role='menu']") ||
        target.closest("[role='listbox']")
      ) {
        return;
      }
      setSelectedItem(null);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [selectedItem]);

  const loadTags = useCallback(async () => {
    try {
      const data = await apiFetch<{ tags: string[] }>("/api/files/tags");
      setAvailableTags(data.tags);
      setTagFilter((prev) => (prev && !data.tags.includes(prev) ? "" : prev));
    } catch {
      // Tag list is auxiliary; ignore transient errors so main view stays usable.
    }
  }, []);

  const fetchListing = useCallback(
    async (
      params: {
        folderId: string | null;
        q: string;
        type: FileTypeFilter;
        tag: string;
      },
      signal?: AbortSignal
    ) => {
      setLoading(true);
      setError(null);
      try {
        const searchParams = new URLSearchParams();
        if (params.folderId) searchParams.set("folderId", params.folderId);
        if (params.q) searchParams.set("q", params.q);
        if (params.type !== "all") searchParams.set("type", params.type);
        if (params.tag) searchParams.set("tag", params.tag);
        const queryString = searchParams.toString();
        const path = queryString ? `/api/files?${queryString}` : "/api/files";
        const data = await apiFetch<ListFilesResponse>(path, { signal });
        setBreadcrumbs(data.breadcrumbs);
        setFolders(data.folders);
        setFiles(data.files);
        setIsSearch(data.isSearch);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (
          params.folderId &&
          err instanceof ApiError &&
          (err.code === "NOT_FOUND" || err.status === 404)
        ) {
          setCurrentFolderId(null);
          return;
        }
        setError(mapFileError(err, "Không thể tải danh sách tệp tin."));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  const refreshCurrent = useCallback(async () => {
    await Promise.all([
      fetchListing({
        folderId: currentFolderId,
        q: activeQuery,
        type: typeFilter,
        tag: tagFilter,
      }),
      loadTags(),
    ]);
  }, [activeQuery, currentFolderId, fetchListing, loadTags, tagFilter, typeFilter]);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchListing(
      {
        folderId: currentFolderId,
        q: activeQuery,
        type: typeFilter,
        tag: tagFilter,
      },
      controller.signal
    );
    return () => controller.abort();
  }, [activeQuery, currentFolderId, fetchListing, tagFilter, typeFilter]);

  function clearFilters() {
    setSearchInput("");
    setActiveQuery("");
    setTypeFilter("all");
    setTagFilter("");
  }

  function handleNavigateFolder(folderId: string | null) {
    setSelectedItem(null);
    setCurrentFolderId(folderId);
    setActionError(null);
    if (isSearch || activeQuery || typeFilter !== "all" || tagFilter) {
      clearFilters();
    }
  }

  async function uploadSingleFile(
    file: File,
    targetFolderId: string | null,
    onProgress: (percent: number, stage: string) => void
  ): Promise<void> {
    const mimeType = file.type || "application/octet-stream";

    onProgress(0, "Đang khởi tạo phiên tải lên…");
    const initRes = await apiFetch<{ fileId: string; uploadUrl: string }>(
      "/api/files/init-upload",
      {
        method: "POST",
        body: JSON.stringify({
          name: file.name,
          mimeType,
          sizeBytes: file.size,
          folderId: targetFolderId,
        }),
      }
    );

    onProgress(0, "Đang tải tệp lên Google Drive…");
    const driveFileId = await uploadToDriveResumable(
      initRes.uploadUrl,
      file,
      mimeType,
      (percent) => onProgress(percent, "Đang tải tệp lên Google Drive…")
    );

    onProgress(100, "Đang xác nhận tệp…");
    await apiFetch<{ file: FileItem }>(`/api/files/${initRes.fileId}/complete`, {
      method: "POST",
      body: JSON.stringify({ driveFileId }),
    });
  }

  async function handleFilesUpload(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selectedFiles.length === 0) return;

    setActionError(null);
    setUploadSummary(null);

    const errors: UploadSummaryError[] = [];
    const validFiles: File[] = [];
    for (const file of selectedFiles) {
      if (file.size <= 0) {
        errors.push({
          name: file.name,
          reason: "Tệp trống (0 byte) không thể tải lên.",
        });
      } else {
        validFiles.push(file);
      }
    }

    const total = selectedFiles.length;
    let completed = 0;
    let succeeded = 0;
    let failed = errors.length;

    setUploading(true);

    if (validFiles.length > 0) {
      setUploadProgress({
        total,
        completed: failed,
        failed,
        currentFileName: validFiles[0].name,
        currentStage: "Đang chuẩn bị tải lên…",
        currentPercent: 0,
      });

      await runWithConcurrency(validFiles, UPLOAD_CONCURRENCY, async (file) => {
        setUploadProgress((prev) => ({
          total,
          completed: completed + failed,
          failed,
          currentFileName: file.name,
          currentStage: "Đang khởi tạo phiên tải lên…",
          currentPercent: prev?.currentFileName === file.name ? prev.currentPercent : 0,
        }));

        try {
          await uploadSingleFile(file, currentFolderId, (percent, stage) => {
            setUploadProgress({
              total,
              completed: completed + failed,
              failed,
              currentFileName: file.name,
              currentStage: stage,
              currentPercent: percent,
            });
          });
          completed += 1;
          succeeded += 1;
        } catch (err) {
          failed += 1;
          errors.push({
            name: file.name,
            reason: mapFileError(err, "Tải tệp lên thất bại."),
          });
        }

        setUploadProgress((prev) =>
          prev
            ? {
                ...prev,
                completed: completed + failed,
                failed,
              }
            : null
        );
      });
    }

    setUploading(false);
    setUploadProgress(null);

    if (errors.length > 0 || total > 1) {
      setUploadSummary({
        total,
        succeeded,
        errors,
      });
    }

    await refreshCurrent();
  }

  async function handleFolderUpload(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selectedFiles.length === 0) return;

    setActionError(null);
    setUploadSummary(null);
    setUploading(true);

    const errors: UploadSummaryError[] = [];
    const total = selectedFiles.length;
    let succeeded = 0;
    let completed = 0;

    // Extract unique relative directory paths and sort shallow-to-deep.
    const dirSet = new Set<string>();
    for (const file of selectedFiles) {
      const relPath = (file.webkitRelativePath || "").replace(/\\/g, "/");
      if (!relPath) continue;
      const segments = relPath.split("/").filter(Boolean);
      segments.pop(); // remove file name
      let acc = "";
      for (const seg of segments) {
        acc = acc ? `${acc}/${seg}` : seg;
        dirSet.add(acc);
      }
    }

    const sortedDirs = Array.from(dirSet).sort((a, b) => {
      const depthDiff = a.split("/").length - b.split("/").length;
      return depthDiff !== 0 ? depthDiff : a.localeCompare(b, "vi");
    });

    const dirIdMap = new Map<string, string>();
    const failedDirs = new Set<string>();

    if (sortedDirs.length > 0) {
      setUploadProgress({
        total,
        completed: 0,
        failed: 0,
        currentFileName: sortedDirs[0],
        currentStage: "Đang tạo cấu trúc thư mục…",
        currentPercent: 0,
      });
    }

    for (let i = 0; i < sortedDirs.length; i += 1) {
      const dirPath = sortedDirs[i];
      const segments = dirPath.split("/");
      const folderName = segments[segments.length - 1];
      const parentRelPath =
        segments.length > 1 ? segments.slice(0, -1).join("/") : null;

      if (parentRelPath && failedDirs.has(parentRelPath)) {
        failedDirs.add(dirPath);
        continue;
      }

      const parentId = parentRelPath
        ? (dirIdMap.get(parentRelPath) ?? currentFolderId)
        : currentFolderId;

      setUploadProgress({
        total,
        completed: 0,
        failed: 0,
        currentFileName: dirPath,
        currentStage: `Đang tạo thư mục (${i + 1}/${sortedDirs.length})…`,
        currentPercent: 0,
      });

      try {
        const res = await apiFetch<{ folder: FolderItem }>("/api/folders", {
          method: "POST",
          body: JSON.stringify({
            name: folderName,
            parentId,
            onConflict: "reuse",
          }),
        });
        dirIdMap.set(dirPath, res.folder.id);
      } catch (err) {
        failedDirs.add(dirPath);
        errors.push({
          name: dirPath,
          reason: mapFileError(err, "Không thể tạo thư mục này."),
        });
      }
    }

    interface FolderUploadEntry {
      file: File;
      displayName: string;
      targetFolderId: string | null;
    }

    const validEntries: FolderUploadEntry[] = [];
    for (const file of selectedFiles) {
      const relPath = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
      const segments = relPath.split("/").filter(Boolean);
      segments.pop();
      const dirPath = segments.join("/");

      if (dirPath && failedDirs.has(dirPath)) {
        errors.push({
          name: relPath,
          reason: "Thư mục đích không thể được tạo.",
        });
        continue;
      }

      if (file.size <= 0) {
        errors.push({
          name: relPath,
          reason: "Tệp trống (0 byte) không thể tải lên.",
        });
        continue;
      }

      const targetFolderId = dirPath
        ? (dirIdMap.get(dirPath) ?? currentFolderId)
        : currentFolderId;

      validEntries.push({
        file,
        displayName: relPath,
        targetFolderId,
      });
    }

    let failedFiles = selectedFiles.length - validEntries.length;

    if (validEntries.length > 0) {
      await runWithConcurrency(
        validEntries,
        UPLOAD_CONCURRENCY,
        async (entry) => {
          setUploadProgress((prev) => ({
            total,
            completed: completed + failedFiles,
            failed: failedFiles,
            currentFileName: entry.displayName,
            currentStage: "Đang khởi tạo phiên tải lên…",
            currentPercent:
              prev?.currentFileName === entry.displayName
                ? prev.currentPercent
                : 0,
          }));

          try {
            await uploadSingleFile(
              entry.file,
              entry.targetFolderId,
              (percent, stage) => {
                setUploadProgress({
                  total,
                  completed: completed + failedFiles,
                  failed: failedFiles,
                  currentFileName: entry.displayName,
                  currentStage: stage,
                  currentPercent: percent,
                });
              }
            );
            completed += 1;
            succeeded += 1;
          } catch (err) {
            failedFiles += 1;
            errors.push({
              name: entry.displayName,
              reason: mapFileError(err, "Tải tệp lên thất bại."),
            });
          }

          setUploadProgress((prev) =>
            prev
              ? {
                  ...prev,
                  completed: completed + failedFiles,
                  failed: failedFiles,
                }
              : null
          );
        }
      );
    }

    setUploading(false);
    setUploadProgress(null);

    if (errors.length > 0 || total > 1) {
      setUploadSummary({
        total,
        succeeded,
        errors,
      });
    }

    await refreshCurrent();
  }

  function openCreateFolderModal() {
    setFolderModalMode("create");
    setEditingFolder(null);
    setFolderModalOpen(true);
  }

  function openEditFolderModal(folder: FolderItem) {
    setFolderModalMode("edit");
    setEditingFolder(folder);
    setFolderModalOpen(true);
  }

  async function handleFolderModalSubmit(data: FolderFormData) {
    if (folderModalMode === "edit" && editingFolder) {
      await apiFetch<{ folder: FolderItem }>(`/api/folders/${editingFolder.id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
    } else {
      await apiFetch<{ folder: FolderItem }>("/api/folders", {
        method: "POST",
        body: JSON.stringify({
          ...data,
          parentId: currentFolderId,
          onConflict: "error",
        }),
      });
    }
    setFolderModalOpen(false);
    setEditingFolder(null);
    await refreshCurrent();
  }

  async function handleFileEditSubmit(data: FileEditFormData) {
    if (!editingFile) return;
    await apiFetch<{ file: FileItem }>(`/api/files/${editingFile.id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    setEditingFile(null);
    await refreshCurrent();
  }

  async function openMoveModal(target: MoveTarget) {
    setMoveTarget(target);
    setMoveTreeLoading(true);
    setMoveTree([]);
    try {
      const res = await apiFetch<{ folders: FolderTreeNode[] }>(
        "/api/folders/tree"
      );
      setMoveTree(res.folders);
    } catch (err) {
      setActionError(mapFileError(err, "Không thể tải cây thư mục."));
      setMoveTarget(null);
    } finally {
      setMoveTreeLoading(false);
    }
  }

  async function handleMoveSubmit(targetFolderId: string | null) {
    if (!moveTarget) return;
    if (moveTarget.kind === "folder") {
      await apiFetch<{ folder: FolderItem }>(
        `/api/folders/${moveTarget.item.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ parentId: targetFolderId }),
        }
      );
    } else {
      await apiFetch<{ file: FileItem }>(`/api/files/${moveTarget.item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ folderId: targetFolderId }),
      });
    }
    setMoveTarget(null);
    await refreshCurrent();
  }

  async function openDeleteModal(target: DeleteTarget) {
    setDeleteTarget(target);
    setDeleteStats(null);
    setDeleteError(null);
    setDeleting(false);

    if (target.kind === "folder") {
      setDeleteStatsLoading(true);
      try {
        const stats = await apiFetch<FolderStats>(
          `/api/folders/${target.item.id}/stats`
        );
        setDeleteStats(stats);
      } catch (err) {
        setDeleteError(
          mapFileError(err, "Không thể lấy thống kê thư mục trước khi xóa.")
        );
      } finally {
        setDeleteStatsLoading(false);
      }
    } else {
      setDeleteStatsLoading(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (deleteTarget.kind === "folder") {
        await apiFetch<void>(`/api/folders/${deleteTarget.item.id}`, {
          method: "DELETE",
        });
      } else {
        await apiFetch<void>(`/api/files/${deleteTarget.item.id}`, {
          method: "DELETE",
        });
      }
      setDeleteTarget(null);
      setDeleteStats(null);
      await refreshCurrent();
    } catch (err) {
      setDeleteError(
        mapFileError(
          err,
          deleteTarget.kind === "folder"
            ? "Không thể xóa thư mục."
            : "Không thể xóa tệp tin."
        )
      );
    } finally {
      setDeleting(false);
    }
  }

  function upsertDownloadTask(task: DownloadTaskItem) {
    setDownloadTasks((prev) => {
      const idx = prev.findIndex((item) => item.id === task.id);
      if (idx === -1) return [task, ...prev];
      const next = [...prev];
      next[idx] = task;
      return next;
    });
  }

  function scheduleClearDownloadTask(id: string) {
    window.setTimeout(() => {
      setDownloadTasks((prev) =>
        prev.filter((item) => !(item.id === id && item.status === "done"))
      );
    }, 4500);
  }

  async function handleDownload(file: FileItem) {
    const taskId = `file-${file.id}`;
    setDownloadingId(file.id);
    setActionError(null);
    upsertDownloadTask({
      id: taskId,
      name: file.name,
      kind: "file",
      status: "active",
    });
    try {
      const blob = await apiDownloadBlob(`/api/files/${file.id}/download`);
      triggerBlobDownload(blob, file.name);
      upsertDownloadTask({
        id: taskId,
        name: file.name,
        kind: "file",
        status: "done",
      });
      scheduleClearDownloadTask(taskId);
    } catch (err) {
      const message = mapFileError(err, `Không thể tải xuống "${file.name}".`);
      upsertDownloadTask({
        id: taskId,
        name: file.name,
        kind: "file",
        status: "error",
        error: message,
      });
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDownloadFolder(folderId: string, folderName: string) {
    const taskId = `folder-${folderId}`;
    const safeName = folderName.trim() || "folder";
    setDownloadingFolderId(folderId);
    setActionError(null);
    upsertDownloadTask({
      id: taskId,
      name: safeName,
      kind: "folder",
      status: "active",
    });
    try {
      const blob = await apiDownloadBlob(`/api/folders/${folderId}/download`);
      triggerBlobDownload(blob, `${safeName}.zip`);
      upsertDownloadTask({
        id: taskId,
        name: safeName,
        kind: "folder",
        status: "done",
      });
      scheduleClearDownloadTask(taskId);
    } catch (err) {
      const message = mapFileError(
        err,
        `Không thể tải xuống thư mục "${folderName}".`
      );
      upsertDownloadTask({
        id: taskId,
        name: safeName,
        kind: "folder",
        status: "error",
        error: message,
      });
    } finally {
      setDownloadingFolderId(null);
    }
  }

  async function handleRenameCurrentFolder() {
    if (!currentFolderId) return;
    const currentCrumb = breadcrumbs[breadcrumbs.length - 1];
    if (!currentCrumb) return;
    // Fetch folder details from current listing tree or open edit modal with breadcrumb info.
    const existingInList = folders.find((f) => f.id === currentFolderId);
    if (existingInList) {
      openEditFolderModal(existingInList);
      return;
    }
    try {
      const parentId =
        breadcrumbs.length >= 2 ? breadcrumbs[breadcrumbs.length - 2].id : null;
      const parentListing = await apiFetch<ListFilesResponse>(
        parentId ? `/api/files?folderId=${encodeURIComponent(parentId)}` : "/api/files"
      );
      const found = parentListing.folders.find((f) => f.id === currentFolderId);
      if (found) {
        openEditFolderModal(found);
      } else {
        openEditFolderModal({
          id: currentFolderId,
          parentId,
          name: currentCrumb.name,
          description: null,
          tags: [],
          createdAt: "",
          updatedAt: "",
        });
      }
    } catch {
      openEditFolderModal({
        id: currentFolderId,
        parentId:
          breadcrumbs.length >= 2 ? breadcrumbs[breadcrumbs.length - 2].id : null,
        name: currentCrumb.name,
        description: null,
        tags: [],
        createdAt: "",
        updatedAt: "",
      });
    }
  }

  function handleItemDragStart(
    event: DragEvent<HTMLElement>,
    payload: DraggedItemPayload
  ) {
    setDraggedItem(payload);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
  }

  function handleItemDragEnd() {
    setDraggedItem(null);
    setDropTargetKey(null);
  }

  function parseDraggedPayload(event: DragEvent<HTMLElement>): DraggedItemPayload | null {
    if (draggedItem) return draggedItem;
    const raw = event.dataTransfer.getData(DRAG_MIME);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as DraggedItemPayload;
    } catch {
      return null;
    }
  }

  function canDropOnFolder(
    payload: DraggedItemPayload | null,
    targetFolderId: string | null
  ): boolean {
    if (!payload) return false;
    if (payload.currentParentId === targetFolderId) return false;
    if (payload.kind === "folder" && payload.id === targetFolderId) return false;
    return true;
  }

  async function handleDropOnTarget(
    event: DragEvent<HTMLElement>,
    targetFolderId: string | null
  ) {
    event.preventDefault();
    const payload = parseDraggedPayload(event);
    setDropTargetKey(null);
    setDraggedItem(null);
    if (!canDropOnFolder(payload, targetFolderId) || !payload) return;

    setActionError(null);
    try {
      if (payload.kind === "folder") {
        await apiFetch<{ folder: FolderItem }>(`/api/folders/${payload.id}`, {
          method: "PATCH",
          body: JSON.stringify({ parentId: targetFolderId }),
        });
      } else {
        await apiFetch<{ file: FileItem }>(`/api/files/${payload.id}`, {
          method: "PATCH",
          body: JSON.stringify({ folderId: targetFolderId }),
        });
      }
      await refreshCurrent();
    } catch (err) {
      setActionError(
        mapFileError(
          err,
          payload.kind === "folder"
            ? "Không thể di chuyển thư mục."
            : "Không thể di chuyển tệp tin."
        )
      );
    }
  }

  const hasItems = folders.length > 0 || files.length > 0;
  const hasFilters = Boolean(
    searchInput.trim() || activeQuery || typeFilter !== "all" || tagFilter
  );

  return (
    <div className="flex min-h-0 flex-col gap-4 md:h-[calc(100dvh-10.5rem)]">
      {/* Pinned top area aligned with cards next to .plans-scroll scrollbar */}
      <div className="shrink-0 space-y-3 md:pr-[18px]">
      {/* Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm thư mục hoặc tệp tin theo tên, mô tả, nhãn…"
              aria-label="Tìm kiếm tệp tin"
              className="glass-control w-full rounded-full py-2.5 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setActiveQuery("");
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/10 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FileFilterSelect
              value={typeFilter}
              options={FILE_TYPE_OPTIONS}
              onChange={(val) => setTypeFilter(val as FileTypeFilter)}
              ariaLabel="Lọc theo loại tệp"
              icon={<Filter className="h-3.5 w-3.5" />}
              minMenuWidth={168}
            />

            <FileFilterSelect
              value={tagFilter}
              options={[
                { value: "", label: "Tất cả nhãn" },
                ...availableTags.map((tag) => ({ value: tag, label: `#${tag}` })),
              ]}
              onChange={setTagFilter}
              ariaLabel="Lọc theo nhãn"
              icon={<Tag className="h-3.5 w-3.5" />}
              minMenuWidth={176}
            />
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFilesUpload}
            disabled={uploading}
            className="hidden"
            aria-label="Chọn tệp để tải lên"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            onChange={handleFolderUpload}
            disabled={uploading}
            className="hidden"
            aria-label="Chọn thư mục để tải lên"
          />

          <button
            type="button"
            onClick={openCreateFolderModal}
            disabled={uploading}
            className="glass-control inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-60"
          >
            <FolderPlus className="h-4 w-4 text-sky-700" />
            <span>Tạo thư mục</span>
          </button>

          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            disabled={uploading}
            className="glass-control inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-60"
          >
            <FolderUp className="h-4 w-4 text-sky-700" />
            <span>Tải thư mục</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="glass-btn-primary inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-4.5 py-2 text-sm font-semibold disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{uploading ? "Đang tải lên…" : "Tải tệp"}</span>
          </button>
        </div>
      </div>

      {/* Navigation breadcrumbs or Search banner */}
      {isSearch ? (
        <div className="glass-surface flex flex-wrap items-center justify-between gap-2 rounded-[20px] px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <Search className="h-4 w-4 shrink-0 text-sky-600" />
            <span>Kết quả tìm kiếm toàn bộ thư mục</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearFilters}
              className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-700 transition-all duration-150 hover:-translate-y-px hover:shadow-sm"
            >
              <X className="h-3.5 w-3.5" />
              <span>Xóa bộ lọc</span>
            </button>
            <div
              role="group"
              aria-label="Chế độ hiển thị"
              className="flex shrink-0 items-center gap-1 rounded-full border border-slate-900/10 bg-white/45 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleViewModeChange("list")}
                aria-label="Hiển thị dạng danh sách"
                aria-pressed={viewMode === "list"}
                title="Danh sách"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
                  viewMode === "list"
                    ? "glass-pill-active text-sky-700"
                    : "text-slate-500 hover:bg-white/55 hover:text-slate-900"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange("grid")}
                aria-label="Hiển thị dạng lưới"
                aria-pressed={viewMode === "grid"}
                title="Lưới"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
                  viewMode === "grid"
                    ? "glass-pill-active text-sky-700"
                    : "text-slate-500 hover:bg-white/55 hover:text-slate-900"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <FileBreadcrumbs
          breadcrumbs={breadcrumbs}
          currentFolderId={currentFolderId}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          dropTargetKey={dropTargetKey}
          uploading={uploading}
          downloadingCurrentFolder={
            currentFolderId !== null && downloadingFolderId === currentFolderId
          }
          canDropOn={(targetId) => canDropOnFolder(draggedItem, targetId)}
          onNavigate={handleNavigateFolder}
          onDragTargetChange={setDropTargetKey}
          onDropOn={(e, targetId) => void handleDropOnTarget(e, targetId)}
          onCreateFolder={openCreateFolderModal}
          onUploadFiles={() => fileInputRef.current?.click()}
          onUploadFolder={() => folderInputRef.current?.click()}
          onRenameCurrentFolder={() => void handleRenameCurrentFolder()}
          onDownloadCurrentFolder={() => {
            if (!currentFolderId) return;
            const currentCrumb = breadcrumbs[breadcrumbs.length - 1];
            void handleDownloadFolder(
              currentFolderId,
              currentCrumb?.name ?? "folder"
            );
          }}
        />
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/85 px-4 py-2.5 text-sm text-rose-700"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-full p-1 transition-colors hover:bg-rose-100/80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      </div>

      {/* Scrollable content area with external scrollbar */}
      <div
        ref={scrollContainerRef}
        className="plans-scroll min-h-0 flex-1 overflow-y-auto pt-0.5 pb-4"
      >

      {/* Loading / Error / Empty / List states */}
      {loading ? (
        <div className="glass-surface flex flex-col items-center justify-center gap-3 rounded-[28px] py-14">
          <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
          <p className="text-sm text-slate-500">Đang tải danh sách tệp tin…</p>
        </div>
      ) : error ? (
        <div className="glass-surface rounded-[28px] p-6 text-center">
          <p className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => void refreshCurrent()}
            className="glass-btn-primary mt-3 rounded-full px-4.5 py-2 text-sm font-semibold"
          >
            Thử lại
          </button>
        </div>
      ) : !hasItems ? (
        <div className="glass-surface rounded-[28px] p-10 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/60 bg-sky-500/15 text-sky-700">
            <FolderOpen className="h-5 w-5" />
          </div>
          {isSearch || hasFilters ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Không tìm thấy mục phù hợp
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Thử đổi từ khóa tìm kiếm, loại tệp hoặc nhãn lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="glass-control mt-4 rounded-full px-4.5 py-2 text-sm font-medium text-slate-700 transition-all duration-150 hover:-translate-y-px hover:shadow-md"
              >
                Xóa bộ lọc
              </button>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                {currentFolderId ? "Thư mục này đang trống" : "Chưa có tệp tin nào"}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Tạo thư mục mới hoặc tải tệp lên để lưu trữ an toàn trên Google Drive.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={openCreateFolderModal}
                  disabled={uploading}
                  className="glass-control inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-slate-800 transition-all duration-150 hover:-translate-y-px hover:shadow-md disabled:opacity-60"
                >
                  <FolderPlus className="h-4 w-4 text-sky-700" />
                  <span>Tạo thư mục</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="glass-btn-primary inline-flex items-center gap-2 rounded-full px-4.5 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" />
                  <span>Tải tệp lên</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {/* Folders (Grid) */}
          {folders.map((folder) => {
            const dropKey = `folder-${folder.id}`;
            const isDropActive = dropTargetKey === dropKey;
            const isSelected =
              selectedItem?.kind === "folder" && selectedItem.id === folder.id;
            const isDownloadingFolder = downloadingFolderId === folder.id;
            const isBeingDragged =
              draggedItem?.kind === "folder" && draggedItem.id === folder.id;

            return (
              <article
                key={dropKey}
                data-file-card="folder"
                draggable={!uploading && !deleting}
                onDragStart={(e) =>
                  handleItemDragStart(e, {
                    kind: "folder",
                    id: folder.id,
                    currentParentId: folder.parentId,
                  })
                }
                onDragEnd={handleItemDragEnd}
                onDragOver={(e) => {
                  if (!canDropOnFolder(draggedItem, folder.id)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDropTargetKey(dropKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (dropTargetKey === dropKey) setDropTargetKey(null);
                  }
                }}
                onDrop={(e) => void handleDropOnTarget(e, folder.id)}
                className={`group glass-surface relative flex cursor-grab flex-col gap-2.5 overflow-hidden rounded-[22px] p-3.5 transition-all duration-150 active:cursor-grabbing ${
                  isDropActive
                    ? "ring-2 ring-sky-500/70 shadow-[0_12px_28px_-8px_rgba(14,165,233,0.35)]"
                    : isSelected
                      ? "bg-sky-50/45 ring-2 ring-sky-500/60 shadow-[0_10px_24px_-8px_rgba(14,165,233,0.22)]"
                      : "hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]"
                } ${isBeingDragged ? "opacity-55" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        handleNavigateFolder(folder.id);
                      } else {
                        setSelectedItem({ kind: "folder", id: folder.id });
                      }
                    }}
                    onDoubleClick={() => handleNavigateFolder(folder.id)}
                    aria-pressed={isSelected}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-400/20 text-amber-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40"
                  >
                    <Folder className="h-5 w-5" />
                  </button>
                  <ItemActionMenu
                    itemKind="folder"
                    itemName={folder.name}
                    downloading={isDownloadingFolder}
                    onDownload={() => void handleDownloadFolder(folder.id, folder.name)}
                    onEdit={() => openEditFolderModal(folder)}
                    onMove={() => void openMoveModal({ kind: "folder", item: folder })}
                    onDelete={() => void openDeleteModal({ kind: "folder", item: folder })}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      handleNavigateFolder(folder.id);
                    } else {
                      setSelectedItem({ kind: "folder", id: folder.id });
                    }
                  }}
                  onDoubleClick={() => handleNavigateFolder(folder.id)}
                  className="min-w-0 flex-1 text-left focus:outline-none"
                >
                  <h3 className="truncate text-sm font-semibold text-slate-900">
                    {folder.name}
                  </h3>
                  {isSearch && folder.folderPath && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {folder.folderPath}
                    </p>
                  )}
                  {folder.description && (
                    <p className="mt-1 line-clamp-2 break-words [overflow-wrap:anywhere] text-xs text-slate-600">
                      {folder.description}
                    </p>
                  )}
                  {folder.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {folder.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex max-w-full items-center truncate rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-800"
                        >
                          #{tag}
                        </span>
                      ))}
                      {folder.tags.length > 2 && (
                        <span className="text-[10px] font-medium text-slate-500">
                          +{folder.tags.length - 2}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              </article>
            );
          })}

          {/* Files (Grid) */}
          {files.map((file) => {
            const Icon = getFileIcon(file.mimeType);
            const isDownloading = downloadingId === file.id;
            const isSelected =
              selectedItem?.kind === "file" && selectedItem.id === file.id;
            const isBeingDragged =
              draggedItem?.kind === "file" && draggedItem.id === file.id;

            return (
              <article
                key={file.id}
                data-file-card="file"
                draggable={!uploading && !deleting && !isDownloading}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button")) return;
                  setSelectedItem({ kind: "file", id: file.id });
                }}
                onDragStart={(e) =>
                  handleItemDragStart(e, {
                    kind: "file",
                    id: file.id,
                    currentParentId: file.folderId,
                  })
                }
                onDragEnd={handleItemDragEnd}
                aria-selected={isSelected}
                className={`group glass-surface relative flex cursor-grab flex-col gap-2.5 overflow-hidden rounded-[22px] p-3.5 transition-all duration-150 active:cursor-grabbing ${
                  isSelected
                    ? "bg-sky-50/45 ring-2 ring-sky-500/60 shadow-[0_10px_24px_-8px_rgba(14,165,233,0.22)]"
                    : "hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]"
                } ${isBeingDragged ? "opacity-55" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/60 bg-sky-500/15 text-sky-700">
                    <Icon className="h-5 w-5" />
                  </div>
                  <ItemActionMenu
                    itemKind="file"
                    itemName={file.name}
                    downloading={isDownloading}
                    onDownload={() => void handleDownload(file)}
                    onEdit={() => setEditingFile(file)}
                    onMove={() => void openMoveModal({ kind: "file", item: file })}
                    onDelete={() => void openDeleteModal({ kind: "file", item: file })}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-slate-900">
                    {file.name}
                  </h3>
                  {isSearch && file.folderPath && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {file.folderPath}
                    </p>
                  )}
                  {file.description && (
                    <p className="mt-1 line-clamp-2 break-words [overflow-wrap:anywhere] text-xs text-slate-600">
                      {file.description}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {formatBytes(file.sizeBytes)} • {formatDate(file.createdAt)}
                  </p>
                  {file.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {file.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex max-w-full items-center truncate rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-800"
                        >
                          #{tag}
                        </span>
                      ))}
                      {file.tags.length > 2 && (
                        <span className="text-[10px] font-medium text-slate-500">
                          +{file.tags.length - 2}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-3">
          {/* Folders first (List) */}
          {folders.map((folder) => {
            const dropKey = `folder-${folder.id}`;
            const isDropActive = dropTargetKey === dropKey;
            const isSelected =
              selectedItem?.kind === "folder" && selectedItem.id === folder.id;
            const isDownloadingFolder = downloadingFolderId === folder.id;
            const isBeingDragged =
              draggedItem?.kind === "folder" && draggedItem.id === folder.id;

            return (
              <article
                key={dropKey}
                data-file-card="folder"
                draggable={!uploading && !deleting}
                onDragStart={(e) =>
                  handleItemDragStart(e, {
                    kind: "folder",
                    id: folder.id,
                    currentParentId: folder.parentId,
                  })
                }
                onDragEnd={handleItemDragEnd}
                onDragOver={(e) => {
                  if (!canDropOnFolder(draggedItem, folder.id)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDropTargetKey(dropKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (dropTargetKey === dropKey) setDropTargetKey(null);
                  }
                }}
                onDrop={(e) => void handleDropOnTarget(e, folder.id)}
                className={`group glass-surface flex cursor-grab items-center justify-between gap-3 overflow-hidden rounded-[24px] p-4 transition-all duration-150 active:cursor-grabbing ${
                  isDropActive
                    ? "ring-2 ring-sky-500/70 shadow-[0_12px_28px_-8px_rgba(14,165,233,0.35)]"
                    : isSelected
                      ? "bg-sky-50/45 ring-2 ring-sky-500/60 shadow-[0_10px_24px_-8px_rgba(14,165,233,0.22)]"
                      : "hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]"
                } ${isBeingDragged ? "opacity-55" : ""}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      handleNavigateFolder(folder.id);
                    } else {
                      setSelectedItem({ kind: "folder", id: folder.id });
                    }
                  }}
                  onDoubleClick={() => handleNavigateFolder(folder.id)}
                  aria-pressed={isSelected}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 sm:items-center"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-400/20 text-amber-700">
                    <Folder className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="max-w-full truncate text-sm font-semibold text-slate-900">
                        {folder.name}
                      </h3>
                      {isSearch && folder.folderPath && (
                        <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-slate-900/10 bg-white/60 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          <FolderOpen className="h-3 w-3 shrink-0" />
                          <span className="truncate">{folder.folderPath}</span>
                        </span>
                      )}
                    </div>
                    {folder.description && (
                      <p className="mt-0.5 line-clamp-2 max-w-full break-words [overflow-wrap:anywhere] text-xs text-slate-600">
                        {folder.description}
                      </p>
                    )}
                    {folder.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {folder.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex max-w-full items-center truncate rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-800"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5 self-center">
                  <div
                    className={`hidden items-center gap-1.5 transition-opacity duration-150 sm:flex ${
                      isSelected || isDownloadingFolder
                        ? "opacity-100"
                        : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleDownloadFolder(folder.id, folder.name)}
                      disabled={isDownloadingFolder}
                      title="Tải xuống (.zip)"
                      aria-label={`Tải xuống thư mục ${folder.name} dạng zip`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200/80 bg-sky-50/80 text-sky-700 transition-all duration-150 hover:scale-110 hover:bg-sky-100 hover:shadow-sm disabled:opacity-50"
                    >
                      {isDownloadingFolder ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditFolderModal(folder)}
                      title="Đổi tên / Sửa"
                      aria-label={`Sửa thư mục ${folder.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/65 text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-white/90 hover:shadow-sm"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void openMoveModal({ kind: "folder", item: folder })}
                      title="Di chuyển"
                      aria-label={`Di chuyển thư mục ${folder.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/65 text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-white/90 hover:shadow-sm"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void openDeleteModal({ kind: "folder", item: folder })}
                      title="Xóa"
                      aria-label={`Xóa thư mục ${folder.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-500/20 bg-rose-500/10 text-rose-700 transition-all duration-150 hover:scale-110 hover:bg-rose-500/20 hover:shadow-sm"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <ItemActionMenu
                    itemKind="folder"
                    itemName={folder.name}
                    downloading={isDownloadingFolder}
                    onDownload={() => void handleDownloadFolder(folder.id, folder.name)}
                    onEdit={() => openEditFolderModal(folder)}
                    onMove={() => void openMoveModal({ kind: "folder", item: folder })}
                    onDelete={() => void openDeleteModal({ kind: "folder", item: folder })}
                  />
                </div>
              </article>
            );
          })}

          {/* Files (List) */}
          {files.map((file) => {
            const Icon = getFileIcon(file.mimeType);
            const isDownloading = downloadingId === file.id;
            const isSelected =
              selectedItem?.kind === "file" && selectedItem.id === file.id;
            const isBeingDragged =
              draggedItem?.kind === "file" && draggedItem.id === file.id;

            return (
              <article
                key={file.id}
                data-file-card="file"
                draggable={!uploading && !deleting && !isDownloading}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button")) return;
                  setSelectedItem({ kind: "file", id: file.id });
                }}
                onDragStart={(e) =>
                  handleItemDragStart(e, {
                    kind: "file",
                    id: file.id,
                    currentParentId: file.folderId,
                  })
                }
                onDragEnd={handleItemDragEnd}
                aria-selected={isSelected}
                className={`group glass-surface flex cursor-grab items-center justify-between gap-3 overflow-hidden rounded-[24px] p-4 transition-all duration-150 active:cursor-grabbing ${
                  isSelected
                    ? "bg-sky-50/45 ring-2 ring-sky-500/60 shadow-[0_10px_24px_-8px_rgba(14,165,233,0.22)]"
                    : "hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]"
                } ${isBeingDragged ? "opacity-55" : ""}`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/60 bg-sky-500/15 text-sky-700">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="max-w-full truncate text-sm font-semibold text-slate-900">
                        {file.name}
                      </h3>
                      {isSearch && file.folderPath && (
                        <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-slate-900/10 bg-white/60 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          <FolderOpen className="h-3 w-3 shrink-0" />
                          <span className="truncate">{file.folderPath}</span>
                        </span>
                      )}
                    </div>
                    {file.description && (
                      <p className="mt-0.5 line-clamp-2 max-w-full break-words [overflow-wrap:anywhere] text-xs text-slate-600">
                        {file.description}
                      </p>
                    )}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span aria-hidden="true">•</span>
                      <span>Tải lên ngày {formatDate(file.createdAt)}</span>
                    </p>
                    {file.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {file.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex max-w-full items-center truncate rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-800"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-center">
                  <div
                    className={`hidden items-center gap-1.5 transition-opacity duration-150 sm:flex ${
                      isSelected || isDownloading
                        ? "opacity-100"
                        : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleDownload(file)}
                      disabled={isDownloading}
                      title="Tải xuống"
                      aria-label={`Tải xuống ${file.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-sky-200/80 bg-sky-50/80 text-sky-700 transition-all duration-150 hover:scale-110 hover:bg-sky-100 hover:shadow-sm disabled:opacity-50"
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingFile(file)}
                      title="Sửa thông tin"
                      aria-label={`Sửa tệp ${file.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/65 text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-white/90 hover:shadow-sm"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void openMoveModal({ kind: "file", item: file })}
                      title="Di chuyển"
                      aria-label={`Di chuyển tệp ${file.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/65 text-slate-700 transition-all duration-150 hover:scale-110 hover:bg-white/90 hover:shadow-sm"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void openDeleteModal({ kind: "file", item: file })}
                      title="Xóa"
                      aria-label={`Xóa tệp ${file.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-500/20 bg-rose-500/10 text-rose-700 transition-all duration-150 hover:scale-110 hover:bg-rose-500/20 hover:shadow-sm"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <ItemActionMenu
                    itemKind="file"
                    itemName={file.name}
                    downloading={isDownloading}
                    onDownload={() => void handleDownload(file)}
                    onEdit={() => setEditingFile(file)}
                    onMove={() => void openMoveModal({ kind: "file", item: file })}
                    onDelete={() => void openDeleteModal({ kind: "file", item: file })}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
      </div>

      {/* Modals */}
      <FolderModal
        open={folderModalOpen}
        mode={folderModalMode}
        initialFolder={editingFolder}
        onClose={() => {
          setFolderModalOpen(false);
          setEditingFolder(null);
        }}
        onSubmit={handleFolderModalSubmit}
      />

      <FileEditModal
        open={editingFile !== null}
        file={editingFile}
        onClose={() => setEditingFile(null)}
        onSubmit={handleFileEditSubmit}
      />

      <MoveModal
        open={moveTarget !== null}
        itemKind={moveTarget?.kind ?? "file"}
        itemName={moveTarget?.item.name ?? ""}
        currentParentId={
          moveTarget
            ? moveTarget.kind === "folder"
              ? moveTarget.item.parentId
              : moveTarget.item.folderId
            : null
        }
        excludeFolderId={moveTarget?.kind === "folder" ? moveTarget.item.id : null}
        tree={moveTree}
        loading={moveTreeLoading}
        onClose={() => setMoveTarget(null)}
        onMove={handleMoveSubmit}
      />

      <DeleteConfirmModal
        open={deleteTarget !== null}
        itemKind={deleteTarget?.kind ?? "file"}
        itemName={deleteTarget?.item.name ?? ""}
        stats={deleteStats}
        loadingStats={deleteStatsLoading}
        deleting={deleting}
        error={deleteError}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteStats(null);
            setDeleteError(null);
          }
        }}
        onConfirm={handleDeleteConfirm}
      />

      {/* Google Drive-style floating transfer toast (bottom-right) */}
      <TransferToast
        uploadProgress={uploadProgress}
        uploadSummary={uploadSummary}
        downloads={downloadTasks}
        onDismissUploadSummary={() => setUploadSummary(null)}
        onDismissDownload={(id) =>
          setDownloadTasks((prev) => prev.filter((item) => item.id !== id))
        }
        onDismissAllFinished={() =>
          setDownloadTasks((prev) => prev.filter((item) => item.status === "active"))
        }
      />
    </div>
  );
}
