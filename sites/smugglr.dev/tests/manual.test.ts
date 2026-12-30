import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ELEMENT_NODE, type ElementNode, type Node, parse, TEXT_NODE, walkSync } from "ultrahtml";
import { describe, expect, it } from "vitest";
import { isCopy } from "../src/smugglr/docs-copy";
import { parseVersion, smugglrVersion } from "../src/smugglr/version";
import fixture from "./fixtures/manual.json";
import migratrBaseline from "./fixtures/migratr-main.json";

/** The routes of the pages copied from the smugglr repo (#213), docs before examples, as the sidebar orders them. */
function repoDocRoutes(): string[] {
  const pages = join(process.cwd(), "src/pages/docs");
  return readdirSync(pages, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => join(e.parentPath, e.name))
    .filter((file) => isCopy(readFileSync(file, "utf8")))
    .map((file) => `/docs/${file.slice(pages.length + 1).replace(/\.md$/, "")}/`)
    .sort((a, b) => Number(a.includes("/examples/")) - Number(b.includes("/examples/")) || a.localeCompare(b));
}

const root = process.cwd();
const dist = join(root, "dist");
const version = smugglrVersion();

function html(route: string): string {
  return readFileSync(join(dist, route, "index.html"), "utf8");
}

function elements(route: string): ElementNode[] {
  const found: ElementNode[] = [];
  walkSync(parse(html(route)), (node: Node) => {
    if (node.type === ELEMENT_NODE) found.push(node);
  });
  return found;
}

function text(node: Node): string {
  if (node.type === TEXT_NODE) return decode(node.value);
  return (node.children ?? []).map(text).join("");
}

