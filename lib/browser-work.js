export function previewUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Enter an HTTP URL for a local preview."); }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Browser Work needs a loopback project preview URL.");
  }
  return url;
}

export async function inspectPreview(args, signal) {
  const url = previewUrl(args.url);
  const actions = args.steps || [];
  if (!Array.isArray(actions) || actions.length > 12) throw new Error("Supply at most 12 preview steps.");
  const dimension = (value, fallback, min, max) => Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : fallback;
  const viewport = { width: dimension(args.width, 1280, 320, 1920), height: dimension(args.height, 800, 320, 1440) };
  const { chromium } = await import("playwright-core");
  let browser;
  try { browser = await chromium.launch({ channel: "msedge", headless: true, timeout: 10000 }); }
  catch { throw new Error("Browser Work needs Microsoft Edge installed."); }
  const cancel = () => { void browser.close().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ viewport, serviceWorkers: "block", acceptDownloads: false });
    await context.route("**/*", async route => {
      if (new URL(route.request().url()).origin !== url.origin) { await route.abort(); return; }
      try {
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 8000 });
        if ([301, 302, 303, 307, 308].includes(response.status())) {
          await route.abort();
          return;
        }
        await route.fulfill({ response });
      } catch { await route.abort().catch(() => {}); }
    });
    await context.routeWebSocket("**/*", socket => socket.close());
    const page = await context.newPage();
    const logs = [];
    const record = (level, text) => { if (logs.length < 25) logs.push({ level, text: text.slice(0, 500) }); };
    page.on("console", message => { if (["warning", "error"].includes(message.type())) record(message.type(), message.text()); });
    page.on("pageerror", error => record("error", error.message));
    page.on("response", response => { if (response.status() >= 400) record("http", response.status() + " " + response.url()); });
    page.setDefaultTimeout(4000);
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 10000 });
    const completed = [];
    for (const step of actions) {
      signal.throwIfAborted();
      if (!step || typeof step.selector !== "string" || !step.selector || step.selector.length > 250) throw new Error("Each preview step needs a CSS selector.");
      const locator = page.locator("css=" + step.selector).first();
      if (step.action === "click") await locator.click();
      else if (step.action === "fill" && typeof step.value === "string" && step.value.length <= 4000) await locator.fill(step.value);
      else if (step.action === "expect_visible") await locator.waitFor({ state: "visible" });
      else if (step.action === "expect_text" && typeof step.value === "string") {
        const text = await locator.innerText();
        if (!text.includes(step.value)) throw new Error("Expected text was missing at " + step.selector + ".");
      } else throw new Error("Invalid preview step.");
      completed.push({ action: step.action, selector: step.selector });
    }
    const pageInfo = await page.evaluate(() => ({
      title: document.title,
      text: (document.body?.innerText || "").slice(0, 6500),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    }));
    const screenshot = args.screenshot ? await page.screenshot({ type: "jpeg", quality: 65, timeout: 6000 }) : null;
    if (screenshot?.length > 125000) throw new Error("Screenshot is too large for Canvas. Try a smaller viewport.");
    return { ...pageInfo, viewport, url: page.url(), status: response?.status(), steps: completed, logs,
      ...(screenshot ? { image: "data:image/jpeg;base64," + screenshot.toString("base64") } : {}) };
  } finally {
    signal.removeEventListener("abort", cancel);
    await browser.close().catch(() => {});
  }
}

