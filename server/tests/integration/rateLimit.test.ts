import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redis } from "../../src/db/redis.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";
import { createLimiter, emailSubject, rateLimitControl } from "../../src/middleware/rateLimit.js";

function buildApp(limit = 3, windowMs = 60_000) {
  const app = express();
  app.use(express.json());
  const byEmail = createLimiter({ name: "t-email", windowMs, limit, subject: emailSubject });
  const byIp = createLimiter({ name: "t-ip", windowMs, limit });
  app.post("/login", byEmail, (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/ip", byIp, (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

function login(app: express.Express, email: string) {
  return request(app).post("/login").send({ email });
}

beforeEach(async () => {
  rateLimitControl.enabled = true;
  await redis.flushdb();
});
afterEach(() => {
  vi.restoreAllMocks();
  rateLimitControl.enabled = false;
});
afterAll(async () => {
  await redis.quit();
});

describe("createLimiter", () => {
  it("allows up to the limit, then answers 429 in the standard error shape", async () => {
    const app = buildApp(3);
    for (let i = 0; i < 3; i++) {
      expect((await login(app, "a@b.co")).status).toBe(200);
    }

    const res = await login(app, "a@b.co");

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(res.headers["retry-after"]).toBeDefined();
    expect(res.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("sends rate limit headers that count down", async () => {
    const app = buildApp(3);

    const first = await login(app, "a@b.co");
    const second = await login(app, "a@b.co");

    expect(first.headers["ratelimit-limit"]).toBe("3");
    expect(first.headers["ratelimit-remaining"]).toBe("2");
    expect(second.headers["ratelimit-remaining"]).toBe("1");
  });

  it("counts each email separately, ignoring capitals and spaces", async () => {
    const app = buildApp(2);
    await login(app, "a@b.co");
    await login(app, "A@B.co ");

    expect((await login(app, " a@B.CO")).status).toBe(429);
    expect((await login(app, "other@b.co")).status).toBe(200);
  });

  it("counts by IP alone when no subject is given", async () => {
    const app = buildApp(2);
    await request(app).get("/ip");
    await request(app).get("/ip");

    expect((await request(app).get("/ip")).status).toBe(429);
  });

  it("does nothing when switched off", async () => {
    rateLimitControl.enabled = false;
    const app = buildApp(1);

    for (let i = 0; i < 5; i++) {
      expect((await login(app, "a@b.co")).status).toBe(200);
    }
  });

  it("lets requests through when Redis fails (fail open)", async () => {
    const app = buildApp(1);
    vi.spyOn(redis, "call").mockRejectedValue(new Error("redis down"));

    for (let i = 0; i < 3; i++) {
      expect((await login(app, "a@b.co")).status).toBe(200);
    }
  });

  it("starts counting again after the window", async () => {
    const app = buildApp(1, 1000);
    expect((await login(app, "a@b.co")).status).toBe(200);
    expect((await login(app, "a@b.co")).status).toBe(429);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    expect((await login(app, "a@b.co")).status).toBe(200);
  });

  it("stores its counter in Redis under our prefix, with an expiry", async () => {
    const app = buildApp(3, 60_000);
    await login(app, "a@b.co");

    const keys = await redis.keys("rl:*");

    expect(keys).toHaveLength(1);
    expect(keys[0]!.startsWith("rl:t-email:")).toBe(true);
    expect(await redis.pttl(keys[0]!)).toBeGreaterThan(0);
  });
});
