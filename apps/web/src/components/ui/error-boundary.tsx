import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  children: ReactNode;
  /** Cuando cambia (por ejemplo la ruta), el error se descarta y se vuelve a intentar renderizar. */
  resetKey?: string;
};

type State = { error: Error | null };

/**
 * Evita la pantalla en blanco: si una pantalla falla al cargar (red caída, versión nueva
 * publicada) o al renderizar, se muestra un mensaje con la opción de reintentar.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ui] No se pudo mostrar la pantalla:", error, info.componentStack);
  }

  override componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  override render() {
    if (!this.state.error) return this.props.children;

    return (
      <div
        role="alert"
        className="mx-auto mt-10 max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm"
      >
        <p className="text-base font-semibold">No pudimos mostrar esta pantalla</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Revisa tu conexión e inténtalo de nuevo. Si el problema continúa, avisa al administrador.
        </p>
        <div className="mt-4 flex justify-center">
          <Button type="button" onClick={() => window.location.reload()}>
            Reintentar
          </Button>
        </div>
      </div>
    );
  }
}
