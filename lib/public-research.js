import { createPublicSourceReader } from "./public-source-reader.mjs";
import * as cheerio from "cheerio";
import { readLimit, serviceFetch } from "./server-tools";
import { documentText } from "./document-work";
import { parsePublicSearch, searchQueryScope } from "./public-search.mjs";

export const readPublicSource = createPublicSourceReader({ pdfText: documentText });

export async function searchWeb(query, signal) {
  if (typeof query !== "string" || !query.trim() || query.length > 400) throw new Error("Enter a search query up to 400 characters.");
  const failures = [];
  const scoped = searchQueryScope(query);
  const key = process.env.PRISM_BRAVE_SEARCH_KEY;
  if (key) {
    try {
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.search = new URLSearchParams({ q: scoped.query, count: "8" });
      const response = await serviceFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), headers: { Accept: "application/json", "X-Subscription-Token": key } });
      if (!response.ok) { await response.body?.cancel(); throw new Error("HTTP " + response.status); }
      const result = JSON.parse(await readLimit(response));
      const rows = (result.web?.results || []).filter(item => scoped.accepts(item.url)).slice(0, 8).map(item => ({ title: item.title, url: item.url, description: cheerio.load(item.description || "").text().slice(0, 650), engine: "Brave" }));
      if (rows.length) return rows;
      failures.push("Brave: no results");
    } catch (error) { signal.throwIfAborted(); failures.push("Brave: " + error.message); }
  }
  for (const [engine, endpoint] of [["DuckDuckGo", "https://html.duckduckgo.com/html/"], ["Bing", "https://www.bing.com/search?format=rss"]]) {
    try {
      const url = new URL(endpoint);
      url.searchParams.set("q", scoped.query);
      const response = await serviceFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), headers: { "User-Agent": "PrismAgentStudio/3.7", Accept: "text/html,application/rss+xml,application/xml" } });
      if (!response.ok) { await response.body?.cancel(); throw new Error("HTTP " + response.status); }
      const rows = parsePublicSearch(await readLimit(response), engine).filter(item => scoped.accepts(item.url));
      if (rows.length) return rows;
      failures.push(engine + ": no public results");
    } catch (error) { signal.throwIfAborted(); failures.push(engine + ": " + error.message); }
  }
  throw new Error("Public web search is unavailable. " + failures.join("; ") + ". Try a known public source with read_web_page.");
}
