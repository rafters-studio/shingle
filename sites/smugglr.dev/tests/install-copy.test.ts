import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindInstallCopy, bindPlatformSwitch, SWITCHES, visitorPlatform } from "../src/components/install-copy.behavior";

const COMMAND = "curl -fsSL https://smugglr.dev/install | bash";

function line(write: (text: string) => Promise<void>) {
  const label = { textContent: "Copy" };
  const listeners: (() => void)[] = [];
  const button = {
    querySelector: () => label,
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
  };
  const element = { dataset: { install: COMMAND } as Record<string, string>, querySelector: () => button };
  vi.stubGlobal("navigator", { clipboard: { writeText: write } });
  const root = { querySelectorAll: () => [element] } as unknown as ParentNode;
  bindInstallCopy(root);
  return { label, listeners, root, click: () => listeners[0]?.() };
}

function platforms(platform: string) {
  vi.stubGlobal("navigator", { platform });
  const focused: string[] = [];
  const clicks: (() => void)[] = [];
  const blocks = ["unix", "windows"].map((os) => ({ dataset: { os }, hidden: os === "windows" }));
  const shown = () => blocks.find((b) => !b.hidden)?.dataset.os;
  const switches = blocks.map(() => ({ addEventListener: (_: string, fn: () => void) => clicks.push(fn) }));
  const section = {
    querySelectorAll: (selector: string) => (selector === "[data-os]" ? blocks : switches),
    querySelector: (selector: string) =>
      selector.endsWith("button") ? { focus: () => focused.push(shown() ?? "") } : blocks.find((b) => !b.hidden),
  };
  bindPlatformSwitch({ querySelectorAll: () => [section] } as unknown as ParentNode);
  return { shown, focused, press: () => clicks[0]?.() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("install copy", () => {
  it("writes exactly the line's command, reads Copied, then Copy again", async () => {
    vi.useFakeTimers();
    const write = vi.fn(() => Promise.resolve());
    const { label, click } = line(write);
    click();
    expect(write).toHaveBeenCalledWith(COMMAND);
    await Promise.resolve();
    expect(label.textContent).toBe("Copied");
    vi.advanceTimersByTime(2000);
    expect(label.textContent).toBe("Copy");
  });

  it("leaves the label as Copy when the browser refuses the copy", async () => {
    const { label, click } = line(() => Promise.reject(new Error("denied")));
    click();
    await Promise.resolve();
    await Promise.resolve();
    expect(label.textContent).toBe("Copy");
  });

  it("binds a line once, however many times the page's scripts ask", () => {
    const { listeners, root } = line(() => Promise.resolve());
    bindInstallCopy(root);
    expect(listeners).toHaveLength(1);
  });
});

describe("the platform switch", () => {
  it("reads Windows from the machine's platform, and anything else as not", () => {
    for (const [platform, os] of [["Win32", "windows"], ["Windows", "windows"], ["MacIntel", "unix"], ["Linux x86_64", "unix"]]) {
      vi.stubGlobal("navigator", { platform });
      expect(visitorPlatform(), platform).toBe(os);
    }
  });

  it("asks for buttons the built page has", () => {
    const html = readFileSync(join(process.cwd(), "dist/index.html"), "utf8");
    const ids = SWITCHES.split(", ").map((selector) => selector.slice(1));
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(html).toMatch(new RegExp(`<button[^>]* id="${id}"`));
  });

  it("shows the visitor's platform, then the other on a press, with focus on its Copy button", () => {
    const { shown, focused, press } = platforms("Win32");
    expect(shown()).toBe("windows");
    press();
    expect(shown()).toBe("unix");
    press();
    expect(shown()).toBe("windows");
    expect(focused).toEqual(["unix", "windows"]);
  });
});
