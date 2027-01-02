import { randomUUID } from "node:crypto";
import express from "express";
import { pinoHttp } from "pino-http";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import helmet from "helmet";
import { authRouter } from "./modules/auth/auth.routes.js";
import cookieParser from "cookie-parser";
import { pool } from "./db/pool.js";
import { redis } from "./db/redis.js";
import { withTimeout } from "./lib/timeout.js";
import cors from "cors";
import { env } from "./config/env.js";
import { globalLimiter } from "./middleware/rateLimit.js";

const READY_TIMEOUT_MS = 2000;

export function createApp() {
  const app = express();

  app.disable("x-powered-by");

  if (env.TRUST_PROXY > 0) {
    app.set("trust proxy", env.TRUST_PROXY);
  }

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
    }),
  );

  app.use(helmet());

  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
      exposedHeaders: ["X-Request-Id"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/ready", async (_req, res) => {
    const [db, cache] = await Promise.allSettled([
      withTimeout(pool.query("SELECT 1"), READY_TIMEOUT_MS),
      withTimeout(redis.ping(), READY_TIMEOUT_MS),
    ]);

    const checks = {
      postgres: db.status === "fulfilled" ? "ok" : "down",
      redis: cache.status === "fulfilled" ? "ok" : "down",
    };
    const ready = checks.postgres === "ok" && checks.redis === "ok";

    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable", checks });
  });

  app.use("/api/v1", globalLimiter);
  app.use("/api/v1/auth", authRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
