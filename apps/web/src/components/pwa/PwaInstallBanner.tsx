import { Download, MonitorSmartphone, RefreshCw, Share, WifiOff, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { getSettings } from "@/services/settings";
import { useAuthStore } from "@/stores/auth-store";

export function PwaInstallBanner() {
  const hasSettingsView = useAuthStore((s) => s.hasPermission("settings:view"));
  const [helpOpen, setHelpOpen] = useState(false);
  const {
    canInstall,
    canPrompt,
    showManualInstallHint,
    showIosInstallHint,
    showInstallUi,
    offline,
    needRefresh,
    promptInstall,
    dismiss,
    dismissIosHint,
    applyUpdate,
  } = usePwaInstall();

  const settingsQuery = useQuery({
    queryKey: ["settings-pwa-hints"],
    queryFn: getSettings,
    enabled: hasSettingsView,
    staleTime: 60_000,
    retry: false,
  });

  // Solo ocultamos si Configuración lo apaga explícitamente (false).
  const hintsEnabled = hasSettingsView
    ? (settingsQuery.data?.data.system.enablePwaHints ?? true)
    : true;

  if (offline) {
    return (
      <div
        role="status"
        className="flex items-start gap-3 border-b border-amber-700/25 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 sm:px-4"
        style={{ paddingLeft: "max(0.75rem, env(safe-area-inset-left))" }}
      >
        <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p className="font-medium">Sin conexión</p>
          <p className="text-xs text-amber-900/80">
            Podés seguir viendo pantallas cacheadas. Ventas, caja e inventario requieren red.
          </p>
        </div>
      </div>
    );
  }

  const strips: ReactNode[] = [];

  if (needRefresh) {
    strips.push(
      <div
        key="update"
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-accent/30 bg-accent/10 px-3 py-2.5 text-sm text-primary sm:px-4"
      >
        <div className="flex items-start gap-2">
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Hay una versión nueva</p>
            <p className="text-xs text-muted-foreground">
              Actualizá cuando no estés cobrando para no interrumpir la venta.
            </p>
          </div>
        </div>
        <Button size="sm" onClick={() => void applyUpdate()}>
          Actualizar ahora
        </Button>
      </div>,
    );
  }

  if (hintsEnabled && showInstallUi) {
    if (showIosInstallHint && !canInstall) {
      strips.push(
        <div
          key="ios"
          className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-card/95 px-3 py-2.5 text-sm sm:px-4"
        >
          <div className="flex items-start gap-2">
            <Share className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="font-medium text-foreground">Instalá en iPhone / iPad</p>
              <p className="text-xs text-muted-foreground">
                Tocá <strong>Compartir</strong> → <strong>Agregar a pantalla de inicio</strong>.
              </p>
            </div>
          </div>
          <Button size="sm" variant="ghost" aria-label="Cerrar aviso" onClick={dismissIosHint}>
            <X className="h-4 w-4" />
          </Button>
        </div>,
      );
    } else if (canInstall || showManualInstallHint) {
      strips.push(
        <div
          key="install"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-accent/35 bg-accent/10 px-3 py-3 text-sm sm:px-4"
        >
          <div className="flex items-start gap-2">
            <Download className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="font-medium text-foreground">Instalá Símbol & Vito en esta PC</p>
              <p className="text-xs text-muted-foreground">
                {canPrompt
                  ? "Queda como app: más rápida y a pantalla completa."
                  : "Chrome o Edge → menú ⋮ → Instalar aplicación (o el ícono ⊕ en la barra de dirección)."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canPrompt ? (
              <Button size="sm" onClick={() => void promptInstall()}>
                Instalar ahora
              </Button>
            ) : (
              <Button size="sm" onClick={() => setHelpOpen(true)}>
                Cómo instalar
              </Button>
            )}
            <Button size="sm" variant="ghost" aria-label="Cerrar aviso" onClick={dismiss}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>,
      );
    }
  }

  if (strips.length === 0) return null;

  return (
    <>
      {strips}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Instalar la app"
        description="Así la abrís como programa, sin usar el navegador."
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setHelpOpen(false)}>
              Cerrar
            </Button>
            {canPrompt && (
              <Button
                onClick={() => {
                  void promptInstall().then(() => setHelpOpen(false));
                }}
              >
                Instalar ahora
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="flex gap-3 rounded-xl border border-border bg-muted/30 p-3">
            <MonitorSmartphone className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div className="space-y-1">
              <p className="font-medium">Chrome / Edge (Windows)</p>
              <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                <li>
                  Mirá la barra de dirección: si aparece el ícono <strong>⊕ Instalar</strong>,
                  hacé clic ahí.
                </li>
                <li>
                  Si no: menú <strong>⋮</strong> → <strong>Instalar Símbol & Vito</strong> /{" "}
                  <strong>Instalar aplicación</strong>.
                </li>
                <li>Confirmá e instalá. Después abrila desde el menú Inicio.</li>
              </ol>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Tip: si recién abriste la web, esperá unos segundos o recargá la página una vez para
            que el Service Worker quede activo (hace falta para poder instalar).
          </p>
        </div>
      </Modal>
    </>
  );
}
