import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  PERMISSION_CATALOG,
  PERMISSION_MODULES,
  getPermissionDependents,
  getPermissionRequirements,
  normalizeEmployeePermissions,
  type PermissionDefinition,
  type PermissionsOverview,
  type PermissionsOverviewUser,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  getPermissionsOverview,
  resetEmployeeTemplate,
  resetUserPermissions,
  saveEmployeeTemplate,
  saveUserPermissions,
} from "@/services/permissions";
import { toast } from "@/stores/toast-store";

const PERMISSIONS_QUERY_KEY = ["permissions-overview"] as const;

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

const RISK_LABEL: Record<"high" | "critical", { label: string; className: string }> = {
  high: { label: "Riesgo medio", className: "bg-amber-500/10 text-amber-700" },
  critical: { label: "Sensible", className: "bg-red-500/10 text-red-700" },
};

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError || error instanceof Error ? error.message : fallback;
}

/** "1 concedido" / "3 concedidos" (concordancia en singular y plural). */
function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function sameSet(a: Set<string>, b: Set<string>) {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

function diffSets(before: Set<string>, after: Set<string>) {
  return {
    added: [...after].filter((c) => !before.has(c)).sort(),
    removed: [...before].filter((c) => !after.has(c)).sort(),
  };
}

function labelFor(code: string) {
  return PERMISSION_CATALOG.find((p) => p.code === code)?.description ?? code;
}

/**
 * Activa o desactiva un permiso aplicando las mismas dependencias que el servidor:
 * al activar, se suman los que necesita; al desactivar, se quitan los que dependen de él.
 */
function applyToggle(current: Set<string>, code: string, on: boolean): Set<string> {
  const next = new Set(current);
  if (on) {
    next.add(code);
    for (const req of getPermissionRequirements(code)) next.add(req);
  } else {
    next.delete(code);
    for (const dep of getPermissionDependents(code)) next.delete(dep);
  }
  return next;
}

function isEssential(def: PermissionDefinition) {
  return Boolean(def.essential);
}

type MatrixProps = {
  selected: Set<string>;
  /** Plantilla de referencia: marca las excepciones (concedido / quitado). */
  baseline?: Set<string>;
  disabled?: boolean;
  onChange: (next: Set<string>) => void;
};

/** Matriz de permisos agrupada por módulo. Los reservados a administradores no aparecen. */
function PermissionMatrix({ selected, baseline, disabled, onChange }: MatrixProps) {
  const modules = useMemo(
    () =>
      PERMISSION_MODULES.map((m) => ({
        ...m,
        perms: PERMISSION_CATALOG.filter((p) => p.module === m.code && !p.adminOnly),
      })).filter((m) => m.perms.length > 0),
    [],
  );

  function handleToggle(code: string, on: boolean) {
    const next = applyToggle(selected, code, on);
    const change = diffSets(selected, next);
    const extras = [...change.added, ...change.removed].filter((c) => c !== code);
    if (extras.length > 0) {
      toast.info(
        on ? "También se activaron permisos necesarios" : "También se quitaron permisos dependientes",
        { description: extras.map(labelFor).join(" · ") },
      );
    }
    onChange(next);
  }

  function toggleModule(perms: PermissionDefinition[], on: boolean) {
    let next = new Set(selected);
    for (const def of perms) {
      if (isEssential(def)) continue;
      const active = next.has(def.code);
      if (on !== active) next = applyToggle(next, def.code, on);
    }
    onChange(next);
  }

  return (
    <div className="space-y-4">
      {modules.map((mod) => {
        const activeCount = mod.perms.filter((p) => selected.has(p.code)).length;
        const allOn = activeCount === mod.perms.length;
        return (
          <section key={mod.code} className="overflow-hidden rounded-2xl border border-border">
            <header className="flex flex-col gap-2 bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="font-medium">{mod.label}</h3>
                <p className="text-xs text-muted-foreground">{mod.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
                  {activeCount}/{mod.perms.length} activos
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => toggleModule(mod.perms, !allOn)}
                >
                  {allOn ? "Quitar todo" : "Marcar todo"}
                </Button>
              </div>
            </header>
            <ul className="divide-y divide-border">
              {mod.perms.map((def) => {
                const on = selected.has(def.code);
                const essential = isEssential(def);
                const requires = (def.requires ?? []).map(labelFor);
                const exception =
                  baseline && on !== baseline.has(def.code)
                    ? on
                      ? "Concedido"
                      : "Quitado"
                    : null;
                return (
                  <li key={def.code}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 px-4 py-2.5 transition hover:bg-muted/30",
                        (disabled || essential) && "cursor-not-allowed opacity-80",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 shrink-0 rounded border-input"
                        checked={on}
                        disabled={disabled || essential}
                        onChange={(e) => handleToggle(def.code, e.target.checked)}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{def.description}</span>
                          {def.risk && def.risk !== "normal" && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-medium",
                                RISK_LABEL[def.risk].className,
                              )}
                            >
                              {RISK_LABEL[def.risk].label}
                            </span>
                          )}
                          {essential && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                              Siempre activo
                            </span>
                          )}
                          {exception && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-medium",
                                exception === "Concedido"
                                  ? "bg-emerald-500/10 text-emerald-700"
                                  : "bg-orange-500/10 text-orange-700",
                              )}
                            >
                              {exception}
                            </span>
                          )}
                        </div>
                        {requires.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            Requiere: {requires.join(" · ")}
                          </p>
                        )}
                        <p className="font-mono text-[11px] text-muted-foreground/80">{def.code}</p>
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="text-xs text-muted-foreground">
        Los permisos de Usuarios y permisos son exclusivos del administrador y no se pueden asignar
        a empleados.
      </p>
    </div>
  );
}

function TemplateEditor({ overview }: { overview: PermissionsOverview }) {
  const queryClient = useQueryClient();
  const [resetOpen, setResetOpen] = useState(false);

  const serverTemplate = useMemo(() => new Set(overview.template), [overview.template]);
  const defaults = useMemo(
    () => new Set(normalizeEmployeePermissions(overview.defaults)),
    [overview.defaults],
  );
  const [draft, setDraft] = useState<Set<string>>(() => new Set(overview.template));
  useEffect(() => setDraft(new Set(overview.template)), [overview.template]);

  const dirty = !sameSet(draft, serverTemplate);
  const isDefault = sameSet(serverTemplate, defaults);
  const change = diffSets(serverTemplate, draft);
  const followers = overview.users.filter(
    (u) =>
      u.roleCode === "EMPLOYEE" &&
      u.isActive &&
      u.granted.length === 0 &&
      u.revoked.length === 0,
  ).length;

  const saveMutation = useMutation({
    mutationFn: () => saveEmployeeTemplate({ permissions: [...draft] }),
    onSuccess: (res) => {
      queryClient.setQueryData(PERMISSIONS_QUERY_KEY, res.data);
      toast.success("Plantilla de empleado guardada");
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo guardar la plantilla")),
  });

  const resetMutation = useMutation({
    mutationFn: () => resetEmployeeTemplate(),
    onSuccess: (res) => {
      queryClient.setQueryData(PERMISSIONS_QUERY_KEY, res.data);
      setResetOpen(false);
      toast.success("Plantilla restablecida a los valores de fábrica");
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo restablecer la plantilla")),
  });

  const busy = saveMutation.isPending || resetMutation.isPending;

  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 space-y-2 rounded-2xl border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-medium">Plantilla del rol Empleado</p>
            <p className="text-xs text-muted-foreground">
              Se aplica a {countLabel(followers, "empleado activo", "empleados activos")} sin
              excepciones propias.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDefault || busy}
              onClick={() => setResetOpen(true)}
            >
              Valores de fábrica
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!dirty || busy}
              onClick={() => setDraft(new Set(overview.template))}
            >
              Descartar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!dirty || busy}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? "Guardando…" : "Guardar plantilla"}
            </Button>
          </div>
        </div>
        {dirty && (
          <p className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800">
            Cambios sin guardar: +{countLabel(change.added.length, "concedido", "concedidos")} ·
            −{countLabel(change.removed.length, "quitado", "quitados")}. Al guardar, afectan a los
            empleados sin excepciones.
          </p>
        )}
      </div>

      <PermissionMatrix selected={draft} disabled={busy} onChange={setDraft} />

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Restablecer plantilla"
        description="Vuelve la plantilla del rol Empleado a sus permisos de fábrica. Las excepciones por usuario no se modifican."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResetOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={resetMutation.isPending} onClick={() => resetMutation.mutate()}>
              {resetMutation.isPending ? "Restableciendo…" : "Restablecer"}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          Esta acción reemplaza los permisos actuales de la plantilla por los de fábrica y queda
          registrada en la auditoría.
        </p>
      </Modal>
    </div>
  );
}

