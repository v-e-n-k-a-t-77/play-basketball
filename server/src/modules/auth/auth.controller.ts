import type { Request, RequestHandler } from "express";
import * as authService from "./auth.service.js";
import { REFRESH_COOKIE, clearRefreshCookie, setRefreshCookie } from "../../lib/cookies.js";
import { currentUser } from "../../middleware/auth.js";

function contextOf(req: Request) {
  return {
    userAgent: req.get("user-agent")?.slice(0, 255) ?? null,
    ip: req.ip ?? null,
  };
}

export const register: RequestHandler = async (req, res) => {
  const { user } = await authService.register(req.body);
  res.status(201).json({ user });
};

export const verifyEmail: RequestHandler = async (req, res) => {
  const { user } = await authService.verifyEmailToken(req.body.token);
  res.json({ user });
};

export const login: RequestHandler = async (req, res) => {
  const { accessToken, user, refreshToken, refreshExpiresAt } = await authService.login(
    req.body,
    contextOf(req),
  );

  setRefreshCookie(res, refreshToken, refreshExpiresAt);
  res.set("Cache-Control", "no-store");
  res.json({ accessToken, user });
};

export const refresh: RequestHandler = async (req, res) => {
  const { accessToken, user, rotation } = await authService.refresh(
    req.cookies?.[REFRESH_COOKIE],
    contextOf(req),
  );

  if (rotation) {
    setRefreshCookie(res, rotation.token, rotation.expiresAt);
  }
  res.set("Cache-Control", "no-store");
  res.json({ accessToken, user });
};

export const me: RequestHandler = async (req, res) => {
  const result = await authService.getMe(currentUser(req).id);
  res.set("Cache-Control", "no-store");
  res.json(result);
};

export const logout: RequestHandler = async (req, res) => {
  await authService.logout(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.status(204).end();
};

export const logoutAll: RequestHandler = async (req, res) => {
  await authService.logoutAll(currentUser(req).id);
  clearRefreshCookie(res);
  res.status(204).end();
};

export const forgotPassword: RequestHandler = async (req, res) => {
  await authService.forgotPassword(req.body.email);
  res.status(202).json({
    message: "If an account exists for that email, a reset link has been sent.",
  });
};

export const resetPassword: RequestHandler = async (req, res) => {
  await authService.resetPassword(req.body.token, req.body.newPassword);
  res.status(204).end();
};

export const resendVerification: RequestHandler = async (req, res) => {
  await authService.resendVerification(currentUser(req).id);
  res.status(202).json({
    message: "If your email still needs verifying, a new link has been sent.",
  });
};
