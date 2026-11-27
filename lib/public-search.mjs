import * as cheerio from "cheerio";

export function parsePublicSearch(body, engine) {
  const $ = cheerio.load(body, engine === "Bing" ? { xmlMode: true } : undefined);
  const rows = [];
  const add = (title, href, description) => {
    try {
      if (typeof href !== "string" || !href.trim()) return;
      let url = new URL(href, engine === "Bing" ? "https://www.bing.com" : "https://duckduckgo.com");
      if (url.hostname === "duckduckgo.com" && url.pathname.startsWith("/l/")) url = new URL(url.searchParams.get("uddg"));
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || !title.trim()) return;
      url.hash = "";
      if (rows.some(row => row.url === url.href)) return;
      rows.push({ title: title.replace(/\s+/g, " ").trim().slice(0, 250), url: url.href, description: description.replace(/\s+/g, " ").trim().slice(0, 650), engine });
    } catch { /* Invalid search result, not a source. */ }
  };
  if (engine === "Bing") $("item").each((_index, node) => { const row = $(node); add(row.find("title").text(), row.find("link").text(), row.find("description").text()); });
  else $(".result").not(".result--ad").each((_index, node) => { const row = $(node), link = row.find(".result__a").first(); add(link.text(), link.attr("href"), row.find(".result__snippet").text()); });
  return rows.slice(0, 8);
}

export function searchQueryScope(value) {
  const sites = [...value.matchAll(/(?:^|\s)site:([^\s]+)/giu)].flatMap(match => {
    try { const url = new URL(/^https?:\/\//iu.test(match[1]) ? match[1] : "https://" + match[1]); return [url.hostname.toLowerCase()]; } catch { return []; }
  });
  const query = value.trim().replace(/(^|\s)site:([^\s]+)/giu, (all, space, site) => {
    try { return space + "site:" + new URL(/^https?:\/\//iu.test(site) ? site : "https://" + site).hostname; } catch { return all; }
  });
  return { query, accepts(url) { try { const host = new URL(url).hostname.toLowerCase(); return !sites.length || sites.some(site => host === site || host.endsWith("." + site)); } catch { return false; } } };
}
