import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { createUserSchema, type CreateUserInput } from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  createUser,
  listUsers,
  resetUserPassword,
  updateUser,
  type UserListItem,
} from "@/services/auth";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError || error instanceof Error
    ? error.message
    : fallback;
}

/** Panel reutilizable (Configuración → Usuarios). */
export function UsersSection() {
  const queryClient = useQueryClient();
  const usersQuery = useQuery({ queryKey: ["users"], queryFn: listUsers });
  const currentUserId = useAuthStore((s) => s.user?.id);

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [resetUser, setResetUser] = useState<UserListItem | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim().toLowerCase()), 200);
    return () => window.clearTimeout(t);
  }, [q]);

  const form = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      username: "",
      fullName: "",
      password: "",
      roleCode: "EMPLOYEE",
    },
  });

  const users = useMemo(() => {
    const rows = usersQuery.data?.data ?? [];
    if (!debouncedQ) return rows;
    return rows.filter(
      (u) =>
        u.fullName.toLowerCase().includes(debouncedQ) ||
        u.username.toLowerCase().includes(debouncedQ) ||
        u.roleName.toLowerCase().includes(debouncedQ) ||
        u.roleCode.toLowerCase().includes(debouncedQ),
    );
  }, [usersQuery.data?.data, debouncedQ]);

  const createMutation = useMutation({
    mutationFn: createUser,
    onSuccess: async () => {
      form.reset({ username: "", fullName: "", password: "", roleCode: "EMPLOYEE" });
      setCreateOpen(false);
      toast.success("Usuario creado");
      await queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo crear el usuario"));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateUser(id, { isActive }),
    onSuccess: async (_res, vars) => {
      toast.success(vars.isActive ? "Usuario activado" : "Usuario desactivado");
      await queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo actualizar el usuario"));
    },
  });

  const resetMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      resetUserPassword(id, password),
    onSuccess: () => {
      toast.success("Contraseña actualizada");
      setResetUser(null);
      setResetPassword("");
      setResetConfirm("");
    },
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo resetear la contraseña"));
    },
  });

  function openCreate() {
    createMutation.reset();
    form.reset({ username: "", fullName: "", password: "", roleCode: "EMPLOYEE" });
    setCreateOpen(true);
  }

  function openReset(user: UserListItem) {
    resetMutation.reset();
    setResetPassword("");
    setResetConfirm("");
    setResetUser(user);
  }

  const booting = usersQuery.isPending && !usersQuery.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Cuentas, roles y estado de acceso al sistema.
        </p>
        <Button type="button" className="w-full sm:w-auto" onClick={openCreate}>
          Nuevo usuario
        </Button>
      </div>

      <div className="relative shrink-0">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className={cn(fieldClass, "pl-9")}
          placeholder="Buscar por nombre, usuario o rol…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {usersQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(usersQuery.error, "No se pudieron cargar los usuarios.")}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="h-full overflow-y-auto">
          {booting && (
            <div className="p-4">
              <SkeletonLines rows={6} />
            </div>
          )}

          {!booting && users.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-1 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">Sin usuarios</p>
              <p className="text-xs text-muted-foreground">
                {debouncedQ
                  ? "No hay resultados para esa búsqueda."
                  : "Creá el primer usuario para empezar."}
              </p>
            </div>
          )}

          {!booting && users.length > 0 && (
            <ul className="divide-y divide-border">
              {users.map((user) => (
                <li
                  key={user.id}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{user.fullName}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          user.isActive
                            ? "bg-emerald-500/10 text-emerald-700"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {user.isActive ? "Activo" : "Inactivo"}
                      </span>
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      @{user.username} · {user.roleName}
                    </p>
                    {user.lastLoginAt && (
                      <p className="text-xs text-muted-foreground">
                        Último acceso{" "}
                        {new Date(user.lastLoginAt).toLocaleString("es-AR")}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={toggleMutation.isPending || user.id === currentUserId}
                      title={
                        user.id === currentUserId
                          ? "No puedes desactivar tu propia cuenta"
                          : undefined
                      }
                      onClick={() =>
                        toggleMutation.mutate({
                          id: user.id,
                          isActive: !user.isActive,
                        })
                      }
                    >
                      {user.isActive ? "Desactivar" : "Activar"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={resetMutation.isPending}
                      onClick={() => openReset(user)}
                    >
                      Reset clave
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nuevo usuario"
        description="Definí acceso, rol y contraseña inicial."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="settings-create-user"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Creando…" : "Crear usuario"}
            </Button>
          </div>
        }
      >
        <form
          id="settings-create-user"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={form.handleSubmit((values) => createMutation.mutate(values))}
        >
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Usuario *</span>
            <input className={fieldClass} autoComplete="off" {...form.register("username")} />
            {form.formState.errors.username && (
              <span className="text-xs text-destructive">
                {form.formState.errors.username.message}
              </span>
            )}
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Nombre completo *</span>
            <input className={fieldClass} {...form.register("fullName")} />
            {form.formState.errors.fullName && (
              <span className="text-xs text-destructive">
                {form.formState.errors.fullName.message}
              </span>
            )}
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Contraseña *</span>
            <input
              type="password"
              className={fieldClass}
              autoComplete="new-password"
              {...form.register("password")}
            />
            {form.formState.errors.password && (
              <span className="text-xs text-destructive">
                {form.formState.errors.password.message}
              </span>
            )}
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Rol *</span>
            <select className={fieldClass} {...form.register("roleCode")}>
              <option value="ADMIN">Administrador</option>
              <option value="EMPLOYEE">Empleado</option>
            </select>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetUser)}
        onClose={() => {
          setResetUser(null);
          setResetPassword("");
          setResetConfirm("");
        }}
        title="Resetear contraseña"
        description={
          resetUser
            ? `Nueva clave para @${resetUser.username} (${resetUser.fullName}).`
            : undefined
        }
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setResetUser(null);
                setResetPassword("");
                setResetConfirm("");
              }}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="settings-reset-password"
              disabled={
                resetMutation.isPending ||
                resetPassword.length < 8 ||
                resetPassword !== resetConfirm
              }
            >
              {resetMutation.isPending ? "Guardando…" : "Actualizar clave"}
            </Button>
          </div>
        }
      >
        <form
          id="settings-reset-password"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!resetUser) return;
            if (resetPassword.length < 8) {
              toast.error("La contraseña debe tener al menos 8 caracteres.");
              return;
            }
            if (resetPassword !== resetConfirm) {
              toast.error("Las contraseñas no coinciden.");
              return;
            }
            resetMutation.mutate({ id: resetUser.id, password: resetPassword });
          }}
        >
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Nueva contraseña *</span>
            <input
              type="password"
              className={fieldClass}
              autoComplete="new-password"
              minLength={8}
              required
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Confirmar contraseña *</span>
            <input
              type="password"
              className={fieldClass}
              autoComplete="new-password"
              minLength={8}
              required
              value={resetConfirm}
              onChange={(e) => setResetConfirm(e.target.value)}
            />
          </label>
        </form>
      </Modal>
    </div>
  );
}