function decode(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

function article(route: string): ElementNode[] {
  const root = elements(route).find((e) => e.name === "article");
  if (root === undefined) throw new Error(`${route}: no article`);
  const found: ElementNode[] = [];
  walkSync(root, (node: Node) => {
    if (node.type === ELEMENT_NODE) found.push(node);
  });
  return found;
}

const routes = Object.keys(fixture.pages) as (keyof typeof fixture.pages)[];

describe("manual pages", () => {
  it("reads 0.6.7 from the changelog copy", () => {
    expect(version).toBe("0.6.7");
  });

  for (const route of routes) {
    const page = fixture.pages[route];

    it(`${route} shows the version on the mono header line`, () => {
      const header = elements(route).find((e) => e.attributes["data-sidebar"] === "header");
      expect(header && text(header).trim()).toBe(`smugglr manual v${version}`);
    });

    it(`${route} shows every section in order`, () => {
      const headings = article(route).filter((e) => e.name === "h2").map(text);
      expect(headings).toEqual(page.sections);
    });

    it(`${route} carries the artifact's title, lead and path line`, () => {
      const h1 = article(route).find((e) => e.name === "h1");
      expect(h1 && text(h1)).toBe(page.title);
      expect(html(route)).toContain(page.description);
      expect(html(route)).toContain(`smugglr manual / ${page.num} ${page.title.toLowerCase()}`);
    });

    it(`${route} has every output block, byte for byte and in order`, () => {
      const blocks = article(route).filter((e) => e.name === "pre").map(text);
      const expected = page.blocks.map((name) => fixture.out[name as keyof typeof fixture.out]);
      expect(blocks.filter((b) => expected.includes(b))).toEqual(expected);
    });

    it(`${route} is in llms.txt and llms-full.txt with its description`, () => {
      const url = `https://smugglr.dev${route}`;
      const llms = readFileSync(join(dist, "llms.txt"), "utf8");
      expect(llms).toContain(`(${url}): ${page.description}`);
      const full = readFileSync(join(dist, "llms-full.txt"), "utf8");
      expect(full).toContain(url);
      expect(full).toContain(page.description);
    });
  }

  it("/docs/ lists the four manual pages first, then the docs copied from the smugglr repo", () => {
    const hrefs = article("docs").filter((e) => e.name === "a").map((a) => a.attributes["href"]);
    expect(hrefs).toEqual([...routes, ...repoDocRoutes()]);
  });
});

describe("/changelog/", () => {
  const copy = readFileSync(join(root, "src/smugglr/CHANGELOG.md"), "utf8");

  it("renders the changelog copy", () => {
    const headings = article("changelog").filter((e) => e.name === "h2").map(text);
    expect(headings).toContain("[0.6.7] - 2026-12-29");
    expect(copy).toContain("## [0.6.7] - 2026-12-29");
  });

  it("is listed in llms.txt", () => {
    const llms = readFileSync(join(dist, "llms.txt"), "utf8");
    expect(llms).toContain("https://smugglr.dev/changelog/");
    expect(readFileSync(join(dist, "llms-full.txt"), "utf8")).toContain(
      "https://smugglr.dev/changelog/",
    );
  });
});

describe("what 0.6.7 does, in llms.txt and llms-full.txt", () => {
  const llms = readFileSync(join(dist, "llms.txt"), "utf8");
  const full = readFileSync(join(dist, "llms-full.txt"), "utf8");

  it("names mesh, multi, exec and --discover", () => {
    for (const word of ["mesh", "multi", "smugglr exec", "--discover"]) expect(full).toContain(word);
    expect(llms).toContain("mesh");
  });

  it("names the installer, never cargo", () => {
    for (const page of ["", "docs/get-started"]) {
      expect(readFileSync(join(dist, page, "index.html"), "utf8"), page).not.toContain("cargo install");
    }
    expect(full).toContain("curl -fsSL https://smugglr.dev/install | bash");
  });

  it("does not show smugglr sync --migratr as the way to migrate", () => {
    // The changelog copies are the record of releases and may name it; no other page does.
    const pages = ["", "docs", "docs/cli", "docs/get-started", "docs/how-smugglr-decides", "docs/pick-your-engine", "migratr", "migratr/cli", "migratr/migrations", "migratr/library"];
    for (const page of pages) {
      expect(readFileSync(join(dist, page, "index.html"), "utf8"), page).not.toContain("--migratr");
    }
    expect(readFileSync(join(dist, "migratr/index.html"), "utf8")).toContain("up --smuggl");
  });

  it("has forgr's own page in llms-full.txt", () => {
    expect(full).toContain("https://smugglr.dev/forgr/");
    expect(full).toContain("forgr::schema!");
  });

  it("is not stale about S3 or version", () => {
    expect(llms).not.toMatch(/S3 relay/);
    expect(llms).not.toMatch(/0\.6\.[0-3]\b/);
  });
});

describe("/compare is gone (rewrite tracked in shingle#207)", () => {
  function htmlFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name.endsWith(".html") ? [join(dir, e.name)] : [],
    );
  }

  it("has no compare page and no page links /compare", () => {
    expect(existsSync(join(dist, "compare"))).toBe(false);
    for (const file of htmlFiles(dist)) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/href="[^"]*\/compare/);
    }
  });

  it("has no compare entry in llms.txt or llms-full.txt", () => {
    for (const name of ["llms.txt", "llms-full.txt"]) {
      expect(readFileSync(join(dist, name), "utf8"), name).not.toMatch(/\/compare/);
    }
  });

  it("redirects /compare paths to the home page with a 301", () => {
    const lines = readFileSync(join(dist, "_redirects"), "utf8").split("\n").map((l) => l.trim().split(/\s+/).join(" "));
    for (const from of ["/compare", "/compare/", "/compare/games", "/compare/games/", "/compare/*"]) {
      expect(lines).toContain(`${from} / 301`);
    }
  });
});

