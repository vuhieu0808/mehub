import { randomUUID } from "node:crypto";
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
  token_version: number;
}

interface MockSession {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  user_agent: string | null;
  expires_at: string;
  revoked_at: string | null;
}

function createMockDb(seed: MockUser[]): DbClient {
  const users = [...seed];
  const sessions: MockSession[] = [];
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
          token_version: 0,
        };
        users.push(newUser);
        return { rows: [newUser] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update users set password_hash = $1, token_version = token_version + 1 where id = $2")) {
        const target = users.find((u) => u.id === params[1]);
        if (!target) return { rows: [] as T[], rowCount: 0 };
        target.password_hash = String(params[0]);
        target.token_version += 1;
        return { rows: [target] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update users set token_version = token_version + 1 where id = $1")) {
        const target = users.find((u) => u.id === params[0]);
        if (!target) return { rows: [] as T[], rowCount: 0 };
        target.token_version += 1;
        return { rows: [target] as T[], rowCount: 1 };
      }
      if (sql.startsWith("update users set")) {
        const target = users.find((u) => u.id === params[params.length - 1]);
        if (!target) return { rows: [] as T[], rowCount: 0 };
        if (sql.includes("is_active") && params[2] !== null) {
          target.is_active = Boolean(params[2]);
        }
        return { rows: [target] as T[], rowCount: 1 };
      }
      if (sql.startsWith("insert into refresh_sessions")) {
        const session: MockSession = {
          id: randomUUID(),
          user_id: String(params[0]),
          family_id: String(params[1]),
          token_hash: String(params[2]),
          user_agent: (params[3] as string | null) ?? null,
          expires_at: String(params[4]),
          revoked_at: null,
        };
        sessions.push(session);
        return { rows: [session] as T[], rowCount: 1 };
      }
      if (sql.includes("from refresh_sessions where token_hash = $1")) {
        const found = sessions.filter((s) => s.token_hash === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.startsWith("update refresh_sessions set revoked_at = now() where id = $1")) {
        let count = 0;
        for (const s of sessions) {
          if (s.id === params[0] && !s.revoked_at) {
            s.revoked_at = new Date().toISOString();
            count += 1;
          }
        }
        return { rows: [] as T[], rowCount: count };
      }
      if (sql.startsWith("update refresh_sessions set revoked_at = now() where family_id = $1")) {
        let count = 0;
        for (const s of sessions) {
          if (s.family_id === params[0] && !s.revoked_at) {
            s.revoked_at = new Date().toISOString();
            count += 1;
          }
        }
        return { rows: [] as T[], rowCount: count };
      }
      if (sql.startsWith("update refresh_sessions set revoked_at = now() where token_hash = $1")) {
        let count = 0;
        for (const s of sessions) {
          if (s.token_hash === params[0] && !s.revoked_at) {
            s.revoked_at = new Date().toISOString();
            count += 1;
          }
        }
        return { rows: [] as T[], rowCount: count };
      }
      if (sql.startsWith("update refresh_sessions set revoked_at = now() where user_id = $1")) {
        let count = 0;
        for (const s of sessions) {
          if (s.user_id === params[0] && !s.revoked_at) {
            s.revoked_at = new Date().toISOString();
            count += 1;
          }
        }
        return { rows: [] as T[], rowCount: count };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

function extractRefreshCookie(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = list.find((c) => c.startsWith("mehub_refresh="));
  if (!match) throw new Error("Missing mehub_refresh cookie");
  return match.split(";")[0];
}

describe("auth & sessions & account settings", () => {
  it("logs in via HttpOnly cookie, rotates refresh tokens, detects reuse, and supports logout-all & change-password", async () => {
    const hash = await bcrypt.hash("secret123", 4);
    const db = createMockDb([
      {
        id: "00000000-0000-0000-0000-000000000001",
        email: "admin@mehub.local",
        password_hash: hash,
        display_name: "Owner",
        role: "admin",
        is_active: true,
        token_version: 0,
      },
      {
        id: "00000000-0000-0000-0000-000000000002",
        email: "disabled@mehub.local",
        password_hash: hash,
        display_name: "Disabled",
        role: "member",
        is_active: false,
        token_version: 0,
      },
    ]);

    const app = await buildApp({ db, env: testEnv });

    // Inactive user rejected
    const blocked = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "disabled@mehub.local", password: "secret123" },
    });
    expect(blocked.statusCode).toBe(403);

    // Web login sets HttpOnly cookie and omits refreshToken from JSON body
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@mehub.local", password: "secret123" },
    });
    expect(login.statusCode).toBe(200);
    const body = login.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeUndefined();
    const setCookie = String(login.headers["set-cookie"]);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("mehub_refresh=");
    const cookie1 = extractRefreshCookie(login.headers["set-cookie"]);

    // /me works with in-memory access token
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("admin@mehub.local");

    // Refresh rotates token
    const refresh1 = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: { cookie: cookie1 },
    });
    expect(refresh1.statusCode).toBe(200);
    expect(refresh1.json().accessToken).toBeTruthy();
    const cookie2 = extractRefreshCookie(refresh1.headers["set-cookie"]);
    expect(cookie2).not.toBe(cookie1);

    // Reusing old revoked cookie triggers reuse detection and revokes the family
    const reused = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: { cookie: cookie1 },
    });
    expect(reused.statusCode).toBe(401);
    expect(reused.json().error).toBe("REFRESH_TOKEN_REUSED");

    // Even cookie2 from the same compromised family is now revoked
    const revokedFamily = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: { cookie: cookie2 },
    });
    expect(revokedFamily.statusCode).toBe(401);

    // Login on two devices via body transport and cookie transport
    const device1 = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@mehub.local", password: "secret123" },
    });
    const device1Cookie = extractRefreshCookie(device1.headers["set-cookie"]);
    const device1Access = device1.json().accessToken;

    const device2 = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-auth-transport": "body" },
      payload: { email: "admin@mehub.local", password: "secret123" },
    });
    expect(device2.json().refreshToken).toBeTruthy();
    const device2Refresh = device2.json().refreshToken;
    const device2Access = device2.json().accessToken;

    // Change password rejects wrong current password
    const badChange = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { authorization: `Bearer ${device1Access}` },
      payload: { currentPassword: "wrongpassword", newPassword: "newpassword123" },
    });
    expect(badChange.statusCode).toBe(400);
    expect(badChange.json().error).toBe("INVALID_CURRENT_PASSWORD");

    // Change password succeeds, revokes device2, issues new cookie for device1
    const goodChange = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { authorization: `Bearer ${device1Access}` },
      payload: { currentPassword: "secret123", newPassword: "newpassword123" },
    });
    expect(goodChange.statusCode).toBe(200);
    const afterChangeCookie = extractRefreshCookie(goodChange.headers["set-cookie"]);
    expect(afterChangeCookie).not.toBe(device1Cookie);

    const device2Blocked = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: device2Refresh },
    });
    expect(device2Blocked.statusCode).toBe(401);

    // Old access token from device2 is immediately rejected due to token_version bump
    const device2MeBlocked = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${device2Access}` },
    });
    expect(device2MeBlocked.statusCode).toBe(401);

    // Logout-all revokes the fresh session AND immediately invalidates its access token
    const logoutAllAccess = goodChange.json().accessToken;
    const logoutAll = await app.inject({
      method: "POST",
      url: "/api/auth/logout-all",
      headers: { authorization: `Bearer ${logoutAllAccess}` },
    });
    expect(logoutAll.statusCode).toBe(204);

    const meAfterLogoutAll = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${logoutAllAccess}` },
    });
    expect(meAfterLogoutAll.statusCode).toBe(401);

    const afterLogoutAll = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: { cookie: afterChangeCookie },
    });
    expect(afterLogoutAll.statusCode).toBe(401);

    // Old password no longer works, new password works
    const oldLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@mehub.local", password: "secret123" },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@mehub.local", password: "newpassword123" },
    });
    expect(newLogin.statusCode).toBe(200);

    await app.close();
  });
});
