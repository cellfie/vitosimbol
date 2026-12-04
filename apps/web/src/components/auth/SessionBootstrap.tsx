import { useEffect, type ReactNode } from "react";
import { ApiClientError } from "@/services/api";
import { getMe } from "@/services/auth";
import { useAuthStore } from "@/stores/auth-store";

export function SessionBootstrap({ children }: { children: ReactNode }) {
  const setUser = useAuthStore((s) => s.setUser);
  const setStatus = useAuthStore((s) => s.setStatus);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await getMe();
        if (!cancelled) {
          setUser(res.data.user);
        }
      } catch (error) {
        if (!cancelled) {
          if (error instanceof ApiClientError && error.status === 401) {
            setUser(null);
          } else {
            setStatus("anonymous");
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setStatus, setUser]);

  return children;
}
