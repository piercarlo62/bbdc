import type { Tool, ToolContext } from "./registry.js";
import { str } from "./registry.js";
import { cap } from "./process.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

async function fetchText(url: string, init?: RequestInit): Promise<string> {
  const res = await fetch(url, {
    ...init,
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml", ...(init?.headers ?? {}) },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  const body = await res.text();
  return type.includes("html") || /^\s*</.test(body) ? body : `<pre>${body}</pre>`;
}

/** DuckDuckGo's HTML endpoint needs no key and no account. */
export async function searchDuckDuckGo(query: string): Promise<SearchHit[]> {
  const html = await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
  const hits: SearchHit[] = [];
  const block = /<div class="result[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi;
  const anchors = [...html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const snippets = [...html.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (let i = 0; i < anchors.length && hits.length < 8; i += 1) {
    const [, href, title] = anchors[i];
    const snippet = snippets[i]?.[1] ?? "";
    hits.push({ title: stripTags(title), url: unwrapDdgRedirect(href), snippet: stripTags(snippet) });
  }
  if (hits.length) return hits;
  void block;
  if (/anomaly|captcha|unusual traffic/i.test(html)) throw new Error("DuckDuckGo refused the request");
  return [];
}

/** Bing works without a key but rate-limits quickly; used when it is the chosen provider. */
export async function searchBing(query: string): Promise<SearchHit[]> {
  const html = await fetchText(`https://www.bing.com/search?q=${encodeURIComponent(query)}`);
  const hits: SearchHit[] = [];
  const items = [...html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)];
  for (const [item] of items.slice(0, 8)) {
    const link = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(item);
    if (!link) continue;
    const snippet = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(item)?.[1] ?? "";
    hits.push({ title: stripTags(link[2]), url: link[1], snippet: stripTags(snippet) });
  }
  return hits;
}

function unwrapDdgRedirect(href: string): string {
  const match = /uddg=([^&]+)/.exec(href);
  return match ? decodeURIComponent(match[1]) : href;
}

/** The other provider covers for the chosen one when it fails or is empty. */
async function searchWeb(query: string, provider: string, ctx: ToolContext): Promise<{ hits: SearchHit[]; used: string }> {
  const order = provider === "bing" ? ["bing", "duckduckgo"] : ["duckduckgo", "bing"];
  let lastError = "";
  for (const name of order) {
    try {
      const hits = name === "bing" ? await searchBing(query) : await searchDuckDuckGo(query);
      if (hits.length) return { hits, used: name };
      lastError = `${name} returned nothing`;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      ctx.logger.warn(`web search via ${name} failed: ${lastError}`);
    }
  }
  throw new Error(lastError || "no results");
}

function renderHits(hits: SearchHit[], used: string, query: string): string {
  const lines = hits.map((hit, index) => `${index + 1}. ${hit.title}\n   ${hit.url}\n   ${hit.snippet}`.trimEnd());
  return `Web search for "${query}" (${used}):\n\n${lines.join("\n\n")}`;
}

/** Read a page as plain text, capped so a huge page cannot flood the context. */
export async function readPage(url: string): Promise<string> {
  const html = await fetchText(url);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const body = stripTags(html);
  const capped = cap(body, 20_000);
  return `${title ? `${stripTags(title)}\n\n` : ""}${capped.text}`;
}

export function webSearchTool(providerOf: (ctx: ToolContext) => string): Tool {
  return {
    name: "web_search",
    description:
      "Search the web and return the top results with their titles, addresses and short extracts. " +
      "Use it when the answer needs fresh information you do not have.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "What to look for" } },
      required: ["query"],
    },
    readOnlyHint: false,
    group: "search",
    classify: () => ({ readOnly: false, reason: "web_search reads the web" }),
    async run(args, ctx) {
      const query = str(args.query).trim();
      if (!query) return { ok: false, content: "web_search: give a query" };
      try {
        const { hits, used } = await searchWeb(query, providerOf(ctx), ctx);
        if (!hits.length) return { ok: false, content: `web_search: nothing found for "${query}"` };
        return { ok: true, content: renderHits(hits, used, query) };
      } catch (e) {
        return { ok: false, content: `web_search failed: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
  };
}

export function fetchPageTool(): Tool {
  return {
    name: "fetch_page",
    description:
      "Open a web page and return its text. Use it instead of guessing what a page says, or after a web_search.",
    parameters: {
      type: "object",
      properties: { url: { type: "string", description: "The page address, starting with http://" } },
      required: ["url"],
    },
    readOnlyHint: false,
    group: "fetch",
    classify: () => ({ readOnly: false, reason: "fetch_page reads the web" }),
    async run(args) {
      const url = str(args.url).trim();
      if (!/^https?:\/\//i.test(url)) return { ok: false, content: "fetch_page: give a full http(s) address" };
      try {
        return { ok: true, content: await readPage(url) };
      } catch (e) {
        return { ok: false, content: `fetch_page failed: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
  };
}
