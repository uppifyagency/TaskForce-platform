import { desktopBridge } from "./desktop";

const FEATURES = "popup,width=560,height=720";

/**
 * Opens a blank sign-in window during the click, because browsers block one opened after a
 * slow server reply. The desktop app sends these pages to the system browser, which needs no
 * click, so there the window opens only when the page is known.
 */
export function openSignInWindow(name: string) {
  const desktop = Boolean(desktopBridge());
  const popup = desktop ? null : window.open("about:blank", name, FEATURES);
  return {
    /** Shows the page; false when the browser blocked the window. */
    show(url: string): boolean {
      if (popup && !popup.closed) {
        popup.location.href = url;
        try {
          popup.opener = null;
        } catch {
          // A window of this name still on the provider's site keeps its opener.
        }
        return true;
      }
      return Boolean(window.open(url, name, FEATURES)) || desktop;
    },
    close() {
      popup?.close();
    },
  };
}
