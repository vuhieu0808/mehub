import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  FolderOpen,
  Link2,
  Loader2,
  LogOut,
  NotebookPen,
  Pause,
  Play,
  Settings,
  User as UserIcon,
  type LucideIcon,
} from "lucide-react";
import { LiveWallpaper } from "../components/LiveWallpaper";
import { AccountSettingsModal } from "../features/auth/AccountSettingsModal";
import { FilesView } from "../features/files/FilesView";
import { LoginView } from "../features/auth/LoginView";
import { LinksView } from "../features/links/LinksView";
import { NotesView } from "../features/notes/NotesView";
import { PlansView } from "../features/plans/PlansView";
import {
  ApiError,
  apiFetch,
  clearAccessToken,
  logoutAllSessions,
  logoutSession,
  refreshAccessToken,
  setOnAuthLost,
  subscribeAuthLogout,
} from "../lib/api";
import {
  clearAllTabStates,
  loadActiveTab,
  loadMotionPref,
  saveActiveTab,
  saveMotionPref,
  type AppTabKey,
} from "../lib/storage";
import type { User } from "../lib/types";

type TabKey = AppTabKey;

interface TabItem {
  key: TabKey;
  label: string;
  description: string;
  icon: LucideIcon;
}

const TABS: TabItem[] = [
  {
    key: "plans",
    label: "Kế hoạch",
    description: "Quản lý công việc và lịch trình theo dòng thời gian và tháng.",
    icon: CalendarDays,
  },
  {
    key: "notes",
    label: "Quick note",
    description: "Tạo, ghim và tìm kiếm ghi chú cá nhân nhanh chóng.",
    icon: NotebookPen,
  },
  {
    key: "files",
    label: "Tệp tin",
    description: "Quản lý và tải lên tệp tin được đồng bộ trên Google Drive.",
    icon: FolderOpen,
  },
  {
    key: "links",
    label: "Liên kết",
    description: "Lưu trữ và phân loại đường dẫn hữu ích theo thẻ.",
    icon: Link2,
  },
];

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("vi-VN", { weekday: "long" });

function formatClockTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatClockDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const weekday = WEEKDAY_FORMATTER.format(date);
  const label = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`;
  return `${label}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function SidebarClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="ml-auto flex shrink-0 flex-col items-end text-right leading-tight [contain:layout_paint]">
      <span className="text-xs font-bold tracking-tight text-slate-900 tabular-nums">
        {formatClockTime(now)}
      </span>
      <span className="whitespace-nowrap text-[10px] font-medium text-slate-600">
        {formatClockDate(now)}
      </span>
    </div>
  );
}

