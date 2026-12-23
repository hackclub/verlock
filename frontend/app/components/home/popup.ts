const PLACEHOLDER_STYLE =
  "margin:0;display:grid;place-items:center;height:100vh;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText;color-scheme:light dark";

export function openPlaceholderWindow(): Window | null {
  const popup = window.open("", "_blank");
  if (!popup) return null;
  popup.opener = null;
  popup.document.title = "Starting Verlock desktop";
  popup.document.body.style.cssText = PLACEHOLDER_STYLE;
  popup.document.body.textContent = "Starting your Verlock desktop…";
  return popup;
}

export function showSession(pending: Window | null, url: string): boolean {
  if (pending && !pending.closed) {
    pending.location.replace(url);
    return true;
  }
  const opened = window.open(url, "_blank");
  return Boolean(opened) && !opened?.closed;
}
