import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("customer app positioning", () => {
  it("keeps Home content directly below the header on mobile", () => {
    const home = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");
    expect(home).toContain("Home");
    expect(home).not.toContain("overflow-hidden pt-3 md:h-auto");
  });

  it("preserves the sticky header and fixed 48px mobile bottom navigation", () => {
    const layout = readFileSync(resolve(process.cwd(), "client/src/components/CustomerLayout.tsx"), "utf8");
    expect(layout).toContain("sticky top-0 z-40");
    expect(layout).toContain("fixed bottom-0 left-0 right-0 z-50 h-[48px]");
    expect(layout).toContain("grid-cols-4");
  });

  it("keeps the app lock screen full-height and readable on white surfaces", () => {
    const layout = readFileSync(resolve(process.cwd(), "client/src/components/CustomerLayout.tsx"), "utf8");
    const css = readFileSync(resolve(process.cwd(), "client/src/index.css"), "utf8");
    expect(layout).toContain("fixed inset-0 z-[100] grid min-h-[100dvh]");
    expect(layout).toContain('text-2xl font-extrabold text-[#111111]">App locked');
    expect(layout).toContain("Unlock with fingerprint");
    expect(css).toContain("html { min-width: 320px; background: #ffffff; color-scheme: light; }");
    expect(css).toContain("background-color: #ffffff;");
  });

  it("keeps the installable standalone PWA contract", () => {
    const html = readFileSync(resolve(process.cwd(), "client/index.html"), "utf8");
    const manifest = readFileSync(resolve(process.cwd(), "client/public/manifest.json"), "utf8");
    const worker = readFileSync(resolve(process.cwd(), "client/public/service-worker.js"), "utf8");
    const installButton = readFileSync(resolve(process.cwd(), "client/src/components/PWAInstallButton.tsx"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('name="mobile-web-app-capable" content="yes"');
    expect(manifest).toContain('"display": "standalone"');
    expect(manifest).toContain('"src": "/icon-192.png"');
    expect(manifest).toContain('"src": "/icon-512.png"');
    expect(worker).toContain('self.addEventListener("fetch"');
    expect(worker).toContain("CACHE_NAME");
    expect(installButton).toContain("beforeinstallprompt");
    expect(installButton).toContain("Install App");
  });

  it("uses the phone's default notification sound for customer updates", () => {
    const layout = readFileSync(resolve(process.cwd(), "client/src/components/CustomerLayout.tsx"), "utf8");
    const soundHelper = readFileSync(resolve(process.cwd(), "client/src/lib/notificationSound.ts"), "utf8");
    const worker = readFileSync(resolve(process.cwd(), "client/public/service-worker.js"), "utf8");
    expect(layout).toContain('showDeviceNotification({');
    expect(layout).not.toContain("new AudioContext()");
    expect(soundHelper).toContain("registration.showNotification(title, options)");
    expect(soundHelper).toContain("silent: false");
    expect(worker).toContain("silent: false");
  });

  it("keeps a prominent homepage install banner and complete customer auth entry points", () => {
    const home = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");
    expect(home).toContain('<PWAInstallButton variant="banner" />');
    expect(home).toContain('setAuthMode("login")');
    expect(home).toContain('setAuthMode("register")');
    expect(home).toContain('aria-label="Close sign in"');
    expect(home).toContain("fixed inset-0 z-[70]");
    expect(home).toContain('mode === "register-profile" ? "Your details"');
    expect(home).toContain(': "Welcome back"');
    expect(home).toContain("Use fingerprint to sign in");
  });

  it("shows admin actions only in the top menu and keeps the bottom nav to four items", () => {
    const layout = readFileSync(resolve(process.cwd(), "client/src/components/CustomerLayout.tsx"), "utf8");
    expect(layout).toContain('user?.role === "admin"');
    expect(layout).toContain('href="/admin"');
    expect(layout).toContain('href="/admin/tiktok"');
    expect(layout).toContain("const mobileNavigation = navigation.slice(0, 4)");
  });

  it("keeps the /admin route on the Refund Review-capable dashboard", () => {
    const app = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");
    const adminDashboard = readFileSync(resolve(process.cwd(), "client/src/pages/AdminDashboard.tsx"), "utf8");
    expect(app).toContain('<Route path="/admin">');
    expect(adminDashboard).toContain('id: "refundReview", label: "Refund Review (Manual)"');
  });
});
