export async function copyText(text) {
  if (window.gembotBridge?.writeClipboardText) {
    await window.gembotBridge.writeClipboardText(text);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const active = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    // Keep focus inside an active modal when the copy button is in one.
    (active?.closest?.("dialog[open], [aria-modal=true]") || document.body).append(field);
    try {
      field.select();
      if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    } finally {
      field.remove();
      active?.focus?.({ preventScroll: true });
    }
  }
}
