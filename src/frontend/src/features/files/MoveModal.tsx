import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Folder, FolderInput, Home, Loader2, X } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { FolderTreeNode } from "../../lib/types";
import { mapFileError } from "./file-helpers";

interface FlatFolderOption {
  id: string | null;
  name: string;
  depth: number;
  isLast: boolean;
  /** For each ancestor depth (1..depth-1): true if that ancestor still has siblings below. */
  ancestorHasMore: boolean[];
}

function buildMoveOptions(
  tree: FolderTreeNode[],
  excludeFolderId?: string | null
): FlatFolderOption[] {
  const childrenByParent = new Map<string | null, FolderTreeNode[]>();
  for (const node of tree) {
    const key = node.parentId ?? null;
    const list = childrenByParent.get(key);
    if (list) {
      list.push(node);
    } else {
      childrenByParent.set(key, [node]);
    }
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, "vi", { sensitivity: "base" }));
  }

  const excludedIds = new Set<string>();
  if (excludeFolderId) {
    const stack = [excludeFolderId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (excludedIds.has(current)) continue;
      excludedIds.add(current);
      const children = childrenByParent.get(current);
      if (children) {
        for (const child of children) {
          stack.push(child.id);
        }
      }
    }
  }

  const options: FlatFolderOption[] = [
    { id: null, name: "Thư mục gốc", depth: 0, isLast: true, ancestorHasMore: [] },
  ];

  function visit(parentId: string | null, depth: number, ancestorHasMore: boolean[]) {
    const children = childrenByParent.get(parentId);
    if (!children) return;
    const visible = children.filter((child) => !excludedIds.has(child.id));
    visible.forEach((child, index) => {
      const isLast = index === visible.length - 1;
      options.push({
        id: child.id,
        name: child.name,
        depth,
        isLast,
        ancestorHasMore,
      });
      visit(
        child.id,
        depth + 1,
        depth === 0 ? [] : [...ancestorHasMore, !isLast]
      );
    });
  }

  visit(null, 1, []);
  return options;
}

export function MoveModal({
  open,
  itemKind,
  itemName,
  currentParentId,
  excludeFolderId = null,
  tree,
  loading = false,
  onClose,
  onMove,
}: {
  open: boolean;
  itemKind: "folder" | "file";
  itemName: string;
  currentParentId: string | null;
  excludeFolderId?: string | null;
  tree: FolderTreeNode[];
  loading?: boolean;
  onClose: () => void;
  onMove: (targetFolderId: string | null) => Promise<void>;
}) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [selectedId, setSelectedId] = useState<string | null>(currentParentId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(
    () => buildMoveOptions(tree, excludeFolderId),
    [tree, excludeFolderId]
  );

  useEffect(() => {
    if (!open) return;
    setSelectedId(currentParentId);
    setSubmitting(false);
    setError(null);
  }, [open, currentParentId, excludeFolderId, itemName]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, submitting, onClose]);

  if (!shouldRender) return null;

  const isSameParent = selectedId === currentParentId;
  const disableSubmit = submitting || loading || isSameParent;

  async function handleMove() {
    if (disableSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      await onMove(selectedId);
    } catch (err) {
      setError(mapFileError(err, "Không thể di chuyển mục này."));
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Di chuyển ${itemKind === "folder" ? "thư mục" : "tệp tin"}`}
        className={`glass-popover w-full max-w-[500px] space-y-4 rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-700">
              <FolderInput className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Di chuyển {itemKind === "folder" ? "thư mục" : "tệp tin"}
              </h2>
              <p className="truncate text-xs text-slate-500" title={itemName}>
                {itemName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng hộp thoại"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm disabled:opacity-50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div>
          <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Chọn thư mục đích
          </p>
          <div className="plans-scroll max-h-64 overflow-auto rounded-2xl border border-slate-900/10 bg-slate-900/[0.03] p-2">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                <span>Đang tải cây thư mục…</span>
              </div>
            ) : (
              <div className="min-w-full w-max">
                {options.map((option) => {
                  const isSelected = selectedId === option.id;
                  const isCurrent = currentParentId === option.id;
                  const OptionIcon = option.id === null ? Home : Folder;
                  return (
                    <button
                      key={option.id ?? "__root__"}
                      type="button"
                      disabled={submitting}
                      onClick={() => setSelectedId(option.id)}
                      className="group flex w-full items-stretch text-left text-sm disabled:opacity-60"
                    >
                      {/* Tree connector guides */}
                      {option.depth > 0 && (
                        <span className="flex shrink-0 items-stretch pl-3" aria-hidden="true">
                          {option.ancestorHasMore.map((hasMore, idx) => (
                            <span
                              key={idx}
                              className="relative w-4 shrink-0"
                            >
                              {hasMore && (
                                <span className="absolute top-0 bottom-0 left-[7px] w-px bg-slate-400/50" />
                              )}
                            </span>
                          ))}
                          <span className="relative w-4 shrink-0">
                            <span
                              className={`absolute left-[7px] w-px bg-slate-400/50 ${
                                option.isLast ? "top-0 h-1/2" : "top-0 bottom-0"
                              }`}
                            />
                            <span className="absolute top-1/2 left-[7px] h-px w-[11px] bg-slate-400/50" />
                          </span>
                        </span>
                      )}

                      <span
                        className={`my-0.5 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 transition-all duration-150 ${
                          isSelected
                            ? "bg-sky-500/15 font-semibold text-sky-800 shadow-[inset_0_0_0_1px_rgba(14,165,233,0.35)]"
                            : "text-slate-700 group-hover:bg-slate-900/8 group-hover:text-slate-900"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <OptionIcon
                            className={`h-4 w-4 shrink-0 ${
                              isSelected ? "text-sky-600" : "text-slate-500"
                            }`}
                          />
                          <span className="whitespace-nowrap">{option.name}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {isCurrent && (
                            <span className="rounded-full bg-slate-900/8 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                              Hiện tại
                            </span>
                          )}
                          {isSelected && <Check className="h-4 w-4 text-sky-600" />}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-900/8 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void handleMove()}
            disabled={disableSubmit}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Di chuyển tới đây</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
