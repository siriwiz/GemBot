export function googleBrokerOrigin(value) {
 try {
  const url = new URL(value);
  if (url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash) return url.origin;
 } catch {}
 throw new Error("Google Connect needs the HTTPS origin of the GemBot OAuth Worker.");
}
