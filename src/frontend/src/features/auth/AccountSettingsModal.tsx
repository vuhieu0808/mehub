import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { useAnimatedPresence } from "../../components/Motion";
import { ApiError, apiFetch, setAccessToken } from "../../lib/api";
import type { User } from "../../lib/types";

interface AccountSettingsModalProps {
  open: boolean;
  user: User;
  onClose: () => void;
  onLogoutAll: () => Promise<void>;
}

function mapPasswordError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "INVALID_CURRENT_PASSWORD":
        return "Mật khẩu hiện tại không đúng.";
      case "PASSWORD_UNCHANGED":
        return "Mật khẩu mới phải khác mật khẩu hiện tại.";
      case "INVALID_INPUT":
        return "Mật khẩu mới phải có ít nhất 8 ký tự.";
      case "UNAUTHORIZED":
        return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
      default:
        return err.message || "Không thể đổi mật khẩu. Vui lòng thử lại.";
    }
  }
  return "Không thể kết nối tới máy chủ. Vui lòng thử lại.";
}

export function AccountSettingsModal({
  open,
  user,
  onClose,
  onLogoutAll,
}: AccountSettingsModalProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, 180);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [logoutAllError, setLogoutAllError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError(null);
    setPasswordSuccess(null);
    setConfirmLogoutAll(false);
    setLoggingOutAll(false);
    setLogoutAllError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !savingPassword && !loggingOutAll) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, savingPassword, loggingOutAll, onClose]);

  if (!shouldRender) return null;

  async function handleChangePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 8) {
      setPasswordError("Mật khẩu mới phải có ít nhất 8 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await apiFetch<{ accessToken: string }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setAccessToken(res.accessToken);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.");
    } catch (err) {
      setPasswordError(mapPasswordError(err));
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleConfirmLogoutAll() {
    setLogoutAllError(null);
    setLoggingOutAll(true);
    try {
      await onLogoutAll();
      onClose();
    } catch (err) {
      setLogoutAllError(
        err instanceof ApiError
          ? err.message || "Không thể đăng xuất toàn bộ thiết bị."
          : "Không thể kết nối tới máy chủ. Vui lòng thử lại."
      );
      setLoggingOutAll(false);
    }
  }

  const busy = savingPassword || loggingOutAll;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] ${
        isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cài đặt tài khoản"
        className={`glass-popover plans-scroll max-h-[90dvh] w-full max-w-[480px] space-y-5 overflow-y-auto rounded-[28px] p-6 ${
          isExiting ? "animate-drop-out" : "animate-rise-in"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/70 bg-sky-500/15 text-sky-700">
              <UserIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Cài đặt tài khoản
              </h2>
              <p className="truncate text-xs text-slate-600">
                {user.displayName} · {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Đóng cài đặt tài khoản"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-all duration-150 hover:scale-110 hover:bg-slate-900/8 hover:text-slate-900 disabled:opacity-50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Account summary */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/60 bg-white/45 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{user.displayName}</p>
            <p className="truncate text-xs text-slate-600">{user.email}</p>
          </div>
          <span className="shrink-0 rounded-full bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-800">
            {user.role === "admin" ? "Quản trị" : "Thành viên"}
          </span>
        </div>

        {/* Change password section */}
        <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-600 uppercase">
            <KeyRound className="h-3.5 w-3.5 text-sky-700" />
            <span>Đổi mật khẩu</span>
          </div>

          <div className="relative">
            <input
              type={showCurrentPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Mật khẩu hiện tại"
              disabled={busy}
              className="glass-control w-full rounded-2xl py-2.5 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowCurrentPassword((prev) => !prev)}
              disabled={busy}
              aria-label={showCurrentPassword ? "Ẩn mật khẩu hiện tại" : "Hiện mật khẩu hiện tại"}
              title={showCurrentPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              className="absolute top-1/2 right-2.5 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/8 hover:text-slate-900 disabled:opacity-50"
            >
              {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="relative">
              <input
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mật khẩu mới (≥ 8 ký tự)"
                disabled={busy}
                className="glass-control w-full rounded-2xl py-2.5 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                disabled={busy}
                aria-label={showNewPassword ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                title={showNewPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute top-1/2 right-2.5 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/8 hover:text-slate-900 disabled:opacity-50"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="relative">
              <input
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Xác nhận mật khẩu mới"
                disabled={busy}
                className="glass-control w-full rounded-2xl py-2.5 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                disabled={busy}
                aria-label={showConfirmPassword ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                title={showConfirmPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute top-1/2 right-2.5 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/8 hover:text-slate-900 disabled:opacity-50"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {passwordError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
            >
              {passwordError}
            </div>
          )}

          {passwordSuccess && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/12 px-3.5 py-2 text-xs font-medium text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Cập nhật mật khẩu</span>
            </button>
          </div>
        </form>

        <div className="border-t border-slate-900/10" />

        {/* Security / Sessions section */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-600 uppercase">
            <ShieldCheck className="h-3.5 w-3.5 text-rose-600" />
            <span>Bảo mật phiên đăng nhập</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            Thu hồi toàn bộ phiên đăng nhập trên mọi trình duyệt và thiết bị (bao gồm thiết bị hiện tại). Bạn sẽ cần đăng nhập lại.
          </p>

          {logoutAllError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700"
            >
              {logoutAllError}
            </div>
          )}

          {!confirmLogoutAll ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmLogoutAll(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/18 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Đăng xuất toàn bộ thiết bị</span>
            </button>
          ) : (
            <div className="space-y-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5">
              <p className="text-xs font-medium text-rose-800">
                Xác nhận đăng xuất khỏi tất cả thiết bị ngay bây giờ?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={loggingOutAll}
                  onClick={() => setConfirmLogoutAll(false)}
                  className="glass-control rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={loggingOutAll}
                  onClick={() => void handleConfirmLogoutAll()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {loggingOutAll && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Xác nhận đăng xuất</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
