import { describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { buildApp } from "../../app.js";
import type { DbClient } from "../../db/pool.js";
import { parseEnv } from "../../config/env.js";

const testEnv = parseEnv({
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
});

interface MockUser {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  role: "admin" | "member";
  is_active: boolean;
}

function createMockDb(seed: MockUser[]): DbClient {
  const users = [...seed];
  return {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();
      if (sql.includes("from users where email = $1")) {
        const found = users.filter((u) => u.email === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.startsWith("insert into users")) {
        const newUser: MockUser = {
          id: "00000000-0000-0000-0000-000000000099",
          email: String(params[0]),
          password_hash: String(params[1]),
          display_name: String(params[2]),
          role: (params[3] as "admin" | "member") ?? "member",
          is_active: true,
        };
        users.push(newUser);
        return { rows: [newUser] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update users set")) {
        const target = users.find((u) => u.id === params[params.length - 1]);
        if (!target) return { rows: [] as T[], rowCount: 0 };
        if (sql.includes("is_active") && params[2] !== null) {
          target.is_active = Boolean(params[2]);
        }
        return { rows: [target] as T[], rowCount: 1 };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

describe("auth & admin users", () => {
  it("logs in active admin, refreshes token, and rejects inactive user", async () => {
    const hash = await bcrypt.hash("secret123", 4);
    const db = createMockDb([
      {
        id: "00000000-0000-0000-0000-000000000001",
        email: "admin@mehub.local",
        password_hash: hash,
        display_name: "Owner",
        role: "admin",
        is_active: true,
      },
      {
        id: "00000000-0000-0000-0000-000000000002",
        email: "disabled@mehub.local",
        password_hash: hash,
        display_name: "Disabled",
        role: "member",
        is_active: false,
      },
    ]);

    const app = await buildApp({ db, env: testEnv });

    const blocked = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "disabled@mehub.local", password: "secret123" },
    });
    expect(blocked.statusCode).toBe(403);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@mehub.local", password: "secret123" },
    });
    expect(login.statusCode).toBe(200);
    const body = login.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("admin@mehub.local");

    const refresh = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: body.refreshToken },
    });
    expect(refresh.statusCode).toBe(200);
    expect(refresh.json().accessToken).toBeTruthy();

    const createMember = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      headers: { authorization: `Bearer ${body.accessToken}` },
      payload: {
        email: "family@mehub.local",
        password: "familypass123",
        displayName: "Family Member",
      },
    });
    expect(createMember.statusCode).toBe(201);
    expect(createMember.json().user.email).toBe("family@mehub.local");

    const memberLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "family@mehub.local", password: "familypass123" },
    });
    expect(memberLogin.statusCode).toBe(200);
    const memberToken = memberLogin.json().accessToken;

    const forbiddenAdmin = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        email: "other@mehub.local",
        password: "password123",
        displayName: "Other",
      },
    });
    expect(forbiddenAdmin.statusCode).toBe(403);

    const disableMember = await app.inject({
      method: "PATCH",
      url: `/api/admin/users/${createMember.json().user.id}`,
      headers: { authorization: `Bearer ${body.accessToken}` },
      payload: { isActive: false },
    });
    expect(disableMember.statusCode).toBe(200);
    expect(disableMember.json().user.isActive).toBe(false);

    const blockedMe = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(blockedMe.statusCode).toBe(401);

    const blockedRefresh = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: memberLogin.json().refreshToken },
    });
    expect(blockedRefresh.statusCode).toBe(401);

    await app.close();
  });
});
