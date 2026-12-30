import "dotenv/config";
import bcrypt from "bcryptjs";
import { createPool } from "../db/pool.js";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const displayName = process.env.SEED_ADMIN_NAME?.trim() || "Admin";

  if (!databaseUrl || !email || !password) {
    throw new Error(
      "DATABASE_URL, SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD are required"
    );
  }

  const hash = await bcrypt.hash(password, 12);
  const pool = createPool(databaseUrl);
  try {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name, role, is_active)
       VALUES ($1, $2, $3, 'admin', true)
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [email, hash, displayName]
    );
    if (res.rowCount && res.rowCount > 0) {
      console.log(`Seeded admin user: ${email} (${res.rows[0].id})`);
    } else {
      console.log(`Admin user already exists: ${email}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
