import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { SessionBootstrap } from "@/components/auth/SessionBootstrap";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { AppRoutes } from "@/routes";
import {
  usePwaStore,
  type BeforeInstallPromptEvent,
} from "@/stores/pwa-store";
import "@/styles/globals.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

// Tras un deploy, una pestaña vieja puede pedir un chunk que ya no existe: recargamos una
// sola vez (la marca evita bucles si el problema es la red y no la versión).
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const key = "cabana:chunk-reload";
  const last = Number(sessionStorage.getItem(key) ?? "0");
  if (Date.now() - last > 30_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

// Capturar el evento lo antes posible (antes de montar React).
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  usePwaStore.getState().setDeferredPrompt(event as BeforeInstallPromptEvent);
});

window.addEventListener("appinstalled", () => {
  usePwaStore.getState().setDeferredPrompt(null);
});

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    usePwaStore.getState().setNeedRefresh(true);
  },
  onOfflineReady() {
    usePwaStore.getState().setOfflineReady(true);
    if (import.meta.env.DEV) {
      console.info("[pwa] Listo para uso offline básico (shell cacheada)");
    }
  },
  onRegisteredSW(swUrl, registration) {
    if (import.meta.env.DEV) {
      console.info("[pwa] Service Worker registrado:", swUrl);
    }
    if (!registration) return;
    window.setInterval(() => {
      void registration.update();
    }, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        void registration.update();
      }
    });
  },
});

usePwaStore.getState().setUpdateSW(updateSW);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("No se encontró #root");
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ErrorBoundary>
          <SessionBootstrap>
            <AppRoutes />
          </SessionBootstrap>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
