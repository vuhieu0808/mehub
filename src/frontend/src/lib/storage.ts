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
