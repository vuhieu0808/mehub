import type { FastifyReply, FastifyRequest } from "fastify";
import type { Env } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { verifyAccessToken } from "./tokens.js";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "member";
}

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

export function createAuthGuards(db: DbClient, env: Env) {
  async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }
    const token = header.slice("Bearer ".length).trim();
    try {
      const payload = verifyAccessToken(token, env);
      const result = await db.query<{
        id: string;
        email: string;
        display_name: string;
        role: "admin" | "member";
        is_active: boolean;
        token_version?: number;
      }>(
        `SELECT id, email, display_name, role, is_active, token_version FROM users WHERE id = $1 LIMIT 1`,
        [payload.sub]
      );
      const user = result.rows[0];
      if (!user || !user.is_active) {
        return reply.code(401).send({ error: "UNAUTHORIZED" });
      }
      if ((payload.tv ?? 0) !== (user.token_version ?? 0)) {
        return reply.code(401).send({ error: "UNAUTHORIZED" });
      }
      request.authUser = {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
      };
    } catch {
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }
  }

  async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
    await requireAuth(request, reply);
    if (reply.sent) return;
    if (request.authUser?.role !== "admin") {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }
  }

  return { requireAuth, requireAdmin };
}
