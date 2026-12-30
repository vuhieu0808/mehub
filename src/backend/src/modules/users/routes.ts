import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";
import { hashPassword } from "../auth/tokens.js";

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().trim().min(1).max(120),
  role: z.enum(["admin", "member"]).default("member"),
});

const patchUserSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  role: z.enum(["admin", "member"]).optional(),
  isActive: z.boolean().optional(),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

export function registerUserAdminRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAdmin: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.post("/api/admin/users", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);
    try {
      const res = await db.query<{
        id: string;
        email: string;
        display_name: string;
        role: "admin" | "member";
        is_active: boolean;
      }>(
        `INSERT INTO users (email, password_hash, display_name, role, is_active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id, email, display_name, role, is_active`,
        [email, passwordHash, parsed.data.displayName.trim(), parsed.data.role]
      );
      const u = res.rows[0];
      return reply.code(201).send({
        user: {
          id: u.id,
          email: u.email,
          displayName: u.display_name,
          role: u.role,
          isActive: u.is_active,
        },
      });
    } catch (err: any) {
      if (err?.code === "23505") {
        return reply.code(409).send({ error: "EMAIL_EXISTS" });
      }
      throw err;
    }
  });

  app.patch("/api/admin/users/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const parsed = patchUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const res = await db.query<{
      id: string;
      email: string;
      display_name: string;
      role: "admin" | "member";
      is_active: boolean;
    }>(
      `UPDATE users SET
         display_name = COALESCE($1, display_name),
         role = COALESCE($2, role),
         is_active = COALESCE($3, is_active)
       WHERE id = $4
       RETURNING id, email, display_name, role, is_active`,
      [
        parsed.data.displayName ?? null,
        parsed.data.role ?? null,
        parsed.data.isActive ?? null,
        id,
      ]
    );
    const u = res.rows[0];
    if (!u) return reply.code(404).send({ error: "NOT_FOUND" });
    return {
      user: {
        id: u.id,
        email: u.email,
        displayName: u.display_name,
        role: u.role,
        isActive: u.is_active,
      },
    };
  });
}
