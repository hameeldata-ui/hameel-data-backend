import { describe, expect, it } from "vitest";
import { clearWallpaper, readAppearance, readWallpaper, resolveTheme, storeWallpaper } from "../client/src/contexts/ThemeContext";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const storage = new MemoryStorage();
Object.assign(globalThis, { localStorage: storage });

describe("customer appearance resolver", () => {
  it("honors explicitly selected Light and Dark customer themes", () => {
    expect(resolveTheme("light", "dark")).toBe("light");
    expect(resolveTheme("dark", "light")).toBe("dark");
  });

  it("follows the device when System Default is selected", () => {
    expect(resolveTheme("system", "light")).toBe("light");
    expect(resolveTheme("system", "dark")).toBe("dark");
  });

  it("restores stored appearance and wallpaper values, then clears wallpaper on request", () => {
    storage.setItem("dvh:appearance", "dark");
    storeWallpaper("data:image/jpeg;base64,wallpaper");
    expect(readAppearance("system")).toBe("dark");
    expect(readWallpaper()).toBe("data:image/jpeg;base64,wallpaper");
    clearWallpaper();
    expect(readWallpaper()).toBeNull();
  });
});
