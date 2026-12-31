import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { sentEmails } from "../../src/emails/mailer.js";
import { hashToken } from "../../src/lib/crypto.js";
import { createUser, loginAs, resetDb, tokenFromLink } from "../factories.js";

beforeEach(async () => {
  await resetDb();
  sentEmails.length = 0;
});
afterAll(() => pool.end());

const PASSWORD = "Secret123";
const NEW_PASSWORD = "NewSecret456";

function forgot(email: string) {
  return request(createApp()).post("/api/v1/auth/forgot-password").send({ email });
}

function reset(token: string, newPassword: string) {
  return request(createApp()).post("/api/v1/auth/reset-password").send({ token, newPassword });
}

function login(email: string, password: string) {
  return request(createApp()).post("/api/v1/auth/login").send({ email, password });
}

async function requestReset(email: string): Promise<string> {
  await forgot(email);
  return tokenFromLink(sentEmails.at(-1)!.text);
}

describe("POST /api/v1/auth/forgot-password", () => {
  it("emails a reset link whose token matches a stored hash that expires in 30 minutes", async () => {
    const user = await createUser({ password: PASSWORD });

    const res = await forgot(user.email);

    expect(res.status).toBe(202);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe(user.email);
    const token = tokenFromLink(sentEmails[0]!.text);

    const { rows } = await pool.query(
      `SELECT token_hash,
              expires_at > now() + interval '29 minutes' AS long_enough,
              expires_at <= now() + interval '31 minutes' AS short_enough
       FROM email_tokens WHERE type = 'RESET_PASSWORD'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(hashToken(token));
    expect(rows[0].long_enough).toBe(true);
    expect(rows[0].short_enough).toBe(true);
  });

  it("gives the same answer for an unknown email and sends nothing", async () => {
    const user = await createUser({ password: PASSWORD });
    const known = await forgot(user.email);
    sentEmails.length = 0;

    const unknown = await forgot("nobody@test.dev");

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(sentEmails).toHaveLength(0);
  });

  it("accepts the email in other capitals", async () => {
    const user = await createUser({ password: PASSWORD });

    await forgot(user.email.toUpperCase());

    expect(sentEmails).toHaveLength(1);
  });

  it("makes an older link stop working when a newer one is requested", async () => {
    const user = await createUser({ password: PASSWORD });
    const first = await requestReset(user.email);
    const second = await requestReset(user.email);

    expect((await reset(first, NEW_PASSWORD)).status).toBe(404);
    expect((await reset(second, NEW_PASSWORD)).status).toBe(204);
  });

  it("returns 400 for a malformed email", async () => {
    const res = await forgot("not-an-email");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("POST /api/v1/auth/reset-password", () => {
  it("sets the new password and ends every existing session", async () => {
    const user = await createUser({ password: PASSWORD });
    const { refreshToken } = await loginAs(user, PASSWORD);
    const token = await requestReset(user.email);

    const res = await reset(token, NEW_PASSWORD);

    expect(res.status).toBe(204);
    expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
    expect((await login(user.email, PASSWORD)).status).toBe(401);

    const replay = await request(createApp())
      .post("/api/v1/auth/refresh")
      .set("Cookie", `pb_rt=${refreshToken}`);
    expect(replay.status).toBe(401);
  });

  it("cannot be used twice", async () => {
    const user = await createUser({ password: PASSWORD });
    const token = await requestReset(user.email);
    await reset(token, NEW_PASSWORD);

    const res = await reset(token, "AnotherOne789");

    expect(res.status).toBe(404);
  });

  it("rejects an expired link and keeps the old password", async () => {
    const user = await createUser({ password: PASSWORD });
    const token = await requestReset(user.email);
    await pool.query("UPDATE email_tokens SET expires_at = now() - interval '1 minute'");

    const res = await reset(token, NEW_PASSWORD);

    expect(res.status).toBe(404);
    expect((await login(user.email, PASSWORD)).status).toBe(200);
  });

  it("rejects a token of the wrong type", async () => {
    const user = await createUser({ password: PASSWORD });
    const token = await requestReset(user.email);
    await pool.query("UPDATE email_tokens SET type = 'VERIFY_EMAIL'");

    const res = await reset(token, NEW_PASSWORD);

    expect(res.status).toBe(404);
  });

  it("returns 400 for a weak password and does not use up the token", async () => {
    const user = await createUser({ password: PASSWORD });
    const token = await requestReset(user.email);

    const weak = await reset(token, "12345678");
    expect(weak.status).toBe(400);
    expect(weak.body.error.details.fields[0].path).toBe("newPassword");

    expect((await reset(token, NEW_PASSWORD)).status).toBe(204);
  });

  it("returns 404 for a token nobody was given", async () => {
    const res = await reset("this-token-was-never-issued", NEW_PASSWORD);

    expect(res.status).toBe(404);
  });

  it("lets exactly one of five simultaneous uses succeed", async () => {
    const user = await createUser({ password: PASSWORD });
    const token = await requestReset(user.email);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => reset(token, NEW_PASSWORD)),
    );

    expect(responses.map((r) => r.status).sort()).toEqual([204, 404, 404, 404, 404]);
  });
});
