import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const styles = `
  :root {
    color-scheme: light dark;
    font-family: system-ui, sans-serif;
    --page: #f7f6fa;
    --surface: #fff;
    --line: #e6e0ec;
    --ink: #211829;
    --muted: #63596e;
    --violet: #7544bc;
    --glow: #eadffc;
    --wash: #fcf8ff;
    --badge: #e9f6ee;
    --badge-ink: #176348;
    --warn: #fcf0e8;
    --warn-ink: #8c4027;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --page: #110f14;
      --surface: #19161d;
      --line: #372d40;
      --ink: #f7efff;
      --muted: #c7bacf;
      --violet: #d4b5ff;
      --glow: #35244b;
      --wash: #21192a;
      --badge: #20382c;
      --badge-ink: #a5e7c4;
      --warn: #382620;
      --warn-ink: #f4b79f;
    }
  }
  * { box-sizing: border-box; }
  body {
    min-height: 100vh;
    margin: 0;
    padding: 20px;
    display: grid;
    place-items: center;
    color: var(--ink);
    background: var(--page);
  }
  main {
    width: min(100%, 460px);
    border: 1px solid var(--line);
    border-radius: 24px;
    overflow: hidden;
    background: var(--surface);
    box-shadow: 0 20px 64px #271b351a;
  }
  header {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 13px;
    padding: 26px 30px;
    min-height: 112px;
    background: linear-gradient(125deg, var(--glow), var(--wash));
    border-bottom: 1px solid var(--line);
  }
  header::after {
    content: "";
    position: absolute;
    z-index: -1;
    right: -24px;
    top: -48px;
    width: 204px;
    height: 204px;
    border: 1px solid currentColor;
    outline: 1px solid currentColor;
    outline-offset: 18px;
    transform: rotate(-30deg);
    color: var(--violet);
    opacity: .25;
  }
  header img { display: block; filter: drop-shadow(0 6px 10px #4c2e6b25); }
  header span { font-size: 1.35rem; font-weight: 720; letter-spacing: -.04em; }
  section { padding: 28px 30px 30px; }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 9px;
    border-radius: 7px;
    font-size: .75rem;
    font-weight: 680;
    color: var(--badge-ink);
    background: var(--badge);
  }
  .status.incomplete { color: var(--warn-ink); background: var(--warn); }
  .status svg { width: 14px; height: 14px; }
  h1 { margin: 14px 0 8px; font-size: clamp(1.5rem, 5vw, 1.875rem); letter-spacing: -.04em; }
  p { margin: 0; color: var(--muted); line-height: 1.55; overflow-wrap: anywhere; }
  footer { padding: 16px 30px; border-top: 1px solid var(--line); }
  footer p { font-size: .85rem; }
  @media (max-width: 360px) {
    body { padding: 14px; }
    header, section, footer { padding-inline: 20px; }
  }
`;

const styleHash = createHash('sha256').update(styles).digest('base64');
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]);

export const googleConnectionHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': `default-src 'none'; img-src data:; style-src 'sha256-${styleHash}'; frame-ancestors 'none'; base-uri 'none'`,
};

export async function googleConnectionPage(ok, message) {
  const icon = await readFile(join(process.cwd(), 'public', 'gembot-icon.svg')).catch(() => null);
  const logo = icon ? 'data:image/svg+xml;base64,' + icon.toString('base64') : '';
  const title = ok ? 'Google connected' : 'Connection incomplete';
  const detail = ok ? 'Your Google connection is ready to use in GemBot.' : message;
  const statusPath = ok ? 'M3.5 8.5 6.5 11.5 12.5 5' : 'M8 3.5v5m0 3h.01';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · GemBot</title>
  ${logo ? `<link rel="icon" type="image/svg+xml" href="${logo}">` : ''}
  <style>${styles}</style>
</head>
<body>
  <main aria-labelledby="connection-title">
    <header>
      ${logo ? `<img src="${logo}" width="56" height="56" alt="">` : ''}
      <span>GemBot</span>
    </header>
    <section>
      <div class="status${ok ? '' : ' incomplete'}">
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${statusPath}"/></svg>
        ${ok ? 'Connected' : 'Action required'}
      </div>
      <h1 id="connection-title">${title}</h1>
      <p>${escapeHtml(detail)}</p>
    </section>
    <footer><p>You can close this tab and return to GemBot.</p></footer>
  </main>
</body>
</html>`;
}
