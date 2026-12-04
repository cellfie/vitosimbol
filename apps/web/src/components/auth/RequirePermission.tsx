import type { ReactNode } from "react";
import { useAuthStore } from "@/stores/auth-store";

export function RequirePermission({
  permission,
  children,
  fallback = null,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const allowed = useAuthStore((s) => s.hasPermission(permission));
  if (!allowed) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
