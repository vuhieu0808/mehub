import { clearLegacyTokens } from "./storage";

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

// Keep accessToken strictly in memory (never in localStorage).
let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let onAuthLost: (() => void) | null = null;

const AUTH_CHANNEL_NAME = "mehub_auth";

// Clean up any legacy token pair left over from older versions.
clearLegacyTokens();

export function setOnAuthLost(handler: (() => void) | null): void {
  onAuthLost = handler;
}

function broadcastLogout(): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.postMessage({ type: "logout" });
    channel.close();
  } catch {
    // Ignore environments where BroadcastChannel is unavailable
  }
}

export function subscribeAuthLogout(handler: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.onmessage = (event) => {
      if (event.data?.type === "logout") {
        accessToken = null;
        handler();
      }
    };
    return () => {
      channel.close();
    };
  } catch {
    return () => {};
  }
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function clearAccessToken(): void {
  accessToken = null;
}

async function performRefresh(): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) {
      if (res.status === 401) {
        accessToken = null;
      }
      return null;
    }
    const data = (await res.json()) as { accessToken: string };
    accessToken = data.accessToken;
    return data.accessToken;
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Không thể kết nối tới máy chủ.");
  }
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function fetchWithAuth(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  let res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (
    res.status === 401 &&
    path !== "/api/auth/login" &&
    path !== "/api/auth/refresh" &&
    path !== "/api/auth/logout"
  ) {
    try {
      const newAccess = await refreshAccessToken();
      if (newAccess) {
        headers.set("Authorization", `Bearer ${newAccess}`);
        res = await fetch(`${API_BASE}${path}`, {
          ...init,
          headers,
          credentials: "include",
        });
      } else {
        onAuthLost?.();
      }
    } catch {
      // Preserve original 401 if refresh failed due to network error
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

export async function logoutSession(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
  } catch {
    // Always clear client state even if server is unreachable
  } finally {
    accessToken = null;
    clearLegacyTokens();
    broadcastLogout();
  }
}

export async function logoutAllSessions(): Promise<void> {
  await apiFetch<void>("/api/auth/logout-all", { method: "POST" });
  accessToken = null;
  clearLegacyTokens();
  broadcastLogout();
}