describe("internal links", () => {
  function pages(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? pages(join(dir, e.name)) : e.name.endsWith(".html") ? [join(dir, e.name)] : [],
    );
  }

  it("end in a slash, so no page links a path that 404s", () => {
    // Files (a dot in the last segment) and the installer redirects are the only slashless paths.
    const exempt = new Set(["/install", "/migratr/install"]);
    for (const file of pages(dist)) {
      const hrefs = [...readFileSync(file, "utf8").matchAll(/href="(\/[^"#?]*)/g)].map((m) => m[1] ?? "");
      for (const href of hrefs) {
        if (href === "" || href.endsWith("/") || exempt.has(href) || (href.split("/").pop() ?? "").includes(".")) continue;
        expect.fail(`${file} links ${href} without a trailing slash`);
      }
    }
  });
});

describe("retired pages", () => {
  const lines = readFileSync(join(dist, "_redirects"), "utf8")
    .split("\n")
    .map((l) => l.trim().split(/\s+/).join(" "));
  const retired: Record<string, string> = {
    "/get-started": "/docs/get-started/",
    "/docs/browser-client": "/docs/get-started/",
    "/docs/how-it-works": "/docs/how-smugglr-decides/",
    "/docs/concepts": "/docs/how-smugglr-decides/",
    "/docs/configuration": "/docs/cli/",
    "/docs/patterns": "/docs/cli/",
    "/docs/plugin-guide": "/docs/cli/",
    "/docs/cli-reference": "/docs/cli/",
  };

  for (const [from, to] of Object.entries(retired)) {
    it(`${from} answers 301 to ${to}, and is gone from llms`, () => {
      expect(lines).toContain(`${from} ${to} 301`);
      expect(lines).toContain(`${from}/ ${to} 301`);
      const url = `https://smugglr.dev${from}/`;
      expect(readFileSync(join(dist, "llms.txt"), "utf8")).not.toContain(url);
      expect(readFileSync(join(dist, "llms-full.txt"), "utf8")).not.toContain(url);
    });
  }

  it("keeps the existing lines", () => {
    const smugglr = "https://raw.githubusercontent.com/rafters-studio/smugglr/main/install.sh";
    const migratr = "https://raw.githubusercontent.com/rafters-studio/migratr/main/install.sh";
    expect(lines.slice(0, 4)).toEqual([
      `/install ${smugglr} 302`,
      `/install.sh ${smugglr} 302`,
      `/migratr/install ${migratr} 302`,
      `/migratr/install.sh ${migratr} 302`,
    ]);
  });
});

describe("the Windows installer redirect", () => {
  it("sends /install.ps1 to install.ps1 on main", () => {
    const lines = readFileSync(join(dist, "_redirects"), "utf8").split("\n");
    expect(lines).toContain(
      "/install.ps1  https://raw.githubusercontent.com/rafters-studio/smugglr/main/install.ps1  302",
    );
  });
});

describe("text 0.6.7 made untrue", () => {
  for (const page of ["", "docs/get-started", "docs/how-smugglr-decides", "docs/cli", "docs/pick-your-engine"]) {
    it(`/${page} names no 0.6.4 as current and lists #684 as open nowhere`, () => {
      const body = readFileSync(join(dist, page, "index.html"), "utf8");
      expect(body).not.toContain("0.6.4");
      expect(body).not.toContain("#684");
    });
  }

  it("get-started names tag v0.6.7 and gives the Windows line", () => {
    const body = readFileSync(join(dist, "docs/get-started", "index.html"), "utf8");
    expect(body).toContain("tag v0.6.7");
    expect(body).toContain("irm https://smugglr.dev/install.ps1 | iex");
  });
});

describe("engine names", () => {
  it("no built page or llms file says b48", () => {
    const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((f) => /\.(html|txt)$/.test(f));
    for (const file of files) expect(readFileSync(join(dist, file), "utf8"), file).not.toContain("b48");
  });

  it("shows both drawings, each with a text alternative", () => {
    const drawings = article("docs/pick-your-engine").filter((e) => e.name === "svg" && e.attributes["role"] === "img");
    expect(drawings).toHaveLength(2);
    for (const svg of drawings) expect(svg.attributes["aria-label"]).toBeTruthy();
  });
});

describe("the browser package's name (smugglr 0.6.7)", () => {
  // The changelog copies are the record of releases and keep the old words.
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(html|txt)$/.test(f) && !f.includes("changelog"));

  it("no page says @smugglr/web or that a package is not on npm", () => {
    for (const file of files) {
      const body = readFileSync(join(dist, file), "utf8")
        .split("\n---\n\n## ")
        .filter((page) => !/^url: \S+\/changelog\/$/m.test(page.split("\n\n")[0] ?? ""))
        .join("\n");
      expect(body, file).not.toContain("@smugglr/web");
      expect(body, file).not.toMatch(/not on npm/i);
    }
  });
});

describe("relative links", () => {
  it("no built page has one that leads nowhere", () => {
    const redirects = new Set(
      readFileSync(join(dist, "_redirects"), "utf8").split("\n").map((line) => line.trim().split(/\s+/)[0] ?? ""),
    );
    const broken: string[] = [];
    for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".html"))) {
      const at = new URL(file.replace(/\\/g, "/").replace(/index\.html$/, ""), "https://smugglr.dev/");
      for (const [, href = ""] of readFileSync(join(dist, file), "utf8").matchAll(/<a[^>]*\shref="([^"]*)"/g)) {
        const to = new URL(href, at);
        if (to.host !== "smugglr.dev" || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
        const found = join(dist, decodeURIComponent(to.pathname));
        if (redirects.has(to.pathname) || existsSync(join(found, "index.html")) || (/\.[a-z0-9]+$/i.test(to.pathname) && existsSync(found))) continue;
        broken.push(`${file}: ${href}`);
      }
    }
    expect(broken).toEqual([]);
  });
});

