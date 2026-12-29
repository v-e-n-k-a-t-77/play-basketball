import type { AccessUser } from "../lib/jwt.js";

declare global {
  namespace Express {
    interface Request {
      user?: AccessUser;
    }
  }
}

export {};
