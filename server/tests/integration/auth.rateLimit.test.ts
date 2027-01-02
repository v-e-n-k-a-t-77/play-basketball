import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { redis } from "../../src/db/redis.js";
import { sentEmails } from "../../src/emails/mailer.js";
import { rateLimitControl } from "../../src/middleware/rateLimit.js";
import { createUser, loginAs, resetDb } from "../factories.js";

beforeEach(async () => {
  await resetDb();
  await redis.flushdb();
  sentEmails.length = 0;
  rateLimitControl.enabled = true;
});
afterEach(() => {
  rateLimitControl.enabled = false;
});
afterAll(async () => {
  await redis.quit();
  await pool.end();
});

const PASSWORD = "Secret123";

function post(path: string, body: object = {}) {
  return request(createApp()).post(`/api/v1/auth${path}`).send(body);
}

function resend(accessToken: string) {
  return request(createApp())
    .post("/api/v1/auth/resend-verification")
    .set("Authorization", `Bearer ${accessToken}`);
}

describe("rate limits on the auth routes", () => {
  it("locks out an email after 10 login attempts, even with the right password", async () => {
    const user = await createUser({ password: PASSWORD });
    for (let i = 0; i < 10; i++) {
      const res = await post("/login", { email: user.email, password: "Wrong12345" });
      expect(res.status).toBe(401);
    }

    const blocked = await post("/login", { email: user.email, password: PASSWORD });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(blocked.headers["retry-after"]).toBeDefined();

    const other = await createUser({ password: PASSWORD });
    expect((await post("/login", { email: other.email, password: PASSWORD })).status).toBe(200);
  });

  it("limits registration attempts per email, including invalid ones", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post("/register", { email: "new@test.dev" })).status).toBe(400);
    }

    expect((await post("/register", { email: "new@test.dev" })).status).toBe(429);
  });

  it("limits password reset requests to 3 an hour, whether or not the email exists", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await post("/forgot-password", { email: "nobody@test.dev" })).status).toBe(202);
    }

    expect((await post("/forgot-password", { email: "nobody@test.dev" })).status).toBe(429);
  });

  it("limits resend-verification to 3 an hour per user", async () => {
    const first = await createUser({ password: PASSWORD, verified: false });
    const second = await createUser({ password: PASSWORD, verified: false });
    const firstSession = await loginAs(first, PASSWORD);
    const secondSession = await loginAs(second, PASSWORD);

    for (let i = 0; i < 3; i++) {
      expect((await resend(firstSession.accessToken)).status).toBe(202);
    }

    expect((await resend(firstSession.accessToken)).status).toBe(429);
    expect((await resend(secondSession.accessToken)).status).toBe(202);
  });

  it("limits refresh calls to 60 per 15 minutes per IP", async () => {
    for (let i = 0; i < 60; i++) {
      expect((await post("/refresh")).status).toBe(401);
    }

    expect((await post("/refresh")).status).toBe(429);
  });

  it("applies the global limit to the API but not to /health", async () => {
    const api = await request(createApp()).get("/api/v1/auth/me");
    const health = await request(createApp()).get("/health");

    expect(api.status).toBe(401);
    expect(api.headers["ratelimit-limit"]).toBe("300");
    expect(health.headers["ratelimit-limit"]).toBeUndefined();
  });
});