describe("what a web page needs before the example runs", () => {
  it("get-started gives both cross-origin isolation headers", () => {
    const body = readFileSync(join(dist, "docs/get-started", "index.html"), "utf8");
    expect(body).toContain("Cross-Origin-Opener-Policy: same-origin");
    expect(body).toContain("Cross-Origin-Embedder-Policy: require-corp");
  });
});

describe("the config settings tables", () => {
  it("have, between them, a row for every setting smugglr 0.7.0's config reads but [migratr]'s", () => {
    const keys = new Set<string>();
    const tables = article("docs/cli").filter((e) => e.name === "table");
    // The general table and the mesh section's own.
    // ultrahtml leaves part of a header cell's class attribute in its text, so a header is read by its end.
    const headed = (table: ElementNode, header: string): boolean => {
      let found = false;
      walkSync(table, (n: Node) => {
        if (n.type === ELEMENT_NODE && n.name === "th" && text(n).endsWith(header)) found = true;
      });
      return found;
    };
    for (const table of tables.filter((t) => headed(t, "what it sets") || headed(t, "default"))) {
      walkSync(table, (n: Node) => {
        if (n.type === ELEMENT_NODE && n.name === "code") keys.add(text(n));
      });
    }
    // crates/smugglr/src/config.rs at smugglr d054e26 (0.7.0), and last_sync, which 2jz-gte writes.
    const read = ["ignore", "steering", "max_wire", "max_value", "graveyard", "engine", "format", "last_sync", "port", "peers", "backpressure", "mesh_wire", "stash_max", "max_answer", "auth_var", "[migratr] dir", "[migratr] safe"];
    // Left out on purpose: the site does not show the migratr carry in smugglr sync.
    const leftOut = ["[migratr] dir", "[migratr] safe"];
    expect([...keys].sort()).toEqual(read.filter((key) => !leftOut.includes(key)).sort());
  });

  it("links the mesh section from under the general table", () => {
    const link = article("docs/cli").find((e) => e.name === "a" && e.attributes["href"] === "#mesh" && text(e) === "Mesh");
    expect(link).toBeDefined();
  });
});

describe("hosted places (smugglr 0.7.0)", () => {
  const read = (route: string): string => readFileSync(join(dist, route, "index.html"), "utf8");

  it("leads with libSQL on the home page's ways and places, before D1, rqlite and HTTP-SQL", () => {
    const body = read("");
    const places = body.slice(body.indexOf("03</span> PLACES"), body.indexOf("04</span>"));
    const at = ["libsql://", "d1://", "rqlite://", "https://..."].map((address) => places.indexOf(address));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(body).toContain("libsql://shop-ada.turso.io");
  });

  it("no page says a large table stops a sync, or that Bunny was tested", () => {
    for (const route of ["", "docs/cli", "docs/get-started", "docs/how-smugglr-decides"]) {
      expect(read(route), route).not.toMatch(/over 50 MB stops/);
      expect(read(route), route).not.toMatch(/tested (with|against|on) Bunny/i);
    }
  });
});

describe("version helper", () => {
  it("throws naming the file when there is no version heading", () => {
    const file = join(mkdtempSync(join(tmpdir(), "smugglr-")), "CHANGELOG.md");
    writeFileSync(file, "# Changelog\n\n## [Unreleased]\n");
    expect(() => smugglrVersion(file)).toThrow(file);
    expect(() => parseVersion("# x", "CHANGELOG.md")).toThrow("CHANGELOG.md");
  });

  it("skips [Unreleased] and takes the first release", () => {
    expect(parseVersion("## [Unreleased]\n\n## [1.2.3] - 2026-01-01\n", "f")).toBe("1.2.3");
  });
});

// Hashes of the <main> of each /migratr/ page as it now stands: the v0.3.0 docs,
// the shared installer and wrapping code (#190). The site's nav and footer sit
// outside <main>, so they may change. A deliberate change to a migratr page
// refreshes this fixture; anything else that moves a hash is a regression.
describe("/migratr/ pages hold their recorded main", () => {
  for (const [page, hash] of Object.entries(migratrBaseline)) {
    it(`/migratr/${page} matches its recorded main`, () => {
      const main = html(join("migratr", page)).match(/<main[\s\S]*<\/main>/)?.[0] ?? "";
      expect(createHash("sha256").update(main).digest("hex")).toBe(hash);
    });
  }
});
