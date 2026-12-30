import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import {
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from "./tokens.js";
import type { AuthUser } from "./plugin.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: Env,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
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
    }>(
      `SELECT id, email, password_hash, display_name, role, is_active FROM users WHERE email = $1 LIMIT 1`,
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
    return {
      accessToken: signAccessToken(authUser, env),
      refreshToken: signRefreshToken(authUser, env),
      user: authUser,
    };
  });

  app.post("/api/auth/refresh", async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT" });
    }
    try {
      const payload = verifyRefreshToken(parsed.data.refreshToken, env);
      const res = await db.query<{
        id: string;
        role: "admin" | "member";
        is_active: boolean;
      }>(`SELECT id, role, is_active FROM users WHERE id = $1 LIMIT 1`, [
        payload.sub,
      ]);
      const user = res.rows[0];
      if (!user || !user.is_active) {
        return reply.code(401).send({ error: "UNAUTHORIZED" });
      }
      return { accessToken: signAccessToken(user, env) };
    } catch {
      return reply.code(401).send({ error: "INVALID_REFRESH_TOKEN" });
    }
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (request) => {
    return { user: request.authUser };
  });
}
