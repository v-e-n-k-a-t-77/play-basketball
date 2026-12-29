import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";

const ALLOWED = "http://localhost:5173";
const preflightFrom = (origin: string) =>
  request(createApp())
    .options("/api/v1/auth/login")
    .set("Origin", origin)
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "content-type,authorization,idempotency-key");

describe("CORS", () => {
  it("allows a listed origin and lets it use cookies", async () => {
    const res = await request(createApp()).get("/health").set("Origin", ALLOWED);

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("gives no permission to an unlisted origin", async () => {
    const res = await request(createApp()).get("/health").set("Origin", "https://evil.example");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("adds no permission when there is no Origin header", async () => {
    const res = await request(createApp()).get("/health");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a preflight request from a listed origin", async () => {
    const res = await preflightFrom(ALLOWED);

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["access-control-allow-methods"]).toContain("POST");
    expect(res.headers["access-control-allow-headers"]).toContain("Authorization");
    expect(res.headers["access-control-allow-headers"]).toContain("Idempotency-Key");
    expect(res.headers["access-control-max-age"]).toBe("600");
  });

  it("gives no permission in a preflight from an unlisted origin", async () => {
    const res = await preflightFrom("https://evil.example");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("lets the browser read X-Request-Id", async () => {
    const res = await request(createApp()).get("/health").set("Origin", ALLOWED);

    expect(res.headers["access-control-expose-headers"]).toContain("X-Request-Id");
  });

  it("does not trust forwarded headers unless TRUST_PROXY is set", () => {
    expect(createApp().get("trust proxy")).toBe(false);
  });
});
