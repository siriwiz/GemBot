const nextConfig = {
  output: "standalone",
  distDir: process.env.PRISM_BUILD_DIR || (process.env.PRISM_DEV_PREVIEW === "1" ? ".next-dev-preview" : ".next"),
  outputFileTracingExcludes: { "/*": ["./.git/**/*", "./tests/**/*"], "/api/agent": ["./release/**/*", "./.next/prism-native-probe/**/*"] },
  serverExternalPackages: ["typescript", "eslint", "sql.js", "pngjs", "@modelcontextprotocol/sdk", "@napi-rs/keyring", "playwright-core", "pdfjs-dist", "@duckdb/node-api", "exceljs", "mammoth", "tesseract.js", "@napi-rs/canvas"],
  outputFileTracingIncludes: { "/api/agent": ["./node_modules/typescript/lib/lib*.d.ts", "./node_modules/playwright-core/browsers.json", "./node_modules/playwright-core/lib/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/@napi-rs/canvas/**/*", "./node_modules/tesseract.js/src/**/*", "./node_modules/tesseract.js-core/**/*", "./node_modules/@tesseract.js-data/*/package.json", "./node_modules/@tesseract.js-data/*/4.0.0_best_int/*.gz", "./node_modules/@duckdb/node-bindings-win32-x64/**/*", "./node_modules/@napi-rs/canvas-win32-x64-msvc/**/*"] },
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  async headers() {
    return [{ source: "/", headers: [{ key: "Content-Security-Policy", value: "frame-src about:" }] }];
  },
};

export default nextConfig;
