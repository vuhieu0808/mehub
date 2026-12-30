// server/src/config/env.test.ts
import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

describe("parseEnv", () => {
  it("parses valid env and splits CORS_ORIGINS", () => {
    const env = parseEnv({
      PORT: "4000",
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      JWT_ACCESS_SECRET: "a".repeat(32),
      JWT_REFRESH_SECRET: "b".repeat(32),
      CORS_ORIGINS: "http://localhost:5173, https://app.example.com",
    });

    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual([
      "http://localhost:5173",
      "https://app.example.com",
    ]);
    expect(env.MAX_UPLOAD_BYTES).toBe(104857600);
  });

  it("throws when required secrets are missing", () => {
    expect(() => parseEnv({})).toThrow();
  });
});
