import { useCallback, useEffect, useState } from "react";
import {
  FolderOpen,
  Link2,
  Loader2,
  LogOut,
  StickyNote,
  User as UserIcon,
  type LucideIcon,
} from "lucide-react";
import { LoginView } from "../features/auth/LoginView";
import { LinksView } from "../features/links/LinksView";
import { NotesView } from "../features/notes/NotesView";
import { ApiError, apiFetch } from "../lib/api";
import { clearTokens, loadTokens } from "../lib/storage";
import type { User } from "../lib/types";

type TabKey = "files" | "notes" | "links";

interface TabItem {
  key: TabKey;
  label: string;
  description: string;
  icon: LucideIcon;
}

const TABS: TabItem[] = [
  {
    key: "files",
    label: "Tệp tin",
    description: "Quản lý và tải lên tệp tin được đồng bộ trên Google Drive.",
    icon: FolderOpen,
  },
  {
    key: "notes",
    label: "Ghi chú",
    description: "Tạo, ghim và tìm kiếm ghi chú cá nhân nhanh chóng.",
    icon: StickyNote,
  },
  {
    key: "links",
    label: "Liên kết",
    description: "Lưu trữ và phân loại đường dẫn hữu ích theo thẻ.",
    icon: Link2,
  },
];

function PlaceholderTabView({ tab }: { tab: TabItem }) {
  const Icon = tab.icon;
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
        <Icon className="h-6 w-6" />
      </div>
      <h2 className="text-lg font-semibold text-slate-900">{tab.label}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{tab.description}</p>
    </div>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(() => {
    const tokens = loadTokens();
    return Boolean(tokens?.accessToken || tokens?.refreshToken);
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("files");

  const loadSession = useCallback(async () => {
    const tokens = loadTokens();
    if (!tokens?.accessToken && !tokens?.refreshToken) {
      setCheckingAuth(false);
      setUser(null);
      return;
    }

    setCheckingAuth(true);
    setAuthError(null);
    try {
      const data = await apiFetch<{ user: User }>("/api/auth/me");
      setUser(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearTokens();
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

  function handleLogout() {
    clearTokens();
    setUser(null);
    setAuthError(null);
  }

  if (checkingAuth) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 px-4">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm text-slate-500">Đang khôi phục phiên đăng nhập…</p>
      </div>
    );
  }

  if (authError && !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm text-slate-700">{authError}</p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => void loadSession()}
              className="flex-1 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Đăng nhập lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={setUser} />;
  }

  const currentTab = TABS.find((t) => t.key === activeTab) ?? TABS[0];

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 md:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-slate-200 md:bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            M
          </div>
          <span className="text-base font-semibold text-slate-900">MeHub</span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Điều hướng chính">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="mb-2 flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
              <UserIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{user.displayName}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
            M
          </div>
          <span className="text-sm font-semibold text-slate-900">MeHub</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="max-w-36 truncate text-xs font-medium text-slate-600">
            {user.displayName}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Đăng xuất"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Thoát</span>
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="min-w-0 flex-1 px-4 pt-5 pb-24 md:px-8 md:py-8">
        <div className="mx-auto max-w-4xl">
          <div className="mb-5">
            <h1 className="text-xl font-semibold text-slate-900">{currentTab.label}</h1>
          </div>
          {activeTab === "notes" ? (
            <NotesView />
          ) : activeTab === "links" ? (
            <LinksView />
          ) : (
            <PlaceholderTabView tab={currentTab} />
          )}
        </div>
      </main>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-3 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.key === activeTab;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-xs font-medium transition ${
                isActive ? "text-indigo-600" : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
