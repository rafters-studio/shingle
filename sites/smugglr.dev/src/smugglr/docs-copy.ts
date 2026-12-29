// The rules scripts/smugglr-docs.mjs copies the smugglr repo's docs by, kept
// apart from its network calls so each rule is tested on its own
// (tests/docs-copy.test.ts). Erasable TypeScript only: Node runs this file
// directly when the script imports it.

export const REPO = "rafters-studio/smugglr";

/** The smugglr repo's docs that are for readers of the site; a doc for implementers, such as the mesh protocol, is not one. */
const READER_DOCS = new Set(["docs/integer-keys.md"]);

/** Whether a path in the smugglr tree is one the site publishes: a named reader doc, or an example's README. */
export function published(path: string): boolean {
  return READER_DOCS.has(path) || /^examples\/[^/]+\/README\.md$/.test(path);
}

/** Where a published path lands, relative to src/pages/docs/. */
export function target(path: string): string {
  const doc = /^docs\/([^/]+)\.md$/.exec(path);
  if (doc?.[1] !== undefined) return `${doc[1]}.md`;
  const example = /^examples\/([^/]+)\/README\.md$/.exec(path);
  if (example?.[1] !== undefined) return `examples/${example[1]}.md`;
  throw new Error(`${path}: not a path the site publishes`);
}

/**
 * The doc's title and the rest: its first "# " heading, outside any code
 * block, becomes the title; without one, the title is the path and the text
 * is kept whole.
 */
export function splitTitle(text: string, path: string): { title: string; body: string } {
  const lines = text.split("\n");
  let fenced = false;
  for (const [i, line] of lines.entries()) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && line.startsWith("# ")) {
      const body = lines.slice(i + 1).join("\n").replace(/^\n+/, "");
      return { title: line.slice(2).trim(), body };
    }
  }
  return { title: path, body: text };
}

/**
 * The first paragraph that says what the page is, as plain text on one line:
 * not a code block, a table, a heading, a line that only introduces what
 * follows (ending in ":"), or a "Status:" line about the doc. Inline code
 * marks are dropped and a link is its text alone, since the description is
 * shown as plain text.
 */
export function lead(body: string): string {
  const paragraph = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find(
      (p) =>
        p !== "" &&
        !p.startsWith("#") &&
        !p.startsWith("```") &&
        !p.startsWith("|") &&
        !p.startsWith("Status:") &&
        !p.endsWith(":"),
    );
  return (paragraph ?? "")
    // A code span is matched first, so brackets written inside one stay.
    .replace(/(`+[^`]*`+)|!?\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, (_, code, text) => code ?? text)
    .replace(/`/g, "")
    .replace(/\s+/g, " ");
}

/** Whether a page in src/pages/docs/ is a copy this script wrote: its source is the smugglr repo. */
export function isCopy(page: string): boolean {
  return /^source: "https:\/\/github\.com\/rafters-studio\/smugglr\//m.test(page);
}

/** A published path's page on the site. */
function route(path: string): string {
  return `/docs/${target(path).replace(/\.md$/, "")}/`;
}

/**
 * Where a link written in the doc at `from` goes on the site. A relative link
 * to a doc the site publishes (by file, or by an example's folder) goes to that
 * page; any other goes to the file on GitHub at the tag. A link with a scheme,
 * a leading "/" or only a "#" stays as it is.
 */
export function rewriteLink(link: string, from: string, tag: string): string {
  if (/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(link)) return link;
  const url = new URL(link, `https://repo.invalid/${from}`);
  const path = url.pathname.slice(1);
  const folder = `${path.replace(/\/$/, "")}/README.md`;
  const page = published(path) ? path : published(folder) ? folder : undefined;
  if (page !== undefined) return `${route(page)}${url.hash}`;
  return `https://github.com/${REPO}/blob/${tag}/${path}${url.search}${url.hash}`;
}

/** The doc's text with its links rewritten; code blocks and code spans are left alone. */
export function rewriteLinks(body: string, from: string, tag: string): string {
  let fence: string | undefined;
  return body
    .split("\n")
    .map((line) => {
      const mark = /^\s*(```|~~~)/.exec(line)?.[1];
      if (mark !== undefined && (fence === undefined || fence === mark)) {
        fence = fence === undefined ? mark : undefined;
        return line;
      }
      if (fence !== undefined) return line;
      const definition = /^(\s{0,3}\[[^\]]+\]:\s+)(\S+)(.*)$/.exec(line);
      if (definition) return `${definition[1]}${rewriteLink(definition[2] ?? "", from, tag)}${definition[3]}`;
      // A code span is matched first, so a link written inside one is not touched.
      return line.replace(/(`+[^`]*`+)|(\]\()([^)\s]+)/g, (whole, code, open, link) =>
        code !== undefined ? whole : `${open}${rewriteLink(link, from, tag)}`,
      );
    })
    .join("\n");
}

/** The page written for a published path: frontmatter naming its source and tag, then the doc's text, its links rewritten. */
export function page(path: string, text: string, tag: string): string {
  const { title, body } = splitTitle(text, path);
  const layout = target(path).includes("/") ? "../../../layouts/Manual.astro" : "../../layouts/Manual.astro";
  return [
    "---",
    `layout: ${JSON.stringify(layout)}`,
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(lead(body))}`,
    `source: ${JSON.stringify(`https://github.com/${REPO}/blob/${tag}/${path}`)}`,
    `tag: ${JSON.stringify(tag)}`,
    "lead: false",
    "---",
    "",
    rewriteLinks(body, path, tag),
  ].join("\n");
}
