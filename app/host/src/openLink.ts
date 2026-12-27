import { invoke } from "@tauri-apps/api/core";

/**
 * Open a web address in the default browser. The webview cannot navigate to it itself: a link with
 * target="_blank" is dropped before any navigation handler sees it, so the click is handled here. The host
 * (same origin as this page) hands the address to the OS; the Tauri command is the fallback.
 */
export async function openLink(url: string): Promise<void> {
  if (!url) return;
  try {
    await fetch(`/api/open?url=${encodeURIComponent(url)}`);
    return;
  } catch {
    /* fall through to the desktop command */
  }
  try {
    await invoke("open_external_url", { url });
  } catch {
    /* no shell to ask */
  }
}
