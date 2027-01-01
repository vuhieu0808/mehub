import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Loader2, Pin, Save, Trash2 } from "lucide-react";
import type { NoteGroup, NoteItem } from "../../lib/types";
import { NoteGroupSelect } from "./NoteGroupSelect";
import type { NoteFormPayload } from "./NoteModal";
import { NotePlanActions } from "./NotePlanActions";
import { buildNoteTags, parseExtraTags } from "./noteUtils";

interface NoteEditorPaneProps {
  note: NoteItem | null;
  groups: NoteGroup[];
  onUpdateNote: (noteId: string, payload: NoteFormPayload) => Promise<boolean>;
  onDeleteNote: (note: NoteItem) => Promise<void>;
  onBackMobile?: () => void;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export function NoteEditorPane({
  note,
  groups,
  onUpdateNote,
  onDeleteNote,
  onBackMobile,
}: NoteEditorPaneProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [groupName, setGroupName] = useState("");
  const [extraTagsInput, setExtraTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const activeNoteIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const requestSeqRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const noteTagsKey = note ? note.tags.join("\u0000") : "";

  useEffect(() => {
    clearTimer();
    setConfirmDelete(false);
    setValidationMsg(null);
    setSaveState("idle");

    if (!note) {
      activeNoteIdRef.current = null;
      return;
    }
    if (activeNoteIdRef.current === note.id) return;
    activeNoteIdRef.current = note.id;
    const first = note.tags[0];
    const matched = first && groups.some((g) => g.name === first) ? first : "";
    setTitle(note.title);
    setContent(note.content);
    setGroupName(matched);
    setExtraTagsInput((matched ? note.tags.slice(1) : note.tags).join(", "));
    setIsPinned(note.isPinned);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, clearTimer]);

  // Keep group, extra tags, and pin status in sync with external updates
  // (e.g. dragging the currently open note to another group or renaming its group)
  useEffect(() => {
    if (!note || activeNoteIdRef.current !== note.id) return;
    const first = note.tags[0];
    const matched = first && groups.some((g) => g.name === first) ? first : "";
    setGroupName(matched);
    setExtraTagsInput((matched ? note.tags.slice(1) : note.tags).join(", "));
    setIsPinned(note.isPinned);
  }, [noteTagsKey, note?.isPinned, groups]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const persistNow = useCallback(
    async (
      targetId: string,
      nextTitle: string,
      nextContent: string,
      nextGroup: string,
      nextExtraTags: string,
      nextPinned: boolean
    ) => {
      const trimmed = nextTitle.trim();
      if (!trimmed) {
        setValidationMsg("Tiêu đề không được để trống.");
        setSaveState("dirty");
        return;
      }
      setValidationMsg(null);
      const seq = ++requestSeqRef.current;
      setSaveState("saving");
      const cleanGroup = nextGroup || null;
      const tags = buildNoteTags(cleanGroup, parseExtraTags(nextExtraTags, cleanGroup));
      const ok = await onUpdateNote(targetId, {
        title: trimmed,
        content: nextContent,
        tags,
        isPinned: nextPinned,
      });
      if (seq !== requestSeqRef.current || activeNoteIdRef.current !== targetId) return;
      setSaveState(ok ? "saved" : "error");
    },
    [onUpdateNote]
  );

  function scheduleSave(
    nextTitle: string,
    nextContent: string,
    nextGroup: string,
    nextExtraTags: string,
    nextPinned: boolean
  ) {
    if (!note) return;
    const targetId = note.id;
    setSaveState("dirty");
    clearTimer();
    saveTimerRef.current = window.setTimeout(() => {
      void persistNow(targetId, nextTitle, nextContent, nextGroup, nextExtraTags, nextPinned);
    }, 600);
  }

  if (!note) {
    return (
      <div className="glass-surface flex h-full min-h-[320px] items-center justify-center rounded-[28px] p-8 text-center">
        <p className="text-sm text-slate-500">
          Chọn một ghi chú ở cột giữa hoặc nhấn <strong>+ Thêm ghi chú</strong> để bắt đầu.
        </p>
      </div>
    );
  }

  return (
    <div className="glass-surface flex h-full min-h-[420px] flex-col rounded-[28px] p-4 sm:p-6">
      {/* Top bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/8 pb-3">
        <div className="flex items-center gap-2">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Quay lại danh sách"
              className="glass-control inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-700 lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <NoteGroupSelect
            value={groupName}
            groups={groups}
            onChange={(next) => {
              setGroupName(next);
              clearTimer();
              void persistNow(note.id, title, content, next, extraTagsInput, isPinned);
            }}
            variant="pill"
            ariaLabel="Chuyển nhóm ghi chú"
          />

          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            {saveState === "saving" && (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang lưu…
              </>
            )}
            {saveState === "saved" && (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                Đã lưu
              </>
            )}
            {saveState === "dirty" && "Chưa lưu"}
            {saveState === "error" && (
              <span className="text-rose-600">Lưu thất bại</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !isPinned;
              setIsPinned(next);
              clearTimer();
              void persistNow(note.id, title, content, groupName, extraTagsInput, next);
            }}
            aria-label={isPinned ? "Bỏ ghim" : "Ghim ghi chú"}
            className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-all duration-150 hover:scale-105 hover:shadow-sm ${
              isPinned
                ? "border border-rose-500/25 bg-rose-500/15 text-rose-700"
                : "glass-control text-slate-700"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              clearTimer();
              void persistNow(note.id, title, content, groupName, extraTagsInput, isPinned);
            }}
            className="glass-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu</span>
          </button>

          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void onDeleteNote(note)}
                className="glass-btn-coral h-8 rounded-full px-3 text-xs font-semibold"
              >
                Xóa
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="glass-control h-8 rounded-full px-2.5 text-xs font-medium text-slate-700"
              >
                Hủy
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Xóa ghi chú"
              className="flex h-8 w-8 items-center justify-center rounded-full text-rose-600 transition-all duration-150 hover:scale-110 hover:bg-rose-500/15 hover:text-rose-700 hover:shadow-sm"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {validationMsg && (
        <p className="mb-2 text-xs font-medium text-rose-600">{validationMsg}</p>
      )}

      <input
        type="text"
        maxLength={200}
        value={title}
        onChange={(e) => {
          const next = e.target.value;
          setTitle(next);
          scheduleSave(next, content, groupName, extraTagsInput, isPinned);
        }}
        placeholder="Tiêu đề ghi chú..."
        className="w-full bg-transparent text-xl font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
      />

      <textarea
        value={content}
        onChange={(e) => {
          const next = e.target.value;
          setContent(next);
          scheduleSave(title, next, groupName, extraTagsInput, isPinned);
        }}
        placeholder="Viết nội dung ghi chú tại đây..."
        className="plans-scroll mt-3 min-h-[220px] flex-1 resize-none bg-transparent text-sm leading-relaxed text-slate-700 placeholder:text-slate-400 focus:outline-none"
      />

      <div className="mt-3 space-y-2.5 border-t border-slate-900/8 pt-3">
        <NotePlanActions
          noteId={note.id}
          title={title}
          content={content}
          isPinned={isPinned}
          onError={(msg) => setValidationMsg(msg)}
        />
        <input
          type="text"
          value={extraTagsInput}
          onChange={(e) => {
            const next = e.target.value;
            setExtraTagsInput(next);
            scheduleSave(title, content, groupName, next, isPinned);
          }}
          placeholder="Thẻ phụ (cách nhau bằng dấu phẩy)..."
          className="glass-control w-full rounded-full px-3.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400"
        />
      </div>
    </div>
  );
}
