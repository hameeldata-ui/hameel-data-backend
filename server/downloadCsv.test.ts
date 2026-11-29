import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadCsvFile } from "../client/src/lib/downloadCsv";

describe("downloadCsvFile", () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalUrl = globalThis.URL;

  afterEach(() => {
    Object.defineProperty(globalThis, "document", { configurable: true, value: originalDocument });
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
    Object.defineProperty(globalThis, "URL", { configurable: true, value: originalUrl });
    vi.restoreAllMocks();
  });

  it("keeps the CSV Blob URL alive through click and revokes it asynchronously", () => {
    const sequence: string[] = [];
    let deferredCleanup: (() => void) | undefined;
    const anchor = {
      href: "",
      download: "",
      style: { display: "" },
      click: vi.fn(() => sequence.push("click")),
      remove: vi.fn(() => sequence.push("remove")),
    };
    const createObjectUrl = vi.fn(() => "blob:test-csv");
    const revokeObjectUrl = vi.fn(() => sequence.push("revoke"));

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: vi.fn(() => anchor),
        body: { appendChild: vi.fn(() => sequence.push("append")) },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setTimeout: vi.fn((callback: () => void) => {
          deferredCleanup = callback;
          return 1;
        }),
      },
    });
    Object.defineProperty(globalThis, "URL", {
      configurable: true,
      value: { createObjectURL: createObjectUrl, revokeObjectURL: revokeObjectUrl },
    });

    downloadCsvFile("transactions.csv", "transaction_reference\nWLT-ONE");

    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(anchor.href).toBe("blob:test-csv");
    expect(anchor.download).toBe("transactions.csv");
    expect(sequence).toEqual(["append", "click"]);
    expect(revokeObjectUrl).not.toHaveBeenCalled();

    deferredCleanup?.();

    expect(sequence).toEqual(["append", "click", "remove", "revoke"]);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:test-csv");
  });
});
