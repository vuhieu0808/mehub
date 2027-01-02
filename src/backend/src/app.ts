import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import type { Env } from "./config/env.js";
import type { DbClient } from "./db/pool.js";
import { createAuthGuards } from "./modules/auth/plugin.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerUserAdminRoutes } from "./modules/users/routes.js";
import { registerNoteRoutes } from "./modules/notes/routes.js";
import { registerNoteGroupRoutes } from "./modules/notes/group-routes.js";
import { registerLinkRoutes } from "./modules/links/routes.js";
import { registerPlanRoutes } from "./modules/plans/routes.js";
import { registerPlanGroupRoutes } from "./modules/plans/group-routes.js";
import type { DriveClient } from "./modules/drive/types.js";
import { registerFileRoutes } from "./modules/files/routes.js";
import { registerFolderRoutes } from "./modules/files/folder-routes.js";

export interface AppDeps {
  db: DbClient;
  env: Env;
  drive?: DriveClient;
}

export async function buildApp({ db, env, drive }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Auth-Transport"],
  });

  app.get("/api/health", async () => ({ status: "ok" }));

  const { requireAuth, requireAdmin } = createAuthGuards(db, env);
  registerAuthRoutes(app, db, env, requireAuth);
  registerUserAdminRoutes(app, db, requireAdmin);
  registerNoteRoutes(app, db, requireAuth);
  registerNoteGroupRoutes(app, db, requireAuth);
  registerLinkRoutes(app, db, requireAuth);
  registerPlanRoutes(app, db, requireAuth);
  registerPlanGroupRoutes(app, db, requireAuth);
  if (drive) {
    registerFileRoutes(app, db, env, drive, requireAuth);
    registerFolderRoutes(app, db, drive, requireAuth);
  }

  return app;
}
