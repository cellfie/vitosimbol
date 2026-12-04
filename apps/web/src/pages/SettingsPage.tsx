import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  SETTINGS_SECTION_LABELS,
  SETTINGS_SECTIONS,
  WHATSAPP_TEMPLATE_VARIABLES,
  type SettingsSection,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CategoriesSection } from "@/pages/CategoriesSection";
import { PermissionsSection } from "@/pages/PermissionsSection";
import { UsersSection } from "@/pages/UsersPage";
import { ApiClientError } from "@/services/api";
import {
  getSettings,
  getSettingsAudit,
  previewWhatsapp,
  updateBrand,
  updateBusiness,
  updateLimits,
  updateNotification,
  updatePaymentMethod,
  updateSystem,
  updateTicket,
  updateWhatsapp,
  type SettingsBundleDto,
} from "@/services/settings";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-70";

const textareaClass =
  "min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-70";

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError || error instanceof Error
    ? error.message
    : fallback;
}

function settingsSaveHandlers(onSaved: () => void, successMessage: string) {
  return {
    onSuccess: () => {
      toast.success(successMessage);
      onSaved();
    },
    onError: (error: unknown) => {
      toast.error(mutationMessage(error, "No se pudo guardar"));
    },
  };
}

type SettingsGroup = {
  id: string;
  label: string;
  items: SettingsSection[];
};

const SETTINGS_GROUPS: SettingsGroup[] = [
  { id: "negocio", label: "Negocio", items: ["business", "brands", "categories"] },
  {
    id: "operacion",
    label: "Operación",
    items: ["limits", "security", "sales", "sandwiches", "cash", "orders", "reports"],
  },
  {
    id: "comunicacion",
    label: "Comunicación",
    items: ["tickets", "whatsapp", "notifications"],
  },
  {
    id: "sistema",
    label: "Sistema",
    items: ["payments", "system", "users", "permissions", "audit"],
  },
];

/** Secciones que cargan sus propios datos (no usan el bundle de /settings). */
const SELF_MANAGED_SECTIONS: SettingsSection[] = ["users", "categories", "permissions", "audit"];

