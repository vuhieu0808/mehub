import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import {
  buildClearRefreshCookie,
  buildRefreshCookie,
  generateRefreshToken,
  getCookieValue,
  hashPassword,
  hashRefreshToken,
  parseTtlSeconds,
  REFRESH_COOKIE_NAME,
  signAccessToken,
  verifyPassword,
} from "./tokens.js";
import type { AuthUser } from "./plugin.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const optionalRefreshBodySchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .optional();

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

function wantsBodyTransport(request: FastifyRequest): boolean {
  const header = request.headers["x-auth-transport"];
  if (Array.isArray(header)) return header[0]?.toLowerCase() === "body";
  return typeof header === "string" && header.toLowerCase() === "body";
}

function readRefreshToken(request: FastifyRequest): string | null {
  const cookieToken = getCookieValue(request.headers.cookie, REFRESH_COOKIE_NAME);
  if (cookieToken) return cookieToken;
  const parsed = optionalRefreshBodySchema.safeParse(request.body);
  if (parsed.success && parsed.data?.refreshToken) {
    return parsed.data.refreshToken;
  }
  return null;
}

function getUserAgent(request: FastifyRequest): string | null {
  const ua = request.headers["user-agent"];
  if (typeof ua === "string" && ua.trim()) return ua.trim().slice(0, 255);
  return null;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: Env,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  const refreshTtlSeconds = parseTtlSeconds(env.JWT_REFRESH_TTL);
  const cookieOpts = {
    secure: env.AUTH_COOKIE_SECURE,
    sameSite: env.AUTH_COOKIE_SAMESITE,
  };

  async function issueSession(
    userId: string,
    userAgent: string | null,
    familyId: string = randomUUID()
  ): Promise<string> {
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + refreshTtlSeconds * 1000).toISOString();
    await db.query(
      `INSERT INTO refresh_sessions (user_id, family_id, token_hash, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, familyId, tokenHash, userAgent, expiresAt]
    );
    return refreshToken;
  }

  function setRefreshCookie(reply: FastifyReply, refreshToken: string) {
    reply.header(
      "Set-Cookie",
      buildRefreshCookie(refreshToken, {
        maxAgeSeconds: refreshTtlSeconds,
        ...cookieOpts,
      })
    );
  }

  function clearRefreshCookie(reply: FastifyReply) {
    reply.header("Set-Cookie", buildClearRefreshCookie(cookieOpts));
  }

  app.post("/api/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const res = await db.query<{
      id: string;
      email: string;
      password_hash: string | null;
      display_name: string;
      role: "admin" | "member";
      is_active: boolean;
      token_version?: number;
    }>(
      `SELECT id, email, password_hash, display_name, role, is_active, token_version FROM users WHERE email = $1 LIMIT 1`,
      [email]
    );
    const user = res.rows[0];
    if (!user || !user.password_hash) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS" });
    }
    if (!user.is_active) {
      return reply.code(403).send({ error: "ACCOUNT_DISABLED" });
    }
    const ok = await verifyPassword(parsed.data.password, user.password_hash);
    if (!ok) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS" });
    }
    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
    };
    const refreshToken = await issueSession(user.id, getUserAgent(request));
    setRefreshCookie(reply, refreshToken);
    const accessToken = signAccessToken(
      { id: authUser.id, role: authUser.role, tokenVersion: user.token_version ?? 0 },
      env
    );

    if (wantsBodyTransport(request)) {
      return { accessToken, refreshToken, user: authUser };
    }
    return { accessToken, user: authUser };
  });

  app.post("/api/auth/refresh", async (request, reply) => {
    const rawRefreshToken = readRefreshToken(request);
    if (!rawRefreshToken) {
      clearRefreshCookie(reply);
      return reply.code(401).send({ error: "INVALID_REFRESH_TOKEN" });
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const sessionRes = await db.query<{
      id: string;
      user_id: string;
      family_id: string;
      expires_at: string | Date;
      revoked_at: string | Date | null;
    }>(
      `SELECT id, user_id, family_id, expires_at, revoked_at
       FROM refresh_sessions
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );
    const session = sessionRes.rows[0];
    if (!session) {
      clearRefreshCookie(reply);
      return reply.code(401).send({ error: "INVALID_REFRESH_TOKEN" });
    }

    // Reuse detection: a previously revoked token was presented again.
    if (session.revoked_at) {
      await db.query(
        `UPDATE refresh_sessions SET revoked_at = now()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [session.family_id]
      );
      clearRefreshCookie(reply);
      return reply.code(401).send({ error: "REFRESH_TOKEN_REUSED" });
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await db.query(
        `UPDATE refresh_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
        [session.id]
      );
      clearRefreshCookie(reply);
      return reply.code(401).send({ error: "INVALID_REFRESH_TOKEN" });
    }

    const userRes = await db.query<{
      id: string;
      role: "admin" | "member";
      is_active: boolean;
      token_version?: number;
    }>(`SELECT id, role, is_active, token_version FROM users WHERE id = $1 LIMIT 1`, [
      session.user_id,
    ]);
    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      await db.query(
        `UPDATE refresh_sessions SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL`,
        [session.family_id]
      );
      clearRefreshCookie(reply);
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }

    // Rotate: revoke current token and issue a replacement in the same family.
    await db.query(
      `UPDATE refresh_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [session.id]
    );
    const nextRefreshToken = await issueSession(
      user.id,
      getUserAgent(request),
      session.family_id
    );
    setRefreshCookie(reply, nextRefreshToken);
    const accessToken = signAccessToken(
      { id: user.id, role: user.role, tokenVersion: user.token_version ?? 0 },
      env
    );

    if (wantsBodyTransport(request)) {
      return { accessToken, refreshToken: nextRefreshToken };
    }
    return { accessToken };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const rawRefreshToken = readRefreshToken(request);
    if (rawRefreshToken) {
      const tokenHash = hashRefreshToken(rawRefreshToken);
      await db.query(
        `UPDATE refresh_sessions SET revoked_at = now()
         WHERE token_hash = $1 AND revoked_at IS NULL`,
        [tokenHash]
      );
    }
    clearRefreshCookie(reply);
    return reply.code(204).send();
  });

  app.post("/api/auth/logout-all", { preHandler: requireAuth }, async (request, reply) => {
    await db.query(
      `UPDATE users SET token_version = token_version + 1 WHERE id = $1`,
      [request.authUser!.id]
    );
    await db.query(
      `UPDATE refresh_sessions SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [request.authUser!.id]
    );
    clearRefreshCookie(reply);
    return reply.code(204).send();
  });

  app.post("/api/auth/change-password", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = changePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    if (parsed.data.currentPassword === parsed.data.newPassword) {
      return reply.code(400).send({ error: "PASSWORD_UNCHANGED" });
    }

    const userRes = await db.query<{
      id: string;
      password_hash: string | null;
      role: "admin" | "member";
      is_active: boolean;
    }>(
      `SELECT id, password_hash, role, is_active FROM users WHERE id = $1 LIMIT 1`,
      [request.authUser!.id]
    );
    const user = userRes.rows[0];
    if (!user || !user.is_active || !user.password_hash) {
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }

    const ok = await verifyPassword(parsed.data.currentPassword, user.password_hash);
    if (!ok) {
      return reply.code(400).send({ error: "INVALID_CURRENT_PASSWORD" });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const updatedRes = await db.query<{ token_version?: number }>(
      `UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version`,
      [newHash, user.id]
    );
    const nextTokenVersion = updatedRes.rows[0]?.token_version ?? 1;

    // Revoke every existing session across all devices, then issue a fresh session for this device.
    await db.query(
      `UPDATE refresh_sessions SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id]
    );
    const refreshToken = await issueSession(user.id, getUserAgent(request));
    setRefreshCookie(reply, refreshToken);
    const accessToken = signAccessToken(
      { id: user.id, role: user.role, tokenVersion: nextTokenVersion },
      env
    );

    if (wantsBodyTransport(request)) {
      return { accessToken, refreshToken };
    }
    return { accessToken };
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (request) => {
    return { user: request.authUser };
  });
}
