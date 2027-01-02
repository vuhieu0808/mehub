import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { Env } from "../../config/env.js";

export interface TokenPayload {
  sub: string;
  role: "admin" | "member";
  type: "access" | "refresh";
  tv?: number;
}

export const REFRESH_COOKIE_NAME = "mehub_refresh";

export function generateRefreshToken(): string {
  return randomBytes(48).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseTtlSeconds(ttl: string, fallbackSeconds = 30 * 24 * 60 * 60): number {
  const match = ttl.trim().match(/^(\d+)([smhd])$/i);
  if (!match) return fallbackSeconds;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return fallbackSeconds;
  switch (match[2].toLowerCase()) {
    case "s":
      return amount;
    case "m":
      return amount * 60;
    case "h":
      return amount * 60 * 60;
    case "d":
      return amount * 24 * 60 * 60;
    default:
      return fallbackSeconds;
  }
}

export function getCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildRefreshCookie(
  token: string,
  options: { maxAgeSeconds: number; secure: boolean; sameSite: "lax" | "none" }
): string {
  const segments = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/api/auth",
    "HttpOnly",
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
    `SameSite=${options.sameSite === "none" ? "None" : "Lax"}`,
  ];
  if (options.secure || options.sameSite === "none") {
    segments.push("Secure");
  }
  return segments.join("; ");
}

export function buildClearRefreshCookie(options: {
  secure: boolean;
  sameSite: "lax" | "none";
}): string {
  return buildRefreshCookie("", {
    maxAgeSeconds: 0,
    secure: options.secure,
    sameSite: options.sameSite,
  });
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAccessToken(
  user: { id: string; role: "admin" | "member"; tokenVersion?: number },
  env: Env
): string {
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    type: "access",
    tv: user.tokenVersion ?? 0,
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as SignOptions["expiresIn"],
  });
}

export function signRefreshToken(
  user: { id: string; role: "admin" | "member" },
  env: Env
): string {
  const payload: TokenPayload = { sub: user.id, role: user.role, type: "refresh" };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string, env: Env): TokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as TokenPayload;
  if (payload.type !== "access") throw new Error("Invalid token type");
  return payload;
}

export function verifyRefreshToken(token: string, env: Env): TokenPayload {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET) as TokenPayload;
  if (payload.type !== "refresh") throw new Error("Invalid token type");
  return payload;
}
