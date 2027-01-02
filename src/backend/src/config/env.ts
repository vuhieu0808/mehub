import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default("30m"),
  JWT_REFRESH_TTL: z.string().default("30d"),
  AUTH_COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  AUTH_COOKIE_SAMESITE: z.enum(["lax", "none"]).default("lax"),
  CORS_ORIGINS: z
    .string()
    .default(
      "http://localhost:5173,capacitor://localhost,https://localhost,tauri://localhost,http://tauri.localhost"
    )
    .transform((s) =>
      s
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(104857600),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_DRIVE_REFRESH_TOKEN: z.string().default(""),
  DRIVE_ROOT_FOLDER_ID: z.string().default(""),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  return envSchema.parse(raw);
}
