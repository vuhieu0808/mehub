import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import type { Env } from "./config/env.js";
import type { DbClient } from "./db/pool.js";
import { createAuthGuards } from "./modules/auth/plugin.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerUserAdminRoutes } from "./modules/users/routes.js";
import { registerNoteRoutes } from "./modules/notes/routes.js";
import { registerLinkRoutes } from "./modules/links/routes.js";

export interface AppDeps {
  db: DbClient;
  env: Env;
}

export async function buildApp({ db, env }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  app.get("/api/health", async () => ({ status: "ok" }));

  const { requireAuth, requireAdmin } = createAuthGuards(db, env);
  registerAuthRoutes(app, db, env, requireAuth);
  registerUserAdminRoutes(app, db, requireAdmin);
  registerNoteRoutes(app, db, requireAuth);
  registerLinkRoutes(app, db, requireAuth);

  return app;
}
