// shingle #213: the rules scripts/smugglr-docs.mjs copies the smugglr repo's docs by.
import { describe, expect, it } from "vitest";
import { isCopy, lead, page, published, rewriteLinks, splitTitle, target } from "../src/smugglr/docs-copy";

describe("which paths are published, and where they land", () => {
  it("publishes the named reader docs and examples/*/README.md, nothing else", () => {
    expect(published("docs/integer-keys.md")).toBe(true);
    expect(published("examples/hono-tab/README.md")).toBe(true);
    // A doc not on the list is refused, the mesh protocol among them.
    expect(published("docs/mesh-protocol.md")).toBe(false);
    expect(published("docs/new-doc.md")).toBe(false);
    expect(published("docs/deep/x.md")).toBe(false);
    expect(published("README.md")).toBe(false);
    expect(published("examples/hono-tab/src/index.ts")).toBe(false);
    expect(published("crates/smugglr/README.md")).toBe(false);
  });

  it("lands a doc at <name>.md and an example at examples/<example>.md", () => {
    expect(target("docs/integer-keys.md")).toBe("integer-keys.md");
    expect(target("examples/hono-tab/README.md")).toBe("examples/hono-tab.md");
    expect(() => target("README.md")).toThrow("not a path the site publishes");
  });
});

describe("the title", () => {
  it("takes the first # heading as the title and keeps the rest", () => {
    expect(splitTitle("# Keys\n\nBody.\n## A\n", "docs/k.md")).toEqual({ title: "Keys", body: "Body.\n## A\n" });
  });

  it("does not take a # line inside a code block", () => {
    const text = "```sh\n# a comment\n```\n\nNo heading here.\n";
    expect(splitTitle(text, "docs/x.md")).toEqual({ title: "docs/x.md", body: text });
  });
});

describe("the description", () => {
  it("skips an introducing line, a Status line, code and tables", () => {
    const body = "Status: 0.6.1. About the doc.\n\nIntroduces this:\n\n```\ncode\n```\n\n| a |\n\nWhat it is.\n";
    expect(lead(body)).toBe("What it is.");
  });

  it("keeps a link's text and drops where it goes", () => {
    const body = "Syncs with [hono-tab](../hono-tab/README.md), [the\n`engine`][ref] and ![a drawing](x.svg).\n";
    expect(lead(body)).toBe("Syncs with hono-tab, the engine and a drawing.");
    expect(lead("Calls `ops[name](row)` once.\n")).toBe("Calls ops[name](row) once.");
  });

  it("is plain text on one line, without inline code marks", () => {
    expect(lead("Keeps `smugglr mesh`\nin step.\n")).toBe("Keeps smugglr mesh in step.");
  });
});

describe("which pages are copies", () => {
  it("is a copy when its source is the smugglr repo, and a page written for the site is not", () => {
    expect(isCopy(page("docs/k.md", "# K\n\nText.\n", "v0.6.4"))).toBe(true);
    expect(isCopy('---\ntitle: "CLI reference"\nlayout: "../../layouts/Manual.astro"\n---\n')).toBe(false);
    expect(isCopy('---\nsource: "https://github.com/rafters-studio/other/blob/v1/x.md"\n---\n')).toBe(false);
  });
});

describe("the page", () => {
  it("names its source at the tag, the layout for its depth, and keeps the doc's text", () => {
    const doc = page("docs/k.md", "# K\n\nText.\n", "v0.6.4");
    expect(doc).toContain('source: "https://github.com/rafters-studio/smugglr/blob/v0.6.4/docs/k.md"');
    expect(doc).toContain('layout: "../../layouts/Manual.astro"');
    expect(doc.endsWith("Text.\n")).toBe(true);
    expect(page("examples/e/README.md", "# e\n\nT.\n", "v0.6.4")).toContain('layout: "../../../layouts/Manual.astro"');
  });
});

describe("relative links in a copied doc", () => {
  const from = "examples/stores/README.md";
  const link = (to: string, doc = from) => rewriteLinks(`[x](${to})`, doc, "v1.2.3");
  const github = "https://github.com/rafters-studio/smugglr/blob/v1.2.3";

  it("goes to the site's page when the target is published there", () => {
    expect(link("../hono-tab/README.md")).toBe("[x](/docs/examples/hono-tab/)");
    expect(link("../hono-tab/README.md#install")).toBe("[x](/docs/examples/hono-tab/#install)");
    expect(link("../hono-tab/")).toBe("[x](/docs/examples/hono-tab/)");
    expect(link("../hono-tab")).toBe("[x](/docs/examples/hono-tab/)");
    expect(link("../../docs/integer-keys.md", "examples/hono-tab/README.md")).toBe("[x](/docs/integer-keys/)");
  });

  it("goes to the file on GitHub at the tag when the target is not", () => {
    expect(link("../../README.md#install")).toBe(`[x](${github}/README.md#install)`);
    expect(link("src/stores.js")).toBe(`[x](${github}/examples/stores/src/stores.js)`);
    expect(link("mesh-protocol.md", "docs/integer-keys.md")).toBe(`[x](${github}/docs/mesh-protocol.md)`);
    expect(rewriteLinks("[x]: ../../packages/web", from, "v1.2.3")).toBe(`[x]: ${github}/packages/web`);
  });

  it("leaves other links, and links written as code, as they are", () => {
    for (const to of ["https://smugglr.dev/", "mailto:a@b.c", "/docs/cli/", "#install"]) expect(link(to)).toBe(`[x](${to})`);
    for (const text of ["`[x](../a.md)`", "```\n[x](../a.md)\n```"]) expect(rewriteLinks(text, from, "v1.2.3")).toBe(text);
  });

  it("is applied to the page the script writes", () => {
    expect(page("examples/e/README.md", "# e\n\nSee [it](../../README.md).\n", "v1.2.3")).toContain(`See [it](${github}/README.md).`);
  });
});
