import { invoke } from "@tauri-apps/api/core";

/**
 * Open a web address in the default browser. The webview cannot navigate to it itself: a link with
 * target="_blank" is dropped before any navigation handler sees it, so the click is handled here.
 */
export async function openLink(url: string): Promise<void> {
  if (!url) return;
  try {
    await invoke("open_external_url", { url });
  } catch {
    /* not running in the desktop shell */
  }
}
