import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { sentEmails } from "../../src/emails/mailer.js";
import { createUser, loginAs, resetDb, tokenFromLink } from "../factories.js";

beforeEach(async () => {
  await resetDb();
  sentEmails.length = 0;
});
afterAll(() => pool.end());

const PASSWORD = "Secret123";
const EMAIL = "ravi@example.com";

function resend(accessToken?: string) {
  const req = request(createApp()).post("/api/v1/auth/resend-verification");
  return accessToken ? req.set("Authorization", `Bearer ${accessToken}`) : req;
}

function verify(token: string) {
  return request(createApp()).post("/api/v1/auth/verify-email").send({ token });
}

async function registerAndLogin() {
  await request(createApp())
    .post("/api/v1/auth/register")
    .send({ name: "Ravi Kumar", email: EMAIL, password: PASSWORD });
  const firstToken = tokenFromLink(sentEmails[0]!.text);
  const { accessToken } = await loginAs({ email: EMAIL }, PASSWORD);
  return { firstToken, accessToken };
}

describe("POST /api/v1/auth/resend-verification", () => {
  it("sends a new link, and only the newest link works", async () => {
    const { firstToken, accessToken } = await registerAndLogin();

    const res = await resend(accessToken);

    expect(res.status).toBe(202);
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1]!.to).toBe(EMAIL);
    const newToken = tokenFromLink(sentEmails[1]!.text);
    expect(newToken).not.toBe(firstToken);

    expect((await verify(firstToken)).status).toBe(404);
    const verified = await verify(newToken);
    expect(verified.status).toBe(200);
    expect(verified.body.user.emailVerified).toBe(true);
  });

  it("keeps exactly one unused link no matter how often it is requested", async () => {
    const { accessToken } = await registerAndLogin();

    await resend(accessToken);
    await resend(accessToken);
    await resend(accessToken);

    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM email_tokens WHERE type = 'VERIFY_EMAIL' AND used_at IS NULL",
    );
    expect(rows[0].n).toBe(1);
  });

  it("sends nothing to an account that is already verified", async () => {
    const user = await createUser({ password: PASSWORD, verified: true });
    const { accessToken } = await loginAs(user, PASSWORD);

    const res = await resend(accessToken);

    expect(res.status).toBe(202);
    expect(sentEmails).toHaveLength(0);
  });

  it("requires an access token", async () => {
    const res = await resend();

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
