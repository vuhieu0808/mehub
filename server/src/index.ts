import "dotenv/config";
import { parseEnv } from "./config/env.js";
import { createPool } from "./db/pool.js";
import { buildApp } from "./app.js";

async function main() {
  const env = parseEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  const app = await buildApp({ db: pool, env });

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  console.log(`mehub-server listening on http://0.0.0.0:${env.PORT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