function getInitialMotionEnabled(): boolean {
  const saved = loadMotionPref();
  if (saved !== null) return saved;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return true;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>(() => loadActiveTab());
  const [animateTab, setAnimateTab] = useState(false);
  const [motionEnabled, setMotionEnabled] = useState<boolean>(getInitialMotionEnabled);
  const [accountOpen, setAccountOpen] = useState(false);

  function handleSelectTab(tab: TabKey) {
    if (tab === activeTab) return;
    saveActiveTab(tab);
    setAnimateTab(true);
    setActiveTab(tab);
  }

  const loadSession = useCallback(async () => {
    setCheckingAuth(true);
    setAuthError(null);
    try {
      const nextAccess = await refreshAccessToken();
      if (!nextAccess) {
        clearAccessToken();
        setUser(null);
        return;
      }
      const data = await apiFetch<{ user: User }>("/api/auth/me");
      setUser(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearAccessToken();
        setUser(null);
      } else {
        setAuthError("Không thể kiểm tra phiên đăng nhập.");
      }
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const forceLogout = () => {
      clearAccessToken();
      clearAllTabStates();
      setAccountOpen(false);
      setUser(null);
      setAuthError(null);
    };
    setOnAuthLost(forceLogout);
    const unsubscribe = subscribeAuthLogout(forceLogout);
    return () => {
      setOnAuthLost(null);
      unsubscribe();
    };
  }, []);

  function handleToggleMotion() {
    setMotionEnabled((prev) => {
      const next = !prev;
      saveMotionPref(next);
      return next;
    });
  }

  async function handleLogout() {
    await logoutSession();
    clearAllTabStates();
    setAccountOpen(false);
    setUser(null);
    setAuthError(null);
  }

  async function handleLogoutAll() {
    await logoutAllSessions();
    clearAllTabStates();
    setAccountOpen(false);
    setUser(null);
    setAuthError(null);
  }

  if (checkingAuth) {
    return (
      <>
        <LiveWallpaper motionEnabled={motionEnabled} />
        <div className="flex min-h-dvh items-center justify-center px-4">
          <div className="glass-surface flex flex-col items-center gap-3 rounded-[28px] px-8 py-7">
            <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
            <p className="text-sm font-medium text-slate-700">Đang khôi phục phiên đăng nhập…</p>
          </div>
        </div>
      </>
    );
  }

  if (authError && !user) {
    return (
      <>
        <LiveWallpaper motionEnabled={motionEnabled} />
        <div className="flex min-h-dvh items-center justify-center px-4">
          <div className="glass-surface w-full max-w-sm rounded-[28px] p-6 text-center">
            <p className="text-sm text-slate-700">{authError}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => void loadSession()}
                className="glass-btn-primary flex-1 rounded-2xl px-4 py-2 text-sm font-medium"
              >
                Thử lại
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="glass-control flex-1 rounded-2xl px-4 py-2 text-sm font-medium text-slate-700"
              >
                Đăng nhập lại
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <LiveWallpaper motionEnabled={motionEnabled} />
        <LoginView onLogin={setUser} />
      </>
    );
  }

  const currentTab = TABS.find((t) => t.key === activeTab) ?? TABS[0];

  return (
    <>
      <LiveWallpaper motionEnabled={motionEnabled} />
      <div className="flex min-h-dvh flex-col md:flex-row">
        {/* Desktop floating glass rail */}
        <aside className="glass-chrome sticky top-4 m-4 mr-0 hidden h-[calc(100dvh-2rem)] w-64 shrink-0 flex-col rounded-[28px] md:flex">
          <div className="flex items-center gap-2.5 px-4 pt-5 pb-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-sky-600 text-sm font-bold text-white shadow-[0_8px_20px_-6px_rgba(2,132,199,0.55),inset_0_1px_0_rgba(255,255,255,0.45)]">
              M
            </div>
            <span className="shrink-0 text-base font-semibold text-slate-900">MeHub</span>
            <SidebarClock />
          </div>

          <nav className="flex-1 space-y-1.5 px-3 py-1" aria-label="Điều hướng chính">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSelectTab(tab.key)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? "glass-pill-active"
                      : "text-slate-700 hover:bg-white/45 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-2 p-3">
            <button
              type="button"
              onClick={handleToggleMotion}
              aria-pressed={motionEnabled}
              className="glass-control flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium text-slate-700"
            >
              {motionEnabled ? (
                <Pause className="h-4 w-4 shrink-0 text-sky-700" />
              ) : (
                <Play className="h-4 w-4 shrink-0 text-sky-700" />
              )}
              <span>{motionEnabled ? "Nền động" : "Nền tĩnh"}</span>
            </button>

            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Cài đặt tài khoản"
              title="Cài đặt tài khoản"
              className="flex w-full items-center gap-2.5 rounded-2xl border border-white/60 bg-white/45 px-3 py-2 text-left transition hover:bg-white/70"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/70 bg-sky-500/15 text-sky-700">
                <UserIcon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">{user.displayName}</p>
                <p className="truncate text-xs text-slate-600">{user.email}</p>
              </div>
              <Settings className="h-4 w-4 shrink-0 text-slate-500" />
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-rose-500/12 hover:text-rose-700"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </aside>

        {/* Mobile floating top pill */}
        <header className="glass-chrome sticky top-[calc(env(safe-area-inset-top)+8px)] z-20 mx-3 mt-2 flex items-center justify-between rounded-full px-3.5 py-2 md:hidden">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-sky-600 text-xs font-bold text-white shadow-[0_6px_14px_-4px_rgba(2,132,199,0.55),inset_0_1px_0_rgba(255,255,255,0.45)]">
              M
            </div>
            <span className="text-sm font-semibold text-slate-900">MeHub</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleMotion}
              aria-label={motionEnabled ? "Tắt nền động" : "Bật nền động"}
              aria-pressed={motionEnabled}
              title={motionEnabled ? "Nền động" : "Nền tĩnh"}
              className="glass-control inline-flex h-8 w-8 items-center justify-center rounded-full text-sky-700"
            >
              {motionEnabled ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Cài đặt tài khoản"
              title="Cài đặt tài khoản"
              className="glass-control inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Đăng xuất"
              className="glass-control inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-rose-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Thoát</span>
            </button>
          </div>
        </header>

        {/* Main content: skip animation on initial F5 load so nested backdrop-filter renders immediately, animate on tab switches */}
        <main className="min-w-0 flex-1 px-4 pt-5 pb-28 md:px-8 md:py-8">
          <div
            key={activeTab}
            className={`mx-auto ${animateTab ? "tab-enter" : ""} ${
              activeTab === "plans" || activeTab === "notes" ? "max-w-6xl" : "max-w-4xl"
            }`}
          >
            {activeTab !== "plans" && activeTab !== "notes" && (
              <div className="mb-5">
                <h1 className="text-xl font-semibold text-slate-900">{currentTab.label}</h1>
              </div>
            )}
            {activeTab === "files" ? (
              <FilesView />
            ) : activeTab === "notes" ? (
              <NotesView />
            ) : activeTab === "links" ? (
              <LinksView />
            ) : (
              <PlansView />
            )}
          </div>
        </main>

        {/* Mobile floating bottom pill */}
        <nav
          aria-label="Điều hướng di động"
          className="glass-chrome fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-20 grid grid-cols-4 gap-1 rounded-full p-1.5 md:hidden"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleSelectTab(tab.key)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[11px] font-medium transition ${
                  isActive
                    ? "glass-pill-active"
                    : "text-slate-700 hover:bg-white/40 hover:text-slate-900"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <AccountSettingsModal
        open={accountOpen}
        user={user}
        onClose={() => setAccountOpen(false)}
        onLogoutAll={handleLogoutAll}
      />
    </>
  );
}
