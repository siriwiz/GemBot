export function previewUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Enter an HTTP URL for a local preview."); }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Browser Work needs a loopback project preview URL.");
  }
  return url;
}

export function previewSteps(actions = []) {
  if (!Array.isArray(actions) || actions.length > 12) throw new Error("Supply at most 12 preview steps.");
  for (const step of actions) {
    if (!step || typeof step.selector !== "string" || !step.selector || step.selector.length > 250) {
      throw new Error("Each preview step needs a CSS selector.");
    }
    if (!["click", "fill", "expect_visible", "expect_text", "hover", "inspect_style"].includes(step.action)) {
      throw new Error("Invalid preview step.");
    }
    if ((step.action === "fill" || step.action === "expect_text") &&
        (typeof step.value !== "string" || (step.action === "fill" && step.value.length > 4000))) {
      throw new Error("The " + step.action + " step requires a text value.");
    }
    if (step.action === "inspect_style" && step.properties != null &&
        (!Array.isArray(step.properties) || step.properties.length > 24 || step.properties.some(p => typeof p !== "string" || p.length > 80))) {
      throw new Error("Invalid CSS properties.");
    }
  }
  return actions;
}

export async function inspectPreview(args, signal) {
  const localFile = typeof args.content === "string";
  const url = localFile ? null : previewUrl(args.url);
  const actions = previewSteps(args.steps);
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
      if (localFile || new URL(route.request().url()).origin !== url.origin) { await route.abort(); return; }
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
    let response;
    if (localFile) await page.setContent(args.content, { waitUntil: "domcontentloaded", timeout: 10000 });
    else {
      response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 10000 });
      if (response?.status() >= 400) {
        return { error: "Browser preview received HTTP " + response.status() + " at " + response.url() + ".",
          url: response.url(), status: response.status(), steps: [], logs };
      }
    }
    const snapshot = () => page.screenshot({ type: "png", animations: "disabled", timeout: 6000 });
    const before = args.compare ? await snapshot() : null;
    const beforeImage = before && args.screenshot ? await page.screenshot({type:"jpeg", quality:55, timeout:6000}) : null;
    const completed = [];
    for (const step of actions) {
      signal.throwIfAborted();
      const locator = page.locator("css=" + step.selector).first();
      if (step.action === "inspect_style") {
        const properties = step.properties ?? ["display", "visibility", "opacity", "color", "background-color", "position", "z-index", "pointer-events"];
        const info = await locator.evaluate((element, names) => {
          const style = getComputedStyle(element);
          return { rect: element.getBoundingClientRect().toJSON(), style: Object.fromEntries(names.map(name => [name, style.getPropertyValue(name).slice(0, 500)])) };
        }, properties);
        completed.push({ action: step.action, selector: step.selector, ...info });
        continue;
      }
      if (step.action === "hover") await locator.hover();
      else if (step.action === "click") await locator.click();
      else if (step.action === "fill") await locator.fill(step.value);
      else if (step.action === "expect_visible") await locator.waitFor({ state: "visible" });
      else if (step.action === "expect_text") {
        const text = await locator.evaluate(element => element instanceof HTMLElement ? element.innerText : element.textContent);
        if (!text?.includes(step.value)) {
          return { error: "Expected text was missing at " + step.selector + ".",
            ...(localFile ? { path: args.path } : { url: page.url(), status: response?.status() }), steps: completed, logs };
        }
      }
      completed.push({ action: step.action, selector: step.selector });
    }
    const pageInfo = await page.evaluate(() => ({
      title: document.title,
      text: (document.body?.innerText || "").slice(0, 6500),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    }));
    const screenshot = args.screenshot ? await page.screenshot({ type: "jpeg", quality: 65, timeout: 6000 }) : null;
    if (screenshot?.length > 125000) throw new Error("Screenshot is too large for Canvas. Try a smaller viewport.");
    let comparison;
    if (before) {
      const { PNG } = await import("pngjs");
      const first = PNG.sync.read(before);
      const last = PNG.sync.read(await snapshot());
      let changedPixels = 0;
      let left = first.width, top = first.height, right = -1, bottom = -1;
      for (let i = 0; i < first.data.length; i += 4) {
        if (first.data.readUInt32BE(i) === last.data.readUInt32BE(i)) continue;
        changedPixels++;
        const pixel = i / 4, x = pixel % first.width, y = Math.floor(pixel / first.width);
        left = Math.min(left,x); right = Math.max(right,x);
        top = Math.min(top,y); bottom = Math.max(bottom,y);
      }
      comparison = { changedPixels, totalPixels: first.width * first.height, bounds: changedPixels ? {left,top,right,bottom} : null };
    }
    if (beforeImage?.length > 125000) throw new Error("Before screenshot is too large for Canvas. Try a smaller viewport.");
    return { ...pageInfo, ...(beforeImage && {beforeImage:"data:image/jpeg;base64," + beforeImage.toString("base64")}), ...(comparison && { comparison }), viewport, ...(localFile ? { path: args.path } : { url: page.url(), status: response?.status() }), steps: completed, logs,
      ...(screenshot ? { image: "data:image/jpeg;base64," + screenshot.toString("base64") } : {}) };
  } finally {
    signal.removeEventListener("abort", cancel);
    await browser.close().catch(() => {});
  }
}

