import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { signAccessToken } from "../../src/lib/jwt.js";
import {
  authOptional,
  currentUser,
  requireAuth,
  requireRole,
  requireVerified,
} from "../../src/middleware/auth.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

const USER_ID = "6b1f0000-0000-4000-8000-000000000001";

function buildApp() {
  const app = express();
  app.get("/optional", authOptional, (req, res) => {
    res.json({ user: req.user ?? null });
  });
  app.get("/private", requireAuth, (req, res) => {
    res.json({ user: currentUser(req) });
  });
  app.get("/verified", requireAuth, requireVerified, (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/admin", requireAuth, requireRole("ADMIN"), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

function tokenFor(overrides: { role?: "PLAYER" | "ADMIN"; emailVerified?: boolean } = {}) {
  return signAccessToken({ id: USER_ID, role: "PLAYER", emailVerified: true, ...overrides });
}

function expiredToken() {
  return jwt.sign({ role: "PLAYER", ver: true }, env.JWT_ACCESS_SECRET, {
    algorithm: "HS256",
    subject: USER_ID,
    expiresIn: -10,
  });
}

function get(path: string, authorization?: string) {
  const req = request(buildApp()).get(path);
  return authorization ? req.set("Authorization", authorization) : req;
}

describe("requireAuth", () => {
  it("accepts a valid token and exposes the user", async () => {
    const res = await get("/private", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: USER_ID, role: "PLAYER", emailVerified: true });
  });

  it("accepts a lowercase bearer scheme", async () => {
    const res = await get("/private", `bearer ${tokenFor()}`);

    expect(res.status).toBe(200);
  });

  it("returns 401 UNAUTHENTICATED when there is no header", async () => {
    const res = await get("/private");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it.each(["Bearer", "Basic abc", "Bearer a b", "abc"])(
    "returns 401 UNAUTHENTICATED for the header %j",
    async (header) => {
      const res = await get("/private", header);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    },
  );

  it("returns 401 UNAUTHENTICATED for a token that is not a JWT", async () => {
    const res = await get("/private", "Bearer not-a-jwt");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 TOKEN_EXPIRED for an expired token", async () => {
    const res = await get("/private", `Bearer ${expiredToken()}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });
});

describe("authOptional", () => {
  it("lets a guest through with no user", async () => {
    const res = await get("/optional");

    expect(res.status).toBe(200);
    expect(res.body.user).toBeNull();
  });

  it("fills in the user when a valid token is sent", async () => {
    const res = await get("/optional", `Bearer ${tokenFor()}`);

    expect(res.body.user.id).toBe(USER_ID);
  });

  it("does not treat an expired token as a guest", async () => {
    const res = await get("/optional", `Bearer ${expiredToken()}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });
});

describe("requireVerified", () => {
  it("lets a verified user through", async () => {
    const res = await get("/verified", `Bearer ${tokenFor({ emailVerified: true })}`);

    expect(res.status).toBe(200);
  });

  it("returns 403 EMAIL_NOT_VERIFIED for an unverified user", async () => {
    const res = await get("/verified", `Bearer ${tokenFor({ emailVerified: false })}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });
});

describe("requireRole", () => {
  it("lets an admin through", async () => {
    const res = await get("/admin", `Bearer ${tokenFor({ role: "ADMIN" })}`);

    expect(res.status).toBe(200);
  });

  it("returns 403 FORBIDDEN for a player", async () => {
    const res = await get("/admin", `Bearer ${tokenFor({ role: "PLAYER" })}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("returns 401 when there is no token at all", async () => {
    const res = await get("/admin");

    expect(res.status).toBe(401);
  });
});
