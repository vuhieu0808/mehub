import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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

function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(",")) {
    const tag = part.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
    }
  }
  return Array.from(seen);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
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
    setEditingId(null);
    setUrl("");
    setTitle("");
    setDescription("");
    setTagsInput("");
    setFormError(null);
    setIsFormOpen(true);
  }

  function openEditForm(link: LinkItem) {
    setEditingId(link.id);
    setUrl(link.url);
    setTitle(link.title);
    setDescription(link.description ?? "");
    setTagsInput(link.tags.join(", "));
    setFormError(null);
    setIsFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setIsFormOpen(false);
    setEditingId(null);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (!trimmedUrl || !isValidHttpUrl(trimmedUrl)) {
      setFormError("Vui lòng nhập URL hợp lệ bắt đầu bằng http:// hoặc https://.");
      return;
    }
    if (!trimmedTitle) {
      setFormError("Vui lòng nhập tiêu đề liên kết.");
      return;
    }
    if (trimmedTitle.length > 200) {
      setFormError("Tiêu đề tối đa 200 ký tự.");
      return;
    }
    if (trimmedDescription.length > 1000) {
      setFormError("Mô tả tối đa 1000 ký tự.");
      return;
    }

    const tags = parseTags(tagsInput);
    if (tags.length > 20) {
      setFormError("Tối đa 20 thẻ cho mỗi liên kết.");
      return;
    }
    if (tags.some((tag) => tag.length > 40)) {
      setFormError("Mỗi thẻ tối đa 40 ký tự.");
      return;
    }

    setSaving(true);
    setFormError(null);
    setActionError(null);

    try {
      if (editingId) {
        const data = await apiFetch<{ link: LinkItem }>(`/api/links/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            url: trimmedUrl,
            title: trimmedTitle,
            description: trimmedDescription,
            tags,
          }),
        });
        setLinks((prev) =>
          prev.map((item) => (item.id === editingId ? data.link : item))
        );
      } else {
        const data = await apiFetch<{ link: LinkItem }>("/api/links", {
          method: "POST",
          body: JSON.stringify({
            url: trimmedUrl,
            title: trimmedTitle,
            description: trimmedDescription || null,
            tags,
          }),
        });
        setLinks((prev) => [data.link, ...prev]);
      }

      setIsFormOpen(false);
      setEditingId(null);
      setUrl("");
      setTitle("");
      setDescription("");
      setTagsInput("");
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
      if (editingId === linkId) {
        setIsFormOpen(false);
        setEditingId(null);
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
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm liên kết theo tiêu đề, URL hoặc mô tả…"
            aria-label="Tìm kiếm liên kết"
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

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          <span>Lưu liên kết</span>
        </button>
      </div>

      {/* Tag filter chips */}
      {availableTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Lọc theo thẻ">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <Tag className="h-3.5 w-3.5" />
            Thẻ:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              selectedTag === null
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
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
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Create / Edit form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId ? "Chỉnh sửa liên kết" : "Lưu liên kết mới"}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              aria-label="Đóng biểu mẫu"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="link-url"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Địa chỉ URL
              </label>
              <input
                id="link-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/tai-lieu"
                disabled={saving}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="link-title"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Tiêu đề
              </label>
              <input
                id="link-title"
                type="text"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tài liệu tham khảo"
                disabled={saving}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="link-description"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Mô tả (tùy chọn)
            </label>
            <textarea
              id="link-description"
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ghi chú ngắn gọn về đường dẫn này…"
              disabled={saving}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="link-tags"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Thẻ (phân cách bằng dấu phẩy)
            </label>
            <input
              id="link-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="tài liệu, công cụ, đọc sau"
              disabled={saving}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{editingId ? "Cập nhật" : "Lưu liên kết"}</span>
            </button>
          </div>
        </form>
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
          <p className="text-sm text-slate-500">Đang tải danh sách liên kết…</p>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
          <p className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => void fetchLinks(activeQuery)}
            className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Thử lại
          </button>
        </div>
      ) : displayedLinks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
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
                className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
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
                className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1.5 text-base font-semibold text-indigo-700 hover:text-indigo-800 hover:underline"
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
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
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
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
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
                        onClick={() => setConfirmDeleteId(link.id)}
                        disabled={isDeleting}
                        aria-label={`Xóa liên kết ${link.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Xóa</span>
                      </button>
                    )}
                  </div>
                </div>

                {trimmedDescription && (
                  <p className="mt-2.5 text-sm whitespace-pre-wrap break-words text-slate-600">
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
                              ? "bg-indigo-600 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span />
                  )}
                  <span className="text-xs text-slate-400">
                    Lưu ngày {formatDate(link.createdAt)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
