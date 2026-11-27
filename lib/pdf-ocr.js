import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.resolve("package.json"));

export async function ocrPages(doc, signal) {
  const { default: tesseract } = await import("tesseract.js");
  const { createCanvas } = await import("@napi-rs/canvas");
  const { mkdtemp, copyFile, unlink, rmdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const langPath = await mkdtemp(path.join(tmpdir(), "prism-ocr-"));
  let worker;
  let active = true;
  const cancel = () => {
    active = false;
    if (worker) void worker.terminate().catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  function abortable(promise) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
      const stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    });
  }
  try {
    await Promise.all(["eng", "tha"].map(async lang => {
      const packageName = "@tesseract.js-data/" + lang + "/package.json";
      const entry = require.resolve(packageName);
      const dir = path.dirname(entry);
      const file = lang + ".traineddata.gz";
      await copyFile(path.join(dir, "4.0.0_best_int", file), path.join(langPath, file));
    }));
    signal?.throwIfAborted();
    const workerPromise = tesseract.createWorker("eng+tha", 1, { langPath, cacheMethod: "none", errorHandler() {} });
    void workerPromise.then(created => { if (!active) void created.terminate().catch(() => {}); }).catch(() => {});
    worker = await abortable(workerPromise);
    const pages = [];
    for (let number = 1; number <= Math.min(doc.numPages, 8); number++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2.4, 1850 / Math.max(base.width, base.height)) });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const { data } = await abortable(worker.recognize(canvas.toBuffer("image/png")));
      pages.push({ page: number, text: data.text.trim().slice(0, 10000), confidence: Math.round(data.confidence) });
      page.cleanup();
    }
    return pages;
  } finally {
    signal?.removeEventListener("abort", cancel);
    active = false;
    if (worker) await worker.terminate().catch(() => {});
    await Promise.all(["eng", "tha"].map(lang => unlink(path.join(langPath, lang + ".traineddata.gz")).catch(() => {})));
    await rmdir(langPath).catch(() => {});
  }
}

