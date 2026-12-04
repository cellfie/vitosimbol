import type { AuthUser } from "@cabana/shared";
import { create } from "zustand";

type AuthState = {
  user: AuthUser | null;
  status: "unknown" | "authenticated" | "anonymous";
  setUser: (user: AuthUser | null) => void;
  setStatus: (status: AuthState["status"]) => void;
  hasPermission: (code: string) => boolean;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  status: "unknown",
  setUser: (user) =>
    set({
      user,
      status: user ? "authenticated" : "anonymous",
    }),
  setStatus: (status) => set({ status }),
  hasPermission: (code) => Boolean(get().user?.permissions.includes(code)),
}));
