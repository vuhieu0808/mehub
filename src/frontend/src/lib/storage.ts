const KEY = "mehub_tokens";

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

export function loadTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredTokens) : null;
  } catch {
    return null;
  }
}

export function saveTokens(tokens: StoredTokens): void {
  localStorage.setItem(KEY, JSON.stringify(tokens));
}

export function clearTokens(): void {
  localStorage.removeItem(KEY);
}

const MOTION_KEY = "mehub_bg_motion";

export function loadMotionPref(): boolean | null {
  try {
    const raw = localStorage.getItem(MOTION_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

export function saveMotionPref(enabled: boolean): void {
  try {
    localStorage.setItem(MOTION_KEY, String(enabled));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export type AppTabKey = "files" | "notes" | "links" | "plans";

const VALID_TABS: ReadonlySet<string> = new Set(["files", "notes", "links", "plans"]);
const ACTIVE_TAB_KEY = "mehub_active_tab";
const TAB_STATE_PREFIX = "mehub_tab_state_";

export function loadActiveTab(): AppTabKey {
  try {
    const raw = localStorage.getItem(ACTIVE_TAB_KEY);
    if (raw && VALID_TABS.has(raw)) {
      return raw as AppTabKey;
    }
  } catch {
    // Ignore storage errors
  }
  return "plans";
}

export function saveActiveTab(tab: AppTabKey): void {
  try {
    localStorage.setItem(ACTIVE_TAB_KEY, tab);
  } catch {
    // Ignore storage errors
  }
}

export function loadTabState<T extends object>(tab: AppTabKey, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${TAB_STATE_PREFIX}${tab}`);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return fallback;
    }
    return { ...fallback, ...(parsed as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function saveTabState<T extends object>(tab: AppTabKey, patch: Partial<T>): void {
  try {
    const key = `${TAB_STATE_PREFIX}${tab}`;
    const raw = localStorage.getItem(key);
    let current: Record<string, unknown> = {};
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        current = parsed as Record<string, unknown>;
      }
    }
    localStorage.setItem(key, JSON.stringify({ ...current, ...patch }));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearAllTabStates(): void {
  try {
    localStorage.removeItem(ACTIVE_TAB_KEY);
    for (const tab of VALID_TABS) {
      localStorage.removeItem(`${TAB_STATE_PREFIX}${tab}`);
    }
  } catch {
    // Ignore storage errors
  }
}