function UserPermissionDialog({
  user,
  template,
  onClose,
}: {
  user: PermissionsOverviewUser;
  template: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const templateSet = useMemo(() => new Set(template), [template]);
  const initial = useMemo(() => new Set(user.permissions), [user.permissions]);
  const [draft, setDraft] = useState<Set<string>>(() => new Set(user.permissions));

  const dirty = !sameSet(draft, initial);
  const change = diffSets(templateSet, draft);
  const hasExceptions = user.granted.length + user.revoked.length > 0;

  const saveMutation = useMutation({
    mutationFn: () => saveUserPermissions(user.id, { permissions: [...draft] }),
    onSuccess: (res) => {
      queryClient.setQueryData(PERMISSIONS_QUERY_KEY, res.data);
      toast.success(`Permisos de @${user.username} guardados`);
      onClose();
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudieron guardar los permisos")),
  });

  const resetMutation = useMutation({
    mutationFn: () => resetUserPermissions(user.id),
    onSuccess: (res) => {
      queryClient.setQueryData(PERMISSIONS_QUERY_KEY, res.data);
      toast.success(`@${user.username} vuelve a la plantilla del rol`);
      onClose();
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo restablecer")),
  });

  const busy = saveMutation.isPending || resetMutation.isPending;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Permisos de ${user.fullName}`}
      description={`@${user.username} · ${user.roleName}${user.isActive ? "" : " · Inactivo"}`}
      size="3xl"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={!hasExceptions || busy}
            onClick={() => resetMutation.mutate()}
          >
            {resetMutation.isPending ? "Restableciendo…" : "Volver a la plantilla"}
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <p className="self-center text-xs text-muted-foreground">
              {dirty
                ? `Cambios: +${countLabel(change.added.length, "concedido", "concedidos")} · −${countLabel(change.removed.length, "quitado", "quitados")}`
                : `Excepciones actuales: +${user.granted.length} · −${user.revoked.length}`}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={!dirty || busy}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? "Guardando…" : "Guardar permisos"}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <p className="mb-4 text-xs text-muted-foreground">
        Los permisos marcados como "Concedido" o "Quitado" son excepciones respecto de la plantilla
        del rol Empleado. Cambiar la plantilla no modifica estas excepciones.
      </p>
      <PermissionMatrix
        selected={draft}
        baseline={templateSet}
        disabled={busy}
        onChange={setDraft}
      />
    </Modal>
  );
}

function UsersPermissions({ overview }: { overview: PermissionsOverview }) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<PermissionsOverviewUser | null>(null);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return overview.users;
    return overview.users.filter(
      (u) => u.fullName.toLowerCase().includes(s) || u.username.toLowerCase().includes(s),
    );
  }, [overview.users, q]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className={cn(fieldClass, "pl-9")}
          placeholder="Buscar usuario…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 px-4 py-12 text-center">
            <p className="text-sm font-medium text-foreground">Sin usuarios</p>
            <p className="text-xs text-muted-foreground">No hay resultados para esa búsqueda.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((u) => {
              const isAdmin = u.roleCode === "ADMIN";
              return (
                <li
                  key={u.id}
                  className={cn(
                    "flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
                    !u.isActive && "opacity-70",
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{u.fullName}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          isAdmin
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {u.roleName}
                      </span>
                      {!u.isActive && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          Inactivo
                        </span>
                      )}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">@{u.username}</p>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {isAdmin ? (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">
                          Acceso total
                        </span>
                      ) : (
                        <>
                          <span className="rounded-full bg-background px-2 py-0.5 text-muted-foreground ring-1 ring-border">
                            {countLabel(u.permissions.length, "permiso activo", "permisos activos")}
                          </span>
                          {u.granted.length > 0 && (
                            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700">
                              +{countLabel(u.granted.length, "concedido", "concedidos")}
                            </span>
                          )}
                          {u.revoked.length > 0 && (
                            <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-orange-700">
                              −{countLabel(u.revoked.length, "quitado", "quitados")}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {!isAdmin && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(u)}>
                      Editar permisos
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing && (
        <UserPermissionDialog
          key={editing.id}
          user={editing}
          template={overview.template}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Configuración → Permisos. Solo visible con `users:authorize` (administrador). */
export function PermissionsSection() {
  const [tab, setTab] = useState<"template" | "users">("template");

  const overviewQuery = useQuery({
    queryKey: PERMISSIONS_QUERY_KEY,
    queryFn: async () => (await getPermissionsOverview()).data,
  });

  const overview = overviewQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Definí qué puede hacer cada empleado. Los administradores siempre tienen acceso total.
          El servidor aplica estos permisos en cada operación.
        </p>
        <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl border border-border bg-background p-0.5 sm:w-72">
          {(
            [
              ["template", "Plantilla de empleado"],
              ["users", "Por usuario"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                tab === value
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {overviewQuery.isError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(overviewQuery.error, "No se pudieron cargar los permisos.")}
        </div>
      )}

      {overviewQuery.isPending && !overview && <SkeletonLines rows={8} />}

      {overview &&
        (tab === "template" ? (
          <TemplateEditor overview={overview} />
        ) : (
          <UsersPermissions overview={overview} />
        ))}
    </div>
  );
}
