import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import {
  forgotPasswordLimiter,
  loginLimiter,
  refreshLimiter,
  registerLimiter,
  resendLimiter,
} from "../../middleware/rateLimit.js";
import { validateBody } from "../../middleware/validate.js";
import * as controller from "./auth.controller.js";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.schemas.js";

export const authRouter = Router();

authRouter.post("/register", registerLimiter, validateBody(registerSchema), controller.register);
authRouter.post("/verify-email", validateBody(verifyEmailSchema), controller.verifyEmail);
authRouter.post("/login", loginLimiter, validateBody(loginSchema), controller.login);
authRouter.post("/refresh", refreshLimiter, controller.refresh);
authRouter.get("/me", requireAuth, controller.me);
authRouter.post("/logout", controller.logout);
authRouter.post("/logout-all", requireAuth, controller.logoutAll);
authRouter.post(
  "/forgot-password",
  forgotPasswordLimiter,
  validateBody(forgotPasswordSchema),
  controller.forgotPassword,
);
authRouter.post("/reset-password", validateBody(resetPasswordSchema), controller.resetPassword);
authRouter.post("/resend-verification", requireAuth, resendLimiter, controller.resendVerification);
