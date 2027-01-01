import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import type { NoteGroup } from "../../lib/types";
import { NOTE_GROUP_COLORS } from "./noteUtils";

interface NoteGroupMenuProps {
  group: NoteGroup;
  onRename: (groupId: string, oldName: string, newName: string) => void;
  onChangeColor: (groupId: string, color: string) => void;
  onDelete: (groupId: string, name: string) => void;
}

export function NoteGroupMenu({
  group,
  onRename,
  onChangeColor,
  onDelete,
}: NoteGroupMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const leaveTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(group.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  function clearLeaveTimer() {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }

  function updateCoords() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 224;
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 240);
    setCoords({ top, left });
  }

  function openMenu() {
    clearLeaveTimer();
    updateCoords();
    setOpen(true);
  }

  function scheduleClose() {
    if (renaming || confirmDelete) return;
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 180);
  }

  useEffect(() => () => clearLeaveTimer(), []);

  useEffect(() => {
    setDraftName(group.name);
  }, [group.name]);

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setRenaming(false);
      setConfirmDelete(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setRenaming(false);
        setConfirmDelete(false);
      }
    }
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  function submitRename() {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== group.name) {
      onRename(group.id, group.name, trimmed);
    }
    setRenaming(false);
    setOpen(false);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={openMenu}
        onMouseLeave={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        aria-label={`Tùy chọn nhóm ${group.name}`}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 hover:shadow-sm"
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {shouldRender &&
        createPortal(
          <div
            ref={menuRef}
            onMouseEnter={clearLeaveTimer}
            onMouseLeave={scheduleClose}
            style={{ top: coords.top, left: coords.left }}
            className={`glass-popover fixed z-[100] w-56 rounded-2xl p-2 ${
              isExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"
            }`}
          >
            {renaming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitRename();
                }}
                className="flex items-center gap-1.5 p-1"
              >
                <input
                  autoFocus
                  type="text"
                  maxLength={40}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="glass-control min-w-0 flex-1 rounded-xl px-2.5 py-1 text-xs text-slate-900"
                />
                <button
                  type="submit"
                  aria-label="Lưu tên nhóm"
                  className="glass-btn-primary flex h-7 w-7 shrink-0 items-center justify-center rounded-xl"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(group.name);
                  setRenaming(true);
                  setConfirmDelete(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8 hover:shadow-sm"
              >
                <Pencil className="h-3.5 w-3.5 text-slate-500" />
                <span>Đổi tên nhóm</span>
              </button>
            )}

            <div className="my-1.5 border-t border-slate-900/8 px-2 pt-2">
              <p className="mb-1.5 text-[11px] font-medium text-slate-500">Màu chấm</p>
              <div className="flex flex-wrap gap-1.5">
                {NOTE_GROUP_COLORS.map((c) => {
                  const active = group.color === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      title={c.label}
                      aria-label={`Chọn màu ${c.label}`}
                      onClick={() => onChangeColor(group.id, c.key)}
                      className={`flex h-5 w-5 items-center justify-center rounded-full ${c.key} transition-all duration-150 hover:scale-110 hover:shadow-sm ${
                        active ? "ring-2 ring-slate-900 ring-offset-1" : ""
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="mt-1.5 border-t border-slate-900/8 pt-1.5">
              {confirmDelete ? (
                <div className="flex items-center gap-1.5 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(group.id, group.name);
                      setOpen(false);
                      setConfirmDelete(false);
                    }}
                    className="glass-btn-coral flex-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                  >
                    Xóa nhóm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="glass-control rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition-all duration-150 hover:translate-x-0.5 hover:bg-rose-500/15 hover:text-rose-700 hover:shadow-sm"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa nhóm</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
