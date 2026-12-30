import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { generateToken } from "../../src/lib/crypto.js";
import { createUser, loginAs, resetDb } from "../factories.js";

beforeEach(resetDb);
afterAll(() => pool.end());

const PASSWORD = "Secret123";

function me(accessToken?: string) {
  const req = request(createApp()).get("/api/v1/auth/me");
  return accessToken ? req.set("Authorization", `Bearer ${accessToken}`) : req;
}

function logout(refreshToken?: string) {
  const req = request(createApp()).post("/api/v1/auth/logout");
  return refreshToken ? req.set("Cookie", `pb_rt=${refreshToken}`) : req;
}

function logoutAll(accessToken?: string) {
  const req = request(createApp()).post("/api/v1/auth/logout-all");
  return accessToken ? req.set("Authorization", `Bearer ${accessToken}`) : req;
}

function refresh(refreshToken: string) {
  return request(createApp()).post("/api/v1/auth/refresh").set("Cookie", `pb_rt=${refreshToken}`);
}

function clearedCookie(res: request.Response): string | undefined {
  return (res.get("Set-Cookie") ?? []).find((c) => c.startsWith("pb_rt=;"));
}

async function activeTokenCount(): Promise<number> {
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL",
  );
  return rows[0].n;
}

describe("GET /api/v1/auth/me", () => {
  it("returns the user and profile for a valid token", async () => {
    const user = await createUser({ password: PASSWORD, skill: 4 });
    const { accessToken } = await loginAs(user, PASSWORD);

    const res = await me(accessToken);

    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
    expect(res.body.user).not.toHaveProperty("password_hash");
    expect(res.body.profile).toMatchObject({
      userId: user.id,
      skillLevel: 4,
      position: "ANY",
      gamesHosted: 0,
      emailReminders: true,
    });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("returns 401 without a token", async () => {
    const res = await me();

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("reports the current database state, not the stale token", async () => {
    const user = await createUser({ password: PASSWORD, verified: false });
    const { accessToken } = await loginAs(user, PASSWORD);
    await pool.query("UPDATE users SET email_verified_at = now() WHERE id = $1", [user.id]);

    const res = await me(accessToken);

    expect(res.body.user.emailVerified).toBe(true);
  });

  it("returns 401 when the account was deleted after the token was issued", async () => {
    const user = await createUser({ password: PASSWORD });
    const { accessToken } = await loginAs(user, PASSWORD);
    await pool.query("DELETE FROM users WHERE id = $1", [user.id]);

    const res = await me(accessToken);

    expect(res.status).toBe(401);
  });

  it("returns 403 when the user was banned after the token was issued", async () => {
    const user = await createUser({ password: PASSWORD });
    const { accessToken } = await loginAs(user, PASSWORD);
    await pool.query("UPDATE users SET is_banned = true WHERE id = $1", [user.id]);

    const res = await me(accessToken);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_BANNED");
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("revokes the session and clears the cookie", async () => {
    const user = await createUser({ password: PASSWORD });
    const { refreshToken } = await loginAs(user, PASSWORD);

    const res = await logout(refreshToken);

    expect(res.status).toBe(204);
    const cleared = clearedCookie(res);
    expect(cleared).toContain("Expires=Thu, 01 Jan 1970");
    expect(cleared).toContain("Path=/api/v1/auth");
    expect(cleared).toContain("HttpOnly");
    expect(await activeTokenCount()).toBe(0);

    const replay = await refresh(refreshToken);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("REFRESH_TOKEN_REUSED");
  });

  it("answers 204 and still clears the cookie when none was sent", async () => {
    const res = await logout();

    expect(res.status).toBe(204);
    expect(clearedCookie(res)).toBeDefined();
  });

  it("answers 204 and changes nothing for an unknown token", async () => {
    const user = await createUser({ password: PASSWORD });
    await loginAs(user, PASSWORD);

    const res = await logout(generateToken(64));

    expect(res.status).toBe(204);
    expect(await activeTokenCount()).toBe(1);
  });

  it("ends only that session, not the user's other logins", async () => {
    const user = await createUser({ password: PASSWORD });
    const first = await loginAs(user, PASSWORD);
    const second = await loginAs(user, PASSWORD);

    await logout(first.refreshToken);

    expect(await activeTokenCount()).toBe(1);
    expect((await refresh(second.refreshToken)).status).toBe(200);
  });

  it("can be repeated safely", async () => {
    const user = await createUser({ password: PASSWORD });
    const { refreshToken } = await loginAs(user, PASSWORD);

    expect((await logout(refreshToken)).status).toBe(204);
    expect((await logout(refreshToken)).status).toBe(204);
  });
});

describe("POST /api/v1/auth/logout-all", () => {
  it("ends every session of the user and clears the cookie", async () => {
    const user = await createUser({ password: PASSWORD });
    const first = await loginAs(user, PASSWORD);
    const second = await loginAs(user, PASSWORD);

    const res = await logoutAll(first.accessToken);

    expect(res.status).toBe(204);
    expect(clearedCookie(res)).toBeDefined();
    expect(await activeTokenCount()).toBe(0);
    expect((await refresh(first.refreshToken)).status).toBe(401);
    expect((await refresh(second.refreshToken)).status).toBe(401);
  });

  it("leaves other users' sessions alone", async () => {
    const alice = await createUser({ password: PASSWORD });
    const bob = await createUser({ password: PASSWORD });
    const aliceSession = await loginAs(alice, PASSWORD);
    const bobSession = await loginAs(bob, PASSWORD);

    await logoutAll(aliceSession.accessToken);

    expect(await activeTokenCount()).toBe(1);
    expect((await refresh(bobSession.refreshToken)).status).toBe(200);
  });

  it("requires an access token", async () => {
    const res = await logoutAll();

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
