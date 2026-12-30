import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The home page's install section, one command for how you will use smugglr, checked against
 * the built page and against what the build read (.astro/install-data.json,
 * written by src/install/data.ts from the GitHub releases and crates.io).
 */
const root = process.cwd();
const html = readFileSync(join(root, "dist/index.html"), "utf8");
const data = JSON.parse(readFileSync(join(root, ".astro/install-data.json"), "utf8")) as {
  programs: Record<"smugglr", { tag: string; url: string }>;
  crates: { name: string; version: string; command: string }[];
};

function decode(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

const from = html.indexOf('aria-label="Install"');
const to = html.indexOf('aria-label="Machine-readable summary"');
const section = from === -1 || to === -1 ? "" : html.slice(from, to);
const text = decode(section.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));

const unix = ["curl -fsSL https://smugglr.dev/install | bash", "curl -fsSL https://smugglr.dev/migratr/install | bash"];
const windows = ["irm https://smugglr.dev/install.ps1 | iex", "irm https://smugglr.dev/migratr/install.ps1 | iex"];
const rowsOf = (s: string) => [...s.matchAll(/data-install="([^"]*)"/g)].map((m) => decode(m[1] ?? ""));

describe("home install section", () => {
  it("is one section under one heading, Install", () => {
    expect(section).not.toBe("");
    expect(html.match(/aria-label="Install"/g)).toHaveLength(1);
    expect(section.match(/<h2[^>]*>/g)).toHaveLength(1);
  });

  it("asks how you will use it: Command line, Rust, Web", () => {
    const tabs = [...section.matchAll(/role="tab"[^>]*>\s*([^<]+?)\s*</g)].map((m) => m[1]);
    expect(tabs).toEqual(["Command line", "Rust", "Web"]);
  });

  it("has one thing to copy per way: smugglr's installer for each platform, and its crate", () => {
    const rows = [...section.matchAll(/data-install="([^"]*)"/g)].map((m) => decode(m[1] ?? ""));
    expect(rows).toEqual([unix[0], windows[0], "cargo add smugglr-sync", "pnpm add smugglr"]);
    expect(section).not.toMatch(/<input/);
    expect(section.match(/>\s*Copy\s*</g)?.length).toBe(rows.length);
  });

  it("shows macOS and Linux first, Windows hidden until asked for or detected, each with a switch to the other", () => {
    expect(section).toMatch(/data-os="unix"(?![^>]*hidden)/);
    expect(section).toMatch(/data-os="windows"[^>]*hidden|hidden[^>]*data-os="windows"/);
    expect(text).toContain("On Windows?");
    expect(text).toContain("On macOS or Linux?");
  });

  it("names smugglr with the tag the build read, links its release, and names its crate's version", () => {
    const tag = data.programs.smugglr.tag;
    expect(tag).toMatch(/^v\d+\.\d+\.\d+/);
    expect(text).toContain(`smugglr ${tag} · archives and checksums`);
    expect(section).toContain('href="https://github.com/rafters-studio/smugglr/releases/latest"');
    const sync = data.crates.find((c) => c.name === "smugglr-sync");
    expect(sync?.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(text).toContain(`smugglr-sync ${sync?.version} · The smugglr docs`);
  });

  it("shows the web package's install and two calls, without the words browser tab", () => {
    expect(rowsOf(section)).toContain("pnpm add smugglr");
    expect(text).toContain("await db.sync()");
    expect(section).toContain('href="https://www.npmjs.com/package/smugglr"');
    expect(section).toContain('href="/docs/get-started/#web"');
    expect(text).not.toMatch(/browser tab/i);
  });

  it("names each store package, linked to its npm page, with no install command here", () => {
    expect(text).toMatch(/With a store: @smugglr\/zustand or @smugglr\/nanostores/);
    for (const name of ["@smugglr/zustand", "@smugglr/nanostores"]) {
      expect(section).toContain(`href="https://www.npmjs.com/package/${name}"`);
      expect(text).not.toContain(`pnpm add ${name}`);
    }
  });

  it("gives migratr and forgr one line, linking their own pages, and no installer here", () => {
    expect(section).toContain('href="/migratr/"');
    expect(section).toContain('href="/forgr/"');
    expect(rowsOf(section)).not.toContain(unix[1]);
  });

  it("shows install once: the machine-readable summary repeats no installer (#217)", () => {
    const band = html.slice(html.indexOf('aria-label="Machine-readable summary"'));
    const bandText = decode(band.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    expect(bandText).not.toContain("INSTALL");
    for (const command of [...unix, ...windows]) expect(bandText).not.toContain(command);
  });

});

describe("installer redirects", () => {
  const lines = readFileSync(join(root, "dist/_redirects"), "utf8")
    .split("\n")
    .map((l) => l.trim().split(/\s+/).join(" "));

  it("send install.ps1 to each repo's main install.ps1, as install.sh is", () => {
    expect(lines).toContain("/install.ps1 https://raw.githubusercontent.com/rafters-studio/smugglr/main/install.ps1 302");
    expect(lines).toContain(
      "/migratr/install.ps1 https://raw.githubusercontent.com/rafters-studio/migratr/main/install.ps1 302",
    );
  });
});
