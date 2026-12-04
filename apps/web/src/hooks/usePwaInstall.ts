import { useEffect, useMemo, useState } from "react";
import { usePwaStore } from "@/stores/pwa-store";

const DISMISS_KEY = "cabana.pwa.install.dismissedAt";
const IOS_HINT_KEY = "cabana.pwa.ios.hint.dismissedAt";
const DISMISS_DAYS = 14;

function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    ("standalone" in window.navigator &&
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone))
  );
}

function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua);
  const iPadOs = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return iOS || iPadOs;
}

function isChromiumDesktop() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const chromium = /Chrome|Edg|OPR|Brave/i.test(ua) && !/Mobile/i.test(ua);
  return chromium;
}

function readDismissed(key: string) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return true;
    return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function writeDismissed(key: string) {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    // ignore
  }
}

function clearDismissed(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function usePwaInstall() {
  const deferred = usePwaStore((s) => s.deferredPrompt);
  const setDeferredPrompt = usePwaStore((s) => s.setDeferredPrompt);
  const needRefresh = usePwaStore((s) => s.needRefresh);
  const updateSW = usePwaStore((s) => s.updateSW);

  const [installed, setInstalled] = useState(isStandalone);
  const [dismissed, setDismissed] = useState(() => readDismissed(DISMISS_KEY));
  const [iosHintDismissed, setIosHintDismissed] = useState(() =>
    readDismissed(IOS_HINT_KEY),
  );
  const [swReady, setSwReady] = useState(false);
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const ios = useMemo(() => isIosDevice(), []);
  const chromiumDesktop = useMemo(() => isChromiumDesktop(), []);

  useEffect(() => {
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    const onDisplayMode = () => setInstalled(isStandalone());

    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const media = window.matchMedia("(display-mode: standalone)");
    media.addEventListener?.("change", onDisplayMode);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then(() => setSwReady(true))
        .catch(() => setSwReady(false));
      // Si el SW recién toma control, a veces el prompt aparece tras recargar.
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        setSwReady(true);
      });
    }

    return () => {
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      media.removeEventListener?.("change", onDisplayMode);
    };
  }, [setDeferredPrompt]);

  async function promptInstall() {
    if (!deferred) return false;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    setDeferredPrompt(null);
    return choice.outcome === "accepted";
  }

  function dismiss() {
    writeDismissed(DISMISS_KEY);
    setDismissed(true);
  }

  function dismissIosHint() {
    writeDismissed(IOS_HINT_KEY);
    setIosHintDismissed(true);
  }

  function resetDismiss() {
    clearDismissed(DISMISS_KEY);
    clearDismissed(IOS_HINT_KEY);
    setDismissed(false);
    setIosHintDismissed(false);
  }

  async function applyUpdate() {
    if (!updateSW) {
      window.location.reload();
      return;
    }
    await updateSW(true);
  }

  const canPrompt = Boolean(deferred) && !installed;
  const canInstall = canPrompt && !dismissed;
  // En desktop el navegador a menudo no dispara beforeinstallprompt (sobre todo
  // con el SW de desarrollo). Mostramos guía igual para que se pueda instalar.
  const showManualInstallHint = !installed && !dismissed && !ios;
  const showIosInstallHint = ios && !installed && !iosHintDismissed;
  const showInstallUi = canInstall || showManualInstallHint || showIosInstallHint;

  return {
    canInstall,
    canPrompt,
    showManualInstallHint,
    showIosInstallHint,
    showInstallUi,
    installed,
    offline,
    swReady,
    needRefresh,
    ios,
    chromiumDesktop,
    promptInstall,
    dismiss,
    dismissIosHint,
    resetDismiss,
    applyUpdate,
  };
}
