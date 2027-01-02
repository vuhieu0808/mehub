import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { ApiError, apiFetch, setAccessToken } from "../../lib/api";
import type { User } from "../../lib/types";

interface LoginResponse {
  accessToken: string;
  user: User;
}

interface LoginViewProps {
  onLogin: (user: User) => void;
}

function mapLoginError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "INVALID_CREDENTIALS":
        return "Email hoặc mật khẩu không đúng.";
      case "ACCOUNT_DISABLED":
        return "Tài khoản của bạn đã bị vô hiệu hóa.";
      case "INVALID_INPUT":
        return "Vui lòng nhập email và mật khẩu hợp lệ.";
      default:
        return err.message || "Đăng nhập thất bại. Vui lòng thử lại.";
    }
  }
  return "Không thể kết nối tới máy chủ. Vui lòng thử lại.";
}

export function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const wakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (wakeTimerRef.current !== null) {
        window.clearTimeout(wakeTimerRef.current);
      }
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    setWakingUp(false);

    wakeTimerRef.current = window.setTimeout(() => {
      setWakingUp(true);
    }, 2500);

    try {
      const data = await apiFetch<LoginResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setAccessToken(data.accessToken);
      onLogin(data.user);
    } catch (err) {
      setError(mapLoginError(err));
    } finally {
      if (wakeTimerRef.current !== null) {
        window.clearTimeout(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
      setWakingUp(false);
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm rounded-[32px] glass-surface p-7 sm:p-9">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-sky-600 text-lg font-bold text-white shadow-[0_10px_24px_-8px_rgba(2,132,199,0.6),inset_0_1px_0_rgba(255,255,255,0.45)]">
            M
          </div>
          <h1 className="text-xl font-semibold text-slate-900">Đăng nhập MeHub</h1>
          <p className="mt-1 text-sm text-slate-600">
            Kho lưu trữ tệp, ghi chú và liên kết cá nhân
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-600" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                disabled={submitting}
                className="glass-control w-full rounded-2xl py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
              Mật khẩu
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 z-10 h-4 w-4 -translate-y-1/2 text-slate-600" />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                disabled={submitting}
                className="glass-control w-full rounded-2xl py-2.5 pr-10 pl-10 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={submitting}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute top-1/2 right-2.5 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/8 hover:text-slate-900 disabled:opacity-50"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-200/80 bg-rose-50/85 px-3.5 py-2.5 text-sm text-rose-700 backdrop-blur-sm"
            >
              {error}
            </div>
          )}

          {wakingUp && !error && (
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/85 px-3.5 py-2.5 text-xs text-amber-900 backdrop-blur-sm">
              Máy chủ đang khởi động sau thời gian nghỉ, vui lòng đợi thêm một chút…
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="glass-btn-primary flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? "Đang đăng nhập..." : "Đăng nhập"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
