import { useQuery } from "@tanstack/react-query";
import { Activity, Database, Download, Shield, Store, Wifi } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { getBrands, getHealth, getReady } from "@/services/health";
import { useAuthStore } from "@/stores/auth-store";

export function HomePage() {
  const user = useAuthStore((s) => s.user);
  const canPos = useAuthStore((s) => s.hasPermission("pos:view"));
  const healthQuery = useQuery({ queryKey: ["health"], queryFn: getHealth });
  const readyQuery = useQuery({ queryKey: ["ready"], queryFn: getReady, retry: 1 });
  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const {
    installed,
    offline,
    swReady,
    canPrompt,
    showIosInstallHint,
    promptInstall,
    resetDismiss,
  } = usePwaInstall();

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section className="space-y-3">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-primary sm:text-4xl md:text-5xl">
          Hola, {user?.fullName.split(" ")[0] ?? "equipo"}
        </h1>
        <p className="max-w-2xl text-base text-muted-foreground">
          Sesión como <strong>{user?.roleName}</strong>. Instalá la app en la PC o el celular
          para vender más rápido; las operaciones de negocio siempre usan red.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {canPos && (
            <Button asChild>
              <Link to="/pos">Ir a ventas</Link>
            </Button>
          )}
          {!installed && (
            <Button
              variant="outline"
              onClick={() => {
                resetDismiss?.();
                if (canPrompt) void promptInstall();
                else
                  window.alert(
                    "En Chrome/Edge: menú ⋮ → Instalar aplicación (o el ícono ⊕ en la barra de dirección). Si no aparece, recargá la página una vez.",
                  );
              }}
            >
              Instalar en este dispositivo
            </Button>
          )}
        </div>
        {showIosInstallHint && (
          <p className="text-sm text-muted-foreground">
            En iPhone/iPad: <strong>Compartir</strong> → <strong>Agregar a pantalla de inicio</strong>.
          </p>
        )}
        {!installed && !canPrompt && (
          <p className="text-sm text-muted-foreground">
            Chrome/Edge: menú <strong>⋮</strong> → <strong>Instalar aplicación</strong>
            {swReady ? "" : " · esperando Service Worker…"}
          </p>
        )}
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatusCard
          icon={Activity}
          title="API /health"
          loading={healthQuery.isLoading}
          ok={healthQuery.isSuccess}
          detail={
            healthQuery.data ? `${healthQuery.data.service}` : healthQuery.error?.message
          }
        />
        <StatusCard
          icon={Database}
          title="API /ready"
          loading={readyQuery.isLoading}
          ok={readyQuery.data?.database === "up"}
          detail={
            readyQuery.data
              ? `DB ${readyQuery.data.database}`
              : readyQuery.error?.message
          }
        />
        <StatusCard
          icon={Store}
          title="Marcas"
          loading={brandsQuery.isLoading}
          ok={(brandsQuery.data?.data.length ?? 0) >= 2}
          detail={
            brandsQuery.data
              ? brandsQuery.data.data.map((b) => b.name).join(" · ")
              : brandsQuery.error?.message
          }
        />
        <StatusCard
          icon={Shield}
          title="Permisos"
          loading={false}
          ok={(user?.permissions.length ?? 0) > 0}
          detail={`${user?.permissions.length ?? 0} permisos cargados`}
        />
        <StatusCard
          icon={Download}
          title="PWA"
          loading={false}
          ok={installed || swReady}
          detail={
            installed
              ? "Instalada (modo app)"
              : swReady
                ? "Service Worker listo"
                : "Registrando Service Worker…"
          }
        />
        <StatusCard
          icon={Wifi}
          title="Conexión"
          loading={false}
          ok={!offline}
          detail={offline ? "Offline — UI cacheada" : "Online"}
        />
      </section>
    </div>
  );
}

function StatusCard({
  icon: Icon,
  title,
  loading,
  ok,
  detail,
}: {
  icon: typeof Activity;
  title: string;
  loading: boolean;
  ok: boolean;
  detail?: string;
}) {
  return (
    <article className="rounded-lg border border-border bg-card/90 p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-accent" />
          <h2 className="text-sm font-semibold">{title}</h2>
        </div>
        <span
          className={
            loading
              ? "text-xs text-muted-foreground"
              : ok
                ? "text-xs font-medium text-accent"
                : "text-xs font-medium text-destructive"
          }
        >
          {loading ? "Cargando…" : ok ? "OK" : "Error"}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{detail ?? "—"}</p>
    </article>
  );
}
