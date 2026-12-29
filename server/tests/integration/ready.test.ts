import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { redis } from "../../src/db/redis.js";

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await redis.quit();
  await pool.end();
});

describe("GET /ready", () => {
  it("returns 200 when Postgres and Redis both answer", async () => {
    const res = await request(createApp()).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ready", checks: { postgres: "ok", redis: "ok" } });
  });

  it("answers 503 within a few seconds when Redis hangs forever", async () => {
    vi.spyOn(redis, "ping").mockImplementation(() => new Promise<string>(() => {}));

    const started = Date.now();
    const res = await request(createApp()).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ postgres: "ok", redis: "down" });
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("returns 503 and names Redis when Redis is down", async () => {
    vi.spyOn(redis, "ping").mockRejectedValue(new Error("redis down"));

    const res = await request(createApp()).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ postgres: "ok", redis: "down" });
  });

  it("returns 503 and names Postgres when the database is down", async () => {
    vi.spyOn(pool, "query").mockRejectedValue(new Error("db down"));

    const res = await request(createApp()).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ postgres: "down", redis: "ok" });
  });
});
