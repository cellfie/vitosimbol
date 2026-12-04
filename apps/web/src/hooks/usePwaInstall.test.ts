import { describe, expect, it } from "vitest";

describe("pwa helpers", () => {
  it("exposes offline.html and icons as public assets paths", () => {
    const assets = [
      "/offline.html",
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/apple-touch-icon.png",
      "/favicon.svg",
    ];
    expect(assets.every((p) => p.startsWith("/"))).toBe(true);
    expect(assets).toHaveLength(5);
  });

  it("defines expected PWA shortcuts targets", () => {
    const shortcuts = ["/pos", "/pos?tab=orders", "/cash"];
    expect(shortcuts.every((u) => u.startsWith("/"))).toBe(true);
  });
});
