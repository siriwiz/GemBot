import { lookup } from "node:dns/promises";
import { Agent, fetch } from "undici";
import ipaddr from "ipaddr.js";
import * as cheerio from "cheerio";

const textLimit = 24_000;
const publicIp = value => {
  try { return ipaddr.process(value).range() === "unicast"; } catch { return false; }
};

async function boundedText(response, limit = 2_000_000) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new Error("The source returned too much data. Request a smaller date range or page.");
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

// Dependencies are injectable for transport tests; callers cannot supply them via a tool.
export function createPublicSourceReader({ resolve = lookup, request = fetch, Dispatcher = Agent, pdfText } = {}) {
  return async function readPublicSource(value, callerSignal) {
    const signal = AbortSignal.any([...(callerSignal ? [callerSignal] : []), AbortSignal.timeout(30_000)]);
    let url = new URL(value);
    for (let redirects = 0; redirects <= 3; redirects++) {
      signal.throwIfAborted();
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) throw new Error("Choose a public HTTP or HTTPS URL on its standard port.");
      url.hash = "";
      const hostname = url.hostname.replace(/^\[|\]$/g, "");
      const addresses = ipaddr.isValid(hostname) ? [{ address: hostname, family: hostname.includes(":") ? 6 : 4 }] : await resolve(hostname, { all: true });
      signal.throwIfAborted();
      if (!addresses.length || addresses.some(entry => !publicIp(entry.address))) throw new Error("Web Research only opens public internet addresses.");
      const selected = addresses[0];
      const dispatcher = new Dispatcher({ connect: { lookup(_host, options, done) {
        if (options.all) done(null, [selected]);
        else done(null, selected.address, selected.family);
      } } });
      try {
        const response = await request(url, { redirect: "manual", dispatcher, signal, headers: {
          "User-Agent": "PrismAgentStudio/3.8", Accept: "text/html,text/plain,application/json,application/xml,text/xml,text/csv,application/pdf",
        } });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          const location = response.headers.get("location");
          if (!location) throw new Error("The source redirect has no destination.");
          url = new URL(location, url);
          continue;
        }
        if (!response.ok) { await response.body?.cancel(); throw new Error("The source returned HTTP " + response.status + "."); }
        const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (type === "application/pdf") {
          if (!pdfText) { await response.body?.cancel(); throw new Error("PDF text extraction is unavailable."); }
          const reader = response.body.getReader(), chunks = [];
          let size = 0;
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              size += value.length;
              if (size > 4_000_000) throw new Error("The PDF exceeds 4 MB.");
              chunks.push(Buffer.from(value));
            }
          } finally { await reader.cancel().catch(() => {}); }
          const { pageCount, pages } = JSON.parse(await pdfText("source.pdf", Buffer.concat(chunks), signal));
          return { url: url.href, format: "pdf", pageCount, pages: pages.slice(0, 6).map(page => ({ ...page, text: page.text.slice(0, 1200) })) };
        }
        const json = /^(?:application|text)\/(?:[\w.-]+\+)?json$/.test(type);
        const xml = type !== "application/xhtml+xml" && /^(?:application|text)\/(?:[\w.-]+\+)?xml$/.test(type);
        const html = type === "text/html" || type === "application/xhtml+xml";
        if (!json && !xml && !html && !["text/plain", "text/csv", "application/csv", "text/tab-separated-values"].includes(type)) {
          await response.body?.cancel();
          throw new Error("Unsupported source content type: " + (type || "missing") + ". Use public HTML, plain text, JSON, XML, CSV or PDF; executable JavaScript/JSONP is not supported.");
        }
        const body = (await boundedText(response)).replace(/^\uFEFF/, "");
        if (json) {
          let data;
          try { data = JSON.parse(body); } catch { throw new Error("The source returned invalid JSON. Use its JSON endpoint, not JSONP."); }
          const text = JSON.stringify(data);
          return { url: url.href, format: "json", text: text.slice(0, textLimit), truncated: text.length > textLimit,
            ...(text.length <= textLimit ? { data } : { notice: "Partial JSON excerpt; request a smaller page, year range or country filter before using omitted values." }) };
        }
        if (xml) {
          if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(body)) throw new Error("XML declarations for external entities and document types are unsupported.");
          // Preserve names, attributes, units and null markers without resolving entities.
          return { url: url.href, format: "xml", text: body.slice(0, textLimit), truncated: body.length > textLimit };
        }
        if (!html) return { url: url.href, format: type.includes("csv") ? "csv" : "text", text: body.slice(0, textLimit), truncated: body.length > textLimit };
        const $ = cheerio.load(body);
        $("script,style,noscript,nav,footer,header,iframe").remove();
        const main = $("main,article").first();
        const text = (main.length ? main.text() : $("body").text()).replace(/\s+/g, " ").trim();
        return { url: url.href, title: $("title").text().trim().slice(0, 250), text: text.slice(0, 8500), truncated: text.length > 8500 };
      } finally { await dispatcher.destroy().catch(() => {}); }
    }
    throw new Error("The source redirected too many times.");
  };
}