function isSettingsSection(value: string | null): value is SettingsSection {
  return SETTINGS_SECTIONS.includes(value as SettingsSection);
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Checkbox({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        "flex items-center gap-2 text-sm",
        disabled && "cursor-not-allowed opacity-70",
      )}
    >
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-input"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function SettingsTopNav({
  groups,
  section,
  onSelect,
}: {
  groups: SettingsGroup[];
  section: SettingsSection;
  onSelect: (next: SettingsSection) => void;
}) {
  const activeGroupId =
    groups.find((g) => g.items.includes(section))?.id ?? "";
  const [openGroupId, setOpenGroupId] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  const activeGroup = groups.find((g) => g.id === activeGroupId);

  function toggleGroup(groupId: string) {
    setOpenGroupId((prev) => (prev === groupId ? "" : groupId));
  }

  function selectSection(next: SettingsSection) {
    onSelect(next);
    setOpenGroupId("");
    setMobileOpen(false);
  }

  useEffect(() => {
    if (!openGroupId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!navRef.current?.contains(e.target as Node)) {
        setOpenGroupId("");
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenGroupId("");
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openGroupId]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  return (
    <>
      <div
        ref={navRef}
        className="shrink-0 rounded-2xl border border-border bg-card/95 shadow-sm backdrop-blur"
      >
        {/* Móvil */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 lg:hidden">
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">
              {activeGroup?.label ?? "Configuración"}
            </p>
            <p className="truncate text-sm font-medium">
              {SETTINGS_SECTION_LABELS[section]}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menú de configuración"
            aria-expanded={mobileOpen}
          >
            <Menu className="h-4 w-4" />
            <span>Menú</span>
          </Button>
        </div>

        {/* Desktop: dropdowns compactos bajo cada grupo */}
        <div className="hidden items-center gap-1 px-4 py-2 lg:flex md:px-6 lg:px-8">
          {groups.map((group) => {
            const isActiveGroup = group.id === activeGroupId;
            const isOpen = group.id === openGroupId;
            return (
              <div key={group.id} className="relative">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors",
                    isActiveGroup
                      ? "bg-primary text-primary-foreground"
                      : isOpen
                        ? "bg-muted text-foreground"
                        : "text-foreground/75 hover:bg-muted hover:text-foreground",
                  )}
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                >
                  {group.label}
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 transition-transform",
                      isOpen && "rotate-180",
                    )}
                  />
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    className="absolute top-full left-0 z-30 mt-1 min-w-[11.5rem] w-max rounded-xl border border-border bg-card py-1 shadow-lg"
                  >
                    {group.items.map((key) => (
                      <button
                        key={key}
                        type="button"
                        role="menuitem"
                        onClick={() => selectSection(key)}
                        className={cn(
                          "block w-full px-3.5 py-2 text-left text-sm transition-colors",
                          section === key
                            ? "bg-primary/12 font-medium text-primary"
                            : "text-foreground/85 hover:bg-muted",
                        )}
                      >
                        {SETTINGS_SECTION_LABELS[key]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Drawer móvil */}
      <div
        className={cn(
          "fixed inset-0 z-50 lg:hidden",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!mobileOpen}
      >
        <button
          type="button"
          className={cn(
            "absolute inset-0 bg-foreground/40 transition-opacity",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
          aria-label="Cerrar menú de configuración"
          onClick={() => setMobileOpen(false)}
        />
        <aside
          className={cn(
            "absolute inset-y-0 right-0 flex w-[min(20rem,92vw)] flex-col border-l border-border bg-card shadow-xl transition-transform duration-200",
            mobileOpen ? "translate-x-0" : "translate-x-full",
          )}
        >
          <div className="flex h-14 items-center justify-between border-b border-border px-4">
            <p className="font-display text-base font-semibold">Secciones</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMobileOpen(false)}
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {groups.map((group) => {
              const isOpen = openGroupId === group.id;
              const hasActive = group.items.includes(section);
              return (
                <div key={group.id} className="mb-1">
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors",
                      hasActive && !isOpen
                        ? "bg-primary text-primary-foreground"
                        : hasActive && isOpen
                          ? "bg-primary/90 text-primary-foreground"
                          : isOpen
                            ? "bg-muted"
                            : "hover:bg-muted",
                    )}
                    aria-expanded={isOpen}
                  >
                    {group.label}
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 transition-transform",
                        isOpen && "rotate-180",
                      )}
                    />
                  </button>
                  {isOpen && (
                    <div className="mt-1 w-full space-y-0.5 rounded-md border border-border bg-background py-1">
                      {group.items.map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => selectSection(key)}
                          className={cn(
                            "block w-full px-3 py-2 text-left text-sm transition-colors",
                            section === key
                              ? "bg-primary/12 font-medium text-primary"
                              : "text-foreground/80 hover:bg-muted",
                          )}
                        >
                          {SETTINGS_SECTION_LABELS[key]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </>
  );
}

export function SettingsPage() {
  const canView = useAuthStore((s) => s.hasPermission("settings:view"));
  const canEdit = useAuthStore((s) => s.hasPermission("settings:edit"));
  const canAudit = useAuthStore((s) => s.hasPermission("audit:view"));
  const canUsers = useAuthStore((s) => s.hasPermission("users:view"));
  const canCategories = useAuthStore((s) => s.hasPermission("products:view"));
  const canPermissions = useAuthStore((s) => s.hasPermission("users:authorize"));
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const visibleGroups = useMemo(
    () =>
      SETTINGS_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (item === "audit") return canAudit;
          if (item === "users") return canUsers;
          if (item === "permissions") return canPermissions;
          if (item === "categories") return canCategories;
          return canView;
        }),
      })).filter((group) => group.items.length > 0),
    [canAudit, canUsers, canCategories, canPermissions, canView],
  );

  const flatSections = useMemo(
    () => visibleGroups.flatMap((g) => g.items),
    [visibleGroups],
  );

  const tabParam = searchParams.get("tab");
  const section: SettingsSection = isSettingsSection(tabParam)
    ? flatSections.includes(tabParam)
      ? tabParam
      : (flatSections[0] ?? "users")
    : (flatSections[0] ?? "users");

  function setSection(next: SettingsSection) {
    setSearchParams({ tab: next }, { replace: true });
  }

  useEffect(() => {
    if (!flatSections.length) return;
    if (!isSettingsSection(tabParam) || !flatSections.includes(tabParam)) {
      setSearchParams({ tab: flatSections[0]! }, { replace: true });
    }
  }, [flatSections, tabParam, setSearchParams]);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: getSettings,
    enabled: canView,
  });

  const auditQuery = useQuery({
    queryKey: ["settings-audit"],
    queryFn: () => getSettingsAudit(40),
    enabled: section === "audit" && canAudit,
  });

  const data = settingsQuery.data?.data;
  const invalidateSettings = () =>
    queryClient.invalidateQueries({ queryKey: ["settings"] });

  const showShell =
    section === "users" ||
    section === "categories" ||
    section === "permissions" ||
    section === "audit" ||
    Boolean(data) ||
    (!canView && (canUsers || canCategories || canPermissions || canAudit));

  const needsSettingsBundle = !SELF_MANAGED_SECTIONS.includes(section);
  const settingsBooting =
    canView && needsSettingsBundle && settingsQuery.isPending && !settingsQuery.data;
  const auditBooting = section === "audit" && auditQuery.isPending && !auditQuery.data;
  const auditRows = auditQuery.data?.data ?? [];

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="shrink-0">
        <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
          Configuración
        </h1>
        <p className="text-xs text-muted-foreground sm:text-sm">
          Negocio, operación, comunicación y sistema. Los secretos no se editan desde la UI.
        </p>
      </header>

      {canView && settingsQuery.isError && needsSettingsBundle && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(settingsQuery.error, "No se pudo cargar la configuración.")}
        </div>
      )}

      {showShell && (
        <>
          <SettingsTopNav
            groups={visibleGroups}
            section={section}
            onSelect={setSection}
          />

          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold tracking-tight">
                  {SETTINGS_SECTION_LABELS[section]}
                </h2>
                {section === "users" ? (
                  !canUsers && (
                    <p className="text-xs text-muted-foreground">Sin permiso de usuarios</p>
                  )
                ) : section === "categories" ? (
                  !canCategories && (
                    <p className="text-xs text-muted-foreground">Sin permiso de categorías</p>
                  )
                ) : section === "audit" ? (
                  !canAudit && (
                    <p className="text-xs text-muted-foreground">Sin permiso de auditoría</p>
                  )
                ) : section === "permissions" ? (
                  <p className="text-xs text-muted-foreground">
                    Solo administradores · cambios auditados
                  </p>
                ) : (
                  !canEdit && (
                    <p className="text-xs text-muted-foreground">Solo lectura</p>
                  )
                )}
              </div>
              {data && (
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  v{data.meta.appVersion}
                </span>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
              {settingsBooting && (
                <div className="py-2">
                  <SkeletonLines rows={8} />
                </div>
              )}

              {section === "categories" &&
                (canCategories ? (
                  <CategoriesSection />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No tenés permiso para ver categorías.
                  </p>
                ))}

              {data && section === "business" && (
                <BusinessSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {data && section === "brands" && (
                <BrandsSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {data &&
                (section === "limits" ||
                  section === "security" ||
                  section === "sandwiches" ||
                  section === "sales" ||
                  section === "cash" ||
                  section === "orders" ||
                  section === "reports") && (
                  <LimitsSection
                    data={data}
                    canEdit={canEdit}
                    focus={section}
                    onSaved={invalidateSettings}
                  />
                )}
              {data && section === "tickets" && (
                <TicketsSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {data && section === "whatsapp" && (
                <WhatsappSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {data && section === "notifications" && (
                <NotificationsSection
                  data={data}
                  canEdit={canEdit}
                  onSaved={invalidateSettings}
                />
              )}
              {data && section === "payments" && (
                <PaymentsSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {data && section === "system" && (
                <SystemSection data={data} canEdit={canEdit} onSaved={invalidateSettings} />
              )}
              {section === "users" &&
                (canUsers ? (
                  <UsersSection />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No tenés permiso para administrar usuarios.
                  </p>
                ))}
              {section === "permissions" &&
                (canPermissions ? (
                  <PermissionsSection />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No tenés permiso para administrar permisos.
                  </p>
                ))}
              {section === "audit" && (
                <div className="space-y-3">
                  {!canAudit && (
                    <p className="text-sm text-muted-foreground">Sin permiso de auditoría.</p>
                  )}
                  {canAudit && auditQuery.isError && (
                    <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
                      {mutationMessage(
                        auditQuery.error,
                        "No se pudo cargar la auditoría.",
                      )}
                    </div>
                  )}
                  {canAudit && auditBooting && <SkeletonLines rows={6} />}
                  {canAudit && !auditBooting && auditRows.length === 0 && (
                    <div className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-border px-4 py-12 text-center">
                      <p className="text-sm font-medium text-foreground">Sin eventos</p>
                      <p className="text-xs text-muted-foreground">
                        Todavía no hay cambios registrados en configuración.
                      </p>
                    </div>
                  )}
                  {canAudit && !auditBooting && auditRows.length > 0 && (
                    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
                      {auditRows.map((log) => (
                        <li key={log.id} className="space-y-1 px-4 py-3 text-sm">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-medium">{log.action}</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(log.createdAt).toLocaleString("es-AR")}
                            </span>
                          </div>
                          <p className="text-muted-foreground">{log.summary}</p>
                          <p className="text-xs text-muted-foreground">
                            {log.actor?.fullName ?? "Sistema"} · {log.entityType}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {!SELF_MANAGED_SECTIONS.includes(section) && data && (
              <p className="shrink-0 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">
                {data.meta.secretsNote}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function BusinessSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(data.business);
  useEffect(() => setForm(data.business), [data.business]);

  const mutation = useMutation({
    mutationFn: () =>
      updateBusiness({
        tradeName: form.tradeName,
        legalName: form.legalName,
        taxId: form.taxId,
        address: form.address,
        city: form.city,
        province: form.province,
        phone: form.phone,
        whatsapp: form.whatsapp,
        email: form.email ?? "",
        website: form.website,
        currency: form.currency,
        timezone: form.timezone,
        notes: form.notes,
      }),
    ...settingsSaveHandlers(onSaved, "Negocio actualizado"),
  });

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      {(
        [
          ["tradeName", "Nombre comercial"],
          ["legalName", "Razón social"],
          ["taxId", "CUIT / documento"],
          ["address", "Dirección"],
          ["city", "Ciudad"],
          ["province", "Provincia"],
          ["phone", "Teléfono"],
          ["whatsapp", "WhatsApp"],
          ["email", "Email"],
          ["website", "Web"],
          ["currency", "Moneda"],
          ["timezone", "Zona horaria"],
        ] as const
      ).map(([key, label]) => (
        <Field key={key} label={label}>
          <input
            className={fieldClass}
            value={(form[key] as string | null) ?? ""}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          />
        </Field>
      ))}
      <div className="md:col-span-2">
        <Field label="Notas">
          <textarea
            className={textareaClass}
            value={form.notes ?? ""}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </Field>
      </div>
      {canEdit && (
        <div className="md:col-span-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Guardando…" : "Guardar negocio"}
          </Button>
        </div>
      )}
    </form>
  );
}

function BrandsSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [drafts, setDrafts] = useState(data.brands);
  useEffect(() => setDrafts(data.brands), [data.brands]);

  const mutation = useMutation({
    mutationFn: (brand: (typeof drafts)[number]) =>
      updateBrand(brand.id, {
        name: brand.name,
        tagline: brand.tagline,
        isActive: brand.isActive,
      }),
    ...settingsSaveHandlers(onSaved, "Marca actualizada"),
  });

  return (
    <div className="space-y-3">
      {drafts.map((brand) => (
        <div
          key={brand.id}
          className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-3"
        >
          <Field label={`Marca ${brand.code}`}>
            <input
              className={fieldClass}
              value={brand.name}
              disabled={!canEdit}
              onChange={(e) =>
                setDrafts((list) =>
                  list.map((b) => (b.id === brand.id ? { ...b, name: e.target.value } : b)),
                )
              }
            />
          </Field>
          <Field label="Eslogan">
            <input
              className={fieldClass}
              value={brand.tagline ?? ""}
              disabled={!canEdit}
              onChange={(e) =>
                setDrafts((list) =>
                  list.map((b) =>
                    b.id === brand.id ? { ...b, tagline: e.target.value } : b,
                  ),
                )
              }
            />
          </Field>
          <div className="flex items-end justify-between gap-3">
            <Checkbox
              label="Activa"
              checked={brand.isActive}
              disabled={!canEdit}
              onChange={(v) =>
                setDrafts((list) =>
                  list.map((b) => (b.id === brand.id ? { ...b, isActive: v } : b)),
                )
              }
            />
            {canEdit && (
              <Button
                type="button"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate(brand)}
              >
                Guardar
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function LimitsSection({
  data,
  canEdit,
  focus,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  focus: SettingsSection;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(data.limits);
  useEffect(() => setForm(data.limits), [data.limits]);

  const mutation = useMutation({
    mutationFn: () => updateLimits({ ...form }),
    ...settingsSaveHandlers(onSaved, "Reglas actualizadas"),
  });

  const fields = useMemo(() => {
    const all = {
      limits: (
        <>
          <Field label="Descuento máximo (%)">
            <input
              type="number"
              className={fieldClass}
              value={form.maxDiscountPercent}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, maxDiscountPercent: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Variación de precio (%)">
            <input
              type="number"
              className={fieldClass}
              value={form.maxPriceVariancePercent}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, maxPriceVariancePercent: Number(e.target.value) }))
              }
            />
          </Field>
          <Checkbox
            label="Permitir ventas bajo costo"
            checked={form.allowSalesBelowCost}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowSalesBelowCost: v }))}
          />
          <Checkbox
            label="Permitir stock negativo"
            checked={form.allowNegativeStock}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowNegativeStock: v }))}
          />
          <Checkbox
            label="Permitir ajustes de stock"
            checked={form.allowStockAdjustments}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowStockAdjustments: v }))}
          />
        </>
      ),
      security: (
        <>
          <Field label="Intentos de login máximos">
            <input
              type="number"
              className={fieldClass}
              value={form.loginMaxAttempts}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, loginMaxAttempts: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Ventana de bloqueo (min)">
            <input
              type="number"
              className={fieldClass}
              value={form.loginWindowMinutes}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, loginWindowMinutes: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Duración de sesión (horas)">
            <input
              type="number"
              className={fieldClass}
              value={form.sessionTtlHours}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, sessionTtlHours: Number(e.target.value) }))
              }
            />
          </Field>
        </>
      ),
      sandwiches: (
        <>
          <Field label="Margen por defecto sándwich (%)">
            <input
              type="number"
              className={fieldClass}
              value={form.sandwichDefaultMarginPercent}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  sandwichDefaultMarginPercent: Number(e.target.value),
                }))
              }
            />
          </Field>
          <Checkbox
            label="Permitir editar recetas"
            checked={form.allowRecipeEdit}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowRecipeEdit: v }))}
          />
        </>
      ),
      sales: (
        <>
          <Checkbox
            label="Permitir anular ventas"
            checked={form.allowSaleVoid}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowSaleVoid: v }))}
          />
          <Checkbox
            label="Exigir motivo de anulación"
            checked={form.requireVoidReason}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, requireVoidReason: v }))}
          />
          <Checkbox
            label="Permitir reimpresión de ticket"
            checked={form.allowTicketReprint}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, allowTicketReprint: v }))}
          />
        </>
      ),
      cash: (
        <>
          <Field label="Fondo de apertura por defecto">
            <input
              type="number"
              className={fieldClass}
              value={form.defaultOpeningFloat}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, defaultOpeningFloat: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Diff. caja sin nota (máx.)">
            <input
              type="number"
              className={fieldClass}
              value={form.maxCashDifferenceWithoutNote}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  maxCashDifferenceWithoutNote: Number(e.target.value),
                }))
              }
            />
          </Field>
          <Checkbox
            label="Exigir conteo al cerrar caja"
            checked={form.requireCashCountOnClose}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, requireCashCountOnClose: v }))}
          />
        </>
      ),
      orders: (
        <>
          <Field label="Minutos listos (retiro)">
            <input
              type="number"
              className={fieldClass}
              value={form.pickupDefaultReadyMinutes}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  pickupDefaultReadyMinutes: Number(e.target.value),
                }))
              }
            />
          </Field>
          <Checkbox
            label="Cancelación exige motivo"
            checked={form.orderCancelRequiresReason}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, orderCancelRequiresReason: v }))}
          />
          <Checkbox
            label="Delivery exige dirección"
            checked={form.deliveryRequiresAddress}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, deliveryRequiresAddress: v }))}
          />
        </>
      ),
      reports: (
        <>
          <Field label="Días por defecto en reportes">
            <input
              type="number"
              className={fieldClass}
              value={form.reportDefaultDays}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, reportDefaultDays: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Alerta vencimiento (días)">
            <input
              type="number"
              className={fieldClass}
              value={form.expiryWarningDays}
              disabled={!canEdit}
              onChange={(e) =>
                setForm((f) => ({ ...f, expiryWarningDays: Number(e.target.value) }))
              }
            />
          </Field>
        </>
      ),
    } as const;

    if (focus === "limits") return all.limits;
    if (focus in all) return all[focus as keyof typeof all];
    return all.limits;
  }, [canEdit, focus, form]);

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      <div className="md:col-span-2 grid gap-3 md:grid-cols-2">{fields}</div>
      {canEdit && (
        <div className="md:col-span-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Guardando…" : "Guardar reglas"}
          </Button>
        </div>
      )}
    </form>
  );
}

function TicketsSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const ticket = data.tickets[0];
  const [form, setForm] = useState(ticket);
  useEffect(() => setForm(data.tickets[0]), [data.tickets]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!form) throw new Error("Sin plantilla de ticket");
      return updateTicket(form.code, {
        name: form.name,
        headerText: form.headerText,
        footerText: form.footerText,
        customMessage: form.customMessage,
        showLogo: form.showLogo,
        showAddress: form.showAddress,
        showPhone: form.showPhone,
        showWhatsapp: form.showWhatsapp,
        paperWidthMm: form.paperWidthMm,
        copies: form.copies,
        isActive: form.isActive,
      });
    },
    ...settingsSaveHandlers(onSaved, "Ticket actualizado"),
  });

  if (!form) return <p className="text-sm text-muted-foreground">Sin plantilla de ticket.</p>;

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      <Field label="Nombre">
        <input
          className={fieldClass}
          value={form.name}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f!, name: e.target.value }))}
        />
      </Field>
      <Field label="Ancho (mm)">
        <select
          className={fieldClass}
          value={form.paperWidthMm}
          disabled={!canEdit}
          onChange={(e) =>
            setForm((f) => ({ ...f!, paperWidthMm: Number(e.target.value) }))
          }
        >
          <option value={58}>58</option>
          <option value={80}>80</option>
        </select>
      </Field>
      <Field label="Encabezado">
        <input
          className={fieldClass}
          value={form.headerText ?? ""}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f!, headerText: e.target.value }))}
        />
      </Field>
      <Field label="Pie">
        <input
          className={fieldClass}
          value={form.footerText ?? ""}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f!, footerText: e.target.value }))}
        />
      </Field>
      <div className="md:col-span-2">
        <Field label="Mensaje">
          <textarea
            className={textareaClass}
            value={form.customMessage ?? ""}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f!, customMessage: e.target.value }))}
          />
        </Field>
      </div>
      <Field label="Copias">
        <input
          type="number"
          className={fieldClass}
          value={form.copies}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f!, copies: Number(e.target.value) }))}
        />
      </Field>
      <div className="space-y-2">
        <Checkbox
          label="Mostrar dirección"
          checked={form.showAddress}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f!, showAddress: v }))}
        />
        <Checkbox
          label="Mostrar teléfono"
          checked={form.showPhone}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f!, showPhone: v }))}
        />
        <Checkbox
          label="Mostrar WhatsApp"
          checked={form.showWhatsapp}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f!, showWhatsapp: v }))}
        />
        <Checkbox
          label="Activa"
          checked={form.isActive}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f!, isActive: v }))}
        />
      </div>
      {canEdit && (
        <div className="md:col-span-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Guardando…" : "Guardar ticket"}
          </Button>
        </div>
      )}
    </form>
  );
}

function WhatsappSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState(data.whatsapp[0]?.code ?? "SALE");
  const [form, setForm] = useState(
    data.whatsapp.find((t) => t.code === selected) ?? data.whatsapp[0],
  );
  const [preview, setPreview] = useState("");

  useEffect(() => {
    const next = data.whatsapp.find((t) => t.code === selected) ?? data.whatsapp[0];
    setForm(next);
    setPreview("");
  }, [data.whatsapp, selected]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWhatsapp({
        code: form!.code,
        name: form!.name,
        body: form!.body,
        isActive: form!.isActive,
      }),
    ...settingsSaveHandlers(onSaved, "Plantilla WhatsApp actualizada"),
  });

  const previewMutation = useMutation({
    mutationFn: () => previewWhatsapp(form?.body ?? ""),
    onSuccess: (res) => setPreview(res.data.preview),
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo generar la vista previa"));
    },
  });

  if (!form) return null;

  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/30 p-1">
        {data.whatsapp.map((t) => (
          <button
            key={t.code}
            type="button"
            className={cn(
              "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              selected === t.code
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setSelected(t.code)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
      >
        <Field label="Nombre">
          <input
            className={fieldClass}
            value={form.name}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f!, name: e.target.value }))}
          />
        </Field>
        <Field label="Cuerpo">
          <textarea
            className={cn(textareaClass, "min-h-28")}
            value={form.body}
            disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f!, body: e.target.value }))}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Variables: {WHATSAPP_TEMPLATE_VARIABLES.join(" · ")}
        </p>
        <Checkbox
          label="Activa"
          checked={form.isActive}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f!, isActive: v }))}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={previewMutation.isPending}
            onClick={() => previewMutation.mutate()}
          >
            {previewMutation.isPending ? "Generando…" : "Vista previa"}
          </Button>
          {canEdit && (
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Guardando…" : "Guardar plantilla"}
            </Button>
          )}
        </div>
        {preview && (
          <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm whitespace-pre-wrap">
            {preview}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          El envío se abre con WhatsApp Web/App (wa.me) desde POS, Pedidos y Clientes.
        </p>
      </form>
    </div>
  );
}

function NotificationsSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [drafts, setDrafts] = useState(
    () =>
      Object.fromEntries(
        data.notifications.map((rule) => [
          rule.code,
          {
            enabled: rule.enabled,
            threshold: rule.threshold == null ? "" : String(rule.threshold),
            notes: rule.notes,
          },
        ]),
      ) as Record<
        string,
        { enabled: boolean; threshold: string; notes: string | null }
      >,
  );

  useEffect(() => {
    setDrafts(
      Object.fromEntries(
        data.notifications.map((rule) => [
          rule.code,
          {
            enabled: rule.enabled,
            threshold: rule.threshold == null ? "" : String(rule.threshold),
            notes: rule.notes,
          },
        ]),
      ),
    );
  }, [data.notifications]);

  const mutation = useMutation({
    mutationFn: (input: {
      code: string;
      enabled: boolean;
      threshold: number | null;
      notes: string | null;
    }) => updateNotification(input),
    ...settingsSaveHandlers(onSaved, "Notificación actualizada"),
  });

  function saveRule(code: string) {
    const draft = drafts[code];
    if (!draft) return;
    const raw = draft.threshold.trim();
    mutation.mutate({
      code,
      enabled: draft.enabled,
      threshold: raw === "" ? null : Number(raw),
      notes: draft.notes,
    });
  }

  return (
    <div className="space-y-3">
      {data.notifications.map((rule) => {
        const draft = drafts[rule.code] ?? {
          enabled: rule.enabled,
          threshold: rule.threshold == null ? "" : String(rule.threshold),
          notes: rule.notes,
        };
        return (
          <div
            key={rule.id}
            className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-[1fr_140px_auto]"
          >
            <div>
              <p className="text-sm font-medium">{rule.label}</p>
              <p className="text-xs text-muted-foreground">{rule.code}</p>
            </div>
            <Field label="Umbral">
              <input
                type="number"
                className={fieldClass}
                value={draft.threshold}
                disabled={!canEdit}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [rule.code]: { ...draft, threshold: e.target.value },
                  }))
                }
              />
            </Field>
            <div className="flex items-end gap-3">
              <Checkbox
                label="Activa"
                checked={draft.enabled}
                disabled={!canEdit || mutation.isPending}
                onChange={(enabled) => {
                  setDrafts((prev) => ({
                    ...prev,
                    [rule.code]: { ...draft, enabled },
                  }));
                  if (!canEdit) return;
                  const raw = draft.threshold.trim();
                  mutation.mutate({
                    code: rule.code,
                    enabled,
                    threshold: raw === "" ? null : Number(raw),
                    notes: draft.notes,
                  });
                }}
              />
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={mutation.isPending}
                  onClick={() => saveRule(rule.code)}
                >
                  Guardar
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PaymentsSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const mutation = useMutation({
    mutationFn: (input: {
      id: string;
      isActive?: boolean;
      sortOrder?: number;
      requiresConfirmation?: boolean;
    }) =>
      updatePaymentMethod(input.id, {
        isActive: input.isActive,
        sortOrder: input.sortOrder,
        requiresConfirmation: input.requiresConfirmation,
      }),
    ...settingsSaveHandlers(onSaved, "Medio de pago actualizado"),
  });

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {data.paymentMethods.map((m) => (
          <div
            key={m.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4"
          >
            <div>
              <p className="text-sm font-medium">
                {m.name} <span className="text-muted-foreground">({m.code})</span>
              </p>
              <p className="text-xs text-muted-foreground">Orden {m.sortOrder}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Checkbox
                label="Activo"
                checked={m.isActive}
                disabled={!canEdit || mutation.isPending}
                onChange={(isActive) =>
                  mutation.mutate({
                    id: m.id,
                    isActive,
                    sortOrder: m.sortOrder,
                    requiresConfirmation: m.requiresConfirmation,
                  })
                }
              />
              <Checkbox
                label="Requiere confirmación"
                checked={m.requiresConfirmation}
                disabled={!canEdit || mutation.isPending}
                onChange={(requiresConfirmation) =>
                  mutation.mutate({
                    id: m.id,
                    isActive: m.isActive,
                    sortOrder: m.sortOrder,
                    requiresConfirmation,
                  })
                }
              />
            </div>
          </div>
        ))}
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">Unidades (solo lectura)</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.units.map((u) => (
            <li
              key={u.id}
              className="rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm"
            >
              {u.name} ({u.symbol}) · {u.code}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SystemSection({
  data,
  canEdit,
  onSaved,
}: {
  data: SettingsBundleDto;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(data.system);
  useEffect(() => setForm(data.system), [data.system]);

  const mutation = useMutation({
    mutationFn: () =>
      updateSystem({
        dateFormat: form.dateFormat,
        numberLocale: form.numberLocale,
        themePreference: form.themePreference,
        showBrandOnTicket: form.showBrandOnTicket,
        enablePwaHints: form.enablePwaHints,
      }),
    ...settingsSaveHandlers(onSaved, "Sistema actualizado"),
  });

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      <Field label="Formato de fecha">
        <select
          className={fieldClass}
          value={form.dateFormat}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f, dateFormat: e.target.value }))}
        >
          <option value="DD/MM/YYYY">DD/MM/YYYY</option>
          <option value="YYYY-MM-DD">YYYY-MM-DD</option>
        </select>
      </Field>
      <Field label="Locale numérico">
        <select
          className={fieldClass}
          value={form.numberLocale}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f, numberLocale: e.target.value }))}
        >
          <option value="es-AR">es-AR</option>
          <option value="es-ES">es-ES</option>
          <option value="en-US">en-US</option>
        </select>
      </Field>
      <Field label="Tema">
        <select
          className={fieldClass}
          value={form.themePreference}
          disabled={!canEdit}
          onChange={(e) => setForm((f) => ({ ...f, themePreference: e.target.value }))}
        >
          <option value="system">Sistema</option>
          <option value="light">Claro</option>
        </select>
      </Field>
      <div className="space-y-2">
        <Checkbox
          label="Mostrar marca en ticket"
          checked={form.showBrandOnTicket}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f, showBrandOnTicket: v }))}
        />
        <Checkbox
          label="Hints PWA"
          checked={form.enablePwaHints}
          disabled={!canEdit}
          onChange={(v) => setForm((f) => ({ ...f, enablePwaHints: v }))}
        />
      </div>
      {canEdit && (
        <div className="md:col-span-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Guardando…" : "Guardar sistema"}
          </Button>
        </div>
      )}
    </form>
  );
}
