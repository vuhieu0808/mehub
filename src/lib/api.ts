import { clearTokens, loadTokens, saveTokens } from "./storage";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:3001").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string
  ) {
    super(message || code);
  }
}

let refreshInFlight: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  const tokens = loadTokens();
  if (!tokens?.refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    if (!res.ok) {
      clearTokens();
      return null;
    }
    const data = (await res.json()) as { accessToken: string };
    saveTokens({ accessToken: data.accessToken, refreshToken: tokens.refreshToken });
    return data.accessToken;
  } catch {
    return null;
  }
}

async function tryRefresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function fetchWithAuth(path: string, init: RequestInit = {}): Promise<Response> {
  const tokens = loadTokens();
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (tokens?.accessToken) {
    headers.set("Authorization", `Bearer ${tokens.accessToken}`);
  }

  let res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (
    res.status === 401 &&
    tokens?.refreshToken &&
    path !== "/api/auth/login" &&
    path !== "/api/auth/refresh"
  ) {
    const newAccess = await tryRefresh();
    if (newAccess) {
      headers.set("Authorization", `Bearer ${newAccess}`);
      res = await fetch(`${API_BASE}${path}`, { ...init, headers });
    }
  }
  return res;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchWithAuth(path, init);
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: "REQUEST_FAILED" }))) as {
      error?: string;
      message?: string;
    };
    throw new ApiError(res.status, err.error || "REQUEST_FAILED", err.message);
  }
  return (await res.json()) as T;
}

export async function apiDownloadBlob(path: string): Promise<Blob> {
  const res = await fetchWithAuth(path);
  if (!res.ok) throw new ApiError(res.status, "DOWNLOAD_FAILED");
  return res.blob();
}
