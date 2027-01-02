import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { env } from "../config/env.js";
import { redis } from "../db/redis.js";
import { AppError } from "../lib/errors.js";

export const rateLimitControl = { enabled: env.RATE_LIMIT_ENABLED };

type LimiterOptions = {
  name: string;
  windowMs: number;
  limit: number;
  subject?: (req: Request) => string;
};

function build({ name, windowMs, limit, subject }: LimiterOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-6",
    legacyHeaders: false,
    passOnStoreError: true,
    validate: { creationStack: false },
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip ?? "");
      return subject ? `${ip}|${subject(req)}` : ip;
    },
    store: new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (...args: string[]) => {
        const [command = "", ...rest] = args;
        return redis.call(command, ...rest) as Promise<RedisReply>;
      },
    }),
    handler: (_req, res, next) => {
      const retryAfter = Number(res.getHeader("Retry-After")) || Math.ceil(windowMs / 1000);
      next(
        new AppError(429, "RATE_LIMITED", "Too many requests. Please try again later.", {
          retryAfterSeconds: retryAfter,
        }),
      );
    },
  });
}

export function createLimiter(options: LimiterOptions): RequestHandler {
  let limiter: RequestHandler | undefined;

  return (req, res, next) => {
    if (!rateLimitControl.enabled) {
      next();
      return;
    }
    limiter ??= build(options);
    limiter(req, res, next);
  };
}

export function emailSubject(req: Request): string {
  return String(req.body?.email ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 254);
}

export function userSubject(req: Request): string {
  return req.user?.id ?? "";
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const globalLimiter = createLimiter({ name: "global", windowMs: 15 * MINUTE, limit: 300 });
export const loginLimiter = createLimiter({
  name: "login",
  windowMs: 15 * MINUTE,
  limit: 10,
  subject: emailSubject,
});
export const registerLimiter = createLimiter({
  name: "register",
  windowMs: 15 * MINUTE,
  limit: 10,
  subject: emailSubject,
});
export const forgotPasswordLimiter = createLimiter({
  name: "forgot",
  windowMs: HOUR,
  limit: 3,
  subject: emailSubject,
});
export const resendLimiter = createLimiter({
  name: "resend",
  windowMs: HOUR,
  limit: 3,
  subject: userSubject,
});
export const refreshLimiter = createLimiter({ name: "refresh", windowMs: 15 * MINUTE, limit: 60 });
