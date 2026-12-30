import "dotenv/config";
import { parseEnv } from "./config/env.js";
import { createPool } from "./db/pool.js";
import { buildApp } from "./app.js";
import { createGoogleDriveClient } from "./modules/drive/google-drive.js";

async function main() {
  const env = parseEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  const drive = createGoogleDriveClient({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    refreshToken: env.GOOGLE_DRIVE_REFRESH_TOKEN,
    rootFolderId: env.DRIVE_ROOT_FOLDER_ID || undefined,
  });
  const app = await buildApp({ db: pool, env, drive });

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  console.log(`mehub-server listening on http://0.0.0.0:${env.PORT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
