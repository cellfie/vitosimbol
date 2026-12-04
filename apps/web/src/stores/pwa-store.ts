import { create } from "zustand";

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type PwaState = {
  needRefresh: boolean;
  offlineReady: boolean;
  deferredPrompt: BeforeInstallPromptEvent | null;
  updateSW: ((reloadPage?: boolean) => Promise<void>) | null;
  setNeedRefresh: (value: boolean) => void;
  setOfflineReady: (value: boolean) => void;
  setDeferredPrompt: (event: BeforeInstallPromptEvent | null) => void;
  setUpdateSW: (fn: ((reloadPage?: boolean) => Promise<void>) | null) => void;
};

export const usePwaStore = create<PwaState>((set) => ({
  needRefresh: false,
  offlineReady: false,
  deferredPrompt: null,
  updateSW: null,
  setNeedRefresh: (needRefresh) => set({ needRefresh }),
  setOfflineReady: (offlineReady) => set({ offlineReady }),
  setDeferredPrompt: (deferredPrompt) => set({ deferredPrompt }),
  setUpdateSW: (updateSW) => set({ updateSW }),
}));
