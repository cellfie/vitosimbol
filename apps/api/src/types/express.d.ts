import type { AuthUser } from "@cabana/shared";

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      sessionId?: string;
      csrfToken?: string;
    }
  }
}

export {};
