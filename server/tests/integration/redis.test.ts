import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { redis } from "../../src/db/redis.js";

beforeEach(async () => {
  await redis.flushdb();
});
afterAll(async () => {
  await redis.quit();
});

describe("redis", () => {
  it("is connected to the test database", () => {
    expect(redis.options.db).toBe(1);
  });

  it("stores and reads a value", async () => {
    await redis.set("greeting", "hello");

    await expect(redis.get("greeting")).resolves.toBe("hello");
    await expect(redis.get("missing")).resolves.toBeNull();
  });

  it("expires a value after its time to live", async () => {
    await redis.set("short-lived", "x", "EX", 30);

    const ttl = await redis.ttl("short-lived");

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it("counts correctly even with 50 simultaneous increments", async () => {
    await Promise.all(Array.from({ length: 50 }, () => redis.incr("counter")));

    await expect(redis.get("counter")).resolves.toBe("50");
  });

  it("delivers a published message to a subscriber", async () => {
    const subscriber = redis.duplicate();
    const received = new Promise<string>((resolve) => {
      subscriber.on("message", (_channel: string, message: string) => resolve(message));
    });
    await subscriber.subscribe("game:1");

    await redis.publish("game:1", "hello");

    await expect(received).resolves.toBe("hello");
    await subscriber.quit();
  });
});
