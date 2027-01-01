import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import type { LinkItem } from "../../lib/types";
import { isValidHttpUrl, LinkModal, type LinkFormPayload } from "./LinkModal";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function mapLinkError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "INVALID_INPUT":
        return "Thông tin liên kết không hợp lệ. URL phải bắt đầu bằng http:// hoặc https://.";
      case "NOT_FOUND":
        return "Không tìm thấy liên kết hoặc liên kết đã bị xóa.";
      default:
        return err.message || fallback;
    }
  }
  return fallback;
}

export function LinksView() {
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<LinkItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchLinks = useCallback(async (query: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const path = query
        ? `/api/links?q=${encodeURIComponent(query)}`
        : "/api/links";
      const data = await apiFetch<{ links: LinkItem[] }>(path, { signal });
      setLinks(data.links);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(mapLinkError(err, "Không thể tải danh sách liên kết."));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLinks(activeQuery, controller.signal);
    return () => controller.abort();
  }, [activeQuery, fetchLinks]);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const link of links) {
      for (const tag of link.tags) {
        tagSet.add(tag);
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, "vi"));
  }, [links]);

  useEffect(() => {
    if (selectedTag && !availableTags.includes(selectedTag)) {
      setSelectedTag(null);
    }
  }, [availableTags, selectedTag]);

  const displayedLinks = useMemo(() => {
    if (!selectedTag) return links;
    return links.filter((link) => link.tags.includes(selectedTag));
  }, [links, selectedTag]);

  function openCreateForm() {
    setEditingLink(null);
    setFormError(null);
    setIsFormOpen(true);
  }

  function openEditForm(link: LinkItem) {
    setEditingLink(link);
    setFormError(null);
    setIsFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setIsFormOpen(false);
    setEditingLink(null);
    setFormError(null);
  }

  async function handleSaveLink(payload: LinkFormPayload) {
    setSaving(true);
    setFormError(null);
    setActionError(null);

    try {
      if (editingLink) {
        const data = await apiFetch<{ link: LinkItem }>(`/api/links/${editingLink.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            url: payload.url,
            title: payload.title,
            description: payload.description,
            tags: payload.tags,
          }),
        });
        setLinks((prev) =>
          prev.map((item) => (item.id === editingLink.id ? data.link : item))
        );
      } else {
        const data = await apiFetch<{ link: LinkItem }>("/api/links", {
          method: "POST",
          body: JSON.stringify({
            url: payload.url,
            title: payload.title,
            description: payload.description || null,
            tags: payload.tags,
          }),
        });
        setLinks((prev) => [data.link, ...prev]);
      }

      setIsFormOpen(false);
      setEditingLink(null);
    } catch (err) {
      setFormError(mapLinkError(err, "Không thể lưu liên kết. Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(linkId: string) {
    setDeletingId(linkId);
    setActionError(null);
    try {
      await apiFetch<void>(`/api/links/${linkId}`, { method: "DELETE" });
      setLinks((prev) => prev.filter((item) => item.id !== linkId));
      setConfirmDeleteId(null);
      if (editingLink?.id === linkId) {
        setIsFormOpen(false);
        setEditingLink(null);
      }
    } catch (err) {
      setActionError(mapLinkError(err, "Không thể xóa liên kết."));
    } finally {
      setDeletingId(null);
    }
  }

  function clearFilters() {
    setSearchInput("");
    setActiveQuery("");
    setSelectedTag(null);
  }

  const hasFilters = Boolean(activeQuery || selectedTag);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm liên kết theo tiêu đề, URL hoặc mô tả…"
            aria-label="Tìm kiếm liên kết"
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
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-500 hover:bg-white/70 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="glass-btn-primary inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-4.5 py-2.5 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>Lưu liên kết</span>
        </button>
      </div>

      {/* Tag filter chips */}
      {availableTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Lọc theo thẻ">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
            <Tag className="h-3.5 w-3.5" />
            Thẻ:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              selectedTag === null
                ? "glass-btn-primary"
                : "glass-control text-slate-700"
            }`}
          >
            Tất cả
          </button>
          {availableTags.map((tag) => {
            const active = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(active ? null : tag)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "glass-btn-primary"
                    : "glass-control text-slate-700"
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/85 px-4 py-2.5 text-sm text-rose-700 backdrop-blur-sm"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="rounded-full p-1 hover:bg-rose-100/80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Loading / Error / Empty / List states */}
      {loading ? (
        <div className="glass-surface flex flex-col items-center justify-center gap-3 rounded-[28px] py-14">
          <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
          <p className="text-sm text-slate-500">Đang tải danh sách liên kết…</p>
        </div>
      ) : error ? (
        <div className="glass-surface rounded-[28px] p-6 text-center">
          <p className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => void fetchLinks(activeQuery)}
            className="glass-btn-primary mt-3 rounded-full px-4.5 py-2 text-sm font-semibold"
          >
            Thử lại
          </button>
        </div>
      ) : displayedLinks.length === 0 ? (
        <div className="glass-surface rounded-[28px] p-10 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/60 bg-sky-500/15 text-sky-700">
            <Link2 className="h-5 w-5" />
          </div>
          {hasFilters ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Không tìm thấy liên kết phù hợp
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Thử đổi từ khóa tìm kiếm hoặc bỏ chọn thẻ đang lọc.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="glass-control mt-4 rounded-full px-4.5 py-2 text-sm font-medium text-slate-700"
              >
                Xóa bộ lọc
              </button>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Chưa có liên kết nào
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Lưu trữ các trang web, tài liệu và công cụ hay dùng theo thẻ.
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="glass-btn-primary mt-4 inline-flex items-center gap-2 rounded-full px-4.5 py-2 text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                <span>Lưu liên kết đầu tiên</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {displayedLinks.map((link) => {
            const safeUrl = isValidHttpUrl(link.url) ? link.url : null;
            const isDeleting = deletingId === link.id;
            const isConfirmingDelete = confirmDeleteId === link.id;
            const trimmedDescription = link.description?.trim();

            return (
              <article
                key={link.id}
                className="glass-surface min-w-0 overflow-hidden rounded-[24px] p-5 transition hover:bg-white/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1.5 text-base font-semibold text-sky-800 hover:text-sky-600 hover:underline"
                      >
                        <span className="truncate">{link.title}</span>
                        <ExternalLink className="h-4 w-4 shrink-0" />
                      </a>
                    ) : (
                      <h3 className="truncate text-base font-semibold text-slate-900">
                        {link.title}
                      </h3>
                    )}
                    <p className="mt-0.5 truncate text-xs text-slate-500">{link.url}</p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="glass-control inline-flex items-center gap-1 rounded-full border-sky-200/80 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100/90"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Mở</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditForm(link)}
                      disabled={isDeleting}
                      aria-label={`Sửa liên kết ${link.title}`}
                      className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Sửa</span>
                    </button>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(link.id)}
                          disabled={isDeleting}
                          className="glass-btn-coral inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-60"
                        >
                          {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>Xác nhận</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="glass-control rounded-full px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(link.id)}
                        disabled={isDeleting}
                        aria-label={`Xóa liên kết ${link.title}`}
                        className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-rose-600 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Xóa</span>
                      </button>
                    )}
                  </div>
                </div>

                {trimmedDescription && (
                  <p className="mt-2.5 line-clamp-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] text-slate-700">
                    {trimmedDescription}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  {link.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {link.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setSelectedTag((prev) => (prev === tag ? null : tag))
                          }
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                            selectedTag === tag
                              ? "glass-btn-primary"
                              : "glass-control text-slate-700"
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span />
                  )}
                  <span className="text-xs text-slate-500">
                    Lưu ngày {formatDate(link.createdAt)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <LinkModal
        open={isFormOpen}
        initialLink={editingLink}
        saving={saving}
        error={formError}
        onClose={closeForm}
        onSave={handleSaveLink}
      />
    </div>
  );
}
