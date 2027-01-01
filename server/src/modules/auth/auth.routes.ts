import { Router } from "express";
import { validateBody } from "../../middleware/validate.js";
import * as controller from "./auth.controller.js";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.schemas.js";
import { requireAuth } from "../../middleware/auth.js";

export const authRouter = Router();

authRouter.post("/register", validateBody(registerSchema), controller.register);
authRouter.post("/verify-email", validateBody(verifyEmailSchema), controller.verifyEmail);
authRouter.post("/login", validateBody(loginSchema), controller.login);
authRouter.post("/refresh", controller.refresh);
authRouter.get("/me", requireAuth, controller.me);
authRouter.post("/logout", controller.logout);
authRouter.post("/logout-all", requireAuth, controller.logoutAll);
authRouter.post("/forgot-password", validateBody(forgotPasswordSchema), controller.forgotPassword);
authRouter.post("/reset-password", validateBody(resetPasswordSchema), controller.resetPassword);
authRouter.post("/resend-verification", requireAuth, controller.resendVerification);
