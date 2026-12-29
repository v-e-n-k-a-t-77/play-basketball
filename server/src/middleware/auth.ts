import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/errors.js";
import { verifyAccessToken, type AccessUser } from "../lib/jwt.js";

function unauthenticated(): AppError {
  return new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
}

function readBearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;

  const [scheme, token, ...rest] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token || rest.length > 0) return undefined;
  return token;
}

export function currentUser(req: Request): AccessUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

export const authOptional: RequestHandler = (req, _res, next) => {
  const token = readBearerToken(req.get("authorization"));
  if (token) {
    req.user = verifyAccessToken(token);
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  const token = readBearerToken(req.get("authorization"));
  if (!token) throw unauthenticated();

  req.user = verifyAccessToken(token);
  next();
};

export const requireVerified: RequestHandler = (req, _res, next) => {
  if (!currentUser(req).emailVerified) {
    throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email address to do this.");
  }
  next();
};

export function requireRole(role: AccessUser["role"]): RequestHandler {
  return (req, _res, next) => {
    if (currentUser(req).role !== role) {
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do this.");
    }
    next();
  };
}
